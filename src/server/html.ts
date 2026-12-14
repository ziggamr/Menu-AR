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
  --bg:#f5f4ef;
  --card:#ffffff;
  --subtle:#eceae3;
  --ink:#1a191e;
  --muted:#605e68;
  --line:#dedcd3;
  --line-strong:#c4c1b6;
  --accent:#1a191e;
  --accent-bright:#f5f4ef;
  --accent-ink:#f5f4ef;
  --dark:#141318;
  --dark-elev:#1e1d25;
  --dark-line:#32303d;
  --warn:#7a271a;
  --warn-bg:#fdede9;
  --focus:#1a191e;
}
html{background:var(--bg);color:var(--ink);font:16px/1.45 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink)}
a{color:var(--ink)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.skip{position:absolute;left:-9999px;top:0;background:var(--ink);color:var(--bg);padding:.75rem 1rem;z-index:200;font-weight:700}
.skip:focus{left:.5rem;top:.5rem;border-radius:.5rem}

/* HEXACORE.STUDIO Architectural Alabaster Header */
.hdr{background:var(--bg);color:var(--ink);padding:14px 16px;border-bottom:1px solid var(--line);position:relative;z-index:30}
.hdr-in{max-width:780px;margin:0 auto;display:flex;justify-content:space-between;align-items:center;gap:.75rem;flex-wrap:wrap}
.brand-lockup{display:inline-flex;align-items:center;gap:11px;text-decoration:none;color:var(--ink)}
.brand-mark{width:34px;height:39px;object-fit:contain;display:block;flex-shrink:0}
.brand-text-col{display:flex;flex-direction:column;gap:3px}
.brand-wordmark{height:16px;width:auto;object-fit:contain;display:block}
.brand{margin:0;font-weight:850;letter-spacing:.6px;font-size:18px;line-height:1.1;color:var(--ink)}
.tag{font-size:10px;color:var(--muted);letter-spacing:2px;text-transform:uppercase;font-weight:700}
.badges{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
.pill{display:inline-flex;align-items:center;gap:.38rem;border:1px solid var(--line-strong);color:var(--ink);background:#fff;border-radius:999px;padding:5px 11px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.6px}
.pill-dot{width:6px;height:6px;border-radius:50%;background:var(--ink);display:inline-block}
.pill-dark{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.pill-off{background:var(--warn-bg);color:var(--warn);border-color:#e6b3aa}

/* Main Container & Architectural Studio Hero */
main{max-width:780px;margin:0 auto;padding:18px 16px 48px}
.welcome{position:relative;margin:2px 0 16px;padding:20px 18px;border-radius:18px;background-color:#fff;background-image:radial-gradient(#dcdad0 1px,transparent 1px);background-size:18px 18px;border:1px solid var(--line);overflow:hidden}
.welcome-inner{position:relative;z-index:1;max-width:540px}
.welcome-wm{position:absolute;right:16px;top:50%;transform:translateY(-50%);width:84px;height:96px;object-fit:contain;opacity:.07;pointer-events:none}
.eyebrow{display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-size:10.5px;font-weight:800;letter-spacing:2px;text-transform:uppercase;background:var(--bg);border:1px solid var(--line);padding:4px 9px;border-radius:6px}
.welcome h1{font-size:26px;line-height:1.14;margin:10px 0 6px;letter-spacing:-.025em;color:var(--ink);font-weight:850}
.welcome p{color:var(--muted);margin:0;font-size:13.5px;line-height:1.48}

/* Search Input */
.search-wrap{position:relative;margin:12px 0}
.search-icon{position:absolute;left:15px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none;font-size:15px}
.search-input{width:100%;min-height:46px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:11px 15px 11px 40px;color:var(--ink);font:inherit;font-size:14px;transition:border-color .15s ease}
.search-input:focus{border-color:var(--ink);outline:none}
.search-input::placeholder{color:var(--muted)}

/* Category Filter Pills (zero GPU blur) */
.catnav{position:sticky;top:0;z-index:20;background:var(--bg);padding:8px 0 12px}
.catnav ul{margin:0;padding:0;list-style:none;display:flex;gap:8px;overflow-x:auto}
.catnav a{display:inline-flex;align-items:center;min-height:40px;border:1px solid var(--line);border-radius:10px;background:#fff;padding:7px 14px;white-space:nowrap;font-size:12.5px;font-weight:750;letter-spacing:.2px;color:var(--muted);text-decoration:none;transition:background .15s,color .15s,border-color .15s}
.catnav a[aria-current="true"],.catnav a:hover{background:var(--ink);color:var(--bg);border-color:var(--ink)}

/* Card-Based List Layout (Precision Studio Cards) */
.list-head{display:flex;align-items:baseline;justify-content:space-between;margin:6px 2px 10px}
.list-head h2{font-size:16px;margin:0;letter-spacing:.04em;text-transform:uppercase;font-weight:850;color:var(--ink)}
.sec-count{font-size:12px;color:var(--muted);font-weight:650;letter-spacing:.3px}
.card-list{display:flex;flex-direction:column;gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:0 2px 10px rgba(26,25,30,.035);transition:border-color .15s,box-shadow .15s}
.card:hover{border-color:var(--line-strong);box-shadow:0 6px 20px rgba(26,25,30,.065)}
.card[data-soldout="true"]{background:#f1f0eb}
.card[data-soldout="true"] .media img{filter:grayscale(.45)}
.card-link{text-decoration:none;color:inherit;display:flex;flex-direction:row;align-items:stretch;gap:14px;padding:12px;min-height:132px;-webkit-tap-highlight-color:transparent}
.card-link:active{background:#f9f8f5}
.media{width:116px;min-width:116px;height:116px;align-self:center;border-radius:12px;position:relative;overflow:hidden;background:var(--subtle);border:1px solid var(--line);flex-shrink:0}
.media img{width:100%;height:100%;object-fit:cover;display:block}
.sold-float{position:absolute;left:6px;top:6px;background:var(--warn-bg);color:var(--warn);border:1px solid #e6b3aa;font-size:10px;font-weight:800;padding:2px 6px;border-radius:6px;text-transform:uppercase}
.body{display:flex;flex-direction:column;justify-content:space-between;flex:1;min-width:0;padding:2px 2px 2px 0}
.card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.cat-tag{font-size:10px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:var(--muted);display:block;margin-bottom:3px}
.d-title{margin:0;font-weight:850;font-size:16.5px;line-height:1.22;color:var(--ink);letter-spacing:-.01em}
.price{font-weight:850;font-size:15px;white-space:nowrap;color:var(--ink)}
.desc{font-size:12.5px;color:var(--muted);line-height:1.42;margin:5px 0 9px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
.dim-tag{font-size:11px;font-weight:700;padding:5px 9px;border-radius:8px;background:var(--subtle);color:var(--ink);white-space:nowrap;letter-spacing:.1px}
.view-pill{display:inline-flex;align-items:center;justify-content:center;border-radius:9px;background:var(--ink);color:var(--bg);padding:8px 12px;font-size:11px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;white-space:nowrap}

/* Studio Note & Branded Footer */
.note{margin:22px 0 8px;background:var(--subtle);border:1px solid var(--line);border-radius:14px;padding:13px 16px;font-size:12.5px;color:var(--ink);line-height:1.5}
.ftr{max-width:780px;margin:0 auto;padding:18px 16px 34px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem}
.ftr-brand{display:inline-flex;align-items:center;gap:9px;color:var(--ink);font-weight:750;letter-spacing:.5px}
.ftr-brand img{width:20px;height:23px;object-fit:contain}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;min-height:48px;min-width:48px;padding:.75rem 1.2rem;border-radius:12px;font:800 13px/1.2 inherit;letter-spacing:.4px;text-transform:uppercase;cursor:pointer;border:1px solid transparent;text-decoration:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:transform .08s,opacity .15s}
.btn:active{transform:scale(.99)}
.btn-pri{background:var(--ink);color:var(--bg)}
.btn-pri[disabled]{opacity:.5;cursor:not-allowed}
.btn-sec{background:var(--dark-elev);color:#f5f4ef;border-color:var(--dark-line)}

/* Direct Full-Screen 3D Spatial Stage Overlay (Obsidian Studio Mode) */
.sheet-backdrop{position:fixed;inset:0;background:var(--dark);z-index:60;display:flex;flex-direction:column;color:#f5f4ef;overflow-y:auto}
.sheet-backdrop .btn-pri{background:#f5f4ef;color:#141318;border-color:#f5f4ef}
.sheet-backdrop .btn-pri:hover{background:#ffffff}
.sheet{width:100%;max-width:740px;margin:0 auto;min-height:100%;display:flex;flex-direction:column;padding:14px 16px 24px}
.sheet-top{display:flex;justify-content:space-between;align-items:center;gap:.75rem;padding-bottom:10px}
.modal-brand{display:inline-flex;align-items:center;gap:9px}
.modal-brand img{width:24px;height:27px;object-fit:contain}
.modal-kicker{font-size:11.5px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;color:#d6d4df}
.close-circle{border:1px solid var(--dark-line);background:var(--dark-elev);color:#f5f4ef;border-radius:50%;width:44px;height:44px;font-size:22px;line-height:1;cursor:pointer;display:inline-grid;place-items:center;touch-action:manipulation}
.viewer-body{flex:1;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px}
.stage{width:100%;height:min(54vh,460px);background:radial-gradient(circle at 50% 44%,#2c2b36 0%,#141318 74%);border-radius:18px;overflow:hidden;position:relative;border:1px solid var(--dark-line)}
.stage model-viewer,.stage img{width:100%;height:100%;display:block;object-fit:contain;--poster-color:transparent}
.prog{width:100%;height:3px;background:#262530;border-radius:99px;overflow:hidden;margin:2px 0}
.prog>div{height:100%;background:#f5f4ef;width:0%;transition:width .15s linear}
.sheet-dish-title{margin:6px 0 2px;font-size:21px;font-weight:850;color:#f5f4ef;letter-spacing:-.01em}
.dim{display:inline-block;font-size:11.5px;font-weight:700;padding:4px 11px;border-radius:999px;background:var(--dark-elev);color:#e7e6ee;border:1px solid var(--dark-line);letter-spacing:.2px}
.sheet-desc-txt{max-width:460px;margin:2px auto;color:#b8b6c4;font-size:13px;line-height:1.45}
.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:.6rem;width:100%;max-width:460px;margin:6px 0 2px}
.actions .btn{flex:1 1 12.5rem}
.banner{width:100%;max-width:460px;padding:.65rem .85rem;border-radius:12px;background:var(--dark-elev);border:1px solid var(--dark-line);color:#f0eff5;font-size:.85rem;margin:.25rem 0;text-align:left}
.banner-warn{background:#351919;border-color:#9e4a43;color:#ffe6e3}
.dims-tbl{width:100%;max-width:460px;border-collapse:collapse;margin:.4rem 0 0;font-size:.82rem;color:#dfdee7}
.dims-tbl th,.dims-tbl td{text-align:left;padding:.38rem .5rem;border-bottom:1px solid #282732}
.dims-tbl th{color:#9f9dad;font-weight:600}
#deeplink-dish .dims-tbl{color:var(--ink)}
#deeplink-dish .dims-tbl th,#deeplink-dish .dims-tbl td{border-bottom-color:var(--line);color:var(--ink)}
.modal-hint{font-size:11.5px;color:#9f9dad;margin:2px 0 0}

/* Pre-permission modal card */
.perm-card{margin:auto;max-width:430px;background:var(--dark-elev);border:1px solid var(--dark-line);border-radius:18px;padding:22px;color:#f5f4ef}

/* WebXR Camera DOM-Overlay HUD */
.ar-hud{position:fixed;inset:0;z-index:100;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:env(safe-area-inset-top,14px) 14px env(safe-area-inset-bottom,22px);user-select:none;-webkit-user-select:none}
.ar-hud-bar{display:flex;justify-content:space-between;align-items:center;gap:.5rem;pointer-events:auto}
.ar-chip{background:rgba(20,19,24,.92);color:#f5f4ef;border:1px solid rgba(245,244,239,.2);padding:.45rem .85rem;border-radius:999px;font-size:.82rem;font-weight:700}
.ar-coach{align-self:center;max-width:24rem;background:rgba(20,19,24,.92);color:#f5f4ef;padding:.8rem 1.05rem;border-radius:14px;text-align:center;font-size:.9rem;pointer-events:auto}
.ar-ctrl{display:flex;justify-content:center;gap:.7rem;flex-wrap:wrap;pointer-events:auto;padding:6px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

@media(min-width:600px){
  .media{width:136px;min-width:136px;height:136px}
  .card-link{padding:14px;gap:18px}
  .d-title{font-size:18px}
  .welcome{padding:26px 24px}
  .welcome h1{font-size:32px}
  .welcome-wm{width:116px;height:132px;right:24px;opacity:.085}
  .brand-wordmark{height:19px}
  .brand-mark{width:38px;height:43px}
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
