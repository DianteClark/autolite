// Builds a whole course: road, terrain, water and scenery, as one THREE.Group.
import * as THREE from 'three';
import { rng } from './rng.js?v=20261205-153652';
import { ROAD_W, CAR_W, loadModel } from './models.js?v=20261205-153652';
import { buildCourse, roadMesh, islandShape, generateLayout, buildPath, inTunnel, inGap, STEP } from './courses.js?v=20261205-153652';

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
    const [kit, name] = list[0], S = path.style;
    const variant = kit === 'nature' && /^rock_/.test(name) && (S === 'desert' || S === 'snow') ? (S === 'desert' ? '~sand' : '~snow')
      : S === 'snow' && /^tree_pine(TallB|RoundC)/.test(name) ? '~frost' : '';
    const m = instanced(await loadModel(kit, name + variant), list.length); m.name = kit + '/' + name;
    const vary = kit === 'nature' && /tree|bush|plant|grass/.test(name), tint = new THREE.Color();
    list.forEach(([, , x, z, r, s, y], i) => {
      dummy.position.set(x, y ?? (path.y + heightAt(x, z)), z); dummy.rotation.set(0, r, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
      if (vary) { const v = 0.84 + rng() * 0.22; m.setColorAt(i, tint.setRGB(v * (0.94 + rng() * 0.1), v, v * (0.92 + rng() * 0.1))); } // no two trees quite the same shade
    });
    trackGroup.add(m);
  }
}

