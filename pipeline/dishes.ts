/**
 * Parametric dish definitions. Each builder produces vessel + food parts in millimetres
 * whose bounding boxes equal the measured DishSpec values in data/restaurants/*.json.
 * `seg` = radial segments (multiple of 4): 64 for full detail, 24 for lite.
 */
import { MeshPart, lathe, box, domeProfile, ellipsoidProfile, torusProfile, srgb } from './geometry.js';

const C = {
  porcelain: srgb('#f4f1ea'), stoneware: srgb('#3c3f44'), oak: srgb('#b07a45'), glass: srgb('#dfe9ef'),
  dough: srgb('#e8c48a'), crust: srgb('#c98a43'), sauce: srgb('#b8321f'), mozz: srgb('#fbf6e6'), basil: srgb('#2f7a2c'),
  romaine: srgb('#7cb342'), crouton: srgb('#d9a54e'), parmesan: srgb('#f3e3a8'),
  bun: srgb('#c7843c'), patty: srgb('#5a3420'), cheddar: srgb('#f2a413'), lettuce: srgb('#8bc34a'), tomato: srgb('#d84332'), ketchup: srgb('#a3160e'),
  cake: srgb('#3b2016'), icecream: srgb('#f7efd8'), coulis: srgb('#8e1b2e'),
  broth: srgb('#e9cf9b'), egg: srgb('#f6f2e4'), yolk: srgb('#f0a42a'), chashu: srgb('#b9785a'), nori: srgb('#1e2a1f'), onion: srgb('#6dbf4b'),
  sponge: srgb('#9b6a3d'), mascarpone: srgb('#f5ead2'), cocoa: srgb('#4a2b1a'),
  card: srgb('#1f4fa3'), can: srgb('#c62828'),
};

type Builder = (seg: number) => MeshPart[];

function roundPlate(R: number, H: number, wellY: number, seg: number): MeshPart {
  const foot = R * 0.48;
  return lathe('plate', 'vessel', [
    [0, 0], [foot, 0], [foot + 4, H * 0.3], [R * 0.74, H * 0.4], [R * 0.97, H * 0.9], [R, H],
    [R - 3, H], [R * 0.76, wellY], [0, wellY],
  ], seg, { color: C.porcelain, roughness: 0.25 });
}

function bowl(R: number, H: number, innerBase: number, seg: number, color = C.stoneware): MeshPart {
  return lathe('bowl', 'vessel', [
    [0, 0], [R * 0.42, 0], [R * 0.46, 6], [R * 0.82, H * 0.45], [R, H * 0.97], [R, H],
    [R - 5, H], [R * 0.78, H * 0.5], [R * 0.44, innerBase + 2], [0, innerBase],
  ], seg, { color, roughness: 0.35 });
}

