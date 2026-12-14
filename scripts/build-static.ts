import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dimensionLabel, formatCm, formatPrice } from '../src/shared/format.js';
import {
  PublishedManifest,
  RestaurantSource,
  type PublicDish,
  type PublicMenu,
} from '../src/shared/schema.js';
import { CRITICAL_CSS } from '../src/server/html.js';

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

function toRel(p: string): string {
  return p.startsWith('/') ? `.${p}` : p;
}

const root = process.cwd();
const restaurantRaw = JSON.parse(
  readFileSync(path.join(root, 'data/restaurants/demo-bistro.json'), 'utf8'),
);
const manifestRaw = JSON.parse(
  readFileSync(path.join(root, 'data/published-manifest.json'), 'utf8'),
);
const viteManifest = JSON.parse(
  readFileSync(path.join(root, 'dist/public/.vite/manifest.json'), 'utf8'),
) as Record<string, { file: string }>;

const restaurant = RestaurantSource.parse(restaurantRaw);
const manifest = PublishedManifest.parse(manifestRaw);

const entry = viteManifest['src/client/main.ts'];
if (!entry?.file) {
  throw new Error('Could not find src/client/main.ts in dist/public/.vite/manifest.json');
}

const dishes: PublicDish[] = restaurant.dishes.map((d) => {
  const pub = manifest.dishes[d.slug];
  return {
    slug: d.slug,
    name: d.name,
    description: d.description,
    category: d.category,
    priceMinor: d.priceMinor,
    allergens: d.allergens,
    vegetarian: d.vegetarian,
    available: d.available,
    dims: {
      footprintMm: pub ? pub.measured.footprintMm : d.spec.vessel.maxFootprintMm,
      vesselHeightMm: pub ? pub.measured.vesselHeightMm : d.spec.vessel.heightMm,
      overallHeightMm: pub ? pub.measured.overallHeightMm : d.spec.overallHeightMm,
      vesselKind: d.spec.vessel.kind,
    },
    media: pub
      ? {
          poster: toRel(pub.poster.path),
          thumb: toRel(pub.thumb.path),
          topDown: toRel(pub.topDown.path),
        }
      : null,
    model: pub
      ? {
          glb: toRel(pub.glb.path),
          glbBytes: pub.glb.bytes,
          glbLite: toRel(pub.glbLite.path),
          glbLiteBytes: pub.glbLite.bytes,
          usdz: toRel(pub.usdz.path),
          usdzBytes: pub.usdz.bytes,
          usdzLite: toRel(pub.usdzLite.path),
          usdzLiteBytes: pub.usdzLite.bytes,
          compare: toRel(pub.compareGlb.path),
        }
      : null,
    scaleVerified: pub ? pub.scaleVerified : false,
  };
});

const menu: PublicMenu = {
  restaurant: {
    slug: restaurant.slug,
    name: restaurant.name,
    currency: restaurant.currency,
    locale: restaurant.locale,
  },
  categories: restaurant.categories,
  dishes,
  asOf: new Date().toISOString(),
};

const catMap = new Map(menu.categories.map((c) => [c.slug, c.name]));

