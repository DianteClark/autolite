// Autolite stress test: procedural circuit from Kenney Racing Kit pieces, many instanced cars,
// a 3/4 isometric camera that frames the track and zooms in on overtakes, and a benchmark.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- models ----------
const BASE = 0.7; // Car Kit cars at 0.7 fit two abreast on a 4 m track
const KITS = {
  car: { dir: 'assets/models/car-kit/', scale: BASE },
  toy: { dir: 'assets/models/toy-car-kit/', scale: BASE * 2.9 },
  race: { dir: 'assets/models/racing-kit/', scale: BASE * 2.3 },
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
  const gltf = await loader.loadAsync(KITS[kit].dir + name + '.glb');
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  let srcMat = null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    parts.push(g.index ? g : g.toNonIndexed());
    srcMat = srcMat || o.material;
  });
  let geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  if (mirror) {
    geo.scale(-1, 1, 1);
    const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i += 3) for (const at of [pos, nor, uv]) { // swap 2nd and 3rd vertex to fix winding
      for (let c = 0; c < at.itemSize; c++) { const t = at.array[(i + 1) * at.itemSize + c]; at.array[(i + 1) * at.itemSize + c] = at.array[(i + 2) * at.itemSize + c]; at.array[(i + 2) * at.itemSize + c] = t; }
    }
  }
  geo.computeBoundingSphere();
  if (!materials.has(kit)) {
    const m = new THREE.MeshLambertMaterial({ map: srcMat.map });
    if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
    materials.set(kit, m);
  }
  const model = { geo, mat: materials.get(kit) };
  modelCache.set(key, model);
  return model;
}

// ---------- seeded random ----------
let seed = Number(new URLSearchParams(location.search).get('seed')) || (Date.now() % 100000);
function rng() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

// ---------- track generation ----------
// Pieces: S = straight (4 m), A = large corner one way, B = the same corner mirrored.
const SIZES = { s: [10, 16, 1], m: [18, 28, 1], l: [16, 24, 2], xl: [18, 26, 3] };
function step(x, z, th, p, unit) {
  const c = Math.cos(th), s = Math.sin(th);
  let lx = 0, lz = 4 * unit, dt = 0;
  if (p === 'A') { lx = -4; lz = 4; dt = -Math.PI / 2; }
  if (p === 'B') { lx = 4; lz = 4; dt = Math.PI / 2; }
  return [x + lx * c + lz * s, z - lx * s + lz * c, th + dt];
}
function generateLayout(sizeKey) {
  const [minN, maxN, unit] = SIZES[sizeKey];
  for (let tries = 0; tries < 300000; tries++) {
    const n = minN + Math.floor(rng() * (maxN - minN + 1));
    let seq = 'S';
    for (let i = 1; i < n; i++) { const r = rng(); seq += r < 0.45 ? 'S' : r < 0.78 ? 'A' : 'B'; }
    if ((seq.match(/B/g) || []).length < 1) continue;
    let x = 0, z = 0, th = 0; const pts = [];
    for (const p of seq) {
      const [nx, nz, nth] = step(x, z, th, p, unit);
      pts.push([x, z], [(x + nx) / 2 + (p === 'S' ? 0 : (p === 'A' ? -1 : 1) * 0.9 * Math.cos(th)), (z + nz) / 2]);
      x = nx; z = nz; th = nth;
    }
    if (Math.abs(x) > 0.01 || Math.abs(z) > 0.01) continue;
    if (Math.round(th / (Math.PI / 2)) % 4 !== 0) continue;
    let ok = true;
    for (let i = 0; i < pts.length && ok; i++) for (let j = i + 1; j < pts.length; j++) {
      if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 1.9) { ok = false; break; }
    }
    if (ok) return { seq, unit };
  }
  const a = 'S'.repeat(4), b = 'S'.repeat(2);
  return { seq: a + 'A' + b + 'A' + a + 'A' + b + 'A', unit };
}

// Dense centreline samples (every STEP metres) for O(1) lookups.
const STEP = 0.25;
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
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -1.0; ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 1500);
const VIEW_DIR = new THREE.Vector3(Math.sin(0.61) * Math.cos(0.66), Math.sin(0.66), Math.cos(0.61) * Math.cos(0.66)).normalize();

let trackGroup = null, carMeshes = [], path = null, bounds = null;
const cam = { fx: 0, fz: 0, zoom: 1, tx: 0, tz: 0, tzoom: 1, focusCar: -1, until: 0, nextEvent: 0 };

