#!/usr/bin/env node
// Get lost place lists: every named place of each terrain in apps/mobile/src/lib/getLost/terrains.ts, per region of regions.json, built
// once from the cached India extract so the app does not depend on public Overpass, which was often at capacity or broken (2026-12-03).
//
// Usage: node tooling/offline-regions/get-lost.mjs [--upload]
// Needs osmium (brew install osmium-tool) and INDIA_PBF as build.mjs describes. Writes out/getlost/<version>/<id>.json.
// --upload (R2_* as for build.mjs) puts them at public/getlost/<version>/<id>.json and rewrites public/getlost/index.json, the list of
// regions with their box and URL that the app reads first (no-cache, as the regions manifest, so a new version is seen at once).
import { execFileSync } from 'node:child_process';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TERRAINS } from '../../apps/mobile/src/lib/getLost/terrains.ts';
import { buildLists, osmiumExpressions, placeOf } from './getLostPlaces.ts';

const here = dirname(fileURLToPath(import.meta.url));
const upload = process.argv.includes('--upload');
const india = resolve(process.env.INDIA_PBF ?? join(here, 'cache', 'india-latest.osm.pbf'));
const { regions } = JSON.parse(readFileSync(join(here, 'regions.json'), 'utf8'));
// The extract's date names the version: the lists are only as new as the data they came from.
const version = new Date(statSync(india).mtime).toISOString().slice(0, 10);
const work = join(resolve(process.env.OUT_DIR ?? join(here, 'out')), 'getlost');
const outDir = join(work, version);
mkdirSync(outDir, { recursive: true });

const pbf = join(work, 'terrain.osm.pbf'), seq = join(work, 'terrain.geojsonseq');
execFileSync('osmium', ['tags-filter', '--overwrite', '-o', pbf, india, ...osmiumExpressions(TERRAINS)], { stdio: 'inherit' });
execFileSync('osmium', ['export', '--overwrite', '-f', 'geojsonseq', '-a', 'type,id', '-o', seq, pbf], { stdio: 'inherit' });

const features = [];
for await (const line of createInterface({ input: createReadStream(seq) })) {
  const json = line.replace(/^\x1e/, '').trim(); // geojsonseq lines start with an RS character
  if (!json) continue;
  // Kept as a point: whole forest and river outlines held for all of India took 2.7 GB.
  const { properties, geometry } = JSON.parse(json);
  const at = geometry && placeOf(geometry);
  if (at) features.push({ properties, geometry: { type: 'Point', coordinates: [at.lng, at.lat] } });
}
const lists = buildLists(features, regions, TERRAINS);

const written = [];
for (const r of regions) {
  const places = lists.get(r.id);
  if (!places?.length) continue;
  const file = join(outDir, `${r.id}.json`);
  writeFileSync(file, JSON.stringify({ format: 1, places }));
  written.push({ region: r, file, count: places.length });
  console.log(`${r.id}: ${places.length} places, ${Math.round(statSync(file).size / 1024)} KB`);
}

if (upload) {
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const env = process.env;
  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_BASE_URL']) if (!env[k]) throw new Error(`Missing ${k} for --upload`);
  const client = new S3Client({ region: 'auto', endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } });
  // Keys and URLs keep the public/ prefix: the media host maps the bucket root (see build.mjs).
  const base = `${env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')}/public`;
  const put = (Key, Body, CacheControl) => client.send(new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: `public/${Key}`, Body, ContentType: 'application/json', CacheControl }));
  const index = { format: 1, version, regions: [] };
  for (const w of written) {
    const key = `getlost/${version}/${w.region.id}.json`;
    await put(key, readFileSync(w.file), 'public, max-age=31536000, immutable'); // a new build gets a new version folder
    index.regions.push({ id: w.region.id, bbox: w.region.bbox, url: `${base}/${key}`, count: w.count });
  }
  await put('getlost/index.json', JSON.stringify(index), 'no-cache');
  console.log(`Uploaded ${written.length} lists and getlost/index.json (${version})`);
}