async function buildCircuit(opts) {
  const layout = generateLayout(opts.size);
  path = buildPath(layout);
  path.y = -1.0; path.style = 'circuit'; // road surface height inside Racing Kit pieces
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

// Look of each road style: ground colour, how the land rises away from the road, verge colour.
const LOOK = {
  mountain: { ground: 0x4f9a4c, alt: 0x3f8a42, rise: (d) => Math.min(Math.max(0, d - 5) * 0.2, 4.5) },
  touge: { ground: 0x4a9447, alt: 0x3c8340, rise: (d) => Math.min(Math.max(0, d - 5) * 0.22, 5) },
  forest: { ground: 0x3f8a42, alt: 0x356f38, rise: (d) => Math.min(Math.max(0, d - 6) * 0.08, 2) },
  snow: { ground: 0xe4ebf2, alt: 0xcfd9e4, rise: (d) => Math.min(Math.max(0, d - 5) * 0.2, 4.5) },
  desert: { ground: 0xd8ad72, alt: 0xc4925a, rise: (d) => Math.min(Math.max(0, d - 6) * 0.55, 5.5) }, // canyon walls
  seaside: { ground: 0x5fae56, alt: 0x529e4a, rise: (d) => Math.min(Math.max(0, d - 5) * 0.06, 1.5) },
  island: { ground: 0x63b05a, alt: 0x569f4e, rise: (d) => Math.min(Math.max(0, d - 5) * 0.05, 1.2) },
  lake: { ground: 0x5fae56, alt: 0x529e4a, rise: (d) => Math.min(Math.max(0, d - 6) * 0.08, 2) },
  city: { ground: 0x3c3f4a, alt: 0x464a56, rise: () => 0 },
  cliff: { ground: 0x7d9a5c, alt: 0x8c8676, rise: (d) => Math.min(Math.max(0, d - 4) * 0.5, 7) }, // steep rock faces inland
  harbour: { ground: 0x9a958a, alt: 0x8e897e, rise: () => 0 }, // concrete quays
};
let heightAt = () => 0; // ground height at (x, z), set per course
const seaRoad = (s) => s === 'seaside' || s === 'cliff' || s === 'harbour'; // roads with the sea along one side
async function buildRoadTrack(style, opts) {
  path = buildCourse(style, opts.size);
  path.y = 0;
  const S = path.style, look = LOOK[S], n = path.n, py = path.py;
  groundInfo = { color: S === 'island' || seaRoad(S) || S === 'lake' ? 0x3a9fd0 : look.ground, y: -1.6 };
  const sea = (x, z) => S === 'island' ? Math.hypot(x, z) > path.coastR(Math.atan2(z, x)) - 1
    : S === 'lake' ? Math.hypot(x, z) < path.lakeR(Math.atan2(z, x)) + 1.5
    : seaRoad(S) ? z < path.seaZ + 3 : false;
  if (S === 'island') {
    trackGroup.add(islandShape(path.coastR, 6, -0.3, 0x67c3e0)); // shallows
    trackGroup.add(islandShape(path.coastR, 2.5, -0.08, 0xe6d29a)); // beach
  } else if (S === 'lake') {
    trackGroup.add(islandShape(path.lakeR, 0, -0.03, 0x67c3e0));
    trackGroup.add(islandShape(path.lakeR, -4, -0.025, 0x3a9fd0));
  } else if (seaRoad(S)) {
    const band = (z0, z1, y, color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, z1 - z0), new THREE.MeshLambertMaterial({ color }));
      m.rotation.x = -Math.PI / 2; m.position.set(0, y, (z0 + z1) / 2); m.receiveShadow = true; return m;
    };
    trackGroup.add(band(path.seaZ - 2000, path.seaZ - 3, -0.03, 0x3a9fd0), band(path.seaZ - 3, path.seaZ + 1, -0.03, 0x67c3e0));
  }
  trackGroup.add(roadMesh(path));

  // ---- terrain: a height grid that meets the road and rises (or falls to the water) away from it ----
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i += 8) { x0 = Math.min(x0, path.px[i]); x1 = Math.max(x1, path.px[i]); z0 = Math.min(z0, path.pz[i]); z1 = Math.max(z1, path.pz[i]); }
  const pad = S === 'island' ? 28 : 22; x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;
  // the road's "natural" height: jumps and viaducts don't drag the land up with them
  const base = py.slice();
  const lifted = (i) => (path.jumps || []).some((j) => { const d = (i - j.crest + n) % n; return d < 30 / STEP || (n - d) < 18 / STEP; });
  for (let i = 0; i < n; i++) if (lifted(i)) base[i] = Math.min(base[i], base[(i - Math.round(18 / STEP) + n) % n]);
  if (S === 'city') { let lo = Infinity; for (let i = 0; i < n; i++) lo = Math.min(lo, py[i]); base.fill(lo); }
  const samp = []; for (let i = 0; i < n; i += 8) samp.push([path.px[i], path.pz[i], base[i], path.pw[i] / 2, i]);
  const gapAt = (path.jumps || []).map((j) => { const m = (j.crest + Math.round((j.end - j.crest + n) % n / 2)) % n; return [path.px[m], path.pz[m]]; });
  const ta = rng() * Math.PI * 2, tilt = S === 'mountain' || S === 'touge' || S === 'snow' || S === 'cliff' ? [Math.cos(ta) * 0.14, Math.sin(ta) * 0.14] : null, tcx = (x0 + x1) / 2, tcz = (z0 + z1) / 2;
  const G = 2.5, nx = Math.ceil((x1 - x0) / G) + 1, nz = Math.ceil((z1 - z0) / G) + 1;
  const H = new Float32Array(nx * nz);
  const groundH = (x, z) => {
    if (sea(x, z)) return -1.2;
    let wsum = 0, hsum = 0, dmin = Infinity;
    for (const [sx, sz, sh, hw] of samp) {
      const d = Math.hypot(sx - x, sz - z), e = Math.max(0, d - hw);
      if (e < dmin) dmin = e;
      if (e < 40) { const w = 1 / (e * e * e * e + 0.5); wsum += w; hsum += w * sh; }
    }
    let h = (wsum ? hsum / wsum : 0) - 0.07 + look.rise(dmin);
    if (tilt) h += Math.max(-6, Math.min(9, ((x - tcx) * tilt[0] + (z - tcz) * tilt[1]))) * Math.min(1, Math.max(0, dmin - 3) / 14); // a mountainside: up one way, down the other
    for (const [gx, gz] of gapAt) { const d = Math.hypot(gx - x, gz - z); if (d < 9) h = Math.min(h, -1.4 + d * 0.12); } // the ravine
    return h;
  };
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) H[iz * nx + ix] = groundH(x0 + ix * G, z0 + iz * G);
  heightAt = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / G)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / G));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, h = (a, b) => H[b * nx + a];
    return (h(ix, iz) * (1 - tx) + h(ix + 1, iz) * tx) * (1 - tz) + (h(ix, iz + 1) * (1 - tx) + h(ix + 1, iz + 1) * tx) * tz;
  };
  {
    const geo = new THREE.PlaneGeometry((nx - 1) * G, (nz - 1) * G, nx - 1, nz - 1).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c0 = new THREE.Color(look.ground), c1 = new THREE.Color(look.alt), sand = new THREE.Color(0xe6d29a), c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const ix = k % nx, iz = Math.floor(k / nx), x = x0 + ix * G, z = z0 + iz * G, h = H[iz * nx + ix];
      pos.setXYZ(k, x, h, z);
      c.copy(c0).lerp(c1, 0.5 + 0.5 * Math.sin(x * 0.13 + z * 0.07) * Math.cos(z * 0.11 - x * 0.05));
      if (h < 0.15 && (S === 'island' || S === 'seaside' || S === 'cliff' || S === 'lake') && sea(x + 4, z) + sea(x - 4, z) + sea(x, z + 4) + sea(x, z - 4)) c.lerp(sand, Math.min(1, (0.15 - h) * 2)); // beaches only by the water
      else if (h < -1 && tilt) c.lerp(new THREE.Color(0x3d7a3b), Math.min(1, (-1 - h) / 4)); // deeper valley grass
      col.set([c.r, c.g, c.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true; trackGroup.add(m);
  }
  // river through the ravine under the broken bridge
  for (const [gx, gz] of gapAt) {
    const w = new THREE.Mesh(new THREE.CircleGeometry(8, 24).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: S === 'desert' ? 0x4fa8c8 : 0x3a9fd0 }));
    w.position.set(gx, -0.9, gz); trackGroup.add(w);
  }
  // ---- structures: bridge pillars and skirts where the road is in the air, tunnel galleries ----
  const concrete = new THREE.MeshLambertMaterial({ color: S === 'desert' ? 0xb89068 : 0x8a8d98 });
  const boxes = []; // [x, y, z, sx, sy, sz, yaw]
  for (let i = 0; i < n; i += 20) {
    if (inGap(path, i)) continue;
    const x = path.px[i], z = path.pz[i], h = py[i] - heightAt(x, z);
    if (h > 1.0) for (const sg of [-1, 1]) {
      const o = path.pw[i] / 2 - 0.2, bx = x + sg * o * Math.cos(path.ph[i]), bz = z - sg * o * Math.sin(path.ph[i]), gy = heightAt(bx, bz);
      if (i % 40 === 0) boxes.push([bx, (gy + py[i]) / 2 - 0.1, bz, 0.35, py[i] - gy, 0.35, path.ph[i]]); // pillar
      boxes.push([bx, py[i] - 0.3, bz, 0.25, 0.5, 5.2, path.ph[i]]); // girder under the edge
    }
  }
  for (const j of path.jumps || []) for (const k of [j.crest, j.end]) { // the broken ends
    const x = path.px[k], z = path.pz[k];
    boxes.push([x, py[k] - 0.8, z, path.pw[k] + 1, 1.4, 0.6, path.ph[k]]);
  }
  if (boxes.length) {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), concrete, boxes.length);
    boxes.forEach(([x, y, z, sx, sy, sz, yaw], k) => { dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); });
    m.castShadow = true; m.receiveShadow = true; trackGroup.add(m);
  }
  path.lamps = [];
  for (const t of path.tunnels || []) {
    const wallM = new THREE.MeshLambertMaterial({ color: S === 'city' ? 0x5a5e6a : 0x7a6e62 });
    const roofM = new THREE.MeshLambertMaterial({ color: 0x2a2c34, transparent: true, opacity: 0.3, depthWrite: false });
    const len = (t.b - t.a + n) % n, segs = [];
    for (let k = 0; k <= len; k += 8) segs.push((t.a + k) % n);
    const strip = (offset, y0, y1, mat, roof = false) => {
      const pos = [];
      for (let k = 0; k + 1 < segs.length; k++) {
        const a = segs[k], b = segs[k + 1];
        const P = (i, o, y) => [path.px[i] + o * Math.cos(path.ph[i]), py[i] + y, path.pz[i] - o * Math.sin(path.ph[i])];
        const oa = roof ? -(path.pw[a] / 2 + 0.5) : offset(a), ob = roof ? -(path.pw[b] / 2 + 0.5) : offset(b);
        const qa = roof ? path.pw[a] / 2 + 0.5 : oa, qb = roof ? path.pw[b] / 2 + 0.5 : ob;
        const A = P(a, oa, roof ? y0 : y0), B = P(b, ob, roof ? y0 : y0), C = P(a, qa, y1), D = P(b, qb, y1);
        pos.push(...A, ...B, ...C, ...C, ...B, ...D);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; m.castShadow = !roof; m.receiveShadow = true; trackGroup.add(m);
    };
    // an open gallery: low walls, posts and roof beams you can see the cars through
    strip((i) => path.pw[i] / 2 + 0.4, 0, 0.6, wallM);
    strip((i) => -(path.pw[i] / 2 + 0.4), 0, 0.6, wallM);
    const parts = [];
    for (let k = 0; k <= len; k += 10) {
      const i = (t.a + k) % n, w = path.pw[i] / 2 + 0.4, h = path.ph[i];
      for (const sg of [-1, 1]) parts.push([path.px[i] + sg * w * Math.cos(h), py[i] + 1.25, path.pz[i] - sg * w * Math.sin(h), 0.28, 2.5, 0.28, h]);
      parts.push([path.px[i], py[i] + 2.55, path.pz[i], path.pw[i] + 1.1, 0.22, 0.5, h]);
    }
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), wallM, parts.length);
    parts.forEach(([x, y, z, sx, sy, sz, yaw], k) => { dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); pm.setMatrixAt(k, dummy.matrix); });
    pm.castShadow = true; trackGroup.add(pm);
    strip(null, 2.67, 2.67, roofM, true);
    for (const k of [t.a, t.b]) trackGroup.add((() => { // portals
      const g = new THREE.Mesh(new THREE.BoxGeometry(path.pw[k] + 2.2, 0.9, 0.9), wallM);
      g.position.set(path.px[k], py[k] + 2.75, path.pz[k]); g.rotation.y = path.ph[k]; g.castShadow = true; return g;
    })());
    for (let k = 0; k < len; k += 40) { const i = (t.a + k) % n; path.lamps.push({ x: path.px[i], z: path.pz[i], y: py[i] + 2.3, tunnel: true }); }
  }

  // ---- scenery ----
  const props = [];
  const density = Number(opts.scenery) * Math.max(1, path.length / 450) * (S === 'city' ? 0.4 : S === 'harbour' ? 0.12 : S === 'desert' ? 0.6 : S === 'forest' ? 2.2 : 1);
  const beside = (lo, hi) => {
    const i = Math.floor(rng() * n), sg = rng() < 0.5 ? 1 : -1, h = path.ph[i], off = path.pw[i] / 2 + lo + rng() * (hi - lo);
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    return nearRoad(x, z, lo * 0.8) || sea(x, z) || inTunnel(path, i) ? null : { x, z, i, sg, h };
  };
  // buildings beside the road: a small town of houses, or city blocks and towers
  const town = Math.floor(rng() * n), townLen = 200;
  const nBuild = S === 'city' ? path.length / 7 : S === 'desert' || S === 'harbour' ? 0 : S === 'forest' || S === 'cliff' ? 3 : density / (S === 'mountain' || S === 'touge' || S === 'snow' ? 20 : 10);
  for (let k = 0, tries = 0; k < nBuild && tries < 1500; tries++) {
    const i = S === 'city' ? Math.floor(rng() * n) : rng() < 0.6 ? (town + Math.floor(rng() * townLen)) % n : Math.floor(rng() * n);
    const sg = rng() < 0.5 ? 1 : -1, h = path.ph[i], off = path.pw[i] / 2 + (S === 'city' ? 5 + rng() * 8 : 4.2);
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    if (nearRoad(x, z, S === 'city' ? 4 : 3.2) || sea(x, z) || sea(x + 3, z) || sea(x - 3, z) || sea(x, z + 3) || sea(x, z - 3)) continue;
    if (props.some((p) => (p[0] === 'suburban' || p[0] === 'city') && Math.hypot(p[2] - x, p[3] - z) < (S === 'city' ? 7.5 : 6.5))) continue;
    if (S === 'city') { const tall = rng() < 0.35; props.push(['city', tall ? 'building-skyscraper-' + 'abc'[Math.floor(rng() * 3)] : 'building-' + 'acegj'[Math.floor(rng() * 5)], x, z, h + (sg > 0 ? -Math.PI / 2 : Math.PI / 2), tall ? 5.5 : 5.5]); }
    else props.push(['suburban', 'building-type-' + 'abcdefkl'[Math.floor(rng() * 8)], x, z, h + (sg > 0 ? -Math.PI / 2 : Math.PI / 2), 5]);
    k++;
  }
  const autumn = (S === 'mountain' || S === 'touge' || S === 'forest') && rng() < (S === 'forest' ? 0.2 : 0.45); // some mountain passes are in autumn colours
  path.autumn = autumn;
  const pick = (x, z) => {
    const coastal = (S === 'island' && Math.hypot(x, z) > path.coastR(Math.atan2(z, x)) - 7) || ((S === 'seaside' || S === 'cliff') && z < path.seaZ + 12);
    if (coastal) return ['tree_palm', 'tree_palmTall', 'tree_palmBend', 'tree_palmDetailedTall', 'tree_palmDetailedShort', 'rock_largeA'][Math.floor(rng() * 6)];
    if (autumn) return ['tree_default_fall', 'tree_oak_fall', 'tree_fat_fall', 'tree_cone_fall', 'tree_pineTallA', 'rock_tallA'][Math.floor(rng() * 6)];
    if (S === 'snow') return ['tree_pineTallA', 'tree_pineTallB', 'tree_pineRoundA', 'tree_pineRoundC', 'tree_pineDefaultA', 'rock_largeB'][Math.floor(rng() * 6)];
    if (S === 'forest') return ['tree_default', 'tree_oak', 'tree_fat_fall', 'tree_pineTallA', 'tree_pineRoundA', 'tree_default', 'plant_bushLarge'][Math.floor(rng() * 7)];
    if (S === 'mountain' || S === 'touge') return ['tree_pineDefaultA', 'tree_pineTallA', 'tree_pineRoundA', 'tree_default', 'rock_tallA', 'rock_largeB'][Math.floor(rng() * 6)];
    if (S === 'desert') return ['cactus_tall', 'cactus_short', 'rock_tallA', 'rock_tallB', 'rock_largeC', 'rock_tallA'][Math.floor(rng() * 6)];
    if (S === 'city' || S === 'harbour') return ['tree_default', 'plant_bushLarge'][Math.floor(rng() * 2)];
    if (S === 'cliff') return ['tree_pineDefaultA', 'tree_pineRoundA', 'rock_tallA', 'rock_largeB', 'rock_tallB', 'plant_bushLarge'][Math.floor(rng() * 6)];
    return ['tree_default', 'tree_oak', 'tree_pineDefaultA', 'plant_bushLarge', 'rock_largeB'][Math.floor(rng() * 5)];
  };
  for (let k = 0, tries = 0; k < density && tries < density * 8; tries++) {
    let x, z;
    if (k % 5 < 3) { const b = beside(2, 16); if (!b) continue; ({ x, z } = b); }
    else { x = x0 + rng() * (x1 - x0); z = z0 + rng() * (z1 - z0); if (sea(x, z) || nearRoad(x, z, 1.5)) continue; }
    const m = pick(x, z), s = m.startsWith('plant') ? 4 : m.startsWith('rock') ? 2.6 : m.startsWith('stone_tall') ? 4.5 : m.startsWith('cactus') ? 3.4 : m.includes('pineTall') ? 3.6 : 3.2;
    props.push(['nature', m, x, z, rng() * 6, s * (0.8 + rng() * 0.5)]); k++;
  }
  const cover = S === 'mountain' || S === 'touge' || S === 'forest' ? ['grass_large', 'grass_large', 'rock_smallA', 'log', 'mushroom_redGroup', 'plant_bush', 'flower_purpleA']
    : S === 'snow' ? ['rock_smallA', 'rock_smallA', 'log', 'plant_bush'] : S === 'desert' ? ['rock_smallA', 'cactus_short', 'rock_smallA'] : S === 'city' || S === 'harbour' ? ['plant_bush']
    : ['flower_redA', 'flower_yellowA', 'flower_purpleA', 'grass_large', 'grass_large', 'plant_bush', 'rock_smallA'];
  for (let k = 0, tries = 0; k < path.length / (S === 'city' ? 12 : S === 'harbour' ? 40 : 2.2) && tries < path.length * 2; tries++) {
    const b = beside(0.5, 7); if (!b) continue;
    const m = cover[Math.floor(rng() * cover.length)];
    props.push(['nature', m, b.x, b.z, rng() * 6, (m === 'log' ? 2.2 : m.startsWith('rock') ? 2.4 : 3.2) * (0.8 + rng() * 0.5)]); k++;
  }
  // guardrails on the outside of bends, warning signs before hairpins and the jump
  const bend = (i) => { let dh = path.ph[(i + 12) % n] - path.ph[(i - 12 + n) % n]; return Math.atan2(Math.sin(dh), Math.cos(dh)) / 6; };
  if (S !== 'lake') {
    let lastSign = -999;
    for (let i = 0; i < n; i += 8) {
      if (inTunnel(path, i) || inGap(path, i)) continue;
      const c = bend(i), high = py[i] - heightAt(path.px[i], path.pz[i]) > 0.8;
      if (Math.abs(c) < (S === 'mountain' || S === 'touge' || S === 'snow' ? 0.035 : 0.05) && !(high && S === 'city')) continue;
      const h = path.ph[i], j = (i + 16) % n, ox = Math.cos(h), oz = -Math.sin(h);
      const sides = high ? [-1, 1] : [(path.px[j] - path.px[i]) * ox + (path.pz[j] - path.pz[i]) * oz > 0 ? -1 : 1];
      for (const sg of sides) {
        const off = path.pw[i] / 2 + 0.45, x = path.px[i] + sg * off * ox, z = path.pz[i] + sg * off * oz;
        if (!sea(x, z)) props.push(['race', 'guardrail-single', x, z, h - Math.PI / 2, 2.1, py[i]]);
      }
      if (Math.abs(c) > 0.075 && i - lastSign > 400) {
        const sg = sides[0], k = (i - 100 + n) % n, hk = path.ph[k], o2 = path.pw[k] / 2 + 1.2;
        const sx = path.px[k] + sg * o2 * Math.cos(hk), sz = path.pz[k] - sg * o2 * Math.sin(hk);
        if (!nearRoad(sx, sz, 0.8) && !sea(sx, sz)) { props.push(['roads', 'road-sign-warning', sx, sz, hk + Math.PI, 4]); lastSign = i; }
      }
    }
  }
  for (const j of path.jumps || []) { // flags and barriers at the ramp
    for (const sg of [-1, 1]) {
      const k = (j.crest - 40 + n) % n, o = path.pw[k] / 2 + 0.9, h = path.ph[k];
      props.push(['race', 'flag-yellow-tall', path.px[k] + sg * o * Math.cos(h), path.pz[k] - sg * o * Math.sin(h), h, 1.4, py[k]]);
      const k2 = (j.crest - 200 + n) % n, h2 = path.ph[k2], o3 = path.pw[k2] / 2 + 1.2;
      props.push(['roads', 'road-sign-warning', path.px[k2] + sg * o3 * Math.cos(h2), path.pz[k2] - sg * o3 * Math.sin(h2), h2 + Math.PI, 4]);
    }
  }
  // street lamps: every ~28 m, more often through town and the city; lit at night and dusk
  for (let i = 0, side = 1; i < n; ) {
    const inTown = S === 'city' || S === 'harbour' || ((i - town + n) % n) < townLen;
    const h = path.ph[i], sg = (side = -side), off = path.pw[i] / 2 + 0.7;
    const x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
    if (!sea(x, z) && !nearRoad(x, z, 0.5) && Math.abs(bend(i)) < 0.05 && !inTunnel(path, i) && !inGap(path, i)) {
      props.push(['roads', 'light-curved', x, z, Math.atan2(sg * Math.cos(h), -sg * Math.sin(h)), 6, py[i]]);
      path.lamps.push({ x: x - sg * 1.15 * Math.cos(h), z: z + sg * 1.15 * Math.sin(h), y: py[i] + 3.9 });
    }
    i += inTown ? 72 : 112;
  }
  // ---- the start: grandstands, pit tents and flags along the start straight ----
  const facing = (h, sg) => Math.atan2(-sg * Math.cos(h), sg * Math.sin(h)); // turn a prop on side sg to face the road
  for (let k = -3; k <= 4; k++) {
    const i = (k * 28 + n) % n, h = path.ph[i];
    for (const sg of [-1, 1]) {
      const off = path.pw[i] / 2 + (k % 2 ? 3.4 : 3.0), x = path.px[i] + sg * off * Math.cos(h), z = path.pz[i] - sg * off * Math.sin(h);
      if (sea(x, z) || nearRoad(x, z, 2.2)) continue;
      const kind = sg < 0 ? (k === 0 || k === 1 ? 'grandstand-roof' : 'grandstand') : (k % 2 ? 'tent-open-wide' : 'pitstop-garage-open');
      props.push(['race', kind, x, z, facing(h, sg), 1.6]);
    }
    if (k === -3 || k === 4) for (const sg of [-1, 1]) { const o = path.pw[i] / 2 + 0.8; props.push(['race', 'flag-green', path.px[i] + sg * o * Math.cos(h), path.pz[i] - sg * o * Math.sin(h), h, 1.4, py[i]]); }
  }
  // ---- landmarks by place ----
  const scatter = (count, lo, hi, make) => { for (let k = 0, t = 0; k < count && t < count * 20; t++) { const b = beside(lo, hi); if (b) { make(b); k++; } } };
  if (S === 'lake') { // lilies on the water and a campsite on the shore
    for (let k = 0; k < 40; k++) { const t = rng() * Math.PI * 2, r = path.lakeR(t) - 3 - rng() * 8; props.push(['nature', rng() < 0.5 ? 'lily_large' : 'lily_small', r * Math.cos(t), r * Math.sin(t), rng() * 6, 3, -0.02]); }
    scatter(1, 6, 9, (b) => { props.push(['nature', 'tent_detailedOpen', b.x, b.z, rng() * 6, 4.5], ['nature', 'campfire_logs', b.x + 2, b.z + 1.5, 0, 3]); });
  }
  if (S === 'island' || S === 'seaside') { // beach umbrellas on the sand
    for (let k = 0, t = 0; k < 14 && t < 400; t++) {
      const x = x0 + rng() * (x1 - x0), z = z0 + rng() * (z1 - z0);
      const onBeach = S === 'island' ? Math.abs(Math.hypot(x, z) - path.coastR(Math.atan2(z, x)) - 0.6) < 1.4 : Math.abs(z - (path.seaZ + 1.5)) < 1.2;
      if (onBeach && !nearRoad(x, z, 2)) { props.push(['city', rng() < 0.5 ? 'detail-parasol-a' : 'detail-parasol-b', x, z, rng() * 6, 5, 0]); k++; }
    }
  }
  if (S === 'desert') scatter(4, 6, 14, (b) => { // ruins in the sand
    for (let k = 0; k < 3; k++) props.push(['nature', ['statue_obelisk', 'statue_column', 'statue_columnDamaged'][Math.floor(rng() * 3)], b.x + (rng() - 0.5) * 5, b.z + (rng() - 0.5) * 5, rng() * 6, 4 + rng() * 2]);
  });
  // start gantry spanning the road
  props.push(['race', 'gantry-lights', path.px[0], path.pz[0], path.ph[0], Math.max(0.6, (path.pw[0] + 1.2) / 5), py[0]]);
  if (S === 'harbour') { harbourDressing(nearRoad, sea, (x, z) => path.y + heightAt(x, z)); for (let k = 0; k < 10; k++) { const b = beside(3, 9); if (b) props.push(['car', ['truck', 'truck-flat', 'delivery'][k % 3], b.x, b.z, b.h + Math.PI / 2, 1, undefined]); } }
  await addProps(props);
  if (S === 'island') { const pts = []; for (let i = 0; i < 120; i++) { const t = i / 120 * Math.PI * 2, r = path.coastR(t) + 2.5; pts.push([r * Math.cos(t), r * Math.sin(t)]); } return pts; }
  const pts = []; for (let i = 0; i < n; i += 8) pts.push([path.px[i], path.pz[i]]);
  return pts;
}

