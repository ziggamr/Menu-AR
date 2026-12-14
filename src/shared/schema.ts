/**
 * Shared Zod schemas: the single source of truth for menu data, enforced at every
 * boundary (data load on the server, API responses, client parse, asset pipeline).
 */
import { z } from 'zod';
import { HASH_RE, SLUG_RE, TOKEN_RE } from './constants.js';

export { HASH_RE, SLUG_RE, TOKEN_RE };

export const Slug = z.string().regex(SLUG_RE);

export const ALLERGENS = [
  'gluten', 'crustaceans', 'egg', 'fish', 'peanuts', 'soy', 'milk', 'nuts',
  'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
] as const;

/** Plain text only: control chars stripped by refine, rendered as text, never HTML. */
const PlainText = (max: number) =>
  z.string().max(max).refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), 'control characters not allowed');

export const DishSpec = z.object({
  vessel: z.object({
    kind: z.enum(['round_plate', 'rect_board', 'bowl', 'glass']),
    maxFootprintMm: z.number().int().min(40).max(800),
    heightMm: z.number().int().min(5).max(400),
  }),
  overallHeightMm: z.number().int().min(5).max(500),
  measuredBy: PlainText(80).pipe(z.string().min(1)),
  measuredAt: z.string().datetime(),
  evidence: PlainText(200),
});
export type DishSpec = z.infer<typeof DishSpec>;

export const AssetRef = z.object({
  path: z.string().regex(/^\.?\/a\/(m|p)\/[a-z0-9-]{1,40}\/[a-f0-9]{12}(-[a-z]+)?\.(glb|usdz|webp)$/),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type AssetRef = z.infer<typeof AssetRef>;

export const PublishedDishAssets = z.object({
  glb: AssetRef, glbLite: AssetRef, usdz: AssetRef, usdzLite: AssetRef,
  compareGlb: AssetRef, poster: AssetRef, thumb: AssetRef, topDown: AssetRef,
  scaleVerified: z.literal(true),
  verifiedAt: z.string().datetime(),
  measured: z.object({ footprintMm: z.number(), vesselHeightMm: z.number(), overallHeightMm: z.number() }),
});
export type PublishedDishAssets = z.infer<typeof PublishedDishAssets>;

export const PublishedManifest = z.object({
  version: z.literal(1),
  generatedAt: z.string().datetime(),
  dishes: z.record(Slug, PublishedDishAssets),
});
export type PublishedManifest = z.infer<typeof PublishedManifest>;

export const DishSource = z.object({
  slug: Slug,
  name: PlainText(80).pipe(z.string().min(1)),
  description: PlainText(600),
  category: Slug,
  priceMinor: z.number().int().nonnegative().max(10_000_000),
  allergens: z.array(z.enum(ALLERGENS)).max(14),
  vegetarian: z.boolean().default(false),
  available: z.boolean().default(true),
  sourceGlb: z.string().regex(/^assets\/models\/[a-z0-9-]+\.glb$/).optional(),
  rotateYDeg: z.number().min(-360).max(360).optional(),
  targetSizeM: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
  spec: DishSpec,
});
export type DishSource = z.infer<typeof DishSource>;

export const Table = z.object({ token: z.string().regex(TOKEN_RE), label: PlainText(20).pipe(z.string().min(1)), active: z.boolean() });

export const RestaurantSource = z.object({
  slug: Slug,
  name: PlainText(80).pipe(z.string().min(1)),
  currency: z.string().regex(/^[A-Z]{3}$/),
  locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
  categories: z.array(z.object({ slug: Slug, name: PlainText(40).pipe(z.string().min(1)) })).min(1).max(30),
  tables: z.array(Table).max(500),
  dishes: z.array(DishSource).min(1).max(300),
});
export type RestaurantSource = z.infer<typeof RestaurantSource>;

/** Public (client-facing) dish shape: no table tokens, no internal evidence fields. */
export const PublicDish = z.object({
  slug: Slug,
  name: z.string(),
  description: z.string(),
  category: Slug,
  priceMinor: z.number().int(),
  allergens: z.array(z.enum(ALLERGENS)),
  vegetarian: z.boolean(),
  available: z.boolean(),
  dims: z.object({ footprintMm: z.number(), vesselHeightMm: z.number(), overallHeightMm: z.number(), vesselKind: z.string() }),
  media: z.object({ thumb: z.string(), poster: z.string(), topDown: z.string() }).nullable(),
  model: z.object({
    glb: z.string(), glbBytes: z.number(), glbLite: z.string(), glbLiteBytes: z.number(),
    usdz: z.string(), usdzBytes: z.number(), usdzLite: z.string(), usdzLiteBytes: z.number(),
    compare: z.string(),
  }).nullable(),
});
export type PublicDish = z.infer<typeof PublicDish>;

export const PublicMenu = z.object({
  restaurant: z.object({ slug: Slug, name: z.string(), currency: z.string(), locale: z.string() }),
  categories: z.array(z.object({ slug: Slug, name: z.string() })),
  dishes: z.array(PublicDish),
  asOf: z.string().datetime(),
});
export type PublicMenu = z.infer<typeof PublicMenu>;

export const Availability = z.object({ soldOut: z.array(Slug), asOf: z.string().datetime() });
export type Availability = z.infer<typeof Availability>;
