/**
 * Client-side 4-Tier Device Capability Detection.
 * Handles mobile "Desktop site" mode via navigator.maxTouchPoints > 1.
 */
export interface DeviceARProfile {
  tier: 1 | 2 | 3 | 4;
  platform: 'ios' | 'android' | 'desktop';
  isWebView: boolean;
  supportsQuickLook: boolean;
  supportsWebXR: boolean;
  supportsSceneViewer: boolean;
  hasMindTarget: boolean;
  label: string;
}

const WEBVIEW_RE = /Instagram|FBAN|FBAV|WhatsApp|Line|;\s*wv\b/i;

export async function detectDeviceARTier(): Promise<DeviceARProfile> {
  const ua = navigator.userAgent || '';
  const touchPoints = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && touchPoints > 1);
  // Mobile Chrome "Desktop site" spoofs Linux x86_64 UA, but keeps maxTouchPoints > 1
  const isAndroid = /Android/i.test(ua) || (!isIOS && touchPoints > 1 && /Linux/i.test(ua));
  const platform: DeviceARProfile['platform'] = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const isWebView = WEBVIEW_RE.test(ua);

  const a = document.createElement('a');
  const supportsQuickLook = Boolean(isIOS && a.relList && typeof a.relList.supports === 'function' && a.relList.supports('ar'));

  let supportsWebXR = false;
  if (typeof navigator !== 'undefined' && 'xr' in navigator && navigator.xr) {
    try {
      supportsWebXR = await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      supportsWebXR = false;
    }
  }

  const supportsSceneViewer = Boolean(isAndroid && !isWebView && supportsWebXR);

  let hasMindTarget = false;
  try {
    const targetUrl = new URL('./a/targets/menu-target.mind', window.location.href).href;
    const res = await fetch(targetUrl, { method: 'HEAD' });
    const ct = res.headers.get('content-type') || '';
    const len = Number(res.headers.get('content-length') || 0);
    hasMindTarget = res.ok && !ct.includes('text/html') && len > 100;
  } catch {
    hasMindTarget = false;
  }

  const useOpenCV = new URLSearchParams(window.location.search).get('opencv') === '1';
  let tier: 1 | 2 | 3 | 4 = 4;
  let label = platform === 'desktop' ? '3D & Webcam Preview' : 'Camera AR Ready';

  if (supportsQuickLook || (supportsSceneViewer && !isWebView)) {
    tier = 1;
    label = 'Native AR Ready';
  } else if (isWebView && (isIOS || isAndroid)) {
    tier = hasMindTarget ? 2 : 4;
    label = 'Open in Browser for Native AR';
  } else if (hasMindTarget) {
    tier = 2;
    label = 'Marker AR Ready';
  } else if (platform !== 'desktop' && useOpenCV) {
    tier = 3;
    label = 'Surface AR Ready';
  }

  return {
    tier,
    platform,
    isWebView,
    supportsQuickLook,
    supportsWebXR,
    supportsSceneViewer,
    hasMindTarget,
    label,
  };
}
