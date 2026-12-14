/**
 * Tier 1 Native OS AR launchers:
 * - iOS Safari AR Quick Look (<a rel="ar" href="...usdz"><img></a>)
 * - Android Chrome Google Scene Viewer (intent://arvr.google.com/scene-viewer/1.2)
 */
import { logAR } from './debugLog.js';

export function launchIOSQuickLook(usdzRelPath: string): boolean {
  if (!usdzRelPath) return false;
  try {
    const absUsdz = new URL(usdzRelPath, window.location.href).href;
    const anchor = document.createElement('a');
    anchor.setAttribute('rel', 'ar');
    anchor.setAttribute('href', absUsdz);
    const img = document.createElement('img');
    img.alt = '';
    anchor.appendChild(img);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  }
}

export function launchAndroidSceneViewer(opts: {
  glbRelPath: string;
  title: string;
  dishSlug: string;
}): boolean {
  if (!opts.glbRelPath) return false;
  try {
    const absGlb = new URL(opts.glbRelPath, window.location.href).href;
    if (!absGlb.startsWith('https://')) return false;

    const params = new URLSearchParams({
      file: absGlb,
      mode: 'ar_only',
      title: opts.title.slice(0, 80),
      resizable: 'false',
    });
    const fallbackUrl = encodeURIComponent(
      `${window.location.origin}${window.location.pathname}?ar_fallback=1&dish=${encodeURIComponent(opts.dishSlug)}`,
    );
    const intentUrl =
      `intent://arvr.google.com/scene-viewer/1.2?${params.toString()}` +
      `#Intent;scheme=https;package=com.google.android.googlequicksearchbox;` +
      `action=android.intent.action.VIEW;S.browser_fallback_url=${fallbackUrl};end;`;
    logAR(`Tier 1 Scene Viewer GLB: ${absGlb}`);
    logAR(`Tier 1 Intent: ${intentUrl}`);
    window.location.assign(intentUrl);
    return true;
  } catch {
    return false;
  }
}
