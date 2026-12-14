/**
 * Server-rendered HTML templates:
 * - Scan -> Card-based vertical list menu -> 1-click direct full-screen 3D food model view (+ Table AR).
 * - Zero `backdrop-filter: blur` for 60/120Hz mobile scroll performance.
 * - Zero checkout / zero cart / zero order UI; WCAG 2.2 AA contrast compliant.
 */
import { dimensionLabel, formatCm, formatPrice } from '../shared/format.js';
import type { PublicDish, PublicMenu } from '../shared/schema.js';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForHtml(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export const CRITICAL_CSS = `
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
:root{
  --bg:#f7f4ee;
  --card:#ffffff;
  --ink:#211d18;
  --muted:#564f47;
  --line:#e5ddd1;
  --accent:#b34713;
  --accent-bright:#e77b43;
  --accent-ink:#ffffff;
  --dark:#17130f;
  --warn:#73290b;
  --warn-bg:#fdeee7;
  --focus:#e77b43;
}
html{background:var(--bg);color:var(--ink);font:16px/1.45 Inter,system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink)}
a{color:var(--accent)}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.skip{position:absolute;left:-9999px;top:0;background:var(--dark);color:#fff;padding:.75rem 1rem;z-index:200;font-weight:700}
.skip:focus{left:.5rem;top:.5rem;border-radius:.5rem}

/* Dark Espresso Header */
.hdr{background:var(--dark);color:#fff;padding:18px 16px}
.hdr-in{max-width:760px;margin:0 auto;display:flex;justify-content:space-between;align-items:center;gap:.75rem;flex-wrap:wrap}
.brand-wrap{display:flex;flex-direction:column}
.brand{margin:0;font-weight:850;letter-spacing:.4px;font-size:21px;line-height:1.15;color:#fff}
.brand-dot{color:var(--accent-bright)}
.tag{font-size:11px;color:#d6c9ba;letter-spacing:1.8px;text-transform:uppercase;margin-top:4px}
.badges{display:flex;flex-wrap:wrap;gap:.45rem;align-items:center}
.pill{display:inline-flex;align-items:center;gap:.35rem;border:1px solid #6b5e52;color:#f3eae0;background:#241e18;border-radius:20px;padding:6px 11px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.4px}
.pill-off{background:#4a2012;color:#ffd9c9;border-color:#b85b37}

/* Main Container & Hero */
main{max-width:760px;margin:0 auto;padding:16px 16px 44px}
.welcome{padding:10px 2px 10px}
.eyebrow{color:var(--accent);font-size:11px;font-weight:800;letter-spacing:1.7px;text-transform:uppercase}
.welcome h1{font-size:28px;line-height:1.12;margin:6px 0;letter-spacing:-.02em}
.welcome p{color:var(--muted);margin:0;font-size:14px}

/* Search Input */
.search-wrap{position:relative;margin:12px 0 12px}
.search-icon{position:absolute;left:15px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none;font-size:15px}
.search-input{width:100%;min-height:48px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:11px 15px 11px 38px;color:var(--ink);font:inherit;font-size:14px}
.search-input::placeholder{color:var(--muted)}

/* Category Filter Pills (no GPU-heavy backdrop-filter blur) */
.catnav{position:sticky;top:0;z-index:20;background:var(--bg);padding:6px 0 12px}
.catnav ul{margin:0;padding:0;list-style:none;display:flex;gap:8px;overflow-x:auto}
.catnav a{display:inline-flex;align-items:center;min-height:42px;border:1px solid var(--line);border-radius:22px;background:#fff;padding:8px 15px;white-space:nowrap;font-size:13px;font-weight:700;color:#4f4942;text-decoration:none}
.catnav a[aria-current="true"],.catnav a:hover{background:var(--ink);color:#fff;border-color:var(--ink)}

/* Card-Based List Layout (1 horizontal card per row -> 1 tap direct to 3D model) */
.list-head{display:flex;align-items:baseline;justify-content:space-between;margin:6px 2px 10px}
.list-head h2{font-size:18px;margin:0;letter-spacing:-.01em}
.sec-count{font-size:12px;color:var(--muted);font-weight:600}
.card-list{display:flex;flex-direction:column;gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;overflow:hidden;box-shadow:0 2px 10px rgba(33,29,24,.04)}
.card[data-soldout="true"]{background:#f4efe7}
.card[data-soldout="true"] .media img{filter:grayscale(.3)}
.card-link{text-decoration:none;color:inherit;display:flex;flex-direction:row;align-items:stretch;gap:14px;padding:11px;min-height:132px;-webkit-tap-highlight-color:transparent}
.card-link:active{background:#faf6ef}
.media{width:116px;min-width:116px;height:116px;align-self:center;border-radius:14px;position:relative;overflow:hidden;background:#efe5d6;flex-shrink:0}
.media img{width:100%;height:100%;object-fit:cover;display:block}
.sold-float{position:absolute;left:6px;top:6px;background:var(--warn-bg);color:var(--warn);border:1px solid #efb9a1;font-size:10px;font-weight:800;padding:2px 6px;border-radius:6px;text-transform:uppercase}
.body{display:flex;flex-direction:column;justify-content:space-between;flex:1;min-width:0;padding:2px 2px 2px 0}
.card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.cat-tag{font-size:10.5px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:var(--accent);display:block;margin-bottom:2px}
.d-title{margin:0;font-weight:800;font-size:16.5px;line-height:1.22}
.price{font-weight:850;font-size:15px;white-space:nowrap;color:var(--ink)}
.desc{font-size:12.5px;color:var(--muted);line-height:1.38;margin:4px 0 8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
.dim-tag{font-size:11px;font-weight:700;padding:4px 8px;border-radius:8px;background:#f2ebe0;color:var(--ink);white-space:nowrap}
.view-pill{display:inline-flex;align-items:center;justify-content:center;border-radius:10px;background:var(--ink);color:#fff;padding:8px 12px;font-size:11.5px;font-weight:800;letter-spacing:.3px;white-space:nowrap}

/* How-it-works Note & Footer */
.note{margin:20px 0 8px;background:#efe7da;border:1px solid var(--line);border-radius:14px;padding:12px 15px;font-size:12.5px;color:#4f463c;line-height:1.5}
.ftr{max-width:760px;margin:0 auto;padding:14px 16px 28px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:.5rem}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;min-height:48px;min-width:48px;padding:.75rem 1.2rem;border-radius:13px;font:800 13.5px/1.2 inherit;cursor:pointer;border:1px solid transparent;text-decoration:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.btn-pri{background:var(--accent);color:var(--accent-ink)}
.btn-pri:hover{background:#9a3c0f}
.btn-pri[disabled]{opacity:.55;cursor:not-allowed}
.btn-sec{background:#29231d;color:#fff;border-color:#6e6257}

/* Direct Full-Screen 3D Model View Overlay (1-Click from Menu Card) */
.sheet-backdrop{position:fixed;inset:0;background:#120f0c;z-index:60;display:flex;flex-direction:column;color:#fff;overflow-y:auto}
.sheet{width:100%;max-width:720px;margin:0 auto;min-height:100%;display:flex;flex-direction:column;padding:14px 16px 24px}
.sheet-top{display:flex;justify-content:space-between;align-items:center;gap:.75rem;padding-bottom:8px}
.modal-kicker{font-size:12.5px;font-weight:850;letter-spacing:1.2px;text-transform:uppercase;color:#eadfd3}
.close-circle{border:1px solid #71665c;background:#29231d;color:#fff;border-radius:50%;width:48px;height:48px;font-size:22px;line-height:1;cursor:pointer;display:inline-grid;place-items:center;touch-action:manipulation}
.viewer-body{flex:1;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px}
.stage{width:100%;height:min(56vh,470px);background:radial-gradient(ellipse,#4b3b2d,#17130f 72%);border-radius:20px;overflow:hidden;position:relative;border:1px solid #3c322a}
.stage model-viewer,.stage img{width:100%;height:100%;display:block;object-fit:contain;--poster-color:transparent}
.prog{width:100%;height:4px;background:#2e2721;border-radius:99px;overflow:hidden;margin:2px 0}
.prog>div{height:100%;background:var(--accent-bright);width:0%;transition:width .15s linear}
.sheet-dish-title{margin:6px 0 2px;font-size:21px;font-weight:850;color:#fff}
.dim{display:inline-block;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;background:#2a231d;color:#f3e8dc;border:1px solid #594d42}
.sheet-desc-txt{max-width:460px;margin:2px auto;color:#d6cbc0;font-size:13px;line-height:1.45}
.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:.6rem;width:100%;max-width:460px;margin:6px 0 2px}
.actions .btn{flex:1 1 12.5rem}
.banner{width:100%;max-width:460px;padding:.65rem .85rem;border-radius:12px;background:#26201a;border:1px solid #6f6255;color:#f5ece2;font-size:.85rem;margin:.25rem 0;text-align:left}
.banner-warn{background:#421d10;border-color:#c86a43;color:#ffe5d8}
.dims-tbl{width:100%;max-width:460px;border-collapse:collapse;margin:.4rem 0 0;font-size:.83rem;color:#e6dcd1}
.dims-tbl th,.dims-tbl td{text-align:left;padding:.35rem .5rem;border-bottom:1px solid #332b24}
.dims-tbl th{color:#bfb2a4;font-weight:600}
#deeplink-dish .dims-tbl{color:var(--ink)}
#deeplink-dish .dims-tbl th,#deeplink-dish .dims-tbl td{border-bottom-color:var(--line);color:var(--ink)}
.modal-hint{font-size:11.5px;color:#b8aba0;margin:2px 0 0}

/* Pre-permission modal card */
.perm-card{margin:auto;max-width:430px;background:#1e1914;border:1px solid #4d4238;border-radius:20px;padding:22px;color:#fff}

/* Tier A WebXR Camera DOM-Overlay HUD (data-ar-ui isolates touches from 3D scene) */
.ar-hud{position:fixed;inset:0;z-index:100;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:env(safe-area-inset-top,14px) 14px env(safe-area-inset-bottom,22px);user-select:none;-webkit-user-select:none}
.ar-hud-bar{display:flex;justify-content:space-between;align-items:center;gap:.5rem;pointer-events:auto}
.ar-chip{background:rgba(23,19,15,.9);color:#fff;border:1px solid rgba(255,255,255,.16);padding:.45rem .85rem;border-radius:999px;font-size:.85rem;font-weight:700}
.ar-coach{align-self:center;max-width:24rem;background:rgba(23,19,15,.9);color:#fff;padding:.8rem 1.05rem;border-radius:14px;text-align:center;font-size:.92rem;pointer-events:auto}
.ar-ctrl{display:flex;justify-content:center;gap:.7rem;flex-wrap:wrap;pointer-events:auto;padding:6px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

@media(min-width:600px){
  .media{width:136px;min-width:136px;height:136px}
  .card-link{padding:14px;gap:18px}
  .d-title{font-size:18px}
  .welcome h1{font-size:34px}
}
@media (prefers-reduced-motion:reduce){.prog>div{transition:none}}
`.trim();

function vesselKindHuman(kind: string): string {
  switch (kind) {
    case 'round_plate': return 'Round plate';
    case 'rect_board': return 'Serving platter';
    case 'bowl': return 'Bowl';
    case 'glass': return 'Glass';
    default: return 'Vessel';
  }
}

export function renderDimensionsTable(d: PublicDish): string {
  const isBoard = d.dims.vesselKind === 'rect_board';
  return `<table class="dims-tbl" aria-label="Measured physical dimensions">
    <tbody>
      <tr><th scope="row">${isBoard ? 'Platter length' : 'Dish diameter'}</th><td>${escapeHtml(formatCm(d.dims.footprintMm))} (${d.dims.footprintMm} mm)</td></tr>
      <tr><th scope="row">Base / rim height</th><td>${escapeHtml(formatCm(d.dims.vesselHeightMm))} (${d.dims.vesselHeightMm} mm)</td></tr>
      <tr><th scope="row">Total plated height</th><td>${escapeHtml(formatCm(d.dims.overallHeightMm))} (${d.dims.overallHeightMm} mm)</td></tr>
      <tr><th scope="row">Serving style</th><td>${escapeHtml(vesselKindHuman(d.dims.vesselKind))}</td></tr>
    </tbody>
  </table>`;
}

export function renderMenuHtml(opts: {
  menu: PublicMenu;
  tableLabel?: string;
  initialDishSlug?: string;
  entryJsPath: string | null;
}): string {
  const { menu, tableLabel, initialDishSlug, entryJsPath } = opts;
  const { restaurant, categories, dishes } = menu;
  const initialDish = initialDishSlug ? dishes.find((d) => d.slug === initialDishSlug) ?? null : null;
  const catNameBySlug = new Map(categories.map((c) => [c.slug, c.name]));

  const catLinks = [
    `<li><a href="#menu-list" data-filter-cat="all" aria-current="true">All (${dishes.length})</a></li>`,
    ...categories.map(
      (c) => `<li><a href="#menu-list" data-filter-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</a></li>`,
    ),
  ].join('');

  // Unified Card-Based List Layout: every dish is a horizontal row card -> 1 click opens direct 3D food model
  const cards = dishes
    .map((d) => {
      const price = formatPrice(d.priceMinor, restaurant.currency, restaurant.locale);
      const dim = dimensionLabel(d.dims);
      const catLabel = catNameBySlug.get(d.category) ?? d.category;
      const href = `/m/${encodeURIComponent(restaurant.slug)}/${encodeURIComponent(d.slug)}`;
      const img = d.media
        ? `<img src="${escapeHtml(d.media.thumb)}" alt="${escapeHtml(d.name)} (${escapeHtml(dim)})" width="480" height="360" loading="lazy" decoding="async">`
        : '';
      return `<article class="card" data-dish="${escapeHtml(d.slug)}" data-cat="${escapeHtml(d.category)}" data-name="${escapeHtml(d.name.toLowerCase())}" data-desc="${escapeHtml(d.description.toLowerCase())}" data-soldout="${d.available ? 'false' : 'true'}">
        <a class="card-link" href="${escapeHtml(href)}" data-open-dish="${escapeHtml(d.slug)}">
          <div class="media">
            ${img}
            ${d.available ? '' : '<span class="sold-float" data-sold-badge>Sold out</span>'}
          </div>
          <div class="body">
            <div>
              <div class="card-top">
                <div>
                  <span class="cat-tag">${escapeHtml(catLabel)}</span>
                  <h3 class="d-title">${escapeHtml(d.name)}</h3>
                </div>
                <span class="price">${escapeHtml(price)}</span>
              </div>
              <p class="desc">${escapeHtml(d.description)}</p>
            </div>
            <div class="meta">
              <span class="dim-tag" title="Verified 1:1 physical dimensions">${escapeHtml(dim)}</span>
              ${d.model ? '<span class="view-pill" data-ar-hint>VIEW 3D ↗</span>' : ''}
            </div>
          </div>
        </a>
      </article>`;
    })
    .join('');

  const deepLinkBlock = initialDish
    ? `<section class="card" style="margin-bottom:1.25rem;padding:1rem" aria-label="Selected dish details" id="deeplink-dish">
        <div class="list-head" style="margin-top:0">
          <h2 style="margin:0;font-size:1.25rem">${escapeHtml(initialDish.name)}</h2>
          <span class="price">${escapeHtml(formatPrice(initialDish.priceMinor, restaurant.currency, restaurant.locale))}</span>
        </div>
        <p class="desc" style="margin:.4rem 0;-webkit-line-clamp:unset">${escapeHtml(initialDish.description)}</p>
        ${initialDish.media ? `<div class="stage" style="max-width:34rem;height:auto;aspect-ratio:4/3"><img src="${escapeHtml(initialDish.media.topDown)}" alt="Top-down true-scale reference view of ${escapeHtml(initialDish.name)} beside a standard 85.6 by 54 mm bank card and centimetre ruler" width="640" height="480"></div>` : ''}
        ${renderDimensionsTable(initialDish)}
        <p style="margin:.6rem 0 0"><a href="/m/${encodeURIComponent(restaurant.slug)}">← Back to full menu</a></p>
      </section>`
    : '';

  const bootPayload = {
    menu,
    tableLabel: tableLabel ?? null,
    initialDishSlug: initialDish?.slug ?? null,
  };

  return `<!doctype html>
<html lang="${escapeHtml(restaurant.locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#17130f">
  <title>${escapeHtml(initialDish ? `${initialDish.name} — ${restaurant.name}` : `${restaurant.name} — 3D & AR Menu`)}</title>
  <meta name="description" content="Tap any dish on ${escapeHtml(restaurant.name)} to inspect it directly in interactive 3D and place it on your table in true-to-scale AR.">
  <link rel="manifest" href="/manifest.webmanifest">
  <style>${CRITICAL_CSS}</style>
</head>
<body>
  <a class="skip" href="#menu-main">Skip to dishes</a>
  <header class="hdr">
    <div class="hdr-in">
      <div class="brand-wrap">
        <div class="brand">${escapeHtml(restaurant.name)}<span class="brand-dot">.</span></div>
        <div class="tag">A taste before you order</div>
      </div>
      <div class="badges">
        ${tableLabel ? `<span class="pill" data-table-badge>${escapeHtml(tableLabel)}</span>` : ''}
        <span class="pill" id="net-status" hidden></span>
        <span class="pill" id="ar-tier-pill">3D &amp; AR Ready</span>
      </div>
    </div>
  </header>

  <main id="menu-main">
    <section class="welcome">
      <div class="eyebrow">Welcome to ${escapeHtml(restaurant.name)}</div>
      <h1>What are you craving?</h1>
      <p>Tap any item below to open its interactive 3D model immediately, then place it on your table in AR.</p>
    </section>

    <div class="search-wrap">
      <span class="search-icon" aria-hidden="true">⌕</span>
      <input type="search" id="dish-search" class="search-input" placeholder="Search dishes, ingredients..." aria-label="Search dishes">
    </div>

    <nav class="catnav" aria-label="Menu categories"><ul>${catLinks}</ul></nav>

    ${deepLinkBlock}

    <section id="menu-list" aria-labelledby="menu-list-heading">
      <div class="list-head">
        <h2 id="menu-list-heading">Menu Items</h2>
        <span class="sec-count" id="list-count">${dishes.length} ${dishes.length === 1 ? 'item' : 'items'}</span>
      </div>
      <div class="card-list">${cards}</div>
    </section>

    <p id="no-search-results" class="note" hidden>No dishes matched your search. Try clearing the search box.</p>

    <div class="note">
      <b>How it works:</b> Scan QR → tap any dish card once to open its <b>3D model</b> → drag to rotate in 360° or tap <b>View in AR</b> to lock it onto your table.
    </div>
  </main>

  <footer class="ftr">
    <span>1:1 verified physical dish dimensions · 3D &amp; AR Menu</span>
    <span id="privacy-note">Camera video never leaves your device; nothing is recorded or uploaded.</span>
  </footer>

  <!-- Direct 1-Click Full-Screen 3D Model View Overlay -->
  <div class="sheet-backdrop" id="dish-sheet-backdrop" hidden>
    <div class="sheet" id="dish-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
      <div class="sheet-top">
        <b class="modal-kicker">3D FOOD VIEW</b>
        <button type="button" class="close-circle" id="sheet-close" aria-label="Back to menu">×</button>
      </div>
      <div class="viewer-body">
        <div id="sheet-banner"></div>
        <div class="stage" id="sheet-stage"></div>
        <div class="prog" id="sheet-prog" hidden><div id="sheet-prog-bar"></div></div>
        <h2 class="sheet-dish-title" id="sheet-title"></h2>
        <span id="sheet-dims" class="dim"></span>
        <div class="actions" id="sheet-actions"></div>
        <p class="sheet-desc-txt" id="sheet-desc"></p>
        <p class="modal-hint">Drag with 1 finger to rotate 360° · Pinch to zoom · AR scale locked 1:1</p>
        <div id="sheet-dims-table"></div>
      </div>
    </div>
  </div>

  <!-- One-time pre-permission gate (Tier A only) -->
  <div class="sheet-backdrop" id="perm-backdrop" hidden>
    <div class="perm-card" id="perm-dialog" role="dialog" aria-modal="true" aria-labelledby="perm-title" tabindex="-1">
      <h2 id="perm-title" style="margin:0 0 .5rem;font-size:1.2rem">Place this dish on your table</h2>
      <p style="margin:0 0 1rem;color:#d6cbc0;font-size:.92rem;line-height:1.5">To show this dish at true 1:1 size on your table, your browser will ask to use the camera. Video stays on your phone — nothing is recorded or uploaded.</p>
      <div class="actions" style="margin:0">
        <button type="button" class="btn btn-pri" id="perm-continue">OPEN AR CAMERA ↗</button>
        <button type="button" class="btn btn-sec" id="perm-3d">Stay in 3D view</button>
      </div>
    </div>
  </div>

  <!-- Tier A WebXR DOM-Overlay HUD (data-ar-ui prevents button taps from moving the 3D dish) -->
  <div class="ar-hud" id="ar-hud" hidden>
    <div class="ar-hud-bar" data-ar-ui="1">
      <span class="ar-chip" id="ar-state-chip">Scanning</span>
      <span class="ar-chip" id="ar-dim-chip"></span>
      <button type="button" class="btn btn-sec" id="ar-exit" data-ar-ui="1" aria-label="Exit Augmented Reality">Exit</button>
    </div>
    <div class="ar-coach" id="ar-coach" data-ar-ui="1">Point at your table and move your phone slowly side to side.</div>
    <div class="ar-ctrl" id="ar-ctrl" data-ar-ui="1">
      <button type="button" class="btn btn-pri" id="ar-place" data-ar-ui="1" hidden>Place here</button>
      <button type="button" class="btn btn-sec" id="ar-move" data-ar-ui="1" hidden>Move</button>
      <button type="button" class="btn btn-pri" id="ar-lock" data-ar-ui="1" hidden>Lock here</button>
      <button type="button" class="btn btn-sec" id="ar-replace" data-ar-ui="1" hidden>Reset</button>
      <button type="button" class="btn btn-sec" id="ar-to-3d" data-ar-ui="1" hidden>Back to 3D</button>
    </div>
    <div class="sr-only" aria-live="polite" id="ar-announcer"></div>
  </div>

  <script type="application/json" id="ar-menu-boot">${safeJsonForHtml(bootPayload)}</script>
  ${entryJsPath ? `<script type="module" src="${escapeHtml(entryJsPath)}"></script>` : ''}
</body>
</html>`;
}

export function renderNotFoundHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Code Not Recognised</title>
  <style>${CRITICAL_CSS}</style>
</head>
<body>
  <header class="hdr"><div class="hdr-in"><div class="brand">Your Brand Name<span class="brand-dot">.</span></div></div></header>
  <main style="max-width:34rem;padding:2.5rem 1.25rem">
    <h1 style="font-size:1.45rem">This code isn&#39;t recognised</h1>
    <p style="color:var(--muted)">Please check the printed web address beneath your table&#39;s QR code or ask a member of staff for assistance.</p>
    <p style="margin-top:1.25rem"><a class="btn btn-pri" href="/m/demo-bistro">Open 3D &amp; AR Menu</a></p>
  </main>
</body>
</html>`;
}

export function renderOfflineHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Offline — 3D &amp; AR Menu</title>
  <style>${CRITICAL_CSS}</style>
</head>
<body>
  <header class="hdr"><div class="hdr-in"><div class="brand">Your Brand Name<span class="brand-dot">.</span></div></div></header>
  <main style="max-width:34rem;padding:2.5rem 1.25rem">
    <h1 style="font-size:1.45rem">You&#39;re currently offline</h1>
    <p style="color:var(--muted)">Reconnect to restaurant Wi-Fi or mobile data to load 3D dishes and launch true-scale AR.</p>
  </main>
</body>
</html>`;
}
