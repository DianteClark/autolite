// Autolite race prototype: one race on a generated public-road course. The cars drive
// themselves (src/game/sim.js); the player decides when to try an overtake, and when to use
// nitro and risk. This file draws the race and runs the screen: HUD, buttons, camera.
import * as THREE from 'three';
import { setSeed, rng } from './lib/rng.js?v=20261205-020634';
import { CAR_W, CLASSES, loadCar } from './lib/models.js?v=20261205-020634';
import { STEP } from './lib/courses.js?v=20261205-020634';
import { buildWorld, disposeGroup } from './lib/world.js?v=20261205-020634';
import { IsoView } from './lib/view.js?v=20261205-020634';
import { createRace, RETRY_TIME } from './game/sim.js?v=20261205-020634';
import * as G from './game/profile.js?v=20261205-020634';

const $ = (id) => document.getElementById(id);
const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev'; // set by tools/stamp.py
const params = new URLSearchParams(location.search);
const TIMESCALE = Number(params.get('speed')) || 1; // ?speed=4 runs the race faster, for testing
let seed = Number(params.get('seed')) || (Date.now() % 100000);

const FIELD = 10; // racers including the player
const LAPS = { s: 3, m: 2, l: 1, xl: 1 };
const NAMES = ['Violet', 'Brick', 'Ghost', 'Kiwi', 'Nova', 'Rook', 'Juno', 'Blaze', 'Moss', 'Pike', 'Zed', 'Lumen', 'Ash', 'Coral'];
let profile = G.loadProfile();

// ---------- scene ----------
const app = $('app');
const appW = () => app.clientWidth, appH = () => app.clientHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(appW(), appH());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'world';
app.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc9e8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x5a8a50, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// grass or sea, always a little below the road so the two never share a plane
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const view = new IsoView();

// Rings on the road under the player's car and under the rival the overtake button aims at.
function ring(color, r0, r1, opacity) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false;
  scene.add(m); return m;
}
const playerRing = ring(0xf5c542, 0.95, 1.2, 0.95), targetRing = ring(0xe5484d, 0.8, 0.92, 0.6);
// Nitro flame: a cyan cone behind the car, shared geometry.
const flameGeo = new THREE.ConeGeometry(0.22, 0.9, 8).rotateX(-Math.PI / 2).translate(0, 0.35, -0.45);
const flameMat = new THREE.MeshBasicMaterial({ color: 0x5ed3e0, transparent: true, opacity: 0.85 });

