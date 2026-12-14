/**
 * Initial lightweight menu client (zero 3D libraries in initial bundle).
 * Flow: Scan QR -> Card-based list menu -> 1-click direct full-screen 3D food view -> Universal Camera AR.
 */
import { dimensionLabel, formatBytes, formatCm } from '../shared/format.js';
import type { PublicDish, PublicMenu } from '../shared/schema.js';
import { initDebugUI, logAR } from './debugLog.js';
import { detectDeviceARTier, type DeviceARProfile } from './deviceCapabilities.js';
import { launchAndroidSceneViewer, launchIOSQuickLook } from './nativeAr.js';
import { getNetworkProfile, shouldIdlePrefetch, shouldOfferQuickAR } from './networkProfile.js';

interface BootPayload {
  menu: PublicMenu;
  tableLabel: string | null;
  initialDishSlug: string | null;
}

type RuntimeModule = typeof import('./arRuntime.js');
type WebXRModule = typeof import('./webxrAr.js');
type PreviewHandle = import('./arRuntime.js').PreviewHandle;

const PERM_DENIED_SESSION_KEY = 'ar_menu_perm_denied_v1';

let runtimePromise: Promise<RuntimeModule> | null = null;
function loadRuntime(): Promise<RuntimeModule> {
  runtimePromise ??= import('./arRuntime.js');
  return runtimePromise;
}

let webxrPromise: Promise<WebXRModule> | null = null;
function loadWebXR(): Promise<WebXRModule> {
  webxrPromise ??= import('./webxrAr.js');
  return webxrPromise;
}

function isMobileOrLowEnd(): boolean {
  if (typeof navigator === 'undefined') return false;
  if ((navigator.maxTouchPoints || 0) > 0) return true;
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency;
  return (typeof mem === 'number' && mem <= 4) || (typeof cores === 'number' && cores > 0 && cores <= 4);
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildDimensionsTableDom(d: PublicDish): HTMLTableElement {
  const tbl = el('table', { class: 'dims-tbl', 'aria-label': 'Measured physical dimensions' });
  const tb = el('tbody');
  const isBoard = d.dims.vesselKind === 'rect_board';
  const rows: [string, string][] = [
    [isBoard ? 'Platter length' : 'Dish diameter', `${formatCm(d.dims.footprintMm)} (${d.dims.footprintMm} mm)`],
    ['Base / rim height', `${formatCm(d.dims.vesselHeightMm)} (${d.dims.vesselHeightMm} mm)`],
    ['Total plated height', `${formatCm(d.dims.overallHeightMm)} (${d.dims.overallHeightMm} mm)`],
  ];
  for (const [label, val] of rows) {
    const tr = el('tr');
    tr.append(el('th', { scope: 'row' }, label), el('td', {}, val));
    tb.appendChild(tr);
  }
  tbl.appendChild(tb);
  return tbl;
}

async function queryCameraPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    if (!navigator.permissions?.query) return 'unknown';
    const st = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return st.state;
  } catch {
    return 'unknown';
  }
}

