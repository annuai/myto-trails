import { api } from './client';

// Phone to phone handoff: a place sent from one of the rider's phones to their others (docs/15-myto-app-architecture.md, "Send to another phone").
export type HandoffKind = 'destination' | 'lost' | 'shared' | 'place';
export type HandoffItem = { id: string; kind: HandoffKind; lat: number; lng: number; name: string; fromLabel: string; createdAt: string };
export type HandoffDevice = { deviceId: string; label: string };

/** Queues a place for the rider's other phones. `sent` is how many phones it was queued for (0: no other phone has opened Myto yet). */
export const sendHandoff = (token: string, body: HandoffDevice & { kind: HandoffKind; lat: number; lng: number; name: string }) => api<{ sent: number }>('/handoff', { method: 'POST', token, body });
/** What is waiting for this phone. Asking also tells the server this phone exists, so others can send to it. */
export const waitingHandoffs = (token: string, d: HandoffDevice, signal?: AbortSignal) =>
  api<{ items: HandoffItem[]; /** How many of the rider's other phones were seen lately. */ others: number }>(`/handoff?deviceId=${encodeURIComponent(d.deviceId)}&label=${encodeURIComponent(d.label)}`, { token, signal });
/** Tells the server these were shown, so they are not offered again. */
export const confirmHandoffs = (token: string, d: HandoffDevice, ids: string[]) => api<void>('/handoff/confirm', { method: 'POST', token, body: { ...d, ids } });
