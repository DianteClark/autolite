// Autolite stress test: procedural tracks (island public roads or a Racing Kit circuit), many
// instanced cars, a 3/4 isometric camera that frames the track and zooms in on overtakes, and a benchmark.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- sizes ----------
// Every car is scaled to the same width, CAR_W. Island roads vary from 1.1 to 3.5 cars wide;
// the Racing Kit circuit road is 3.68 m between its walls, which is 3.5 cars.
const ROAD_W = 3.68;
const CAR_W = ROAD_W / 3.5;
const MIN_CARS_WIDE = 1.1, MAX_CARS_WIDE = 3.5;

// ---------- models ----------
const KITS = {
  car: { dir: 'assets/models/car-kit/' },
  toy: { dir: 'assets/models/toy-car-kit/' },
  race: { dir: 'assets/models/racing-kit/' },
  suburban: { dir: 'assets/models/suburban/' },
  nature: { dir: 'assets/models/nature-kit/', flat: true }, // plain material colours, no texture
};
const CLASSES = {
  street: [['car', 'sedan'], ['car', 'hatchback-sports'], ['car', 'suv'], ['car', 'suv-luxury'], ['car', 'taxi'], ['car', 'police'], ['car', 'van'], ['car', 'truck'], ['car', 'truck-flat']],
  sport: [['car', 'race'], ['car', 'race-future'], ['car', 'sedan-sports'], ['car', 'hatchback-sports']],
  open: [['race', 'racer-blue'], ['race', 'racer-green'], ['race', 'racer-red'], ['race', 'racer-yellow']],
  toy: ['drag-racer', 'monster-truck', 'racer', 'racer-low', 'speedster', 'suv', 'truck', 'vintage-racer'].map((n) => ['toy', 'vehicle-' + n]),
  wild: [['car', 'ambulance'], ['car', 'firetruck'], ['car', 'garbage-truck'], ['car', 'delivery'], ['car', 'delivery-flat'], ['car', 'tractor'], ['car', 'tractor-police'], ['car', 'tractor-shovel']],
};
CLASSES.mixed = [...CLASSES.street, ...CLASSES.sport, ...CLASSES.open, ...CLASSES.toy, ...CLASSES.wild];
const CLASS_SPEED = { street: 9, sport: 13, open: 15, toy: 11, wild: 8, mixed: 11 };

const loader = new GLTFLoader();
const modelCache = new Map();
const materials = new Map();

// Load a GLB and flatten it into one geometry plus its kit's shared material.
async function loadModel(kit, name, mirror = false) {
  const key = kit + '/' + name + (mirror ? '#m' : '');
  if (modelCache.has(key)) return modelCache.get(key);
  const flat = !!KITS[kit].flat;
  const keep = flat ? ['position', 'normal', 'color'] : ['position', 'normal', 'uv'];
  const gltf = await loader.loadAsync(KITS[kit].dir + name + '.glb');
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  let srcMat = null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (flat) { // bake the material colour into vertex colours so one material serves the whole kit
      const c = o.material.color, n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
    parts.push(g);
    srcMat = srcMat || o.material;
  });
  const geo = mergeGeometries(parts);
  if (mirror) {
    geo.scale(-1, 1, 1);
    for (let i = 0; i < geo.attributes.position.count; i += 3) for (const at of Object.values(geo.attributes)) { // swap 2nd and 3rd vertex to fix winding
      for (let c = 0; c < at.itemSize; c++) { const t = at.array[(i + 1) * at.itemSize + c]; at.array[(i + 1) * at.itemSize + c] = at.array[(i + 2) * at.itemSize + c]; at.array[(i + 2) * at.itemSize + c] = t; }
    }
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  if (!materials.has(kit)) {
    const m = flat ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ map: srcMat.map });
    if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
    materials.set(kit, m);
  }
  const bb = geo.boundingBox;
  const model = { geo, mat: materials.get(kit), width: bb.max.x - bb.min.x };
  modelCache.set(key, model);
  return model;
}

// ---------- seeded random ----------
let seed = Number(new URLSearchParams(location.search).get('seed')) || (Date.now() % 100000);
function rng() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
const STEP = 0.25; // metres between centreline samples

// ---------- public-road courses ----------
// Inspired by mountain passes, lake loops, peninsulas and coastal highways. Every course is a
// closed loop so the field keeps lapping; widths drift between a one-lane squeeze and 3.5 cars.
const SCALE = { s: 0.6, m: 1, l: 1.6, xl: 2.4 };

