import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { prisma } from '@bt/db';
import type { BrandKey } from '@/lib/types';
import { audit } from './audit';
import { CATALOG_TAG, refreshCatalog } from './catalog';

/**
 * Seasonal storefront theme per brand (Setting season.<brand>, default OFF). Christmas dresses the
 * whole store; New Year puts the closing-year countdown on the home page (styles/season.css, plus Mr UK Christmas details in mruk.css). Storefront reads go through the catalogue cache (tag
 * 'catalog', 60 s); setSeason() refreshes it, so a switch shows without a redeploy.
 */
export const SEASONS = ['christmas', 'newyear'] as const;
export type Season = (typeof SEASONS)[number];
export type SeasonState = { theme: Season | null; updatedBy: string; at: string };
export const SEASON_BRANDS = ['mruk', 'skywood'] as const satisfies readonly BrandKey[];
export type SeasonBrand = (typeof SEASON_BRANDS)[number];

export const seasonKey = (brand: SeasonBrand) => `season.${brand}`;
const KEYS = SEASON_BRANDS.map(seasonKey);

/** Anything other than an explicit known theme is OFF. */
function parseSeason(value: unknown): SeasonState {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { theme: SEASONS.find((s) => s === v.theme) ?? null, updatedBy: typeof v.updatedBy === 'string' ? v.updatedBy : '', at: typeof v.at === 'string' ? v.at : '' };
}

function statesOf(rows: { key: string; value: unknown }[]): Record<SeasonBrand, SeasonState> {
  const by = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(SEASON_BRANDS.map((b) => [b, parseSeason(by.get(seasonKey(b)))])) as Record<SeasonBrand, SeasonState>;
}

const isSeasonBrand = (b: string): b is SeasonBrand => (SEASON_BRANDS as readonly string[]).includes(b);

const load = unstable_cache(async () => statesOf(await prisma.setting.findMany({ where: { key: { in: KEYS } } })), ['season'], { tags: [CATALOG_TAG], revalidate: 60 });

/** Cached: the seasonal theme on this brand's storefront, or null. */
export const seasonOf = cache(async (brand: BrandKey): Promise<Season | null> => (isSeasonBrand(brand) ? (await load())[brand].theme : null));

/** Admin: choose one brand's theme (null = the usual look), audit it and refresh the storefront cache. */
export async function setSeason(brand: SeasonBrand, theme: Season | null, actor: string): Promise<SeasonState> {
  const value: SeasonState = { theme, updatedBy: actor, at: new Date().toISOString() };
  const key = seasonKey(brand);
  const before = parseSeason((await prisma.setting.findUnique({ where: { key } }))?.value).theme;
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await audit(actor, theme ? `season.${theme}.on` : `season.${before ?? 'theme'}.off`, 'Setting', key, { theme: value.theme });
  refreshCatalog();
  return value;
}

/** Uncached admin read (shows who changed it and when). */
export async function seasonAdminStates(): Promise<Record<SeasonBrand, SeasonState>> {
  return statesOf(await prisma.setting.findMany({ where: { key: { in: KEYS } } }));
}