function boot(): void {
  const bootEl = document.getElementById('ar-menu-boot');
  if (!bootEl?.textContent) return;
  let data: BootPayload;
  try {
    data = JSON.parse(bootEl.textContent) as BootPayload;
  } catch {
    return;
  }
  const { menu } = data;
  const dishesBySlug = new Map<string, PublicDish>(menu.dishes.map((d) => [d.slug, d]));

  let netProfile = getNetworkProfile();
  const webglAvailable = hasWebGL();
  const lowEnd = isMobileOrLowEnd();

  const tierPill = document.getElementById('ar-tier-pill');
  const netStatus = document.getElementById('net-status');
  const sheetBackdrop = document.getElementById('dish-sheet-backdrop') as HTMLElement;
  const sheetDialog = document.getElementById('dish-sheet') as HTMLElement;
  const sheetTitle = document.getElementById('sheet-title') as HTMLElement;
  const sheetDims = document.getElementById('sheet-dims') as HTMLElement;
  const sheetClose = document.getElementById('sheet-close') as HTMLButtonElement;
  const sheetBanner = document.getElementById('sheet-banner') as HTMLElement;
  const sheetStage = document.getElementById('sheet-stage') as HTMLElement;
  const sheetProg = document.getElementById('sheet-prog') as HTMLElement;
  const sheetProgBar = document.getElementById('sheet-prog-bar') as HTMLElement;
  const sheetActions = document.getElementById('sheet-actions') as HTMLElement;
  const sheetDesc = document.getElementById('sheet-desc') as HTMLElement;
  const sheetDimsTbl = document.getElementById('sheet-dims-table') as HTMLElement;

  const permBackdrop = document.getElementById('perm-backdrop') as HTMLElement;
  const permDialog = document.getElementById('perm-dialog') as HTMLElement;
  const permContinue = document.getElementById('perm-continue') as HTMLButtonElement;
  const perm3d = document.getElementById('perm-3d') as HTMLButtonElement;

  let activeDish: PublicDish | null = null;
  let lastTrigger: HTMLElement | null = null;
  let inlineHandle: { dispose: () => void; setCompareMode: (on: boolean) => void } | null = null;
  let sheetHistoryPushed = false;
  let deviceProfile: DeviceARProfile | null = null;
  let currentCompareOn = false;

  function disposeInlinePreview(): void {
    inlineHandle?.dispose();
    inlineHandle = null;
  }

  function updateOfflineBadge(cachedAsOf?: string): void {
    if (!netStatus) return;
    if (!navigator.onLine) {
      netStatus.textContent = 'Offline — AR requires connection';
      netStatus.className = 'pill pill-off';
      netStatus.hidden = false;
    } else if (cachedAsOf) {
      const dt = new Date(cachedAsOf);
      const hhmm = Number.isNaN(dt.getTime())
        ? 'cached'
        : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      netStatus.textContent = `Prices as of ${hhmm}`;
      netStatus.className = 'pill';
      netStatus.hidden = false;
    } else {
      netStatus.hidden = true;
    }
  }

  window.addEventListener('online', () => updateOfflineBadge());
  window.addEventListener('offline', () => updateOfflineBadge());

  function setBanner(text: string, warn = false, extraButton?: HTMLElement): void {
    sheetBanner.textContent = '';
    sheetBanner.hidden = false;
    const box = el('div', { class: warn ? 'banner banner-warn' : 'banner' });
    box.appendChild(el('span', {}, text));
    if (extraButton) {
      extraButton.style.marginTop = '.5rem';
      box.appendChild(el('div')).appendChild(extraButton);
    }
    sheetBanner.appendChild(box);
  }

  function clearBanner(): void {
    sheetBanner.textContent = '';
    sheetBanner.hidden = true;
  }

  function renderStaticStage(dish: PublicDish): void {
    disposeInlinePreview();
    sheetStage.textContent = '';
    sheetProg.hidden = true;
    const src = dish.media?.poster ?? dish.media?.topDown ?? dish.media?.thumb;
    if (src) {
      const img = el('img', {
        src,
        alt: `True-scale view of ${dish.name} (${dimensionLabel(dish.dims)})`,
        width: '640',
        height: '480',
      });
      sheetStage.appendChild(img);
    }
  }

  async function mountInlinePreviewForDish(dish: PublicDish): Promise<void> {
    if (!dish.model || !webglAvailable || activeDish?.slug !== dish.slug) return;
    disposeInlinePreview();
    renderStaticStage(dish);
    sheetProg.hidden = false;
    sheetProgBar.style.width = '15%';

    // Always load full-detail PBR .glb (600-730 KB, with normal + roughness maps) unless Data-Saver is explicitly enabled
    const useLitePreview = Boolean(netProfile.saveData);
    const glbPath = currentCompareOn && dish.model.compare
      ? dish.model.compare
      : useLitePreview
        ? dish.model.glbLite
        : dish.model.glb;

    try {
      const rt = await loadRuntime();
      if (activeDish?.slug !== dish.slug || sheetBackdrop.hidden) return;
      const preview: PreviewHandle = await rt.mountPreview({
        stage: sheetStage,
        glbPath,
        onProgress(pct) {
          sheetProgBar.style.width = `${Math.round(Math.max(15, Math.min(100, pct)))}%`;
          if (pct >= 99) window.setTimeout(() => { sheetProg.hidden = true; }, 180);
        },
        onError() {
          renderStaticStage(dish);
          const retryBtn = el('button', { type: 'button', class: 'btn btn-sec' }, 'Retry 3D load');
          retryBtn.addEventListener('click', () => { void mountInlinePreviewForDish(dish); });
          setBanner("Couldn't load the 3D model. Tap Retry.", true, retryBtn);
        },
      });
      if (activeDish?.slug !== dish.slug || sheetBackdrop.hidden) {
        preview.dispose();
        return;
      }
      inlineHandle = {
        dispose: preview.dispose,
        setCompareMode: (on: boolean) => {
          currentCompareOn = on;
          const nextPath = on && dish.model?.compare
            ? dish.model.compare
            : useLitePreview
              ? dish.model!.glbLite
              : dish.model!.glb;
          void preview.setCompare(nextPath);
        },
      };
    } catch {
      renderStaticStage(dish);
      setBanner("Couldn't load 3D viewer on this connection.", true);
    }
  }

  function showCameraDenialUI(dish: PublicDish): void {
    try { sessionStorage.setItem(PERM_DENIED_SESSION_KEY, '1'); } catch {}
    const stepsBtn = el('button', { type: 'button', class: 'btn btn-sec' }, 'How to turn on camera');
    stepsBtn.addEventListener('click', () => {
      setBanner(
        'In your browser address bar, tap the site settings / lock icon -> Permissions -> Camera -> Allow, then reload this menu.',
        true,
      );
    });
    setBanner(
      'Camera permission was declined. Showing the interactive 3D dish model instead.',
      true,
      stepsBtn,
    );

    if (deviceProfile?.platform === 'android' && !deviceProfile.isWebView && dish.model && !sheetActions.querySelector('[data-sv-fallback]')) {
      const svBtn = el('button', { type: 'button', class: 'btn btn-sec', 'data-sv-fallback': '1' }, "Try Google's AR viewer");
      svBtn.addEventListener('click', () => {
        const ok = launchAndroidSceneViewer({
          glbRelPath: dish.model!.glbLite || dish.model!.glb,
          title: `${dish.name} (${dimensionLabel(dish.dims)})`,
          dishSlug: dish.slug,
        });
        if (!ok) {
          setBanner("Google's AR viewer isn't available on this phone. Use the 3D view above.", true);
        }
      });
      sheetActions.appendChild(svBtn);
    }
  }

  async function isCameraAlreadyDenied(): Promise<boolean> {
    const camState = await queryCameraPermissionState();
    if (camState === 'granted') {
      try { sessionStorage.removeItem(PERM_DENIED_SESSION_KEY); } catch {}
      return false;
    }
    const sessionDenied = (() => {
      try { return sessionStorage.getItem(PERM_DENIED_SESSION_KEY) === '1'; } catch { return false; }
    })();
    return camState === 'denied' || sessionDenied;
  }

  initDebugUI(() => {
    const astroGlb = 'https://modelviewer.dev/shared-assets/models/Astronaut.glb';
    const params = new URLSearchParams({
      file: astroGlb,
      mode: 'ar_only',
      title: 'Google Astronaut Test',
      resizable: 'false',
    });
    const fallbackUrl = encodeURIComponent(`${window.location.origin}${window.location.pathname}?ar_fallback=1`);
    const intentUrl =
      `intent://arvr.google.com/scene-viewer/1.2?${params.toString()}` +
      `#Intent;scheme=https;package=com.google.android.googlequicksearchbox;` +
      `action=android.intent.action.VIEW;S.browser_fallback_url=${fallbackUrl};end;`;
    logAR(`Testing Astronaut Intent: ${intentUrl}`);
    window.location.assign(intentUrl);
  });

  async function launchDirectAR(dish: PublicDish, useLite: boolean, forceCameraOverlay = false): Promise<void> {
    if (!dish.model) return;
    if (!navigator.onLine) {
      setBanner('You appear to be offline. Reconnect to launch AR.', true);
      return;
    }

    // Use full-detail PBR model by default so 3D food looks sharp and realistic (lite only if user explicitly tapped Quick AR or Save-Data is active)
    const preferLite = useLite || Boolean(netProfile.saveData);
    const glbPath = preferLite ? dish.model.glbLite : dish.model.glb;
    const usdzPath = preferLite ? dish.model.usdzLite : dish.model.usdz;

    // Tier 1 (iOS Safari): Native Apple AR Quick Look
    if (!forceCameraOverlay && deviceProfile?.supportsQuickLook && usdzPath) {
      if (launchIOSQuickLook(usdzPath)) return;
    }

    // Tier 1 (Android Chrome with WebXR): Direct XRSession without double-getUserMedia Camera HAL contention
    if (!forceCameraOverlay && deviceProfile?.platform === 'android' && deviceProfile.supportsWebXR && glbPath) {
      if (await isCameraAlreadyDenied()) {
        showCameraDenialUI(dish);
        return;
      }
      disposeInlinePreview();
      const { startWebXRHitTestAR } = await loadWebXR();
      const xrRes = await startWebXRHitTestAR({
        glbPath,
        onEnd: () => {
          if (activeDish?.slug === dish.slug && !sheetBackdrop.hidden) {
            void mountInlinePreviewForDish(dish);
          }
          sheetDialog.focus();
        },
      });
      if (xrRes.outcome === 'started') return;
      if (xrRes.outcome === 'denied') {
        if (activeDish?.slug === dish.slug && !sheetBackdrop.hidden) {
          void mountInlinePreviewForDish(dish);
        }
        showCameraDenialUI(dish);
        return;
      }
      // Do NOT auto-redirect to Google Scene Viewer intent:// (fails on Huawei/non-GMS & older Androids with EXT_meshopt_compression).
      // Fall straight into universal in-browser Live Camera AR below!
      logAR('WebXR unsupported -> falling straight to universal in-browser Live Camera AR');
    }

    // Tier 2 / 3 / 4: Single-open 60 FPS Live Camera AR (zero redundant getUserMedia probe)
    if (await isCameraAlreadyDenied()) {
      showCameraDenialUI(dish);
      return;
    }

    const mindarOverlay = document.getElementById('mindar-overlay');
    const mindarContainer = document.getElementById('mindar-container');
    const mindarStatus = document.getElementById('mindar-status');
    const mindarClose = document.getElementById('mindar-close');
    const mindarFreeCam = document.getElementById('mindar-free-cam');
    const reticle = document.getElementById('mindar-reticle');

    if (!mindarOverlay || !mindarContainer) {
      setBanner('AR camera container is missing.', true);
      return;
    }

    disposeInlinePreview();
    mindarOverlay.hidden = false;
    mindarOverlay.style.display = 'flex';
    if (mindarStatus) mindarStatus.textContent = 'Starting camera…';

    const rt = await loadRuntime();
    let arHandle: import('./arRuntime.js').ARSessionHandle | null = null;

    const onClose = () => {
      arHandle?.stop();
      arHandle = null;
      mindarOverlay.hidden = true;
      mindarOverlay.style.display = 'none';
      mindarClose?.removeEventListener('click', onClose);
      mindarFreeCam?.removeEventListener('click', onFreeCam);
      if (activeDish?.slug === dish.slug && !sheetBackdrop.hidden) {
        void mountInlinePreviewForDish(dish);
      }
      sheetDialog.focus();
    };

    const launchSession = async (forceFreeCamera: boolean) => {
      arHandle?.stop();
      arHandle = await rt.startARSession({
        container: mindarContainer,
        glbPath,
        forceFreeCamera,
        onStateChange(state, message) {
          if (mindarStatus) mindarStatus.textContent = message;
          if (reticle) reticle.hidden = state !== 'scanning';
          if (mindarFreeCam) mindarFreeCam.hidden = state === 'free-camera';
        },
        onPermissionDenied() {
          onClose();
          showCameraDenialUI(dish);
        },
        onError(msg) {
          if (mindarStatus) mindarStatus.textContent = msg;
          setBanner(msg, false);
        },
      });
    };

    const onFreeCam = () => { void launchSession(true); };

    mindarClose?.addEventListener('click', onClose);
    mindarFreeCam?.addEventListener('click', onFreeCam);
    await launchSession(forceCameraOverlay);
  }

  /** Opens the direct full-screen 3D model of the food in ONE click from any menu list card. */
  async function openDishSheet(dish: PublicDish, trigger: HTMLElement | null, pushHistory = true): Promise<void> {
    activeDish = dish;
    lastTrigger = trigger;
    currentCompareOn = false;
    disposeInlinePreview();

    netProfile = getNetworkProfile();
    sheetTitle.textContent = dish.name;
    sheetDims.textContent = dimensionLabel(dish.dims);
    sheetDesc.textContent = dish.description;
    clearBanner();
    sheetActions.textContent = '';
    sheetDimsTbl.textContent = '';
    sheetDimsTbl.appendChild(buildDimensionsTableDom(dish));

    if (deviceProfile?.isWebView) {
      const copyBtn = el('button', { type: 'button', class: 'btn btn-sec' }, 'Copy menu link');
      copyBtn.addEventListener('click', () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(dish.slug)}`;
        navigator.clipboard?.writeText(shareUrl).then(() => { copyBtn.textContent = 'Link copied!'; }).catch(() => {});
      });
      setBanner('In-app browsers may limit native AR. Using in-browser Camera AR, or copy link to open in Safari/Chrome.', false, copyBtn);
    }

    sheetBackdrop.hidden = false;
    if (pushHistory) {
      history.pushState(
        { arMenuSheet: dish.slug },
        '',
        `#${encodeURIComponent(dish.slug)}`,
      );
      sheetHistoryPushed = true;
    }
    sheetDialog.focus();

    // No WebGL fallback -> static top-down ruler/card photo
    if (!webglAvailable || !dish.model) {
      sheetStage.textContent = '';
      sheetProg.hidden = true;
      const topSrc = dish.media?.topDown ?? dish.media?.poster;
      if (topSrc) {
        sheetStage.appendChild(
          el('img', {
            src: topSrc,
            alt: `Top-down true-scale reference photo of ${dish.name}`,
            width: '640',
            height: '480',
          }),
        );
      }
      return;
    }

    if (deviceProfile?.platform === 'android' && deviceProfile.supportsWebXR) {
      void loadWebXR().catch(() => {});
    }
    const arBtn = el('button', { type: 'button', class: 'btn btn-pri', id: 'btn-launch-ar', style: 'width:100%' }, 'View in AR');
    arBtn.addEventListener('click', () => { void launchDirectAR(dish, false, false); });
    sheetActions.appendChild(arBtn);

    if (shouldOfferQuickAR(dish.model.glbBytes, netProfile)) {
      const quickBtn = el(
        'button',
        { type: 'button', class: 'btn btn-sec', id: 'btn-quick-ar' },
        `Quick AR · ${formatBytes(dish.model.glbLiteBytes)}`,
      );
      quickBtn.addEventListener('click', () => { void launchDirectAR(dish, true, false); });
      sheetActions.appendChild(quickBtn);
    }

    const compareBtn = el(
      'button',
      { type: 'button', class: 'btn btn-sec', id: 'btn-compare-scale', 'aria-pressed': 'false' },
      'Compare size with bank card',
    );
    compareBtn.addEventListener('click', () => {
      const next = !currentCompareOn;
      compareBtn.setAttribute('aria-pressed', String(next));
      compareBtn.textContent = next ? 'Show dish only' : 'Compare size with bank card';
      inlineHandle?.setCompareMode(next);
    });
    sheetActions.appendChild(compareBtn);

    await mountInlinePreviewForDish(dish);
  }

  function closeDishSheet(fromPopState = false): void {
    if (sheetBackdrop.hidden) return;
    disposeInlinePreview();
    activeDish = null;
    sheetBackdrop.hidden = true;
    if (sheetHistoryPushed && !fromPopState) {
      sheetHistoryPushed = false;
      history.back();
    } else {
      sheetHistoryPushed = false;
    }
    lastTrigger?.focus();
  }

  // 1-Click on any menu card opens the direct 3D food view immediately
  document.querySelectorAll<HTMLAnchorElement>('[data-open-dish]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const slug = link.getAttribute('data-open-dish');
      const dish = slug ? dishesBySlug.get(slug) : undefined;
      if (!dish) return;
      e.preventDefault();
      void openDishSheet(dish, link, true);
    });
  });

  sheetClose.addEventListener('click', () => closeDishSheet(false));
  sheetBackdrop.addEventListener('click', (e) => {
    if (e.target === sheetBackdrop) closeDishSheet(false);
  });

  // Accessible keyboard focus trap & Escape handling
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!permBackdrop.hidden) {
        perm3d.click();
      } else if (!sheetBackdrop.hidden) {
        closeDishSheet(false);
      }
      return;
    }
    if (e.key === 'Tab') {
      const activeModal = !permBackdrop.hidden ? permDialog : !sheetBackdrop.hidden ? sheetDialog : null;
      if (!activeModal) return;
      const focusables = Array.from(
        activeModal.querySelectorAll<HTMLElement>('button:not([hidden]):not([disabled]), [href], [tabindex]:not([tabindex="-1"])'),
      ).filter((n) => n.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  window.addEventListener('popstate', () => {
    if (!sheetBackdrop.hidden) closeDishSheet(true);
  });

  // Live search & category filter on the unified card-based list
  const catLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.catnav a'));
  const searchInput = document.getElementById('dish-search') as HTMLInputElement | null;
  const noResultsEl = document.getElementById('no-search-results');
  const listCountEl = document.getElementById('list-count');
  const listHeadingEl = document.getElementById('menu-list-heading');
  let selectedCat = 'all';

  function applyFilters(): void {
    const q = (searchInput?.value ?? '').trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll<HTMLElement>('#menu-list article.card').forEach((card) => {
      const cardCat = card.getAttribute('data-cat') ?? '';
      const name = card.getAttribute('data-name') ?? '';
      const desc = card.getAttribute('data-desc') ?? '';
      const catMatch = selectedCat === 'all' || selectedCat === cardCat;
      const textMatch = !q || name.includes(q) || desc.includes(q) || cardCat.includes(q);
      const show = catMatch && textMatch;
      card.hidden = !show;
      if (show) visible++;
    });
    if (listCountEl) listCountEl.textContent = `${visible} ${visible === 1 ? 'item' : 'items'}`;
    if (noResultsEl) noResultsEl.hidden = visible > 0;
  }

  catLinks.forEach((a) => {
    a.addEventListener('click', (e) => {
      const cat = a.getAttribute('data-filter-cat') ?? a.getAttribute('data-cat-filter');
      if (!cat) return;
      e.preventDefault();
      selectedCat = cat;
      catLinks.forEach((x) => x.removeAttribute('aria-current'));
      a.setAttribute('aria-current', 'true');
      if (listHeadingEl) {
        listHeadingEl.textContent = cat === 'all' ? 'Collection' : (a.textContent ?? 'Collection');
      }
      applyFilters();
    });
  });

  searchInput?.addEventListener('input', () => applyFilters());

  // Post-load background tasks
  const runPostLoad = () => {
    updateOfflineBadge();

    void detectDeviceARTier().then((profile) => {
      logAR(`DeviceARProfile: ${JSON.stringify(profile)}`);
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('ar_fallback') === '1') {
        profile.supportsSceneViewer = false;
        profile.supportsWebXR = false;
        profile.tier = profile.hasMindTarget ? 2 : 4;
        profile.label = profile.hasMindTarget ? 'Marker AR Ready' : 'Camera AR Ready';
        const fallbackSlug = qs.get('dish');
        const fallbackDish = fallbackSlug ? dishesBySlug.get(fallbackSlug) : undefined;
        if (fallbackDish) {
          void openDishSheet(fallbackDish, null, false).then(() => launchDirectAR(fallbackDish, false, true));
        }
      }
      deviceProfile = profile;
      if (tierPill) tierPill.textContent = webglAvailable ? profile.label : 'True-scale Reference';

      const hashSlug = window.location.hash ? decodeURIComponent(window.location.hash.slice(1)) : null;
      const deepSlug = data.initialDishSlug || hashSlug;
      if (deepSlug) {
        const d = dishesBySlug.get(deepSlug);
        if (d) void openDishSheet(d, null, false);
      }
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    netProfile = getNetworkProfile();
    if (shouldIdlePrefetch(netProfile) && !lowEnd) {
      const idle = (window as any).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1200));
      idle(() => { void loadRuntime().catch(() => {}); });
    }
  };

  if (document.readyState === 'complete') runPostLoad();
  else window.addEventListener('load', runPostLoad, { once: true });
}

try {
  boot();
} catch (err) {
  console.error('[ar-menu] boot failed:', err);
}
