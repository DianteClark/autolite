// Builds a whole course: road, terrain, water and scenery, as one THREE.Group.
import * as THREE from 'three';
import { rng } from './rng.js?v=20261205-051751';
import { ROAD_W, CAR_W, loadModel } from './models.js?v=20261205-051751';
import { buildCourse, roadMesh, islandShape, generateLayout, buildPath } from './courses.js?v=20261205-051751';

let path = null, trackGroup = null, groundInfo = null;

export const dummy = new THREE.Object3D();
export function instanced(model, count, cast = true) {
  const m = new THREE.InstancedMesh(model.geo, model.mat, count);
  m.castShadow = cast; m.receiveShadow = true;
  return m;
}
// True if (x, z) is within r metres of the road's edge.
function nearRoad(x, z, r) {
  for (let i = 0; i < path.n; i += 4) if (Math.hypot(path.px[i] - x, path.pz[i] - z) < path.pw[i] / 2 + r) return true;
  return false;
}
async function addProps(props) {
  const byKey = new Map();
  for (const p of props) { const k = p[0] + '/' + p[1]; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(p); }
  for (const list of byKey.values()) {
    const m = instanced(await loadModel(list[0][0], list[0][1]), list.length);
    list.forEach(([, , x, z, r, s], i) => { dummy.position.set(x, path.y, z); dummy.rotation.set(0, r, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    trackGroup.add(m);
  }
}

async function buildCircuit(opts) {
  const layout = generateLayout(opts.size);
  path = buildPath(layout);
  path.y = -1.0; // road surface height inside Racing Kit pieces
  path.pw = new Float32Array(path.n).fill(ROAD_W);
  groundInfo = { color: 0x5aa454, y: path.y - 0.03 };
  const types = { S: await loadModel('race', 'track-road-straight'), A: await loadModel('race', 'track-road-corner-large'), B: await loadModel('race', 'track-road-corner-large', true) };
  for (const t of ['S', 'A', 'B']) {
    const list = path.pieces.filter((p) => p.type === t);
    if (!list.length) continue;
    const m = instanced(types[t], list.length, false);
    list.forEach((p, i) => { dummy.position.set(p.x, 0, p.z); dummy.rotation.set(0, p.th, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    trackGroup.add(m);
  }
  const props = [];
  for (const [name, ox, s] of [['grandstand-cover', -4.6, 1.6], ['pitstop-garage-open', 4.6, 1.6]]) for (let k = 0; k < 3; k++) if (!nearRoad(ox, 2 + 4 * k, 1.4)) props.push(['race', name, ox, 2 + 4 * k, Math.PI / 2, s]);
  props.push(['race', 'overhead-arch-striped', 0, 6, 0, 1], ['race', 'gantry-lights', 0, 1, 0, 1]);
  const side = ['flag-green-tall', 'flag-yellow-tall', 'tent-open-square', 'lights-high', 'banners-green'];
  for (let i = 0; i < path.n; i += 90) for (const sg of [1, -1]) {
    const h = path.ph[i], x = path.px[i] + sg * 3.4 * Math.cos(h), z = path.pz[i] - sg * 3.4 * Math.sin(h);
    if (!nearRoad(x, z, 1.1) && rng() < 0.6) props.push(['race', side[Math.floor(rng() * side.length)], x, z, h + sg * Math.PI / 2, 1]);
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < path.n; i++) { minX = Math.min(minX, path.px[i]); maxX = Math.max(maxX, path.px[i]); minZ = Math.min(minZ, path.pz[i]); maxZ = Math.max(maxZ, path.pz[i]); }
  const trees = Number(opts.scenery);
  for (let k = 0, tries = 0; k < trees && tries < trees * 6; tries++) {
    const x = minX - 14 + rng() * (maxX - minX + 28), z = minZ - 14 + rng() * (maxZ - minZ + 28);
    if (nearRoad(x, z, 1.6)) continue;
    props.push(['race', rng() < 0.5 ? 'tree' : 'tree-tall', x, z, rng() * 6, 0.9 + rng() * 0.5]); k++;
  }
  await addProps(props);
  const pts = []; for (let i = 0; i < path.n; i += 8) pts.push([path.px[i], path.pz[i]]);
  return pts;
}

async function buildRoadTrack(style, opts) {
  path = buildCourse(style, opts.size);
  path.y = 0;
  const S = path.style;
  groundInfo = { color: S === 'island' ? 0x3a9fd0 : S === 'mountain' ? 0x4f9a4c : 0x5fae56, y: -0.4 };
  const sea = (x, z) => S === 'island' ? Math.hypot(x, z) > path.coastR(Math.atan2(z, x)) - 1
    : S === 'lake' ? Math.hypot(x, z) < path.lakeR(Math.atan2(z, x)) + 1.5
    : S === 'seaside' ? z < path.seaZ + 3 : false;
  if (S === 'island') {
    trackGroup.add(islandShape(path.coastR, 6, -0.3, 0x67c3e0)); // shallows
    trackGroup.add(islandShape(path.coastR, 2.5, -0.08, 0xe6d29a)); // beach
    trackGroup.add(islandShape(path.coastR, 0, -0.04, 0x63b05a)); // grass
  } else if (S === 'lake') {
    trackGroup.add(islandShape(path.lakeR, 1.5, -0.035, 0xe6d29a));
    trackGroup.add(islandShape(path.lakeR, 0, -0.03, 0x67c3e0));
    trackGroup.add(islandShape(path.lakeR, -4, -0.025, 0x3a9fd0));
  } else if (S === 'seaside') {
    const band = (z0, z1, y, color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, z1 - z0), new THREE.MeshLambertMaterial({ color }));
      m.rotation.x = -Math.PI / 2; m.position.set(0, y, (z0 + z1) / 2); m.receiveShadow = true; return m;
    };
    trackGroup.add(band(path.seaZ - 2000, path.seaZ - 3, -0.03, 0x3a9fd0), band(path.seaZ - 3, path.seaZ, -0.03, 0x67c3e0), band(path.seaZ, path.seaZ + 3, -0.03, 0xe6d29a));
  }
  trackGroup.add(roadMesh(path));

  // scenery area: around the road (or the whole island)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < path.n; i += 8) { x0 = Math.min(x0, path.px[i]); x1 = Math.max(x1, path.px[i]); z0 = Math.min(z0, path.pz[i]); z1 = Math.max(z1, path.pz[i]); }
  const pad = S === 'island' ? 28 : 18; x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;
  const props = [];
  const density = Number(opts.scenery) * Math.max(1, path.length / 450); // longer courses get more
  // a spot beside the road, `lo`–`hi` metres off its edge, or null if it's water or too close
  const beside = (lo, hi) => {
    const i = Math.floor(rng() * path.n), sg = rng() < 0.5 ? 1 : -1, h = path.ph[i], off = path.pw[i] / 2 + lo + rng() * (hi - lo);
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    return nearRoad(x, z, lo * 0.8) || sea(x, z) ? null : { x, z, i, sg, h };
  };
  // houses beside the road, facing it; a cluster of them forms a small town on one stretch
  const town = Math.floor(rng() * path.n), townLen = 200;
  for (let k = 0, tries = 0; k < density / (S === 'mountain' ? 20 : 10) && tries < 600; tries++) {
    const i = rng() < 0.6 ? (town + Math.floor(rng() * townLen)) % path.n : Math.floor(rng() * path.n);
    const sg = rng() < 0.5 ? 1 : -1, h = path.ph[i], off = path.pw[i] / 2 + 4.2;
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    if (nearRoad(x, z, 3.2) || sea(x, z) || sea(x + 3, z) || sea(x - 3, z) || sea(x, z + 3) || sea(x, z - 3)) continue;
    if (props.some((p) => p[0] === 'suburban' && Math.hypot(p[2] - x, p[3] - z) < 6.5)) continue;
    props.push(['suburban', 'building-type-' + 'abcdefkl'[Math.floor(rng() * 8)], x, z, h + (sg > 0 ? -Math.PI / 2 : Math.PI / 2), 5]); k++;
  }
  // vegetation and rocks: palms by the water, pines in the mountains, mixed elsewhere
  const pick = (x, z) => {
    const coastal = (S === 'island' && Math.hypot(x, z) > path.coastR(Math.atan2(z, x)) - 7) || (S === 'seaside' && z < path.seaZ + 12);
    if (coastal) return ['tree_palm', 'tree_palmTall', 'tree_palmBend', 'rock_largeA'][Math.floor(rng() * 4)];
    if (S === 'mountain') return ['tree_pineDefaultA', 'tree_pineDefaultA', 'tree_default', 'rock_tallA', 'rock_largeB'][Math.floor(rng() * 5)];
    return ['tree_default', 'tree_oak', 'tree_pineDefaultA', 'plant_bushLarge', 'rock_largeB'][Math.floor(rng() * 5)];
  };
  // most of it close to the road, where the camera looks; the rest fills the land around
  for (let k = 0, tries = 0; k < density && tries < density * 8; tries++) {
    let x, z;
    if (k % 5 < 3) { const b = beside(2, 16); if (!b) continue; ({ x, z } = b); }
    else { x = x0 + rng() * (x1 - x0); z = z0 + rng() * (z1 - z0); if (sea(x, z) || nearRoad(x, z, 1.5)) continue; }
    const m = pick(x, z), s = m.startsWith('plant') ? 4 : m.startsWith('rock') ? 2.6 : 3.2;
    props.push(['nature', m, x, z, rng() * 6, s * (0.8 + rng() * 0.5)]); k++;
  }
  // ground cover along the verges: flowers, grass, small bushes and rocks, logs and mushrooms
  const cover = S === 'mountain' ? ['grass_large', 'grass_large', 'rock_smallA', 'log', 'mushroom_redGroup', 'plant_bush', 'flower_purpleA']
    : ['flower_redA', 'flower_yellowA', 'flower_purpleA', 'grass_large', 'grass_large', 'plant_bush', 'rock_smallA'];
  for (let k = 0, tries = 0; k < path.length / 2.2 && tries < path.length * 2; tries++) {
    const b = beside(0.5, 7); if (!b) continue;
    const m = cover[Math.floor(rng() * cover.length)];
    props.push(['nature', m, b.x, b.z, rng() * 6, (m === 'log' ? 2.2 : m.startsWith('rock') ? 2.4 : 3.2) * (0.8 + rng() * 0.5)]); k++;
  }
  // guardrails on the outside of bends (mountain and coast roads), warning signs before hairpins
  const bend = (i) => { let dh = path.ph[(i + 12) % path.n] - path.ph[(i - 12 + path.n) % path.n]; return Math.atan2(Math.sin(dh), Math.cos(dh)) / 6; };
  if (S !== 'lake') {
    let lastSign = -999;
    for (let i = 0; i < path.n; i += 8) {
      const c = bend(i); if (Math.abs(c) < (S === 'mountain' ? 0.035 : 0.05)) continue;
      const h = path.ph[i], j = (i + 16) % path.n, ox = Math.cos(h), oz = -Math.sin(h);
      const sg = (path.px[j] - path.px[i]) * ox + (path.pz[j] - path.pz[i]) * oz > 0 ? -1 : 1; // the outside of the bend
      const off = path.pw[i] / 2 + 0.45, x = path.px[i] + sg * off * ox, z = path.pz[i] + sg * off * oz;
      if (!sea(x, z)) props.push(['race', 'guardrail-single', x, z, h - Math.PI / 2, 2.1]);
      if (Math.abs(c) > 0.075 && i - lastSign > 400) { // hairpin ahead: a sign 25 m before it
        const k = (i - 100 + path.n) % path.n, hk = path.ph[k], o2 = path.pw[k] / 2 + 1.2;
        const sx = path.px[k] + sg * o2 * Math.cos(hk), sz = path.pz[k] - sg * o2 * Math.sin(hk);
        if (!nearRoad(sx, sz, 0.8) && !sea(sx, sz)) { props.push(['roads', 'road-sign-warning', sx, sz, hk + Math.PI, 4]); lastSign = i; }
      }
    }
  }
  // street lamps: every ~28 m, more often through town; their heads light up at night
  path.lamps = [];
  for (let i = 0, side = 1; i < path.n; ) {
    const inTown = ((i - town + path.n) % path.n) < townLen;
    const h = path.ph[i], sg = (side = -side), off = path.pw[i] / 2 + 0.7;
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    if (!sea(x, z) && !nearRoad(x, z, 0.5) && Math.abs(bend(i)) < 0.05) {
      props.push(['roads', 'light-curved', x, z, Math.atan2(sg * Math.cos(h), -sg * Math.sin(h)), 6]);
      path.lamps.push({ x: x - sg * 1.15 * Math.cos(h), z: z + sg * 1.15 * Math.sin(h), y: 3.9 });
    }
    i += inTown ? 72 : 112;
  }
  // start gantry spanning the road
  props.push(['race', 'gantry-lights', path.px[0], path.pz[0], path.ph[0], Math.max(0.6, (path.pw[0] + 1.2) / 5)]);
  await addProps(props);
  if (S === 'island') { const pts = []; for (let i = 0; i < 120; i++) { const t = i / 120 * Math.PI * 2, r = path.coastR(t) + 2.5; pts.push([r * Math.cos(t), r * Math.sin(t)]); } return pts; }
  const pts = []; for (let i = 0; i < path.n; i += 8) pts.push([path.px[i], path.pz[i]]);
  return pts;
}

// Build a course. opts: { type: 'mountain'|'lake'|'island'|'seaside'|'circuit', size: 's'|'m'|'l'|'xl', scenery: number }
// Returns { group, path, framePts, ground: { color, y } }. path.px/pz/ph/pw are centreline samples
// every STEP metres (see courses.js: position, heading, road width); path.y is the road surface height.
export async function buildWorld(opts) {
  trackGroup = new THREE.Group();
  const framePts = opts.type === 'circuit' ? await buildCircuit(opts) : await buildRoadTrack(opts.type, opts);
  let wMin = Infinity, wMax = 0; for (let i = 0; i < path.n; i++) { wMin = Math.min(wMin, path.pw[i]); wMax = Math.max(wMax, path.pw[i]); }
  path.wideText = (wMin / CAR_W).toFixed(1) + '–' + (wMax / CAR_W).toFixed(1) + ' cars wide';
  return { group: trackGroup, path, framePts, ground: groundInfo };
}
export function disposeGroup(g) {
  g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
}