const cardsHtml = menu.dishes
  .map((d) => {
    const price = formatPrice(d.priceMinor, menu.restaurant.currency, menu.restaurant.locale);
    const dims = dimensionLabel(d.dims);
    const catName = catMap.get(d.category) ?? d.category;
    const thumb = d.media?.thumb ?? '';
    return `<article class="card" data-dish="${escapeHtml(d.slug)}" data-cat="${escapeHtml(d.category)}" data-name="${escapeHtml(d.name.toLowerCase())}" data-desc="${escapeHtml(d.description.toLowerCase())}" data-soldout="${d.available ? 'false' : 'true'}">
  <a class="card-link" href="#${escapeHtml(d.slug)}" data-open-dish="${escapeHtml(d.slug)}">
    <div class="media">
      ${thumb ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(d.name)}" loading="lazy" width="116" height="116">` : ''}
      ${!d.available ? '<span class="sold-float" data-sold-badge>Sold out</span>' : ''}
    </div>
    <div class="body">
      <div class="card-top">
        <div>
          <span class="cat-tag">${escapeHtml(catName)}</span>
          <h3 class="d-title">${escapeHtml(d.name)}</h3>
        </div>
        <span class="price">${escapeHtml(price)}</span>
      </div>
      <p class="desc">${escapeHtml(d.description)}</p>
      <div class="meta">
        <span class="dim-tag">${escapeHtml(dims)} · ${escapeHtml(formatCm(d.dims.overallHeightMm))}</span>
        <span class="view-pill">3D · AR ↗</span>
      </div>
    </div>
  </a>
</article>`;
  })
  .join('\n');

const catsHtml = [
  `<li><a href="#all" data-filter-cat="all" aria-current="true">All (${menu.dishes.length})</a></li>`,
  ...menu.categories.map((c) => {
    const count = menu.dishes.filter((d) => d.category === c.slug).length;
    return `<li><a href="#cat-${escapeHtml(c.slug)}" data-filter-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)} (${count})</a></li>`;
  }),
].join('\n');

const embeddedData = {
  menu,
  tableLabel: null,
  initialDishSlug: null,
  assetOrigin: '',
};

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#f5f4ef">
  <link rel="icon" type="image/png" href="./a/brand/favicon.png">
  <link rel="apple-touch-icon" href="./a/brand/favicon.png">
  <title>HEXACORE.STUDIO — Spatial 3D &amp; AR Menu</title>
  <style>${CRITICAL_CSS}
    *,*::before,*::after{box-sizing:border-box}
    html,body,main{max-width:100%;overflow-x:hidden}
    .hdr,.hdr-in{max-width:100%;overflow-x:hidden}
    article.card,article.card .card-link,article.card .body{min-width:0;max-width:100%;overflow:hidden}
    article.card .meta{display:flex;flex-wrap:nowrap;align-items:center;gap:6px;min-width:0}
    article.card .dim-tag{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    article.card .view-pill{flex-shrink:0;white-space:nowrap}
    .catnav ul{padding-right:16px}
    #dish-sheet{max-height:94vh;max-height:94dvh;display:flex;flex-direction:column;overflow:hidden;padding-bottom:env(safe-area-inset-bottom,12px)}
    #dish-sheet .viewer-body{flex:1 1 auto;overflow-y:auto;min-height:0}
    #dish-sheet .actions{flex-shrink:0;position:sticky;bottom:0;background:var(--dark,#141318);padding:10px 0 env(safe-area-inset-bottom,8px);z-index:5}
    #mindar-overlay[hidden]{display:none!important}
  </style>
</head>
<body>
  <a class="skip" href="#menu-list">Skip to menu</a>
  <header class="hdr">
    <div class="hdr-in">
      <a class="brand-lockup" href="#all" aria-label="HEXACORE.STUDIO Home">
        <img class="brand-mark" src="./a/brand/mark-dark.png" alt="HCS Hexagon Emblem" width="38" height="43">
        <div class="brand-text-col">
          <img class="brand-wordmark" src="./a/brand/wordmark-dark.png" alt="HEXACORE.STUDIO" width="184" height="19">
          <span class="tag">Spatial 3D &amp; AR Experience</span>
        </div>
      </a>
      <div class="badges" id="hdr-badges">
        <span class="pill">1:1 Scale</span>
        <span class="pill pill-dark" id="ar-tier-pill">Checking AR…</span>
        <span class="pill" id="net-status" hidden>Offline</span>
      </div>
    </div>
  </header>

  <main>
    <section class="welcome">
      <div class="welcome-inner">
        <span class="eyebrow">⬡ HEXACORE SPATIAL DINING</span>
        <h1>Inspect every dish in true-scale 3D &amp; AR</h1>
        <p>Tap any item below to open its interactive studio 3D scan or project it directly onto your table at verified 1:1 physical dimensions.</p>
      </div>
      <img class="welcome-wm" src="./a/brand/mark-dark.png" alt="" aria-hidden="true" width="116" height="132">
    </section>

    <div class="search-wrap">
      <svg class="search-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input class="search-input" id="dish-search" type="search" placeholder="Search dishes, ingredients..." aria-label="Search dishes">
    </div>

    <nav class="catnav" aria-label="Menu categories">
      <ul>${catsHtml}</ul>
    </nav>

    <div class="list-head">
      <h2 id="menu-list-heading">Collection</h2>
      <span class="sec-count" id="list-count">${menu.dishes.length} items</span>
    </div>

    <section class="card-list" id="menu-list">
      ${cardsHtml}
    </section>
    <p id="no-search-results" hidden style="text-align:center;color:var(--muted);padding:24px 0">No matching dishes found.</p>

    <aside class="note">
      <strong>⬡ Precision 1:1 Spatial Calibration:</strong> Every 3D asset by <strong>HEXACORE.STUDIO</strong> is metered in real-world units (1 unit = 1 m) against physical serving dimensions.
    </aside>
  </main>

  <footer class="ftr">
    <span class="ftr-brand">
      <img src="./a/brand/mark-dark.png" alt="" aria-hidden="true" width="20" height="23">
      <span>HEXACORE.STUDIO</span>
    </span>
    <span>WebGL &amp; WebAR Spatial Engine · On-device camera privacy</span>
  </footer>

  <div class="sheet-backdrop" id="dish-sheet-backdrop" hidden>
    <div class="sheet" id="dish-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
      <div class="sheet-top">
        <div class="modal-brand">
          <img src="./a/brand/mark-light.png" alt="" aria-hidden="true" width="24" height="27">
          <span class="modal-kicker">HEXACORE · 1:1 3D STAGE</span>
        </div>
        <button class="close-circle" id="sheet-close" type="button" aria-label="Close 3D view">×</button>
      </div>
      <div class="viewer-body">
        <div class="stage" id="sheet-stage"></div>
        <div class="prog" id="sheet-prog" hidden><div id="sheet-prog-bar"></div></div>
        <h2 class="sheet-dish-title" id="sheet-title"></h2>
        <span class="dim" id="sheet-dims"></span>
        <p class="sheet-desc-txt" id="sheet-desc"></p>
        <div class="banner" id="sheet-banner" hidden></div>
        <div class="actions" id="sheet-actions"></div>
        <table class="dims-tbl" id="sheet-dims-table"></table>
      </div>
    </div>
  </div>

  <div class="sheet-backdrop" id="perm-backdrop" hidden>
    <div class="sheet" id="perm-dialog" role="dialog" aria-modal="true" aria-labelledby="perm-title" tabindex="-1">
      <div class="sheet-top">
        <div class="modal-brand">
          <img src="./a/brand/mark-light.png" alt="" aria-hidden="true" width="24" height="27">
          <span class="modal-kicker">HEXACORE · CAMERA ACCESS</span>
        </div>
      </div>
      <div class="viewer-body">
        <h2 class="sheet-dish-title" id="perm-title">Place dish on your table</h2>
        <p class="sheet-desc-txt">Camera access is used locally to render this dish on your table at 1:1 physical scale. Video frames never leave your device.</p>
        <div class="actions">
          <button class="btn btn-pri" id="perm-continue" type="button">Continue to AR</button>
          <button class="btn btn-sec" id="perm-3d" type="button">Use 3D View instead</button>
        </div>
      </div>
    </div>
  </div>

  <div id="mindar-overlay" hidden style="position:fixed;inset:0;z-index:200;background:#141318;display:flex;flex-direction:column">
    <div id="mindar-container" style="position:relative;flex:1;overflow:hidden"></div>
    <div id="mindar-reticle" aria-hidden="true" style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:220px;height:220px;border:2px dashed rgba(245,244,239,.75);border-radius:18px;pointer-events:none;z-index:201"></div>
    <div style="position:fixed;top:max(14px,env(safe-area-inset-top));left:14px;right:14px;display:flex;justify-content:space-between;align-items:center;gap:8px;z-index:202;pointer-events:none">
      <div style="display:inline-flex;align-items:center;gap:8px;background:rgba(20,19,24,.92);color:#f5f4ef;border:1px solid rgba(245,244,239,.18);padding:7px 13px;border-radius:999px;font-size:.8rem;font-weight:650">
        <img src="./a/brand/mark-light.png" alt="" aria-hidden="true" width="16" height="18" style="object-fit:contain">
        <span id="mindar-status">Point camera at table</span>
      </div>
      <button id="mindar-close" type="button" style="pointer-events:auto;background:rgba(20,19,24,.94);color:#f5f4ef;border:1px solid rgba(245,244,239,.28);padding:8px 15px;border-radius:999px;font-weight:750;font-size:.8rem;letter-spacing:.3px;cursor:pointer">Close AR</button>
    </div>
    <div style="position:fixed;bottom:max(20px,env(safe-area-inset-bottom));left:0;right:0;display:flex;justify-content:center;gap:10px;z-index:202;pointer-events:none">
      <button id="mindar-lock-btn" type="button" hidden style="pointer-events:auto;background:#f5f4ef;color:#141318;border:1px solid #f5f4ef;padding:11px 20px;border-radius:999px;font-weight:800;font-size:.82rem;letter-spacing:.4px;text-transform:uppercase;cursor:pointer">Lock on Table</button>
      <button id="mindar-free-cam" type="button" style="pointer-events:auto;background:rgba(20,19,24,.92);color:#f5f4ef;border:1px solid rgba(245,244,239,.28);padding:11px 18px;border-radius:999px;font-weight:750;font-size:.82rem;cursor:pointer">Free Camera</button>
    </div>
  </div>

  <div id="ar-hud" hidden>
    <div id="ar-announcer" aria-live="polite" style="position:absolute;left:-9999px"></div>
    <div class="ar-top">
      <span id="ar-state-chip">Point at table</span>
      <span id="ar-dim-chip"></span>
      <button id="ar-exit" type="button">Exit AR</button>
    </div>
    <div id="ar-coach">Move your phone slowly over a flat surface</div>
    <div class="ar-bottom">
      <button id="ar-place" type="button">Place</button>
      <button id="ar-move" type="button" hidden>Move</button>
      <button id="ar-lock" type="button" hidden>Lock</button>
      <button id="ar-replace" type="button" hidden>Reposition</button>
      <button id="ar-to-3d" type="button">3D View</button>
    </div>
  </div>

  <script id="ar-menu-boot" type="application/json">${safeJsonForHtml(embeddedData)}</script>
  <script type="module" src="./${escapeHtml(entry.file)}"></script>
</body>
</html>
`;

const outPath = path.join(root, 'dist/public/index.html');
writeFileSync(outPath, html, 'utf8');
console.log(`Generated static ${outPath}`);
