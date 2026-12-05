// Autolite stress test: a generated course, many instanced cars, a 3/4 isometric camera that
// frames the course and zooms in on overtakes, and a benchmark.
import * as THREE from 'three';
import { setSeed, rng } from './lib/rng.js?v=20261205-003259';
import { CAR_W, CLASSES, CLASS_SPEED, loadModel } from './lib/models.js?v=20261205-003259';
import { STEP } from './lib/courses.js?v=20261205-003259';
import { buildWorld, disposeGroup, instanced, dummy } from './lib/world.js?v=20261205-003259';
import { IsoView } from './lib/view.js?v=20261205-003259';

const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev'; // set by tools/stamp.py
setSeed(Number(new URLSearchParams(location.search).get('seed')) || (Date.now() % 100000));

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
// Grass or sea, depending on the course; always a little below the road so they never share a plane.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const view = new IsoView();

let trackGroup = null, carMeshes = [], path = null;
const cam = { focusCar: -1, until: 0, nextEvent: 0 };

function setSize() {
  const res = Number(ui.res.value);
  renderer.setPixelRatio(res === 2 ? Math.min(devicePixelRatio, 3) : res);
  renderer.setSize(innerWidth, innerHeight);
}
function measureView() {
  const panel = document.getElementById('panel');
  view.bottom = panel.classList.contains('hidden') ? 0 : Math.max(0, innerHeight - panel.getBoundingClientRect().top);
}

async function buildTrack() {
  N = 0; // pause cars while the track changes
  if (trackGroup) { scene.remove(trackGroup); disposeGroup(trackGroup); }
  const w = await buildWorld({ type: ui.type.value, size: ui.size.value, scenery: Number(ui.scenery.value) });
  trackGroup = w.group; path = w.path;
  ground.material.color.set(w.ground.color); ground.position.y = w.ground.y;
  scene.add(trackGroup);
  view.chooseYaw(w.framePts);
  view.frame(w.framePts, path.y);
  view.tx = view.bounds.cx; view.tz = view.bounds.cz; view.tzoom = 1; view.jump();
  const b = view.bounds, r = Math.max(...w.framePts.map(([x, z]) => Math.hypot(x - b.cx, z - b.cz))) + 10;
  sun.position.set(b.cx + 40, 80, b.cz + 25); sun.target.position.set(b.cx, 0, b.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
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
    view.tx = path.px[idx]; view.tz = path.pz[idx]; view.tzoom = 3.2;
  } else {
    cam.focusCar = -1; view.tx = view.bounds.cx; view.tz = view.bounds.cz; view.tzoom = 1;
  }
  view.update(dt);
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
  renderer.render(scene, view.camera);
  frames++; acc += dt * 1000;
  if (acc >= 500) {
    fps = frames * 1000 / acc; ms = acc / frames; frames = 0; acc = 0;
    const info = renderer.info.render;
    $('fps').textContent = fps.toFixed(0);
    $('stats').innerHTML = `${ms.toFixed(1)} ms/frame<br>${N} cars · ${ui.cls.value}<br>${info.calls} draw calls<br>${(info.triangles / 1000).toFixed(0)}k triangles<br>track ${path ? path.length.toFixed(0) : 0} m<br>${path && path.wideText ? path.wideText : ''}<br>build ${BUILD}`;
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
