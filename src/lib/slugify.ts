/** URL slugs for names (artists, tags): lowercase latin letters and digits joined by hyphens. */

/** Letters that Unicode normalisation doesn't split into a base letter plus an accent. */
const TRANSLITERATE: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th' };

/**
 * "Lumen Kid" -> "lumen-kid", "Sigur Rós" -> "sigur-ros", "Øya" -> "oya". Returns "" when the name
 * has no latin letter or digit at all (the schema rejects such names).
 */
export function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[øæœßłđðþ]/g, (c) => TRANSLITERATE[c])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
