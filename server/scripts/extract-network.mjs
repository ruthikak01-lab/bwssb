// Extracts the Indiranagar network from the existing simulation lab
// (lab/bwssb-ai-lab.html) so both portals use the same pipelines, nodes and
// sensors. The lab generator is deterministic (seeded RNG), so running this
// script again always produces the same network.json.
//
// Usage: node server/scripts/extract-network.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const labPath = join(here, '../../lab/bwssb-ai-lab.html');
const outPath = join(here, '../data/network.json');

const html = readFileSync(labPath, 'utf8');
const start = html.indexOf('const $=s=>');
const end = html.indexOf('/* ===== Simulation state ===== */');
if (start < 0 || end < 0) throw new Error('Lab network code markers not found in ' + labPath);

// Run only the lab's geometry, network and sensor definitions (no DOM access).
const labCode = html.slice(start, end);
const lab = new Function(`${labCode}
return {N,E,SENS,SRC,MPU,TIER,ROADS,OUTER,BND,D};`)();

const { N, E, SENS, SRC, MPU, TIER, ROADS, OUTER, BND, D } = lab;
const pad = (n, l) => String(n).padStart(l, '0');
const nodeId = i => 'N-' + pad(i + 1, 3);
const pipeId = i => 'S-' + pad(i + 1, 3); // same naming as the lab (eName)

const degree = n => n.kids.length + (n.pe >= 0 ? 1 : 0);
const round1 = v => Math.round(v * 10) / 10;

const nodes = N.map(n => ({
  id: nodeId(n.i),
  kind: n.i === SRC ? 'inlet' : degree(n) >= 3 ? 'junction' : 'node',
  x: round1(n.x),
  y: round1(n.y),
}));

const pipelines = E.map(e => ({
  id: pipeId(e.i),
  name: e.name || null,
  start_node: nodeId(e.a),
  end_node: nodeId(e.b),
  length_m: Math.round(e.Lm),
  tier: TIER[e.k].lab,
  geometry: e.pts.map(p => [round1(p[0]), round1(p[1])]),
}));

// Sensors sit on nodes in the lab. A sensor is associated with the pipeline
// that feeds its node (the inlet node has no feeding pipeline).
const sensors = SENS.map(s => ({
  id: s.id,
  type: s.type,
  model: s.model,
  unit: s.unit,
  node: nodeId(s.node),
  pipeline: N[s.node].pe >= 0 ? pipeId(N[s.node].pe) : null,
}));

const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y), m = 20;
const area = {
  id: 'indiranagar',
  name: 'Indiranagar',
  city: 'Bengaluru',
  metres_per_unit: MPU,
  view_box: [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) - Math.min(...xs) + 2 * m, Math.max(...ys) - Math.min(...ys) + 2 * m].map(Math.round),
  boundary: BND,
  roads: [
    ...ROADS.map(r => ({ name: r.name, tier: r.tier, d: D(r.pts) })),
    ...OUTER.map(o => ({ name: o.n || null, tier: 4, d: D(o.p) })),
  ],
};

const network = { source: 'lab/bwssb-ai-lab.html (simulated network, not actual BWSSB infrastructure)', area, nodes, pipelines, sensors };
writeFileSync(outPath, JSON.stringify(network));
console.log(`network.json: ${nodes.length} nodes (${nodes.filter(n => n.kind === 'junction').length} junctions), ${pipelines.length} pipelines, ${sensors.length} sensors`);
