/**
 * Builds Android Scene Viewer intent URLs with fixed 1:1 scale (`resizable=false`)
 * and strictly same-origin fallback URLs (§7 & §8.1).
 */
import { absoluteAssetUrl } from '../shared/assetUrl.js';
import { SLUG_RE } from '../shared/constants.js';

export function buildSceneViewerIntentUrl(opts: {
  glbPath: string;
  title: string;
  restaurantSlug: string;
  dishSlug: string;
  pageOrigin: string;
  assetOrigin?: string;
}): string | null {
  if (!SLUG_RE.test(opts.restaurantSlug) || !SLUG_RE.test(opts.dishSlug)) return null;
  let pageUrl: URL;
  try { pageUrl = new URL(opts.pageOrigin); } catch { return null; }
  const absGlb = absoluteAssetUrl(opts.glbPath, opts.assetOrigin ?? '', pageUrl.href);
  if (!absGlb) return null;

  const fallback = new URL(`#${encodeURIComponent(opts.dishSlug)}`, pageUrl.href).href;
  const params = new URLSearchParams({
    file: absGlb,
    mode: 'ar_only',
    resizable: 'false',
    title: opts.title.slice(0, 80),
  });
  return (
    `intent://arvr.google.com/scene-viewer/1.2?${params.toString()}` +
    `#Intent;scheme=https;` +
    `action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(fallback)};end;`
  );
}
