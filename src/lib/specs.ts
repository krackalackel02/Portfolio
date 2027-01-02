/** The camera-settings panel: only the fields a photo has, in a fixed order (build spec §7). */
import type { Specs } from './content-schema';

export interface SpecRow {
  key: keyof Specs;
  label: string;
  value: string;
}

export const SPEC_LABELS: Record<keyof Specs, string> = {
  camera: 'Camera',
  lens: 'Lens',
  focal: 'Focal length',
  aperture: 'Aperture',
  shutter: 'Shutter',
  iso: 'ISO',
};

/** Rows for the fields that are present and non-empty. Empty when `specs` is missing. */
export function formatSpecs(specs: Specs | undefined): SpecRow[] {
  if (!specs) return [];
  return (Object.keys(SPEC_LABELS) as (keyof Specs)[]).flatMap((key) => {
    const raw = specs[key];
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    return value ? [{ key, label: SPEC_LABELS[key], value }] : [];
  });
}

/**
 * The compact settings line under a photo, e.g. "72mm · f/4.5 · 1/250 · iso 3200": focal length,
 * aperture, shutter and ISO, in that order. The camera and lens are left out (every photo on a page
 * usually shares them). A fractional shutter drops its "s" ("1/250s" -> "1/250"), so it reads as the
 * camera shows it; a whole-second one keeps it ("2s"). Undefined when none of the four is present.
 */
export function specsLine(specs: Specs | undefined): string | undefined {
  const rows = formatSpecs(specs);
  const value = (key: keyof Specs) => rows.find((row) => row.key === key)?.value;
  const shutter = value('shutter')?.replace(/^(\d+\/\d+)\s*s$/i, '$1');
  const aperture = value('aperture')?.replace(/^F/, 'f');
  const iso = value('iso')?.replace(/^iso\s*/i, '');
  const parts = [value('focal'), aperture, shutter, iso && `iso ${iso}`].filter((part): part is string => !!part);
  return parts.length ? parts.join(' · ') : undefined;
}