function setSize() {
  const res = Number(ui.res.value);
  renderer.setPixelRatio(res === 2 ? Math.min(devicePixelRatio, 3) : res);
  renderer.setSize(innerWidth, innerHeight);
}
function frameTrack() {
  // Fit the track's projected bounds into the screen.
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), VIEW_DIR).normalize();
  const up = new THREE.Vector3().crossVectors(VIEW_DIR, right);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < path.n; i += 8) {
    const p = new THREE.Vector3(path.px[i], -0.7, path.pz[i]);
    const u = p.dot(right), v = p.dot(up);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const cx = (path.px.reduce((a, b) => a + b, 0)) / path.n, cz = (path.pz.reduce((a, b) => a + b, 0)) / path.n;
  bounds = { cx, cz, w: u1 - u0 + 8, h: v1 - v0 + 8 };
}
function applyCamera() {
  const aspect = innerWidth / innerHeight;
  const half = Math.max(bounds.w / aspect, bounds.h) / 2 / cam.zoom;
  camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
  camera.updateProjectionMatrix();
  const target = new THREE.Vector3(cam.fx, -0.7, cam.fz);
  camera.position.copy(target).addScaledVector(VIEW_DIR, 200);
  camera.lookAt(target);
}

const dummy = new THREE.Object3D();
function instanced(model, count, cast = true) {
  const m = new THREE.InstancedMesh(model.geo, model.mat, count);
  m.castShadow = cast; m.receiveShadow = true;
  return m;
}