// ---------- course ----------
let world = null, path = null, laps = 2;
async function buildCourse(type, size) {
  if (world) { scene.remove(world.group); disposeGroup(world.group); }
  world = await buildWorld({ type, size, scenery: 220 });
  path = world.path; laps = LAPS[size];
  scene.add(world.group);
  ground.material.color.set(world.ground.color); ground.position.y = world.ground.y;
  view.chooseYaw(world.framePts);
  view.frame(world.framePts, path.y);
  const b = view.bounds, r = Math.max(...world.framePts.map(([x, z]) => Math.hypot(x - b.cx, z - b.cz))) + 10;
  sun.position.set(b.cx + 40, 80, b.cz + 25); sun.target.position.set(b.cx, 0, b.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
}

// ---------- field ----------
let race = null, player = null;
const looks = new Map(); // racer -> { mesh, flame, fade }
async function buildField() {
  for (const l of looks.values()) scene.remove(l.mesh);
  looks.clear();
  for (const dot of stripDots.values()) dot.remove();
  stripDots.clear();
  const pool = CLASSES.sport;
  const names = [...NAMES].sort(() => rng() - 0.5);
  const [lo, hi] = G.rivalRange(profile);
  const roll = () => lo + Math.floor(rng() * (hi - lo + 1));
  const entrants = [];
  for (let k = 0; k < FIELD; k++) {
    if (k === FIELD - 4) { entrants.push(G.playerEntrant(profile)); continue; } // start near the back
    entrants.push({ name: names[k], isPlayer: false, model: pool[Math.floor(rng() * pool.length)], rc: roll(), ctl: roll(), nrv: roll(), eng: roll(), grip: roll(), arm: roll() });
  }
  const r = createRace({ path, laps, entrants });
  for (const racer of r.racers) {
    const m = await loadCar(...racer.model);
    const mesh = new THREE.Mesh(m.geo, m.mat);
    mesh.castShadow = true; mesh.scale.setScalar(CAR_W / m.width);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.z = m.geo.boundingBox.min.z; flame.visible = false;
    mesh.add(flame);
    scene.add(mesh);
    looks.set(racer, { mesh, flame, fade: 1 });
  }
  race = r; player = race.racers.find((x) => x.isPlayer); // assigned last: the render loop reads them
}

// Position a car on the road, interpolating between centreline samples so it moves smoothly.
const tmp = new THREE.Vector3();
function placeCar(r) {
  const look = looks.get(r), f = r.d / STEP, i = Math.floor(f) % path.n, j = (i + 1) % path.n, t = f - Math.floor(f);
  let dh = path.ph[j] - path.ph[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const h = path.ph[i] + dh * t;
  const x = path.px[i] + (path.px[j] - path.px[i]) * t, z = path.pz[i] + (path.pz[j] - path.pz[i]) * t;
  look.mesh.position.set(x + r.lat * Math.cos(h), path.y, z - r.lat * Math.sin(h));
  look.mesh.rotation.y = h - (race.laneLat(r.lane, r.d) - r.lat) * 0.3; // a little steer while changing lanes
  look.flame.visible = r.nitroT > 0;
  if (look.flame.visible) look.flame.scale.set(1, 1, 0.8 + Math.random() * 0.5);
}

// ---------- camera ----------
// The camera button cycles the locked views; dragging or pinching switches to free look.
const CAM_MODES = ['follow', 'race', 'track'];
const CAM_LABEL = { follow: 'Follow', race: 'Race', track: 'Track', free: 'Free' };
let camMode = 'follow', moment = null, shake = 0;
const followZoom = () => Math.max(1, view.bounds.w / 16); // about 16 m across the screen
function keyMoment(r, secs) { moment = { r, until: race.clock + secs }; }
function updateCamera(dt) {
  if (camMode !== 'free') {
    let focus = null, zoom = 1, ahead = 0;
    if (camMode === 'follow') { focus = player; zoom = followZoom(); ahead = 3.5; }
    else if (camMode === 'race' && moment && race.clock < moment.until) { focus = moment.r; zoom = followZoom() * 0.9; }
    if (focus) { // look a little ahead of the car so you see what is coming
      const m = looks.get(focus).mesh;
      view.tx = m.position.x + Math.sin(m.rotation.y) * ahead; view.tz = m.position.z + Math.cos(m.rotation.y) * ahead;
    } else { view.tx = view.bounds.cx; view.tz = view.bounds.cz; }
    view.tzoom = zoom;
  }
  view.update(dt);
  if (shake > 0) { // a short shake when the player's overtake fails
    shake -= dt;
    const s = shake * 0.25 / Math.max(1, view.zoom / followZoom());
    view.camera.position.x += (Math.random() - 0.5) * s; view.camera.position.z += (Math.random() - 0.5) * s;
  }
}
function setCam(mode) { camMode = mode; setText('cam', CAM_LABEL[mode]); }
onTap('cam', () => setCam(camMode === 'free' ? 'follow' : CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length]));
// free look: one finger pans, two fingers pinch to zoom
const touches = new Map();
let pinch = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 }); canvas.setPointerCapture(e.pointerId); });
const lift = (e) => { touches.delete(e.pointerId); pinch = null; };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId); if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY; t.moved += Math.abs(dx) + Math.abs(dy);
  if (t.moved < 10 && touches.size === 1) return; // a tap with a shaky finger is not a drag
  if (camMode !== 'free') setCam('free');
  if (touches.size === 1) { // move the view with the finger, in ground coordinates
    const wpp = (view.camera.right - view.camera.left) / appW();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), view.dir).normalize();
    const fwd = new THREE.Vector3(-view.dir.x, 0, -view.dir.z).normalize();
    const k = wpp / Math.sin(0.66); // screen height covers more ground at this camera angle
    view.tx -= right.x * dx * wpp - fwd.x * dy * k; view.tz -= right.z * dx * wpp - fwd.z * dy * k;
    view.fx = view.tx; view.fz = view.tz;
  } else if (touches.size === 2) {
    const [a, b] = [...touches.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) { view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * dist / pinch)); view.zoom = view.tzoom; }
    pinch = dist;
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); if (camMode !== 'free') setCam('free');
  view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * Math.exp(-e.deltaY * 0.002)));
}, { passive: false });

