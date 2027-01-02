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