// The harbour: container stacks in coloured rows and gantry cranes along the quay (built from boxes).
const CONTAINER_COLOURS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf39c12, 0x8e44ad, 0xd35400, 0x7f8c8d, 0x16a085];
function harbourDressing(nearRoadFn, seaFn, groundY) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < path.n; i += 8) { x0 = Math.min(x0, path.px[i]); x1 = Math.max(x1, path.px[i]); z0 = Math.min(z0, path.pz[i]); z1 = Math.max(z1, path.pz[i]); }
  const W = 5.2, H = 2.1, D = 2.1, boxes = [];
  for (let tries = 0; tries < 900 && boxes.length < 420; tries++) { // blocks of 2–4 rows, 2–3 high
    const bx = x0 - 15 + rng() * (x1 - x0 + 30), bz = z0 - 10 + rng() * (z1 - z0 + 25), rows = 2 + Math.floor(rng() * 3), cols = 1 + Math.floor(rng() * 3);
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push([bx + c * (W + 0.3), bz + r * (D + 0.25)]);
    if (cells.some(([x, z]) => nearRoadFn(x, z, 5.5) || seaFn(x, z - 3) || nearRoadFn(x + W / 2, z, 5) || nearRoadFn(x - W / 2, z, 5))) continue;
    if (boxes.some((b) => Math.abs(b[0] - bx) < (cols + 1) * W && Math.abs(b[2] - bz) < (rows + 1) * D)) continue;
    for (const [x, z] of cells) { const high = 1 + Math.floor(rng() * 3); for (let k = 0; k < high; k++) boxes.push([x, groundY(x, z) + H / 2 + k * H, z]); }
  }
  const geo = new THREE.BoxGeometry(W, H, D), mat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: ribTexture() });
  const m = new THREE.InstancedMesh(geo, mat, boxes.length), dummy = new THREE.Object3D(), col = new THREE.Color();
  boxes.forEach(([x, y, z], k) => { dummy.position.set(x, y, z); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); m.setColorAt(k, col.setHex(CONTAINER_COLOURS[Math.floor(rng() * CONTAINER_COLOURS.length)])); });
  m.castShadow = m.receiveShadow = true; m.name = 'harbour/containers'; trackGroup.add(m);
  // gantry cranes on the quay edge, booms reaching out over the water
  const steel = [new THREE.MeshLambertMaterial({ color: 0xf5c542 }), new THREE.MeshLambertMaterial({ color: 0xd8343c })];
  for (let k = 0, placed = 0; k < 40 && placed < 4; k++) {
    const x = x0 + rng() * (x1 - x0), z = path.seaZ + 5;
    if (nearRoadFn(x, z, 6) || nearRoadFn(x, z + 4, 6)) continue;
    const g = new THREE.Group(), mm = steel[placed % 2], y0 = groundY(x, z);
    const box = (w, h, d, px, py, pz) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mm); b.position.set(px, py, pz); b.castShadow = true; g.add(b); };
    for (const lx of [-2.4, 2.4]) for (const lz of [-1.8, 1.8]) box(0.5, 11, 0.5, lx, 5.5, lz);
    box(5.4, 0.6, 0.6, 0, 9, -1.8); box(5.4, 0.6, 0.6, 0, 9, 1.8); box(0.8, 0.8, 20, 0, 11.4, -5); box(3, 1.6, 2.4, 0, 12.4, 1.5);
    g.position.set(x, y0, z); trackGroup.add(g); placed++;
  }
}
function ribTexture() { // the corrugated side of a shipping container
  const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 32); g.fillStyle = 'rgba(0,0,0,0.18)'; for (let x = 0; x < 64; x += 6) g.fillRect(x, 0, 2, 32);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 30, 64, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Build a course. opts: { type: 'mountain'|'lake'|'island'|'seaside'|'circuit', size: 's'|'m'|'l'|'xl', scenery: number }
// Returns { group, path, framePts, ground: { color, y } }. path.px/pz/ph/pw are centreline samples
// every STEP metres (see courses.js: position, heading, road width); path.y is the road surface height.
export async function buildWorld(opts) {
  trackGroup = new THREE.Group(); heightAt = () => 0;
  const framePts = opts.type === 'circuit' ? await buildCircuit(opts) : await buildRoadTrack(opts.type, opts);
  let wMin = Infinity, wMax = 0; for (let i = 0; i < path.n; i++) { wMin = Math.min(wMin, path.pw[i]); wMax = Math.max(wMax, path.pw[i]); }
  path.wideText = (wMin / CAR_W).toFixed(1) + '–' + (wMax / CAR_W).toFixed(1) + ' cars wide';
  return { group: trackGroup, path, framePts, ground: groundInfo, heightAt };
}
export function disposeGroup(g) {
  g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
}