// ---------- HUD ----------
// Only touch the DOM when something changed: rewriting a button mid-tap makes phones drop the tap.
const shown = new Map();
function setText(id, text) { if (shown.get(id) !== text) { shown.set(id, text); $(id).textContent = text; } }
function setClass(id, cls, on) { const k = id + '.' + cls; if (shown.get(k) !== on) { shown.set(k, on); $(id).classList.toggle(cls, on); } }
function setStyle(id, prop, val) { const k = id + ':' + prop; if (shown.get(k) !== val) { shown.set(k, val); $(id).style[prop] = val; } }
// Buttons act on pointerdown: immediate, and not lost if the button changes during the tap.
function onTap(id, fn) { $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(e); }); }
let toastTimer = 0;
function toast(text, kind) {
  const t = $('toast'); t.textContent = text; t.className = 'show ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 1800);
}
const buzz = (ms) => navigator.vibrate && navigator.vibrate(ms);
let target = null, lastPlace = 0, placeFlash = 0;
function hud(dt) {
  const L = path.length;
  setText('pos', `P${player.place || '–'}`);
  setText('field', ` / ${race.racers.filter((r) => !r.dnf).length}`);
  setText('lap', `Lap ${Math.min(laps, Math.max(1, player.lap + 1))}/${laps}`);
  setText('speed', `${Math.round(player.v * 3.6)} km/h${player.towT > 0 ? ' · slipstream' : ''}`);
  drawStrip();
  // time to the car ahead and behind, at the player's speed
  const others = race.racers.filter((r) => r !== player && !r.dnf && !r.finished);
  const near = (dir) => others.map((r) => race.gap(player, r) * dir).filter((g) => g > 0).reduce((m, g) => Math.min(m, g), Infinity);
  const secs = (g) => (g === Infinity ? '–' : (g / Math.max(4, player.v)).toFixed(1) + 's');
  setText('gaps', `▲ ${secs(near(1))}   ▼ ${secs(near(-1))}`);
  setText('dmgv', `${Math.round(player.damage)}%`); setStyle('dmgbar', 'width', `${Math.round(player.damage)}%`);
  // flash the position green or red when it changes
  if (lastPlace && player.place !== lastPlace && phase === 'race') {
    setClass('pos', 'up', player.place < lastPlace); setClass('pos', 'down', player.place > lastPlace); placeFlash = 0.8;
  }
  lastPlace = player.place;
  if (placeFlash > 0 && (placeFlash -= dt) <= 0) { setClass('pos', 'up', false); setClass('pos', 'down', false); }
  const racing = phase === 'race' && !player.finished && !player.dnf;
  setText('nitro-n', `×${player.nitro}`); setClass('nitro', 'off', !racing || player.nitro <= 0);
  setText('risk-n', `×${player.risk}`); setClass('risk', 'off', !racing || (player.risk <= 0 && !player.riskOn));
  setClass('risk', 'on', player.riskOn);
  // overtake button: who is ahead, the odds, and whether there is room
  target = racing ? race.carAhead(player, 7) : null;
  // three looks: ready (yellow), waiting for room (grey with how far to the next passing place),
  // and nothing to do (grey, no odds)
  let ready = false, odds = '', sub = racing ? 'Clear road ahead' : '';
  if (target) {
    const room = race.freeLane(player) !== null, pct = race.overtakeChance(player, target);
    odds = `${pct}%`;
    if (player.pass) sub = `Going past ${target.name}…`;
    else if (race.clock - player.lastTry < RETRY_TIME) sub = 'Get ready…';
    else if (room) { ready = true; sub = `vs ${target.name} · ${race.straightness(player.d) > 0.5 ? 'straight' : 'bend'}`; }
    else {
      const m = race.nextPassingPlace(player.d);
      sub = `No room · ${m === Infinity ? 'road too narrow' : m < 8 ? 'opening up' : 'passing place in ' + Math.round(m / 10) * 10 + ' m'}`;
    }
    setText('tag', `${target.name} · ${pct}%`);
  }
  setClass('overtake', 'off', !ready); setClass('overtake', 'wait', !!target && !ready);
  setText('ot-odds', odds); setText('ot-sub', sub);
  setText('nitro-lbl', ready && player.nitro > 0 ? 'Nitro pass' : 'Nitro');
  // name tag over the targeted rival
  targetRing.visible = !!target;
  setClass('tag', 'hidden', !target);
  if (target) {
    const m = looks.get(target).mesh;
    tmp.set(m.position.x, m.position.y + 1.6, m.position.z).project(view.camera);
    $('tag').style.transform = `translate(${((tmp.x + 1) / 2 * appW()).toFixed(0)}px, ${((1 - tmp.y) / 2 * appH()).toFixed(0)}px) translate(-50%, -100%)`;
    targetRing.position.set(m.position.x, path.y + 0.03, m.position.z);
  }
}
onTap('overtake', () => {
  if (phase !== 'race' || player.finished || player.dnf) return;
  if (!target) return toast('No one close ahead', 'bad');
  if (race.clock - player.lastTry < RETRY_TIME) return;
  if (race.attemptOvertake(player, target) === 'blocked') toast('No room to pass here', 'bad');
});
onTap('nitro', () => {
  if (phase !== 'race') return;
  const res = race.useNitro(player);
  if (res === 'boxed') toast('Boxed in: save nitro for a passing place', 'bad');
  else if (res === 'boost') { toast('Nitro!', 'good'); buzz(20); }
  else if (res === 'blocked') toast('No room to pass here', 'bad');
});
onTap('risk', () => { if (phase === 'race' && race.useRisk(player)) toast(`Risk ready: +${20 + player.nrv}% on your next overtake`, 'good'); });

