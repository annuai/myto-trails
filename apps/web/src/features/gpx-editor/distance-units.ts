// Distances typed by the rider, in the units they chose.

import type { Units } from "./model/format";

/** The short name shown beside a distance field. */
export const unitName = (units: Units) => (units === "metric" ? "km" : "mi");
const perUnit = (units: Units) => (units === "metric" ? 1 : 1.609344);
/** A distance in km as the text of a field, to two decimals. */
export const toField = (km: number, units: Units) => String(Math.round((km / perUnit(units)) * 100) / 100);
/** The text of a field as km, held between 0 and `maxKm`; null when it is not a number. */
export function fromField(text: string, units: Units, maxKm: number): number | null {
  const value = text.trim() === "" ? NaN : Number(text);
  return Number.isFinite(value) ? Math.min(maxKm, Math.max(0, value * perUnit(units))) : null;
}
