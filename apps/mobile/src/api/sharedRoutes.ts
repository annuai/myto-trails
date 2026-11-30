import { api } from './client';

// Routes shared as a link by older versions (§4.4). Sharing has ended: a link can only be looked up and stopped.
export type SharedRouteDto = { name: string; points: [number, number][]; waypoints: { name: string; lat: number; lng: number }[]; distanceKm: number; elevationGainM: number | null };

/** Reads a shared route by its id. Needs no sign-in. */
export const getSharedRoute = (id: string) => api<SharedRouteDto>(`/shared-routes/${id}`);
/** Deletes a route the rider shared. */
export const deleteSharedRoute = (token: string, id: string) => api<void>(`/shared-routes/${id}`, { method: 'DELETE', token });
