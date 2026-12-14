/**
 * Asset URL allowlist. Every model/image URL that reaches the DOM, model-viewer,
 * Scene Viewer intents or Quick Look goes through here. Anything else is rejected.
 */
const ASSET_PATH_RE = /^\.?\/a\/(m|p)\/[a-z0-9-]{1,40}\/[a-f0-9]{12}(-[a-z]+)?\.(glb|usdz|webp)$/;

export function isAllowedAssetPath(path: string): boolean {
  return typeof path === 'string' && ASSET_PATH_RE.test(path);
}

/**
 * @param assetOrigin '' for same-origin, or an exact https origin like https://assets.example.com
 * @returns absolute-or-root-relative URL, or null when the input is not an allowlisted asset path.
 */
export function assetUrl(path: string, assetOrigin = ''): string | null {
  if (!isAllowedAssetPath(path)) return null;
  if (assetOrigin === '') return path;
  let o: URL;
  try { o = new URL(assetOrigin); } catch { return null; }
  if (o.protocol !== 'https:' && !(o.protocol === 'http:' && (o.hostname === 'localhost' || o.hostname === '127.0.0.1'))) return null;
  if (o.pathname !== '/' || o.search || o.hash || o.username || o.password) return null;
  return o.origin + path;
}

/** Absolute https URL for native viewers (Scene Viewer needs an absolute URL). */
export function absoluteAssetUrl(path: string, assetOrigin: string, pageOriginOrHref: string): string | null {
  const u = assetUrl(path, assetOrigin);
  if (!u) return null;
  if (u.startsWith('http://') || u.startsWith('https://')) return u;
  try {
    return new URL(u, pageOriginOrHref).href;
  } catch {
    return null;
  }
}