// Turn a list of [x, z] control points into evenly spaced centreline samples. The curve is
// smoothed until its tightest bend is at least MIN_BEND metres, which removes kinks.
const MIN_BEND = 5;
function coarseMinBend(xs, zs) { // points are ~1 m apart; same measure as minBendRadius
  const n = xs.length; let minR = Infinity;
  const hd = (i) => { const j = (i + 1) % n; return Math.atan2(xs[j] - xs[i], zs[j] - zs[i]); };
  for (let i = 0; i < n; i++) {
    let dh = hd((i + 2) % n) - hd(i); dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    minR = Math.min(minR, 2 / Math.max(1e-6, Math.abs(dh)));
  }
  return minR;
}
function samplesFromControl(ctrl) {
  let curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const m = Math.max(40, Math.floor(curve.getLength()));
  const pts = curve.getSpacedPoints(m).slice(0, m);
  let xs = pts.map((v) => v.x), zs = pts.map((v) => v.z);
  for (let pass = 0; pass < 150 && coarseMinBend(xs, zs) < MIN_BEND + 0.5; pass++) {
    for (let it = 0; it < 4; it++) {
      const nx = xs.slice(), nz = zs.slice();
      for (let i = 0; i < m; i++) { const a = (i - 1 + m) % m, c = (i + 1) % m; nx[i] = (xs[a] + 2 * xs[i] + xs[c]) / 4; nz[i] = (zs[a] + 2 * zs[i] + zs[c]) / 4; }
      xs = nx; zs = nz;
    }
  }
  curve = new THREE.CatmullRomCurve3(xs.map((x, i) => new THREE.Vector3(x, 0, zs[i])), true, 'centripetal');
  const length = curve.getLength(), n = Math.floor(length / STEP);
  const fine = curve.getSpacedPoints(n);
  const px = new Float32Array(n), pz = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { px[i] = fine[i].x; pz[i] = fine[i].z; }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; ph[i] = Math.atan2(px[j] - px[i], pz[j] - pz[i]); }
  return { px, pz, ph, pw: new Float32Array(n), n, length: n * STEP };
}
function samplesFromPolar(rFn) {
  const ctrl = []; for (let i = 0; i < 160; i++) { const t = i / 160 * Math.PI * 2, r = rFn(t); ctrl.push([r * Math.cos(t), r * Math.sin(t)]); }
  return samplesFromControl(ctrl);
}
// Tightest bend radius, in metres.
function minBendRadius(p) {
  let minR = Infinity;
  for (let i = 0; i < p.n; i += 4) {
    const j = (i + 8) % p.n; let dh = p.ph[j] - p.ph[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    minR = Math.min(minR, 2 / Math.max(1e-6, Math.abs(dh)));
  }
  return minR;
}
// Parts of the road that are far apart along the route must not touch on the ground.
function roadClear(p) {
  const s = 4, gapAlong = 30 / STEP;
  for (let i = 0; i < p.n; i += s) for (let j = i + gapAlong; j < p.n; j += s) {
    if (p.n - j + i < gapAlong) break;
    if (Math.hypot(p.px[i] - p.px[j], p.pz[i] - p.pz[j]) < (p.pw[i] + p.pw[j]) / 2 + 2.5) return false;
  }
  return true;
}
// Smooth periodic noise in 0..1 along the route, pushed toward plateaus.
function widthNoise(n) {
  const k1 = 2 + Math.floor(rng() * 3), k2 = 5 + Math.floor(rng() * 5), p1 = rng() * 6.28, p2 = rng() * 6.28;
  return (i) => {
    const u = i / n * Math.PI * 2;
    let f = 0.5 + 0.5 * (0.65 * Math.sin(k1 * u + p1) + 0.35 * Math.sin(k2 * u + p2));
    f = Math.min(1, Math.max(0, (f - 0.2) / 0.6)); return f * f * (3 - 2 * f);
  };
}
function setWidths(p, minCars, maxCars, bias = null) {
  const f = widthNoise(p.n);
  const raw = new Float32Array(p.n);
  for (let i = 0; i < p.n; i++) {
    let t = f(i); if (bias) t = bias(i, t);
    raw[i] = minCars + (maxCars - minCars) * Math.min(1, Math.max(0, t));
  }
  const win = 60; // smooth over ~15 m so width changes read as tapers, not steps
  for (let i = 0; i < p.n; i++) {
    let s = 0; for (let k = -win; k <= win; k += 6) s += raw[(i + k + p.n) % p.n];
    p.pw[i] = CAR_W * s / (Math.floor(2 * win / 6) + 1);
  }
}
function polarWobble(R, amount) {
  const harm = []; let total = 0;
  for (let k = 2; k <= 8; k++) { const a = rng() * 0.2 / k; harm.push([k, a, rng() * Math.PI * 2]); total += a; }
  for (const h of harm) h[1] *= Math.min(1, amount / total);
  return (t) => { let r = R; for (const [k, a, ph] of harm) r += R * a * Math.sin(k * t + ph); return r; };
}
// A serpentine of hairpins starting at (x, z) and travelling along dir. Legs run `leg` metres
// to one side (negative = the other side), joined by half circles `gap` metres across.
// `count` should be even so the road comes back to its line.
function switchbacks(x, z, dir, count, leg, gap) {
  const dx = Math.cos(dir), dz = Math.sin(dir), nx = -dz, nz = dx, pts = [], r = gap / 2;
  const at = (a, o) => [x + dx * a + nx * o, z + dz * a + nz * o];
  for (let k = 0; k < count; k++) {
    const a = k * gap, o0 = k % 2 === 0 ? 0 : leg, o1 = k % 2 === 0 ? leg : 0, sg = Math.sign(o1 - o0);
    pts.push(at(a, o0 + (o1 - o0) * 0.2), at(a, o0 + (o1 - o0) * 0.8));
    for (let s = 1; s < 6; s++) { const ang = Math.PI * s / 6; pts.push(at(a + r - r * Math.cos(ang), o1 + sg * r * Math.sin(ang))); }
  }
  return pts;
}
// Smooth sum-of-sines wiggle of the given amplitude.
function wiggle(amp, scale) {
  const w = [0, 1, 2].map(() => [rng() * 2 * Math.PI, (0.5 + rng()) * 2 * Math.PI / (scale * (1 + rng()))]);
  return (x) => amp * (0.5 * Math.sin(w[0][1] * x + w[0][0]) + 0.3 * Math.sin(w[1][1] * x * 2.3 + w[1][0]) + 0.2 * Math.sin(w[2][1] * x * 4.1 + w[2][0]));
}
// Stadium-shaped loop: out along z = 0, a U-turn, back along z = D, a U-turn home. Each leg
// wiggles and can hold a run of hairpins that climbs away from the other leg.
function stadium(Lx, D, outAmp, backAmp, outPins, backPins) {
  const ctrl = [], wo = wiggle(outAmp, 40), wb = wiggle(backAmp, 30);
  const leg = (from, to, z0, w, pins, outward) => {
    const dir = Math.sign(to - from), pinAt = pins ? from + (to - from) * (0.35 + rng() * 0.2) : null;
    for (let x = from; dir > 0 ? x < to : x > to; x += dir * 9) {
      if (pinAt !== null && Math.abs(x - pinAt) < 4.5) {
        const zz = z0 + w(x);
        ctrl.push(...switchbacks(x, zz, dir > 0 ? 0 : Math.PI, pins, outward * 15, 13));
        x += dir * (pins * 13 + 4);
        continue;
      }
      ctrl.push([x, z0 + w(x)]);
    }
  };
  leg(0, Lx, 0, wo, outPins, -1); // outward from the loop is -z here
  for (let k = 1; k < 12; k++) { const t = -Math.PI / 2 + Math.PI * k / 12; ctrl.push([Lx + D / 2 * Math.cos(t), D / 2 + D / 2 * Math.sin(t)]); }
  leg(Lx, 0, D, wb, backPins, -1); // travelling -x, outward (+z) is the -normal side
  for (let k = 1; k < 12; k++) { const t = Math.PI / 2 + Math.PI * k / 12; ctrl.push([D / 2 * Math.cos(t), D / 2 + D / 2 * Math.sin(t)]); }
  return ctrl;
}

const COURSES = {
  // Coast road all the way round an island.
  island(sc) {
    const roadR = polarWobble(36 * sc, 0.4);
    const p = samplesFromPolar(roadR);
    setWidths(p, MIN_CARS_WIDE, MAX_CARS_WIDE);
    const q = rng() * 6.28;
    p.coastR = (t) => roadR(t) + 9 + 7 * (0.5 + 0.5 * Math.sin(3 * t + q)) + 3 * Math.sin(7 * t + q * 2);
    p.style = 'island';
    return p;
  },
  // Road around a lake, hills outside.
  lake(sc) {
    const roadR = polarWobble(34 * sc, 0.32);
    const p = samplesFromPolar(roadR);
    setWidths(p, MIN_CARS_WIDE, 2.6);
    const q = rng() * 6.28;
    p.lakeR = (t) => roadR(t) - 5 - 3 * (0.5 + 0.5 * Math.sin(4 * t + q));
    p.style = 'lake';
    return p;
  },
  // Climb one road with hairpins, come back down another: a narrow mountain pass.
  mountain(sc) {
    const p = samplesFromControl(stadium(120 * sc, 44 * sc, 5, 7, rng() < 0.5 ? 2 : 0, 2 + 2 * Math.floor(rng() * 2)));
    setWidths(p, MIN_CARS_WIDE, 2.2);
    p.style = 'mountain';
    return p;
  },
  // A wide coastal highway one way, a twisty inland road back.
  seaside(sc) {
    const D = 36 * sc;
    const p = samplesFromControl(stadium(160 * sc, D, 2, 7, 0, 2));
    let zMin = Infinity; for (let i = 0; i < p.n; i++) zMin = Math.min(zMin, p.pz[i]);
    setWidths(p, 1.2, MAX_CARS_WIDE, (i, t) => (p.pz[i] < zMin + D * 0.3 ? 0.85 + 0.15 * t : t * 0.55));
    p.seaZ = zMin - 7;
    p.style = 'seaside';
    return p;
  },
};
function buildCourse(style, sizeKey) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const p = COURSES[style](SCALE[sizeKey]);
    if (minBendRadius(p) >= MIN_BEND - 0.8 && roadClear(p)) return p;
  }
  return COURSES.island(SCALE[sizeKey]); // the polar island never crosses itself
}

