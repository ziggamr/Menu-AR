/**
 * Client-side 4-Tier Device Capability Detection.
 * Supports iOS, Android, Huawei HarmonyOS / EMUI (non-GMS), and mobile "Desktop site" mode.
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

const WEBVIEW_RE = /Instagram|FBAN|FBAV|WhatsApp|Line|MicroMessenger|;\s*wv\b/i;

export async function detectDeviceARTier(): Promise<DeviceARProfile> {
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
  const touchPoints = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && touchPoints > 1);
  // Includes Android, Huawei HarmonyOS / OpenHarmony / EMUI, and mobile "Desktop site" mode
  const isAndroid =
    /Android|HarmonyOS|OpenHarmony|HuaweiBrowser|HMSCore/i.test(ua) ||
    (!isIOS && touchPoints > 1 && /Linux|Mobile/i.test(ua));
  const platform: DeviceARProfile['platform'] = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const isWebView = WEBVIEW_RE.test(ua);

  const a = document.createElement('a');
  const supportsQuickLook = Boolean(isIOS && a.relList && typeof a.relList.supports === 'function' && a.relList.supports('ar'));

  let supportsWebXR = false;
  if (typeof navigator !== 'undefined' && 'xr' in navigator && navigator.xr && typeof navigator.xr.isSessionSupported === 'function') {
    try {
      supportsWebXR = await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      supportsWebXR = false;
    }
  }

  const supportsSceneViewer = Boolean(isAndroid && !isWebView && supportsWebXR);

  let hasMindTarget = false;
  const qs = new URLSearchParams(window.location.search);
  if (qs.get('marker') === '1') {
    try {
      const targetUrl = new URL('./a/targets/menu-target.mind', window.location.href).href;
      const res = await fetch(targetUrl, { method: 'HEAD' });
      const ct = res.headers.get('content-type') || '';
      const len = Number(res.headers.get('content-length') || 0);
      hasMindTarget = res.ok && ct.indexOf('text/html') === -1 && len > 100;
    } catch {
      hasMindTarget = false;
    }
  }

  const useOpenCV = qs.get('opencv') === '1';
  let tier: 1 | 2 | 3 | 4 = 4;
  let label = platform === 'desktop' ? '3D & Camera Ready' : '1:1 Camera AR Ready';

  if (supportsQuickLook || (supportsWebXR && !isWebView)) {
    tier = 1;
    label = '1:1 Table AR Ready';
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