async function buildTrack() {
  N = 0; // pause cars while the track changes
  if (trackGroup) { scene.remove(trackGroup); trackGroup.traverse((o) => o.isInstancedMesh && o.dispose()); }
  const layout = generateLayout(ui.size.value);
  path = buildPath(layout);
  trackGroup = new THREE.Group();
  const types = { S: await loadModel('race', 'track-road-straight'), A: await loadModel('race', 'track-road-corner-large'), B: await loadModel('race', 'track-road-corner-large', true) };
  for (const t of ['S', 'A', 'B']) {
    const list = path.pieces.filter((p) => p.type === t);
    if (!list.length) continue;
    const m = instanced(types[t], list.length, false);
    list.forEach((p, i) => { dummy.position.set(p.x, 0, p.z); dummy.rotation.set(0, p.th, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    trackGroup.add(m);
  }
  // scenery
  const near = (x, z, r) => { for (let i = 0; i < path.n; i += 4) if (Math.hypot(path.px[i] - x, path.pz[i] - z) < r) return true; return false; };
  const props = [];
  const startProps = [['grandstand-cover', -4.6, 1.6, Math.PI / 2], ['pitstop-garage-open', 4.6, 1.6, Math.PI / 2]];
  for (const [name, ox, s, r] of startProps) for (let k = 0; k < 3; k++) if (!near(ox, 2 + 4 * k, 3.2)) props.push([name, ox, 2 + 4 * k, r, s]);
  props.push(['overhead-arch-striped', 0, 6, 0, 1], ['gantry-lights', 0, 1, 0, 1]);
  const side = ['flag-green-tall', 'flag-yellow-tall', 'tent-open-square', 'lights-high', 'banners-green'];
  for (let i = 0; i < path.n; i += 90) {
    for (const sg of [1, -1]) {
      const h = path.ph[i], x = path.px[i] + sg * 3.4 * Math.cos(h), z = path.pz[i] - sg * 3.4 * Math.sin(h);
      if (!near(x, z, 3.0) && rng() < 0.6) props.push([side[Math.floor(rng() * side.length)], x, z, h + sg * Math.PI / 2, 1]);
    }
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < path.n; i++) { minX = Math.min(minX, path.px[i]); maxX = Math.max(maxX, path.px[i]); minZ = Math.min(minZ, path.pz[i]); maxZ = Math.max(maxZ, path.pz[i]); }
  const trees = Number(ui.scenery.value);
  for (let k = 0, tries = 0; k < trees && tries < trees * 6; tries++) {
    const x = minX - 14 + rng() * (maxX - minX + 28), z = minZ - 14 + rng() * (maxZ - minZ + 28);
    if (near(x, z, 3.4)) continue;
    props.push([rng() < 0.5 ? 'tree' : 'tree-tall', x, z, rng() * 6, 0.9 + rng() * 0.5]); k++;
  }
  const byName = new Map();
  for (const p of props) { if (!byName.has(p[0])) byName.set(p[0], []); byName.get(p[0]).push(p); }
  for (const [name, list] of byName) {
    const m = instanced(await loadModel('race', name), list.length);
    list.forEach(([, x, z, r, s], i) => { dummy.position.set(x, 0, z); dummy.rotation.set(0, r, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    trackGroup.add(m);
  }
  scene.add(trackGroup);
  frameTrack();
  cam.fx = cam.tx = bounds.cx; cam.fz = cam.tz = bounds.cz; cam.zoom = cam.tzoom = 1;
  const r = Math.max(maxX - minX, maxZ - minZ) / 2 + 20;
  sun.position.set(bounds.cx + 40, 80, bounds.cz + 25); sun.target.position.set(bounds.cx, 0, bounds.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
  ui.seedInfo = layout.seq;
}

// ---------- cars ----------
let N = 0, carD, carLane, carTarget, carV, carBase, carModel, carIndex, order, carScale = [];
let buildId = 0;
const LANES = [-0.85, 0.85];
async function buildCars() {
  const id = ++buildId;
  const pool = CLASSES[ui.cls.value];
  const models = await Promise.all(pool.map(([k, n]) => loadModel(k, n)));
  if (id !== buildId) return; // a newer rebuild started while models loaded
  for (const m of carMeshes) { scene.remove(m); m.dispose(); }
  carMeshes = [];
  N = Number(ui.count.value);
  carScale = pool.map(([k]) => KITS[k].scale);
  const counts = pool.map((_, i) => Math.floor(N / pool.length) + (i < N % pool.length ? 1 : 0));
  carMeshes = models.map((m, i) => { const im = instanced(m, Math.max(1, counts[i])); im.count = counts[i]; im.frustumCulled = false; scene.add(im); return im; });
  carD = new Float32Array(N); carLane = new Float32Array(N); carTarget = new Float32Array(N);
  carV = new Float32Array(N); carBase = new Float32Array(N); carModel = new Uint16Array(N); carIndex = new Uint32Array(N);
  order = new Uint32Array(N);
  const used = new Array(pool.length).fill(0);
  const spacing = Math.max(path.length / N, 0.05);
  const base = CLASS_SPEED[ui.cls.value];
  for (let i = 0; i < N; i++) {
    const mi = i % pool.length;
    carModel[i] = mi; carIndex[i] = used[mi]++;
    carD[i] = (path.length - i * spacing * 0.999 + path.length * 10) % path.length;
    carLane[i] = carTarget[i] = LANES[i % 2];
    carBase[i] = base * (0.88 + rng() * 0.24); carV[i] = carBase[i];
    order[i] = i;
  }
  cam.focusCar = -1;
  applyShadows();
}
function applyShadows() {
  const on = ui.shadows.value === '1';
  renderer.shadowMap.enabled = on; sun.castShadow = on;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
}

function updateCars(dt, now) {
  const L = path.length;
  // sort by distance so each car only checks its neighbours ahead
  order.sort((a, b) => carD[a] - carD[b]);
  for (let k = 0; k < N; k++) {
    const i = order[k];
    let blocked = false;
    for (let j = 1; j <= 3 && j < N; j++) {
      const o = order[(k + j) % N];
      const gap = (carD[o] - carD[i] + L) % L;
      if (gap > 3) break;
      if (Math.abs(carLane[o] - carTarget[i]) < 0.6) {
        const other = carTarget[i] > 0 ? LANES[0] : LANES[1];
        let free = true;
        for (let q = -2; q <= 3; q++) {
          const c = order[(k + q + N) % N];
          if (c !== i && Math.abs(carLane[c] - other) < 0.6 && Math.abs(((carD[c] - carD[i] + L * 1.5) % L) - L / 2) < 2.4) { free = false; break; }
        }
        if (free) {
          carTarget[i] = other;
          if (ui.cam.value === 'auto' && now > cam.nextEvent && cam.focusCar < 0) { // key moment: zoom on this overtake
            cam.focusCar = i; cam.until = now + 2600; cam.nextEvent = now + 5200;
            banner('Overtake!');
          }
        } else { blocked = true; carV[i] = Math.max(carV[o], carV[i] - 12 * dt); }
        break;
      }
    }
    if (!blocked) carV[i] = Math.min(carBase[i], carV[i] + 4 * dt);
    carD[i] = (carD[i] + carV[i] * dt) % L;
    carLane[i] += Math.sign(carTarget[i] - carLane[i]) * Math.min(Math.abs(carTarget[i] - carLane[i]), 2.2 * dt);
    const idx = Math.floor(carD[i] / STEP) % path.n;
    const h = path.ph[idx];
    const steer = (carTarget[i] - carLane[i]) * 0.35;
    dummy.position.set(path.px[idx] + carLane[i] * Math.cos(h), -0.7, path.pz[idx] - carLane[i] * Math.sin(h));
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
const ui = { cls: $('cls'), count: $('count'), size: $('size'), scenery: $('scenery'), shadows: $('shadows'), res: $('res'), cam: $('cam') };
let bannerTimer = 0;
function banner(t) { const b = $('banner'); b.textContent = t; b.style.display = 'block'; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => (b.style.display = 'none'), 1200); }
$('toggle').onclick = () => $('panel').classList.toggle('hidden');
ui.cls.onchange = ui.count.onchange = () => buildCars();
ui.size.onchange = ui.scenery.onchange = $('newtrack').onclick = async () => { await buildTrack(); await buildCars(); };
ui.shadows.onchange = applyShadows;
ui.res.onchange = setSize;
addEventListener('resize', setSize);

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
    $('stats').innerHTML = `${ms.toFixed(1)} ms/frame<br>${N} cars · ${ui.cls.value}<br>${info.calls} draw calls<br>${(info.triangles / 1000).toFixed(0)}k triangles<br>track ${path ? path.length.toFixed(0) : 0} m`;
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