// Road surface as one mesh: verge, edge lines, asphalt and a dashed centre line where it is wide.
function roadMesh(path) {
  const C = { verge: new THREE.Color(0xd8c08a), white: new THREE.Color(0xeeeef4), asphalt: new THREE.Color(0x4a4c5a), yellow: new THREE.Color(0xf5c542) };
  const pos = [], col = [];
  const every = 4; // one cross-section per metre
  const cross = (i) => {
    const hw = path.pw[i] / 2, wide = path.pw[i] >= 2.2 * CAR_W, dash = Math.floor(i * STEP / 1.5) % 2 === 0;
    return [[-hw - 0.5, -hw, C.verge], [-hw, -hw + 0.12, C.white], [-hw + 0.12, -0.07, C.asphalt], [-0.07, 0.07, wide && dash ? C.yellow : C.asphalt],
      [0.07, hw - 0.12, C.asphalt], [hw - 0.12, hw, C.white], [hw, hw + 0.5, C.verge]];
  };
  const pt = (i, o) => [path.px[i] + o * Math.cos(path.ph[i]), 0, path.pz[i] - o * Math.sin(path.ph[i])];
  for (let i = 0; i < path.n; i += every) {
    const j = (i + every) % path.n;
    const a = cross(i), b = cross(j);
    for (let s = 0; s < a.length; s++) {
      const p0 = pt(i, a[s][0]), p1 = pt(i, a[s][1]), q0 = pt(j, b[s][0]), q1 = pt(j, b[s][1]);
      pos.push(...p0, ...q0, ...p1, ...p1, ...q0, ...q1);
      for (let v = 0; v < 6; v++) col.push(a[s][2].r, a[s][2].g, a[s][2].b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}
function islandShape(rFn, extra, y, color) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 240; i++) { const t = i / 240 * Math.PI * 2, r = rFn(t) + extra; i ? shape.lineTo(r * Math.cos(t), -r * Math.sin(t)) : shape.moveTo(r * Math.cos(t), -r * Math.sin(t)); }
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true;
  return m;
}

// ---------- race circuit (Racing Kit pieces) ----------
// Target piece counts per size. A small random layout is found first, then stretched
// by adding straights in opposite-facing pairs, which keeps the loop closed.
const SIZES = { s: 14, m: 24, l: 38, xl: 56 };
function step(x, z, th, p) {
  const c = Math.cos(th), s = Math.sin(th);
  let lx = 0, lz = 4, dt = 0;
  if (p === 'A') { lx = -4; lz = 4; dt = -Math.PI / 2; }
  if (p === 'B') { lx = 4; lz = 4; dt = Math.PI / 2; }
  return [x + lx * c + lz * s, z - lx * s + lz * c, th + dt];
}
// Walk a layout: returns end position, heading per piece, and sample points for overlap checks.
function walk(seq) {
  let x = 0, z = 0, th = 0; const pts = [], heads = [];
  for (const p of seq) {
    heads.push(((Math.round(th / (Math.PI / 2)) % 4) + 4) % 4);
    const [nx, nz, nth] = step(x, z, th, p);
    const mx = (x + nx) / 2, mz = (z + nz) / 2;
    if (p === 'S') pts.push([x, z], [mx, mz]);
    else { // the corner's start and the middle of its arc
      pts.push([x, z], [x + ((p === 'A' ? -1 : 1) * 1.17) * Math.cos(th) + 2.83 * Math.sin(th), z - ((p === 'A' ? -1 : 1) * 1.17) * Math.sin(th) + 2.83 * Math.cos(th)]);
    }
    x = nx; z = nz; th = nth;
  }
  return { x, z, th, pts, heads };
}
function noOverlap(pts) {
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 1.9) return false;
  }
  return true;
}
function baseLayout() {
  for (let tries = 0; tries < 300000; tries++) {
    const n = 12 + Math.floor(rng() * 9);
    let seq = 'S';
    for (let i = 1; i < n; i++) { const r = rng(); seq += r < 0.45 ? 'S' : r < 0.78 ? 'A' : 'B'; }
    if (!seq.includes('B')) continue;
    const w = walk(seq);
    if (Math.abs(w.x) > 0.01 || Math.abs(w.z) > 0.01 || w.heads.length === 0) continue;
    if (((Math.round(w.th / (Math.PI / 2)) % 4) + 4) % 4 !== 0) continue;
    if (noOverlap(w.pts)) return seq;
  }
  return 'SSSSASSASSSSASSA';
}
function stretch(seq, target) {
  for (let tries = 0; seq.length < target && tries < 4000; tries++) {
    const { heads } = walk(seq);
    const i = Math.floor(rng() * seq.length);
    const opp = [];
    heads.forEach((h, j) => { if (h === (heads[i] + 2) % 4) opp.push(j); });
    if (!opp.length) continue;
    const j = opp[Math.floor(rng() * opp.length)];
    const [a, b] = i < j ? [i, j] : [j, i];
    const next = seq.slice(0, a) + 'S' + seq.slice(a, b) + 'S' + seq.slice(b);
    if (noOverlap(walk(next).pts)) seq = next;
  }
  return seq;
}
function generateLayout(sizeKey) {
  return { seq: stretch(baseLayout(), SIZES[sizeKey]), unit: 1 };
}
// Dense centreline samples (every STEP metres) for O(1) lookups.
function buildPath(layout) {
  const pts = []; const pieces = [];
  let x = 0, z = 0, th = 0;
  for (const p of layout.seq) {
    const c = Math.cos(th), s = Math.sin(th);
    if (p === 'S') {
      for (let k = 0; k < layout.unit; k++) {
        const ox = x + 4 * k * s, oz = z + 4 * k * c;
        pieces.push({ type: 'S', x: ox, z: oz, th });
        for (let d = 0; d < 4; d += STEP) pts.push([ox + d * s, oz + d * c, th]);
      }
    } else {
      const sg = p === 'A' ? -1 : 1;
      pieces.push({ type: p, x, z, th });
      const arc = 4 * Math.PI / 2;
      for (let d = 0; d < arc; d += STEP) {
        const ph = d / 4, lx = sg * (4 - 4 * Math.cos(ph)), lz = 4 * Math.sin(ph);
        pts.push([x + lx * c + lz * s, z - lx * s + lz * c, th + sg * ph]);
      }
    }
    [x, z, th] = step(x, z, th, p, layout.unit);
  }
  const n = pts.length;
  const px = new Float32Array(n), pz = new Float32Array(n), ph = new Float32Array(n);
  pts.forEach((p, i) => { px[i] = p[0]; pz[i] = p[1]; ph[i] = p[2]; });
  return { pieces, px, pz, ph, n, length: n * STEP };
}

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc9e8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x5a8a50, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// Grass or sea, depending on the course. Both sit a little below the road so they never
// share a plane with it (that was the flickering floor).
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
const VIEW_EL = 0.66; // camera elevation (radians); the yaw is chosen per course
const VIEW_DIR = new THREE.Vector3();
function setViewYaw(yaw) { VIEW_DIR.set(Math.sin(yaw) * Math.cos(VIEW_EL), Math.sin(VIEW_EL), Math.cos(yaw) * Math.cos(VIEW_EL)).normalize(); }
setViewYaw(0.61);
// Turn the camera so a long course runs up the (portrait) screen instead of across it.
function chooseYaw(pts) {
  let mx = 0, mz = 0; for (const [x, z] of pts) { mx += x; mz += z; } mx /= pts.length; mz /= pts.length;
  let cxx = 0, czz = 0, cxz = 0; for (const [x, z] of pts) { cxx += (x - mx) ** 2; czz += (z - mz) ** 2; cxz += (x - mx) * (z - mz); }
  const ang = 0.5 * Math.atan2(2 * cxz, cxx - czz), tr = cxx + czz, det = cxx * czz - cxz * cxz;
  const l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
  if (l1 < 1.6 * l2) { setViewYaw(0.61); return; } // roughly round: keep the default angle
  setViewYaw(Math.atan2(Math.cos(ang), Math.sin(ang)) + 0.35); // slight angle keeps it isometric
}

