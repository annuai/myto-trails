"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { inputClass } from "@/features/submit/Field";
import { Button } from "@/ui/Button/Button";
import { fromField, unitName } from "./distance-units";
import type { MapMode, Pick } from "./interaction";
import { indexAtKm, nearestIndex } from "./model/detect";
import { addPlace, deletePlace, updatePlace } from "./model/edits";
import { formatDistance, type Units } from "./model/format";
import type { Snapshot, View } from "./model/types";

export type PlacesSectionProps = {
  snapshot: Snapshot;
  view: View;
  units: Units;
  commit: (next: Snapshot) => void;
  mapMode: MapMode;
  setMapMode: (mode: MapMode) => void;
  /** A spot chosen on the map in "add-place" mode, waiting for a name. */
  pendingPlace: Pick | null;
  clearPending: () => void;
};

/** A place further than this from the route is said to be off it, because its distance along the route would mislead. */
const OFF_ROUTE_M = 500;

/** The named spots along the route. */
export function PlacesSection({ snapshot, view, units, commit, mapMode, setMapMode, pendingPlace, clearPending }: PlacesSectionProps) {
  const headingId = useId();
  const [open, setOpen] = useState<{ type: "edit"; id: string } | { type: "at-km" } | null>(null);
  const rows = useMemo(
    () =>
      view.places
        .map((place) => {
          const { index, distanceM } = nearestIndex(view, place);
          return { place, km: view.cumKm[index] ?? 0, off: distanceM > OFF_ROUTE_M };
        })
        .sort((a, b) => a.km - b.km),
    [view],
  );
  // A spot just chosen on the map takes over from any other form.
  const showing = pendingPlace ? null : open;
  const adding = mapMode === "add-place";
  const apply = (next: Snapshot) => {
    if (next !== snapshot) commit(next);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div>
        <h2 id={headingId} className="text-lg font-semibold">Places</h2>
        <p className="text-sm text-muted">Mark fuel, water, a viewpoint or anything riders should know about.</p>
      </div>

      {rows.length ? (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {rows.map(({ place, km, off }) => (
            <li key={place.id} className="py-2">
              {showing?.type === "edit" && showing.id === place.id ? (
                <PlaceForm title={`Edit ${place.name}`} name={place.name} note={place.note} onCancel={() => setOpen(null)}
                  onSave={({ name, note }) => {
                    apply(updatePlace(snapshot, place.id, { name, note }));
                    setOpen(null);
                  }} />
              ) : (
                <div className="flex flex-wrap items-center gap-x-3">
                  <p className="min-w-0 flex-1 break-words text-sm">
                    <span className="font-medium">{place.name}</span>
                    <span className="text-muted"> · {off ? "Off the route" : formatDistance(km, units)}</span>
                  </p>
                  <Button variant="tertiary" size="sm" aria-label={`Edit ${place.name}`} onClick={() => {
                    clearPending();
                    setOpen({ type: "edit", id: place.id });
                  }}>Edit</Button>
                  <Button variant="tertiary" size="sm" aria-label={`Delete ${place.name}`} onClick={() => apply(deletePlace(snapshot, place.id))}>Delete</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {pendingPlace ? (
        <PlaceForm key={`${pendingPlace.latLon.lat},${pendingPlace.latLon.lon}`} title="New place" onCancel={clearPending}
          onSave={({ name, note }) => {
            apply(addPlace(snapshot, { ...pendingPlace.latLon, name, note }));
            setOpen(null);
            clearPending();
          }} />
      ) : null}

      {showing?.type === "at-km" ? (
        <PlaceForm title="New place" distance={{ units, maxKm: view.cumKm[view.cumKm.length - 1] ?? 0 }} onCancel={() => setOpen(null)}
          onSave={({ name, note, km }) => {
            const i = indexAtKm(view.cumKm, km!);
            apply(addPlace(snapshot, { lat: view.lat[i]!, lon: view.lon[i]!, name, note }));
            setOpen(null);
          }} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => {
          setOpen(null);
          clearPending();
          setMapMode(adding ? "idle" : "add-place");
        }}>{adding ? "Cancel adding" : "Add place"}</Button>
        <Button variant="tertiary" size="sm" onClick={() => {
          clearPending();
          if (adding) setMapMode("idle");
          setOpen({ type: "at-km" });
        }}>Add at {unitName(units)}</Button>
      </div>
      <p role="status" className="text-sm">{adding ? "Now choose the spot on the map." : ""}</p>
    </section>
  );
}

const field = `${inputClass} w-full aria-invalid:border-status-stop`;

type Saved = { name: string; note: string; km?: number };

function PlaceForm({ title, name = "", note = "", distance, onSave, onCancel }: {
  title: string;
  name?: string;
  note?: string;
  /** Asks for the position as a distance along the route. */
  distance?: { units: Units; maxKm: number };
  onSave: (value: Saved) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState({ name, note, at: "" });
  const [errors, setErrors] = useState<{ name?: string; at?: string }>({});
  const first = useRef<HTMLInputElement>(null);
  // The rider asked for this form (or just chose a spot), so typing can start at once.
  useEffect(() => first.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const km = distance ? fromField(value.at, distance.units, distance.maxKm) : undefined;
    const found = {
      ...(value.name.trim() ? {} : { name: "Enter a name for this place." }),
      ...(km === null ? { at: "Enter how far along the route it is." } : {}),
    };
    setErrors(found);
    if (!Object.keys(found).length) onSave({ name: value.name.trim(), note: value.note.trim(), km: km ?? undefined });
  };
  const described = (key: "name" | "at") => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${id}-${key}-error` } : {});
  const error = (key: "name" | "at") =>
    errors[key] ? <p id={`${id}-${key}-error`} role="alert" className="text-sm text-status-stop"><span aria-hidden="true">■ </span>{errors[key]}</p> : null;

  return (
    <form noValidate aria-label={title} onSubmit={submit} className="flex flex-col gap-3"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Esc closes this form only, not whatever the editor does with Esc.
        e.stopPropagation();
        onCancel();
      }}>
      {distance ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-at`} className="text-sm font-medium">Distance from the start ({unitName(distance.units)})</label>
          <input ref={first} id={`${id}-at`} type="number" inputMode="decimal" step="any" min="0" className={field} value={value.at} onChange={(e) => setValue({ ...value, at: e.target.value })} {...described("at")} />
          {error("at")}
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">Name</label>
        <input ref={distance ? undefined : first} id={`${id}-name`} required maxLength={120} className={field} value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} {...described("name")} />
        {error("name")}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-note`} className="text-sm font-medium">Note (optional)</label>
        <textarea id={`${id}-note`} rows={2} maxLength={500} className={`${field} py-2`} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="sm">Save place</Button>
        <Button variant="tertiary" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
