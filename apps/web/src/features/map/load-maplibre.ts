// MapLibre, loaded only in the browser and only when a map is shown, plus the way to hand it a design token as a paint colour.

type Maplibre = typeof import("maplibre-gl");

let loading: Promise<Maplibre> | undefined;

/** The library with its worker URL set (copied to public/vendor by `assets:maplibre`). */
export function loadMaplibre(): Promise<Maplibre> {
  loading ??= import("maplibre-gl").then(
    (maplibre) => {
      maplibre.setWorkerUrl("/vendor/maplibre/maplibre-gl-worker.mjs");
      return maplibre;
    },
    (error: unknown) => {
      // A chunk that failed to download once (patchy signal) must not stay failed until the page is reloaded.
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** The value of a colour token such as `--color-accent`: map paint cannot read CSS variables itself. */
export const cssColor = (token: string): string => getComputedStyle(document.documentElement).getPropertyValue(token).trim();
