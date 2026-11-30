/**
 * Whether a product photo can be merchandised. Legacy links to the old Mr UK website's "Hero" folder do not load,
 * so those products show an empty grey box; hide them from curated rows (home, deals) until staff upload a photo.
 */
const LEGACY = /^https?:\/\/(www\.)?mruk\.co\.tz\//i;

export const hasPhoto = (img: string | undefined | null): img is string => !!img && !LEGACY.test(img);