let trackGroup = null, carMeshes = [], path = null, bounds = null;
const cam = { fx: 0, fz: 0, zoom: 1, tx: 0, tz: 0, tzoom: 1, focusCar: -1, until: 0, nextEvent: 0 };

function setSize() {
  const res = Number(ui.res.value);
  renderer.setPixelRatio(res === 2 ? Math.min(devicePixelRatio, 3) : res);
  renderer.setSize(innerWidth, innerHeight);
}
// Fit a set of ground points (x, z) into the screen.
function frameTrack(pts) {
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), VIEW_DIR).normalize();
  const up = new THREE.Vector3().crossVectors(VIEW_DIR, right);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, sx = 0, sz = 0;
  const p = new THREE.Vector3();
  for (const [x, z] of pts) {
    p.set(x, path.y, z); const u = p.dot(right), v = p.dot(up);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); sx += x; sz += z;
  }
  bounds = { cx: sx / pts.length, cz: sz / pts.length, w: u1 - u0 + 6, h: v1 - v0 + 6 };
}
let visibleH = innerHeight; // screen height not covered by the settings panel
function measureView() {
  const panel = document.getElementById('panel');
  visibleH = panel.classList.contains('hidden') ? innerHeight : Math.max(160, panel.getBoundingClientRect().top);
}
function applyCamera() {
  // world units per screen pixel so the track fits the visible area, centred in it
  const wpp = Math.max(bounds.w / innerWidth, bounds.h / visibleH) / cam.zoom;
  camera.left = -innerWidth / 2 * wpp; camera.right = innerWidth / 2 * wpp;
  camera.top = visibleH / 2 * wpp; camera.bottom = -(innerHeight - visibleH / 2) * wpp;
  camera.updateProjectionMatrix();
  const target = new THREE.Vector3(cam.fx, path.y, cam.fz);
  camera.position.copy(target).addScaledVector(VIEW_DIR, 1500);
  camera.lookAt(target);
}

