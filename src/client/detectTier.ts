/**
 * Runtime AR capability detector (§1.1 & §7).
 * Uses feature detection to select Tier A..E. User-agent hints are ONLY used to
 * detect captive in-app webviews (for the "Open in Safari/Chrome" banner) and
 * Android intent eligibility when WebXR is absent.
 */
export type ARTier = 'A' | 'B' | 'C' | 'D' | 'E';

export interface CapabilityResult {
  tier: ARTier;
  inAppBrowser: boolean;
  webgl: boolean;
  quickLook: boolean;
  webxr: boolean;
}

export interface DetectEnv {
  hasXrSessionSupported?: () => Promise<boolean>;
  supportsAnchorRelAr?: () => boolean;
  hasWebGL?: () => boolean;
  userAgent?: string;
}

function defaultSupportsRelAr(): boolean {
  if (typeof document === 'undefined') return false;
  const a = document.createElement('a');
  return Boolean(a.relList && typeof a.relList.supports === 'function' && a.relList.supports('ar'));
}

function defaultHasWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

async function defaultHasXr(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('xr' in navigator) || !navigator.xr) return false;
  try {
    return await navigator.xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

export function isInAppWebView(ua: string): boolean {
  return /(Instagram|FBAN|FBAV|WhatsApp|Line\/|TikTok|Snapchat|wv\))/i.test(ua);
}

export async function detectARTier(env: DetectEnv = {}): Promise<CapabilityResult> {
  const ua = env.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const inAppBrowser = isInAppWebView(ua);
  const webgl = (env.hasWebGL ?? defaultHasWebGL)();
  const webxr = await (env.hasXrSessionSupported ?? defaultHasXr)();
  const quickLook = (env.supportsAnchorRelAr ?? defaultSupportsRelAr)();

  if (webxr && webgl) {
    return { tier: 'A', inAppBrowser, webgl, quickLook, webxr };
  }
  if (quickLook && !inAppBrowser) {
    return { tier: 'C', inAppBrowser, webgl, quickLook, webxr };
  }
  // Android browsers without WebXR (e.g. Firefox Android / Samsung fallback) can still hand off to Scene Viewer
  if (/Android/i.test(ua) && !inAppBrowser) {
    return { tier: 'B', inAppBrowser, webgl, quickLook, webxr };
  }
  if (webgl) {
    return { tier: 'D', inAppBrowser, webgl, quickLook, webxr };
  }
  return { tier: 'E', inAppBrowser, webgl, quickLook, webxr };
}