const dishes: Record<string, Builder> = {
  'margherita-pizza': (seg) => {
    const parts = [roundPlate(155, 20, 11, seg)];
    parts.push(lathe('base', 'food', [[0, 11], [138, 11], [140, 14], [0, 17]], seg, { color: C.dough }));
    parts.push(lathe('sauce', 'food', [[0, 17], [118, 17], [118, 18], [0, 18]], seg, { color: C.sauce }));
    parts.push(lathe('crust', 'food', torusProfile(128, 12, 30, Math.max(8, seg / 4)), seg, { color: C.crust, roughness: 0.8 }));
    const blobs: [number, number][] = [[40, 30], [-55, 20], [10, -60], [-25, -25], [70, -35], [-70, 55], [30, 80]];
    blobs.forEach(([x, z], i) => parts.push(lathe(`mozzarella-${i}`, 'food', domeProfile(17, 5, 18, 6), Math.max(12, seg / 2), { color: C.mozz, roughness: 0.5 }, [x, 0, z])));
    const leaves: [number, number, number][] = [[0, 0, 0.3], [-45, 60, 1.2], [60, 35, 2.1], [-80, -20, 0.8]];
    leaves.forEach(([x, z, r], i) => parts.push(box(`basil-${i}`, 'food', [26, 1.5, 14], [x, z], 23, { color: C.basil, roughness: 0.5 }, r)));
    return parts;
  },
  'caesar-salad': (seg) => {
    const parts = [bowl(110, 75, 12, seg, C.porcelain)];
    parts.push(lathe('romaine', 'food', domeProfile(85, 75, 40, Math.max(6, seg / 4)), seg, { color: C.romaine, roughness: 0.7 }));
    parts.push(lathe('romaine-base', 'food', [[0, 12], [60, 12], [80, 40], [0, 40]], seg, { color: C.romaine, roughness: 0.7 }));
    const croutons: [number, number, number][] = [[30, 15, 0.2], [-25, 30, 0.9], [10, -35, 1.4], [-40, -10, 2.2], [45, -25, 0.6]];
    croutons.forEach(([x, z, r], i) => {
      const rr = Math.hypot(x, z);
      const y = 40 + 75 * Math.sqrt(Math.max(0, 1 - (rr / 85) ** 2)) - 8;
      parts.push(box(`crouton-${i}`, 'food', [14, 13, 14], [x, z], y, { color: C.crouton, roughness: 0.9 }, r));
    });
    [[0, 0], [20, -15], [-15, 20]].forEach(([x, z], i) => parts.push(box(`parmesan-${i}`, 'food', [22, 2, 12], [x, z], 111, { color: C.parmesan }, i)));
    return parts;
  },
  'classic-burger': (seg) => {
    const parts: MeshPart[] = [box('board', 'vessel', [300, 18, 200], [0, 0], 0, { color: C.oak, roughness: 0.8 })];
    const o: [number, number, number] = [-35, 0, 0];
    parts.push(lathe('bun-bottom', 'food', [[0, 18], [56, 18], [60, 24], [60, 34], [0, 35]], seg, { color: C.bun }, o));
    parts.push(lathe('patty', 'food', [[0, 35], [62, 35], [65, 43], [62, 52], [0, 52]], seg, { color: C.patty, roughness: 0.9 }, o));
    parts.push(box('cheddar', 'food', [108, 3, 108], [o[0], o[2]], 52, { color: C.cheddar, roughness: 0.4 }, 0.4));
    parts.push(lathe('lettuce', 'food', [[0, 55], [68, 55], [68, 59], [0, 60]], seg, { color: C.lettuce, roughness: 0.7 }, o));
    parts.push(lathe('tomato', 'food', [[0, 60], [52, 60], [52, 66], [0, 66]], seg, { color: C.tomato, roughness: 0.4 }, o));
    parts.push(lathe('bun-top', 'food', domeProfile(61, 69, 66, Math.max(6, seg / 4)), seg, { color: C.bun, roughness: 0.6 }, o));
    parts.push(lathe('ramekin', 'food', [[0, 18], [30, 18], [32, 48], [29, 48], [27, 22], [0, 22]], Math.max(16, seg / 2), { color: C.porcelain, roughness: 0.3 }, [100, 0, 45]));
    parts.push(lathe('ketchup', 'food', [[0, 22], [27, 22], [28.5, 42], [0, 42]], Math.max(16, seg / 2), { color: C.ketchup, roughness: 0.3 }, [100, 0, 45]));
    return parts;
  },
  'lava-cake': (seg) => {
    const parts = [roundPlate(110, 18, 10, seg)];
    parts.push(lathe('coulis', 'food', [[0, 10], [70, 10], [70, 11], [0, 11]], seg, { color: C.coulis, roughness: 0.2 }));
    parts.push(lathe('cake', 'food', [[0, 11], [40, 11], [36, 58], [0, 58]], seg, { color: C.cake, roughness: 0.8 }, [-15, 0, 0]));
    parts.push(lathe('cake-top', 'food', domeProfile(36, 6, 58, Math.max(4, seg / 8)), seg, { color: C.cake, roughness: 0.7 }, [-15, 0, 0]));
    parts.push(lathe('ice-cream', 'food', ellipsoidProfile(31, 31, 41, Math.max(8, seg / 4)), seg, { color: C.icecream, roughness: 0.6 }, [55, 0, 20]));
    return parts;
  },
  'tonkotsu-ramen': (seg) => {
    const parts = [bowl(100, 95, 14, seg)];
    parts.push(lathe('broth', 'food', [[0, 30], [70, 30], [86, 75], [86, 78], [0, 78]], seg, { color: C.broth, roughness: 0.15 }));
    [[25, 20], [-5, 40]].forEach(([x, z], i) => {
      parts.push(lathe(`egg-${i}`, 'food', domeProfile(18, 12, 78, Math.max(4, seg / 8)), Math.max(16, seg / 2), { color: C.egg, roughness: 0.4 }, [x, 0, z]));
      parts.push(lathe(`yolk-${i}`, 'food', domeProfile(9, 13, 78, Math.max(4, seg / 8)), Math.max(12, seg / 4), { color: C.yolk, roughness: 0.3 }, [x, 0, z]));
    });
    [[-30, -25], [10, -45], [40, -15]].forEach(([x, z], i) => parts.push(lathe(`chashu-${i}`, 'food', [[0, 78], [26, 78], [26, 84], [0, 84]], Math.max(16, seg / 2), { color: C.chashu, roughness: 0.6 }, [x, 0, z])));
    parts.push(box('nori', 'food', [3, 35, 55], [-62, 10], 70, { color: C.nori, roughness: 0.7 }));
    for (let i = 0; i < 8; i++) parts.push(lathe(`onion-${i}`, 'food', [[0, 78], [4, 78], [4, 81], [0, 81]], 8, { color: C.onion }, [Math.cos(i) * 45, 0, Math.sin(i * 1.7) * 30]));
    return parts;
  },
  tiramisu: (seg) => {
    const parts = [lathe('glass', 'vessel', [[0, 0], [42, 0], [45, 100], [43, 100], [40, 6], [0, 6]], seg, { color: C.glass, roughness: 0.05, opacity: 0.35 })];
    const r = (y: number) => 40 + (3 * (y - 6)) / 94 - 0.8;
    parts.push(lathe('sponge', 'food', [[0, 6], [r(6), 6], [r(40), 40], [0, 40]], seg, { color: C.sponge, roughness: 0.9 }));
    parts.push(lathe('mascarpone', 'food', [[0, 40], [r(40), 40], [r(95), 95], [0, 95]], seg, { color: C.mascarpone, roughness: 0.6 }));
    parts.push(lathe('cocoa', 'food', domeProfile(r(95), 13, 95, Math.max(4, seg / 8)), seg, { color: C.cocoa, roughness: 1 }));
    return parts;
  },
};

export function buildDish(slug: string, seg: number): MeshPart[] {
  const b = dishes[slug];
  if (!b) throw new Error(`No geometry builder for dish "${slug}"`);
  return b(seg);
}

export function hasBuilder(slug: string): boolean { return slug in dishes; }

/** True-scale reference objects placed beside the dish (ISO/IEC 7810 ID-1 card, 330 ml can). */
export function referenceParts(halfWidthMm: number, seg: number): MeshPart[] {
  return [
    box('ref-card', 'reference', [85.6, 0.76, 53.98], [halfWidthMm + 20 + 42.8, 0], 0, { color: C.card, roughness: 0.4 }),
    lathe('ref-can', 'reference', [[0, 0], [31, 0], [33, 8], [33, 105], [27, 115], [0, 115]], seg, { color: C.can, roughness: 0.3, metalness: 0.6 }, [-(halfWidthMm + 25 + 33), 0, 0]),
  ];
}
