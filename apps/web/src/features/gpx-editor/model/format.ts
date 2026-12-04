// Distances and elevations as shown to the rider.

/** The rider's choice of units. */
export type Units = "metric" | "imperial";

const KM_PER_MILE = 1.609344;
const FEET_PER_METRE = 3.28084;
// A fixed locale, so the server and the browser render the same text.
const whole = (n: number) => (Math.round(n) || 0).toLocaleString("en-GB");
const tenth = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "48.6 km" or "30.2 mi"; short lengths in metres or feet ("500 m"). */
export function formatDistance(km: number, units: Units): string {
  if (units === "metric") return Math.round(km * 1000) < 1000 ? `${whole(km * 1000)} m` : `${tenth(km)} km`;
  const miles = km / KM_PER_MILE;
  return miles < 0.1 ? `${whole(km * 1000 * FEET_PER_METRE)} ft` : `${tenth(miles)} mi`;
}

/** "1,234 m" or "4,049 ft". */
export const formatElevation = (metres: number, units: Units): string =>
  units === "metric" ? `${whole(metres)} m` : `${whole(metres * FEET_PER_METRE)} ft`;