// Race strip: every car as a dot along the whole race distance, you in yellow, your target in red.
const stripDots = new Map();
function drawStrip() {
  const strip = $('strip'), total = laps * path.length;
  for (const r of race.racers) {
    let dot = stripDots.get(r);
    if (!dot) { dot = document.createElement('i'); strip.appendChild(dot); stripDots.set(r, dot); }
    const pct = Math.max(0, Math.min(100, race.prog(r) / total * 100));
    dot.style.left = pct.toFixed(2) + '%';
    dot.className = r.isPlayer ? 'me' : r === target ? 'tgt' : r.dnf ? 'out' : '';
  }
}

// What happened in the simulation this frame, turned into messages and camera moments.
function handleEvents() {
  for (const e of race.events) {
    if (e.type === 'overtake') {
      const mine = e.a.isPlayer, theirs = e.b.isPlayer;
      if (mine || theirs) {
        const good = mine === e.ok;
        // a won overtake is announced when it starts; 'passed' below confirms it once the car is by
        toast(mine ? (e.ok ? `Going past ${e.b.name}… (${e.chance}%)` : `Blocked by ${e.b.name} (${e.chance}%)`)
          : (e.ok ? `${e.a.name} is coming past` : `You held off ${e.a.name}`), good ? 'good' : 'bad');
        keyMoment(e.a, 2.6);
        if (mine && !e.ok) { shake = 0.35; buzz(60); }
      } else if (Math.abs(race.gap(player, e.a)) < 25) keyMoment(e.a, 2.0);
    } else if (e.type === 'passed' && (e.a.isPlayer || e.b.isPlayer)) {
      toast(e.a.isPlayer ? `Passed ${e.b.name}!` : `${e.a.name} got past you`, e.a.isPlayer ? 'good' : 'bad');
      if (e.a.isPlayer) buzz(25);
    } else if (e.type === 'dnf') {
      if (e.a.isPlayer) { toast('Wrecked!', 'bad'); buzz([80, 40, 80]); setTimeout(endRace, 1500); }
      else toast(`${e.a.name} is out!`, 'bad');
      keyMoment(e.a, 2.0);
    } else if (e.type === 'finish' && e.a.isPlayer) {
      toast(player.place === 1 ? 'You win!' : `Finished P${player.place}`, 'good');
      setTimeout(endRace, 1800);
    }
  }
  race.events.length = 0;
}

