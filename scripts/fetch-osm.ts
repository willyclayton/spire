/**
 * Fetch Chicago buildings from Overpass API.
 * Bbox: 41.84,-87.68,41.95,-87.59 (Loop + Near North / Near South / West Loop)
 * Filter: height >= 40m OR has wikidata tag.
 * Emits footprint rings (lat/lon) via `out geom`.
 * Emits: scripts/cache/osm.json
 */
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CACHE = join(__dirname, 'cache', 'osm.json');
const RAW_CACHE = join(__dirname, 'cache', 'osm-raw.json');

const OVERPASS_URLS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];

const QUERY = `
[out:json][timeout:180];
(
  way["building"]["height"](41.84,-87.68,41.95,-87.59);
  way["building"]["building:levels"](41.84,-87.68,41.95,-87.59);
  way["building"]["wikidata"](41.84,-87.68,41.95,-87.59);
);
out geom;
`;

interface OverpassNode {
  lat: number;
  lon: number;
}

interface OverpassElement {
  type: string;
  id: number;
  center?: { lat: number; lon: number };
  lat?: number;
  lon?: number;
  geometry?: OverpassNode[];
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements: OverpassElement[];
}

export type FootprintRing = [number, number][]; // [lat, lon][]

export interface OsmBuilding {
  osmId: number;
  lat: number;
  lon: number;
  heightM: number;
  levels?: number;
  name?: string;
  wikidata?: string;
  addr?: string;
  /** Closed ring of [lat, lon] vertices from OSM way geometry. */
  footprint?: FootprintRing;
}

const MIN_HEIGHT_M = 40;
/** Cap vertices per footprint to keep the shipped JSON lean. */
const MAX_FOOTPRINT_VERTS = 24;

function parseHeight(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  return val;
}

function parseLevels(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = raw.match(/^(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  return val;
}

function roundCoord(n: number): number {
  // ~1.1m precision at Chicago latitude — enough for AR outlines.
  return Math.round(n * 1e5) / 1e5;
}

/**
 * Convert Overpass way geometry into a simplified closed [lat, lon] ring.
 * Drops the duplicate closing vertex OSM usually includes, then thins if needed.
 */
export function geometryToFootprint(geometry: OverpassNode[] | undefined): FootprintRing | undefined {
  if (!geometry || geometry.length < 3) return undefined;

  const pts: FootprintRing = [];
  for (const g of geometry) {
    if (!Number.isFinite(g.lat) || !Number.isFinite(g.lon)) continue;
    const lat = roundCoord(g.lat);
    const lon = roundCoord(g.lon);
    const prev = pts[pts.length - 1];
    if (prev && prev[0] === lat && prev[1] === lon) continue;
    pts.push([lat, lon]);
  }
  if (pts.length < 3) return undefined;

  // Drop closing vertex if present (first == last).
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) pts.pop();
  if (pts.length < 3) return undefined;

  if (pts.length <= MAX_FOOTPRINT_VERTS) return pts;

  // Uniform thinning — keep first/last and spread the rest.
  const thinned: FootprintRing = [pts[0]];
  const step = (pts.length - 1) / (MAX_FOOTPRINT_VERTS - 1);
  for (let i = 1; i < MAX_FOOTPRINT_VERTS - 1; i++) {
    thinned.push(pts[Math.round(i * step)]);
  }
  thinned.push(pts[pts.length - 1]);
  return thinned;
}

function centroidOf(ring: FootprintRing): { lat: number; lon: number } {
  let lat = 0;
  let lon = 0;
  for (const [a, b] of ring) {
    lat += a;
    lon += b;
  }
  return { lat: lat / ring.length, lon: lon / ring.length };
}

async function fetchRaw(): Promise<OverpassResponse> {
  if (existsSync(RAW_CACHE)) {
    console.log(`Using cached Overpass response: ${RAW_CACHE}`);
    return JSON.parse(readFileSync(RAW_CACHE, 'utf8'));
  }

  let lastErr: Error | undefined;
  for (const url of OVERPASS_URLS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      console.log(`Querying Overpass (${url}, attempt ${attempt})...`);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'SpireApp/0.1 (skyline identifier; contact github.com/spire)',
            Accept: 'application/json',
          },
          body: `data=${encodeURIComponent(QUERY)}`,
        });
        if (!res.ok) {
          lastErr = new Error(`Overpass failed: ${res.status} ${await res.text()}`);
          console.warn(lastErr.message.slice(0, 200));
          continue;
        }
        const json = (await res.json()) as OverpassResponse;
        mkdirSync(dirname(RAW_CACHE), { recursive: true });
        writeFileSync(RAW_CACHE, JSON.stringify(json));
        console.log(`Cached ${json.elements.length} raw elements from ${url}`);
        return json;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        console.warn(lastErr.message);
      }
    }
  }
  throw lastErr ?? new Error('Overpass failed on all mirrors');
}

async function main() {
  const raw = await fetchRaw();
  const buildings: OsmBuilding[] = [];

  for (const el of raw.elements) {
    if (el.type !== 'way') continue;
    const footprint = geometryToFootprint(el.geometry);
    const center =
      el.center ??
      (footprint ? centroidOf(footprint) : undefined) ??
      (el.lat !== undefined && el.lon !== undefined ? { lat: el.lat, lon: el.lon } : undefined);
    if (!center) continue;
    const tags = el.tags ?? {};

    const height = parseHeight(tags['height']);
    const levels = parseLevels(tags['building:levels']);
    const derivedHeight = height ?? (levels !== undefined ? levels * 3.5 : undefined);
    const hasWikidata = !!tags['wikidata'];

    if (derivedHeight === undefined && !hasWikidata) continue;
    if (derivedHeight !== undefined && derivedHeight < MIN_HEIGHT_M && !hasWikidata) continue;

    buildings.push({
      osmId: el.id,
      lat: roundCoord(center.lat),
      lon: roundCoord(center.lon),
      heightM: derivedHeight ?? 0,
      levels,
      name: tags['name'],
      wikidata: tags['wikidata'],
      addr:
        tags['addr:housenumber'] && tags['addr:street']
          ? `${tags['addr:housenumber']} ${tags['addr:street']}`
          : undefined,
      footprint,
    });
  }

  buildings.sort((a, b) => b.heightM - a.heightM);
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(buildings, null, 2));
  console.log(`Wrote ${buildings.length} candidate buildings → ${CACHE}`);
  console.log(`  With height: ${buildings.filter((b) => b.heightM > 0).length}`);
  console.log(`  With wikidata: ${buildings.filter((b) => b.wikidata).length}`);
  console.log(`  With name: ${buildings.filter((b) => b.name).length}`);
  console.log(`  With footprint: ${buildings.filter((b) => b.footprint && b.footprint.length >= 3).length}`);
}

const isDirectRun =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
