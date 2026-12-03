/**
 * "Get lost": the kinds of place a rider can ask to be sent to, and how far. Each terrain is the OpenStreetMap tags that mean it. Every
 * selector needs a `name`, so the rider is sent to something that has one (an unnamed patch of trees is not somewhere you can be sent).
 */
export type TerrainId = 'hills' | 'lakes' | 'forest' | 'coast' | 'river' | 'waterfall' | 'viewpoint';

export type Terrain = { id: TerrainId; label: string; /** Overpass tag filters; a place matching any one counts. */ filters: string[] };

export const TERRAINS: Terrain[] = [
  { id: 'hills', label: 'Hills', filters: ['["natural"="peak"]["name"]', '["natural"="hill"]["name"]'] },
  { id: 'lakes', label: 'Lakes', filters: ['["natural"="water"]["water"~"^(lake|reservoir)$"]["name"]'] },
  { id: 'forest', label: 'Forest', filters: ['["landuse"="forest"]["name"]', '["natural"="wood"]["name"]', '["leisure"="nature_reserve"]["name"]'] },
  { id: 'coast', label: 'Coast', filters: ['["natural"="beach"]["name"]', '["natural"="bay"]["name"]'] },
  { id: 'river', label: 'River', filters: ['["waterway"="river"]["name"]'] },
  { id: 'waterfall', label: 'Waterfall', filters: ['["waterway"="waterfall"]["name"]'] },
  { id: 'viewpoint', label: 'Viewpoint', filters: ['["tourism"="viewpoint"]["name"]'] },
];

export const terrainById = (id: TerrainId): Terrain => TERRAINS.find((t) => t.id === id)!;

/** How far to go. Straight-line kilometres from where the rider is. */
export type Reach = 'near' | 'half' | 'far';
export const REACHES: { id: Reach; label: string; minKm: number; maxKm: number }[] = [
  { id: 'near', label: 'Near', minKm: 20, maxKm: 50 },
  { id: 'half', label: 'Half day', minKm: 50, maxKm: 120 },
  { id: 'far', label: 'Far', minKm: 120, maxKm: 250 },
];
export const reachById = (id: Reach): { id: Reach; label: string; minKm: number; maxKm: number } => REACHES.find((r) => r.id === id)!;

/** The line the rider sees wherever a random place is offered. Random is the point, so a plain road is not a fault. */
export const RANDOM_WARNING = 'Totally random. The road there may not be scenic, and that is the point: go and explore.';