// ---------- garage ----------
let tab = 'car';
const money = (n) => '$' + n.toLocaleString('en-US');
const pips = (base, total) => `<span class="pips">${Array.from({ length: 10 }, (_, k) => `<i class="${k < base ? 'b' : k < total ? 'f' : ''}"></i>`).join('')}</span>`;
function statRow(label, what, base, total, cost, action, key) {
  const can = cost !== null && cost <= profile.cash;
  return `<div class="row"><div class="info"><div class="name"><span>${label}</span><span>${total}</span></div>${pips(base, total)}<div class="what">${what}</div></div>
    <button class="buy ${can ? '' : 'off'}" data-act="${action}" data-key="${key}" type="button">${cost === null ? 'Max' : '+1 · ' + money(cost)}</button></div>`;
}
function renderGarage() {
  const p = profile, car = G.CARS[p.current], st = G.carStats(p), up = p.cars[p.current];
  $('g-cash').textContent = money(p.cash);
  $('g-record').textContent = `${p.races} races · ${p.wins} wins · ${p.podiums} podiums`;
  $('g-car').textContent = car.label; $('g-blurb').textContent = car.blurb;
  $('g-dmg').textContent = `${up.damage}%`; $('g-dmgbar').style.width = `${up.damage}%`;
  const rc = G.repairCost(p);
  $('g-repair').textContent = rc ? `Repair · ${money(rc)}` : 'No damage';
  $('g-repair').classList.toggle('off', !rc || rc > p.cash);
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  let html = '';
  if (tab === 'car') { // car base stat shown in blue, upgrades in cyan
    html = '<p class="small muted">Blue is the car as built, cyan is your upgrades.</p>' + G.CAR_PARTS.map((part) => statRow(part.label, part.what, car[part.key], st[part.key], G.upgradeCost(p, part.key), 'upgrade', part.key)).join('');
  } else if (tab === 'driver') {
    html = G.DRIVER_SKILLS.map((sk) => statRow(sk.label, sk.what, 0, p.driver[sk.key], G.trainCost(p, sk.key), 'train', sk.key)).join('');
  } else {
    html = Object.entries(G.CARS).map(([id, c]) => {
      const owned = !!p.cars[id], here = p.current === id, s2 = G.carStats(p, id);
      const btn = here ? '<button class="buy off" type="button">Driving</button>'
        : owned ? `<button class="buy" data-act="select" data-key="${id}" type="button">Drive</button>`
        : `<button class="buy ${c.price <= p.cash ? '' : 'off'}" data-act="buy" data-key="${id}" type="button">${money(c.price)}</button>`;
      return `<div class="row"><div class="info"><div class="name"><span>${c.label}</span></div><div class="stats3"><span>Engine ${s2.eng}</span><span>Tires ${s2.grip}</span><span>Armour ${s2.arm}</span></div><div class="what">${c.blurb}</div></div>${btn}</div>`;
    }).join('');
  }
  $('g-rows').innerHTML = html;
  showPreview(p.current);
}
$('g-rows').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const { act, key } = b.dataset;
  const done = act === 'upgrade' ? G.upgrade(profile, key) : act === 'train' ? G.train(profile, key)
    : act === 'buy' ? G.buyCar(profile, key) : act === 'select' ? G.selectCar(profile, key) : false;
  if (!done && act !== 'select') toast('Not enough cash', 'bad');
  renderGarage();
});
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderGarage(); }));
$('g-repair').addEventListener('click', () => { if (G.repair(profile)) renderGarage(); else if (G.repairCost(profile)) toast('Not enough cash', 'bad'); });
$('g-reset').addEventListener('click', () => { if (confirm('Start over? Your cash, cars and upgrades will be reset.')) { profile = G.resetProfile(); renderGarage(); } });

// A small turntable showing the current car.
const pv = { renderer: new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true, alpha: true }), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(30, 150 / 102, 0.1, 50), mesh: null, id: null };
pv.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); pv.renderer.setSize(150, 102, false);
pv.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
const pvSun = new THREE.DirectionalLight(0xffffff, 1.6); pvSun.position.set(3, 5, 4); pv.scene.add(pvSun);
pv.camera.position.set(0, 2.2, 5.2); pv.camera.lookAt(0, 0.4, 0);
async function showPreview(id) {
  if (pv.id === id) return;
  pv.id = id;
  const m = await loadCar(G.CARS[id].kit, id);
  if (pv.mesh) pv.scene.remove(pv.mesh);
  pv.mesh = new THREE.Mesh(m.geo, m.mat); pv.mesh.scale.setScalar(1.6 / m.width);
  pv.scene.add(pv.mesh);
}

