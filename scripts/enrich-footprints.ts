/**
 * Fill missing footprints on chicago.json by matching against the local OSM
 * cache (scripts/cache/osm.json). Uses name aliases + height + proximity gates
 * so curated landmarks don't steal a neighbor's outline.
 *
 * Also writes footprints onto chicago-overlay.json so future merges keep them.
 *
 * Usage: npx tsx scripts/enrich-footprints.ts
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OsmBuilding } from './fetch-osm.ts';
import type { Building, FootprintRing } from '../src/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dirname, '..', 'public', 'data', 'chicago.json');
const OSM_CACHE = join(__dirname, 'cache', 'osm.json');
const OVERLAY = join(__dirname, 'curated', 'chicago-overlay.json');

/** Known rebrands / OSM naming quirks for curated landmarks. */
const ALIASES: Record<string, string[]> = {
  'franklin-center': ['franklin center', 'at&t corporate center', 'at&t center'],
  'ibm-plaza': ['330 north wabash', 'ibm building', 'ama plaza', 'ibm plaza'],
  'park-tower-chicago': ['park tower'],
  'carbide-and-carbon-building': ['carbide & carbon', 'carbide and carbon', 'pendry chicago'],
  'citigroup-center-chicago': ['citigroup center', 'one south dearborn', '1 south dearborn'],
  'leo-burnett-building': ['leo burnett'],
  '111-w-wacker': ['oneeleven', '111 west wacker', '111 w. wacker'],
  'marina-city': ['marina city'],
  'one-eleven-west-illinois': ['river point'],
  'chicago-temple-building': ['chicago temple', 'first united methodist'],
  '150-north-riverside': ['150 n riverside', '150 north riverside'],
  'one-eleven-south-wacker': ['111 south wacker', 'one eleven south wacker'],
  'prudential-plaza': ['prudential plaza', 'two prudential', 'one prudential'],
  'the-rookery': ['the rookery', 'rookery'],
  'navy-pier': ['centennial wheel', 'navy pier'],
};

function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000;
  const φ1 = (a.lat * Math.PI) / 180;
  const φ2 = (b.lat * Math.PI) / 180;
  const dφ = ((b.lat - a.lat) * Math.PI) / 180;
  const dλ = ((b.lon - a.lon) * Math.PI) / 180;
  const s = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(
        (t) =>
          t.length > 2 &&
          !['the', 'and', 'building', 'tower', 'center', 'plaza', 'chicago', 'hotel'].includes(t),
      ),
  );
}

function overlap(a?: string, b?: string): number {
  if (!a || !b) return 0;
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / Math.max(ta.size, tb.size);
}

function nameHitFor(target: Building, candName: string | undefined): number {
  const cname = (candName || '').trim();
  if (!cname) return 0;
  let hit = overlap(target.name, cname);
  const nl = cname.toLowerCase();
  for (const al of ALIASES[target.id] ?? []) {
    if (!al) continue;
    if (nl === al || nl.includes(al) || al.includes(nl)) hit = Math.max(hit, 0.95);
    else hit = Math.max(hit, overlap(al, cname));
  }
  return hit;
}

function main() {
  if (!existsSync(OSM_CACHE)) {
    throw new Error(`Missing ${OSM_CACHE}. Run npm run data:osm first.`);
  }
  const buildings = JSON.parse(readFileSync(DATA, 'utf8')) as Building[];
  const osm = JSON.parse(readFileSync(OSM_CACHE, 'utf8')) as OsmBuilding[];
  const missing = buildings.filter((b) => !b.footprint || b.footprint.length < 3);
  console.log(`Missing footprints: ${missing.length}; OSM candidates: ${osm.length}`);

  const filled = new Map<string, FootprintRing>();

  for (const b of missing) {
    let best: { cand: OsmBuilding; score: number; dist: number; nameHit: number; heightRatio: number } | null =
      null;
    for (const cand of osm) {
      if (!cand.footprint || cand.footprint.length < 3) continue;
      const d = distM(b, cand);
      if (d > 250) continue;
      const nameHit = nameHitFor(b, cand.name);
      let heightRatio = 0;
      if (cand.heightM > 0 && b.heightM > 0) {
        heightRatio = Math.min(cand.heightM, b.heightM) / Math.max(cand.heightM, b.heightM);
      }

      const accept =
        (nameHit >= 0.5 && d < 220) ||
        (heightRatio >= 0.9 && d < 90) ||
        (nameHit >= 0.35 && heightRatio >= 0.8 && d < 180);
      if (!accept) continue;

      const score = nameHit * 50 + heightRatio * 35 + Math.max(0, 25 - d / 8);
      if (!best || score > best.score) best = { cand, score, dist: d, nameHit, heightRatio };
    }

    if (best && best.score >= 45 && best.cand.footprint) {
      b.footprint = best.cand.footprint;
      filled.set(b.id, best.cand.footprint);
      console.log(
        `  ${b.id} ← ${best.cand.name || best.cand.osmId} (score ${best.score.toFixed(1)}, ${Math.round(best.dist)}m, h=${best.cand.heightM})`,
      );
    } else {
      console.log(`  ${b.id} — no confident match`);
    }
  }

  writeFileSync(DATA, JSON.stringify(buildings));
  console.log(`Filled ${filled.size}/${missing.length}. Remaining: ${buildings.filter((b) => !b.footprint).length}`);

  if (filled.size === 0 || !existsSync(OVERLAY)) return;

  const overlay = JSON.parse(readFileSync(OVERLAY, 'utf8')) as Partial<Building>[];
  let updates = 0;
  for (const row of overlay) {
    if (!row.id) continue;
    const fp = filled.get(row.id);
    if (!fp) continue;
    row.footprint = fp;
    updates++;
  }
  writeFileSync(OVERLAY, JSON.stringify(overlay, null, 2) + '\n');
  console.log(`Updated ${updates} overlay rows with footprints`);
}

main();