const dummy = new THREE.Object3D();
function instanced(model, count, cast = true) {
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

async function buildCircuit() {
  const layout = generateLayout(ui.size.value);
  path = buildPath(layout);
  path.y = -1.0; // road surface height inside Racing Kit pieces
  path.pw = new Float32Array(path.n).fill(ROAD_W);
  ground.material.color.set(0x5aa454); ground.position.y = path.y - 0.03;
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
  const trees = Number(ui.scenery.value);
  for (let k = 0, tries = 0; k < trees && tries < trees * 6; tries++) {
    const x = minX - 14 + rng() * (maxX - minX + 28), z = minZ - 14 + rng() * (maxZ - minZ + 28);
    if (nearRoad(x, z, 1.6)) continue;
    props.push(['race', rng() < 0.5 ? 'tree' : 'tree-tall', x, z, rng() * 6, 0.9 + rng() * 0.5]); k++;
  }
  await addProps(props);
  const pts = []; for (let i = 0; i < path.n; i += 8) pts.push([path.px[i], path.pz[i]]);
  return pts;
}

async function buildRoadTrack(style) {
  path = buildCourse(style, ui.size.value);
  path.y = 0;
  const S = path.style;
  ground.position.y = -0.4;
  ground.material.color.set(S === 'island' ? 0x3a9fd0 : S === 'mountain' ? 0x4f9a4c : 0x5fae56);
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
  const density = Number(ui.scenery.value);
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
  for (let k = 0, tries = 0; k < density && tries < density * 8; tries++) {
    const x = x0 + rng() * (x1 - x0), z = z0 + rng() * (z1 - z0);
    if (sea(x, z) || nearRoad(x, z, 1.5)) continue;
    const m = pick(x, z), s = m.startsWith('plant') ? 4 : m.startsWith('rock') ? 2.6 : 3.2;
    props.push(['nature', m, x, z, rng() * 6, s * (0.8 + rng() * 0.5)]); k++;
  }
  // start gantry spanning the road
  props.push(['race', 'gantry-lights', path.px[0], path.pz[0], path.ph[0], Math.max(0.6, (path.pw[0] + 1.2) / 5)]);
  await addProps(props);
  if (S === 'island') { const pts = []; for (let i = 0; i < 120; i++) { const t = i / 120 * Math.PI * 2, r = path.coastR(t) + 2.5; pts.push([r * Math.cos(t), r * Math.sin(t)]); } return pts; }
  const pts = []; for (let i = 0; i < path.n; i += 8) pts.push([path.px[i], path.pz[i]]);
  return pts;
}

async function buildTrack() {
  N = 0; // pause cars while the track changes
  if (trackGroup) { scene.remove(trackGroup); trackGroup.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
  trackGroup = new THREE.Group();
  const pts = ui.type.value === 'circuit' ? await buildCircuit() : await buildRoadTrack(ui.type.value);
  scene.add(trackGroup);
  chooseYaw(pts);
  frameTrack(pts);
  cam.fx = cam.tx = bounds.cx; cam.fz = cam.tz = bounds.cz; cam.zoom = cam.tzoom = 1;
  const r = Math.max(...pts.map(([x, z]) => Math.hypot(x - bounds.cx, z - bounds.cz))) + 10;
  sun.position.set(bounds.cx + 40, 80, bounds.cz + 25); sun.target.position.set(bounds.cx, 0, bounds.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
  let wMin = Infinity, wMax = 0; for (let i = 0; i < path.n; i++) { wMin = Math.min(wMin, path.pw[i]); wMax = Math.max(wMax, path.pw[i]); }
  path.wideText = (wMin / CAR_W).toFixed(1) + '–' + (wMax / CAR_W).toFixed(1) + ' cars wide';
}

// ---------- cars ----------
let N = 0, carD, carLane, carLat, carTarget, carV, carBase, carModel, carIndex, order, carScale = [];
let buildId = 0;
const LANES = [-1.1, 0, 1.1];
async function buildCars() {
  const id = ++buildId;
  const pool = CLASSES[ui.cls.value];
  const models = await Promise.all(pool.map(([k, n]) => loadModel(k, n)));
  if (id !== buildId || !path) return; // a newer rebuild started while models loaded
  for (const m of carMeshes) { scene.remove(m); m.dispose(); }
  carMeshes = [];
  const n = Number(ui.count.value);
  carScale = models.map((m) => CAR_W / m.width);
  const counts = pool.map((_, i) => Math.floor(n / pool.length) + (i < n % pool.length ? 1 : 0));
  carMeshes = models.map((m, i) => { const im = instanced(m, Math.max(1, counts[i])); im.count = counts[i]; im.frustumCulled = false; scene.add(im); return im; });
  carD = new Float32Array(n); carLane = new Float32Array(n); carLat = new Float32Array(n); carTarget = new Float32Array(n);
  carV = new Float32Array(n); carBase = new Float32Array(n); carModel = new Uint16Array(n); carIndex = new Uint32Array(n);
  order = new Uint32Array(n);
  const used = new Array(pool.length).fill(0);
  const spacing = Math.max(path.length / n, 0.05);
  const base = CLASS_SPEED[ui.cls.value];
  for (let i = 0; i < n; i++) {
    const mi = i % pool.length;
    carModel[i] = mi; carIndex[i] = used[mi]++;
    carD[i] = (path.length - i * spacing * 0.999 + path.length * 10) % path.length;
    carLane[i] = carTarget[i] = carLat[i] = LANES[i % 3];
    carBase[i] = base * (0.88 + rng() * 0.24); carV[i] = carBase[i];
    order[i] = i;
  }
  N = n;
  cam.focusCar = -1;
  applyShadows();
}
function applyShadows() {
  const on = ui.shadows.value === '1';
  renderer.shadowMap.enabled = on; sun.castShadow = on;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
}

// Room either side of the centre line for a car's centre at sample idx (and a little ahead).
function freeHalf(idx) {
  const a = path.pw[idx], b = path.pw[(idx + 12) % path.n];
  return Math.max(0, Math.min(a, b) / 2 - CAR_W / 2);
}
function updateCars(dt, now) {
  const L = path.length, near = CAR_W * 0.85;
  // sort by distance so each car only checks its neighbours ahead
  order.sort((a, b) => carD[a] - carD[b]);
  for (let k = 0; k < N; k++) {
    const i = order[k];
    const idx = Math.floor(carD[i] / STEP) % path.n;
    const hf = freeHalf(idx);
    const want = Math.max(-hf, Math.min(hf, carTarget[i]));
    let blocked = false;
    for (let j = 1; j <= 3 && j < N; j++) {
      const o = order[(k + j) % N];
      const gap = (carD[o] - carD[i] + L) % L;
      if (gap > 3) break;
      if (Math.abs(carLat[o] - want) < near) {
        // try the neighbouring lanes that fit the road here, in random order
        const options = LANES.filter((l) => Math.abs(Math.abs(l - carTarget[i]) - 1.1) < 0.01 && Math.abs(l) <= hf + 0.01);
        if (rng() < 0.5) options.reverse();
        let other = null;
        for (const cand of options) {
          let free = true;
          for (let q = -3; q <= 4; q++) {
            const c = order[(k + q + N) % N];
            if (c !== i && Math.abs(carLat[c] - cand) < near && Math.abs(((carD[c] - carD[i] + L * 1.5) % L) - L / 2) < 2.4) { free = false; break; }
          }
          if (free) { other = cand; break; }
        }
        if (other !== null) {
          carTarget[i] = other;
          if (ui.cam.value === 'auto' && now > cam.nextEvent && cam.focusCar < 0) { // key moment: zoom on this overtake
            cam.focusCar = i; cam.until = now + 2600; cam.nextEvent = now + 5200;
            banner('Overtake!');
          }
        } else { blocked = true; carV[i] = Math.max(Math.min(carV[o], carV[i]), carV[i] - 12 * dt); }
        break;
      }
    }
    if (!blocked) carV[i] = Math.min(carBase[i], carV[i] + 4 * dt);
    carD[i] = (carD[i] + carV[i] * dt) % L;
    carLane[i] += Math.sign(carTarget[i] - carLane[i]) * Math.min(Math.abs(carTarget[i] - carLane[i]), 2.2 * dt);
    // squeeze toward the centre where the road narrows
    const lat = Math.max(-hf, Math.min(hf, carLane[i]));
    carLat[i] += Math.sign(lat - carLat[i]) * Math.min(Math.abs(lat - carLat[i]), 3 * dt);
    const h = path.ph[idx];
    const steer = (lat - carLat[i]) * 0.35;
    dummy.position.set(path.px[idx] + carLat[i] * Math.cos(h), path.y, path.pz[idx] - carLat[i] * Math.sin(h));
    dummy.rotation.set(0, h - steer, 0);
    dummy.scale.setScalar(carScale[carModel[i]]);
    dummy.updateMatrix();
    carMeshes[carModel[i]].setMatrixAt(carIndex[i], dummy.matrix);
  }
  for (const m of carMeshes) m.instanceMatrix.needsUpdate = true;
}

function updateCamera(dt, now) {
  if (cam.focusCar >= 0 && now < cam.until) {
    const idx = Math.floor(carD[cam.focusCar] / STEP) % path.n;
    cam.tx = path.px[idx]; cam.tz = path.pz[idx]; cam.tzoom = 3.2;
  } else {
    cam.focusCar = -1; cam.tx = bounds.cx; cam.tz = bounds.cz; cam.tzoom = 1;
  }
  const k = 1 - Math.exp(-dt * 3.5);
  cam.fx += (cam.tx - cam.fx) * k; cam.fz += (cam.tz - cam.fz) * k; cam.zoom += (cam.tzoom - cam.zoom) * k;
  applyCamera();
}

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
const ui = { type: $('type'), cls: $('cls'), count: $('count'), size: $('size'), scenery: $('scenery'), shadows: $('shadows'), res: $('res'), cam: $('cam') };
let bannerTimer = 0;
function banner(t) { const b = $('banner'); b.textContent = t; b.style.display = 'block'; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => (b.style.display = 'none'), 1200); }
$('toggle').onclick = () => { $('panel').classList.toggle('hidden'); measureView(); };
ui.cls.onchange = ui.count.onchange = () => buildCars();
ui.type.onchange = ui.size.onchange = ui.scenery.onchange = $('newtrack').onclick = async () => { await buildTrack(); await buildCars(); };
ui.shadows.onchange = applyShadows;
ui.res.onchange = setSize;
addEventListener('resize', () => { setSize(); measureView(); });

// ---------- loop + stats ----------
let last = performance.now(), acc = 0, frames = 0, fps = 0, ms = 0;
let bench = null;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (path && N) { updateCars(dt, now); updateCamera(dt, now); }
  renderer.render(scene, camera);
  frames++; acc += dt * 1000;
  if (acc >= 500) {
    fps = frames * 1000 / acc; ms = acc / frames; frames = 0; acc = 0;
    const info = renderer.info.render;
    $('fps').textContent = fps.toFixed(0);
    $('stats').innerHTML = `${ms.toFixed(1)} ms/frame<br>${N} cars · ${ui.cls.value}<br>${info.calls} draw calls<br>${(info.triangles / 1000).toFixed(0)}k triangles<br>track ${path ? path.length.toFixed(0) : 0} m<br>${path && path.wideText ? path.wideText : ''}`;
    if (bench) benchTick();
  }
  requestAnimationFrame(loop);
}

// Benchmark: double the car count until the frame rate drops below 30.
const BENCH_COUNTS = [50, 100, 250, 500, 1000, 2000, 5000, 10000];
function benchTick() {
  bench.samples.push(fps);
  if (bench.samples.length < 5) return; // ~2.5 s per step (first sample discarded)
  const avg = bench.samples.slice(1).reduce((a, b) => a + b, 0) / (bench.samples.length - 1);
  bench.rows.push([BENCH_COUNTS[bench.step], avg]);
  $('result').textContent = 'cars    fps\n' + bench.rows.map(([c, f]) => `${String(c).padEnd(7)} ${f.toFixed(0)}`).join('\n');
  bench.step++;
  if (avg < 30 || bench.step >= BENCH_COUNTS.length) {
    const ok60 = bench.rows.filter(([, f]) => f >= 55).pop(), ok30 = bench.rows.filter(([, f]) => f >= 30).pop();
    $('result').textContent += `\n\nSmooth (55+ fps): ${ok60 ? ok60[0] + ' cars' : 'under 50 cars'}\nPlayable (30+ fps): ${ok30 ? ok30[0] + ' cars' : 'under 50 cars'}\n${navigator.userAgent}`;
    bench = null; $('bench').disabled = false; $('bench').textContent = 'Run benchmark';
    return;
  }
  setBenchCount();
}
function setBenchCount() { ui.count.value = String(BENCH_COUNTS[bench.step]); bench.samples = []; buildCars(); }
$('bench').onclick = () => {
  bench = { step: 0, rows: [], samples: [] };
  $('bench').disabled = true; $('bench').textContent = 'Benchmarking…';
  ui.cam.value = 'track';
  setBenchCount();
};

setSize();
await buildTrack();
await buildCars();
requestAnimationFrame(loop);
