/**
 * What Make It Yours lists: only cosmetics that change something.
 *
 * Avatar styles recolour Ferni (--skin-* feed --persona-*). Light and dark are
 * picked in Look & feel only: Zen Garden and Midnight here were the same two
 * themes under other names, Midnight once priced at 300 seeds (Seth,
 * 2026-12-22: drop it). Everything else waits behind VITE_PERSONALIZE_EXTRAS
 * (personalize-extras-flag.ts says why).
 *
 * @module services/cosmetics-listed
 */
import { isPersonalizeExtrasOn } from '../config/personalize-extras-flag.js';
import { COSMETICS_CATALOG, type CosmeticItem } from './cosmetics.service.js';

export function listedCosmetics(): CosmeticItem[] {
  if (isPersonalizeExtrasOn()) return COSMETICS_CATALOG;
  return COSMETICS_CATALOG.filter((c) => c.type === 'avatar-skin');
}