// ---------- flow ----------
let phase = 'menu', countdown = -2;
async function newRace() {
  phase = 'loading';
  setClass('garage', 'hidden', true); setClass('results', 'hidden', true); setClass('loading', 'hidden', false);
  setSeed(seed++);
  await buildCourse($('course').value, $('size').value);
  await buildField();
  moment = null; lastPlace = 0;
  race.racers.forEach(placeCar);
  setCam('follow');
  const m = looks.get(player).mesh;
  view.tx = m.position.x; view.tz = m.position.z; view.tzoom = followZoom(); view.jump();
  setClass('loading', 'hidden', true); setClass('hud', 'hidden', false); setClass('controls', 'hidden', false);
  playerRing.visible = true;
  measure();
  phase = 'countdown'; countdown = 3.5;
}
function endRace() {
  if (phase === 'done') return;
  phase = 'done';
  const rows = race.standings(), pi = rows.indexOf(player);
  const prize = G.recordRace(profile, pi + 1, player.damage, player.dnf);
  $('result-title').textContent = player.dnf ? 'Wrecked!' : pi === 0 ? 'You win!' : `You finished P${pi + 1}`;
  $('result-cash').textContent = player.dnf ? 'No prize money · the car needs repairs' : `+$${prize}${player.damage >= 1 ? ` · ${Math.round(player.damage)}% damage to repair` : ''}`;
  const gained = player.grid - (pi + 1);
  if (!player.dnf) $('result-cash').textContent += ` · ${gained > 0 ? `gained ${gained} place${gained > 1 ? 's' : ''}` : gained < 0 ? `lost ${-gained}` : 'held your place'}`;
  $('result-list').innerHTML = rows.map((r, k) => `<li class="${r.isPlayer ? 'me' : ''}"><span>${k + 1}</span>${r.name}${r.dnf ? ' · out' : ''}</li>`).join('');
  setClass('results', 'hidden', false); setClass('controls', 'hidden', true);
  targetRing.visible = false; setClass('tag', 'hidden', true);
  measure();
}
$('start').addEventListener('click', newRace);
$('again').addEventListener('click', newRace);
$('setup').addEventListener('click', openGarage);
function openGarage() {
  setClass('results', 'hidden', true); setClass('hud', 'hidden', true); setClass('controls', 'hidden', true);
  playerRing.visible = false; phase = 'menu';
  renderGarage(); setClass('garage', 'hidden', false); measure();
}

function measure() {
  const top = app.getBoundingClientRect().top;
  view.width = appW(); view.height = appH();
  view.top = $('hud').classList.contains('hidden') ? 0 : $('hud').getBoundingClientRect().bottom - top;
  const bottomEl = !$('controls').classList.contains('hidden') ? $('controls') : !$('results').classList.contains('hidden') ? $('results') : null;
  view.bottom = bottomEl ? appH() - (bottomEl.getBoundingClientRect().top - top) : 0;
  $('toast').style.top = `${view.top + 10}px`; // messages sit just under the HUD, off the road
}
addEventListener('resize', () => { renderer.setSize(appW(), appH()); measure(); });

// ---------- loop ----------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * TIMESCALE; last = now;
  if (race && phase !== 'menu' && phase !== 'loading') {
    if (countdown > -1) {
      countdown -= dt;
      setText('count', countdown > 0.5 ? String(Math.ceil(countdown - 0.5)) : 'GO!');
      setClass('count', 'hidden', countdown < -0.6);
      if (countdown <= 0 && phase === 'countdown') { phase = 'race'; buzz(30); }
    }
    if (phase === 'race' || phase === 'done') { race.step(dt); handleEvents(); }
    race.racers.forEach(placeCar);
    const pm = looks.get(player).mesh;
    playerRing.position.set(pm.position.x, path.y + 0.03, pm.position.z);
    hud(dt);
    updateCamera(dt);
  } else view.update(dt);
  renderer.render(scene, view.camera);
  if (phase === 'menu' && pv.mesh) { pv.mesh.rotation.y += dt * 0.8; pv.renderer.render(pv.scene, pv.camera); }
  requestAnimationFrame(loop);
}
$('build').textContent = 'Build ' + BUILD;
renderGarage();
measure();
// a course behind the menu, so the first screen is not empty
setSeed(seed);
await buildCourse('mountain', 'm');
view.tx = view.bounds.cx; view.tz = view.bounds.cz; view.jump();
requestAnimationFrame(loop);
// for poking at the race from the browser console
window.autolite = { get race() { return race; }, get player() { return player; }, get phase() { return phase; }, mesh: (r) => looks.get(r).mesh };
