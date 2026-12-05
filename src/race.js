// Autolite race prototype: one race on a generated public-road course. The cars drive
// themselves (src/game/sim.js); the player decides when to try an overtake, and when to use
// pace and risk. This file draws the race and runs the screens: garage, HUD, cut-ins, camera.
import * as THREE from 'three';
import { setSeed, rng } from './lib/rng.js?v=20261205-154823';
import { CAR_W, CLASSES } from './lib/models.js?v=20261205-154823';
import { STEP } from './lib/courses.js?v=20261205-154823';
import { buildWorld, disposeGroup } from './lib/world.js?v=20261205-154823';
import { IsoView } from './lib/view.js?v=20261205-154823';
import { createRace, RETRY_TIME, SKILLS, THREAT_TIME, PUSH_TIME, PUSH_COOL, MISTAKE_TIME, PERFECT_WINDOW } from './game/sim.js?v=20261205-154823';
import { makeCar, glowTexture, FINISHES } from './game/style.js?v=20261205-154823';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFx } from './game/fx.js?v=20261205-154823';
import * as G from './game/profile.js?v=20261205-154823';
import * as S from './game/saves.js?v=20261205-154823';
import * as SN from './game/season.js?v=20261205-154823';
import * as GH from './game/ghost.js?v=20261205-154823';
import { portraitSVG, lookFor, genderOfName, HAIR_STYLES, EXTRAS } from './game/portrait.js?v=20261205-154823';
import { createAudio } from './game/audio.js?v=20261205-154823';

const $ = (id) => document.getElementById(id);
const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev'; // set by tools/stamp.py
const params = new URLSearchParams(location.search);
const TIMESCALE = Number(params.get('speed')) || 1; // ?speed=4 runs the race faster, for testing
let seed = Number(params.get('seed')) || (Date.now() % 100000);

const FIELD = 10; // racers including the player
const LAPS = { s: 3, m: 2, l: 1, xl: 1 };
// What the rival cars are: drive layout and weight for each model.
const RIVAL_CARS = { 'race': ['rwd', 900], 'race-future': ['awd', 1000], 'sedan-sports': ['rwd', 1350], 'hatchback-sports': ['fwd', 1050], 'suv-luxury': ['awd', 1600], 'taxi': ['fwd', 1300], 'racer-blue': ['rwd', 850], 'racer-yellow': ['rwd', 850] };
let profile = G.loadProfile(); // null until a profile exists
const settings = S.loadSettings();
const audio = createAudio();
audio.setVolumes(settings);
// ---------- scene ----------
const app = $('app');
const appW = () => app.clientWidth, appH = () => app.clientHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'low' ? 1.25 : 2));
renderer.setSize(appW(), appH());
renderer.shadowMap.enabled = settings.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'world';
app.prepend(renderer.domElement);
const scene = new THREE.Scene();
const envMap = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; // shine for metallic and pearl paint
scene.environment = envMap;
const hemi = new THREE.HemisphereLight(0xffffff, 0x5a8a50, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.castShadow = settings.shadows;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// grass or sea, always a little below the road so the two never share a plane
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const view = new IsoView();
const fx = createFx(scene);

// Weather: lighting and sky. Rain also slows everyone in the simulation; night brings headlights.
const WEATHER = {
  clear: { sky: 0x9cc9e8, hemi: [0xffffff, 0x5a8a50, 1.6], sun: [0xffffff, 2.0] },
  rain: { sky: 0x7f8c9b, hemi: [0xc8d4e4, 0x4a6a50, 1.25], sun: [0xc8d4ff, 0.85] },
  night: { sky: 0x101a34, hemi: [0x6a7cd0, 0x222c44, 1.3], sun: [0x8098ff, 0.55] }, // moonlit, not murky
  fog: { sky: 0xb8c2cc, hemi: [0xe6ecf2, 0x6a7a70, 1.35], sun: [0xffffff, 0.7], fog: [0xc4ccd4, 1470, 1545] },
  dusk: { sky: 0xf09a68, hemi: [0xffd2ac, 0x6a5048, 1.4], sun: [0xffa050, 2.0] },
};
function applyWeather(w) {
  const s = WEATHER[w];
  scene.background = new THREE.Color(s.sky);
  hemi.color.set(s.hemi[0]); hemi.groundColor.set(s.hemi[1]); hemi.intensity = s.hemi[2];
  scene.fog = s.fog ? new THREE.Fog(s.fog[0], s.fog[1], s.fog[2]) : null;
  sun.color.set(s.sun[0]); sun.intensity = s.sun[1];
  app.dataset.weather = w;
  lamps.visible = w === 'night' || w === 'dusk' || w === 'rain'; // street lamps come on in the rain too
  // wet road: each lamp throws a long shimmering streak toward the camera
  const wet = w === 'rain' || w === 'night', yaw = Math.atan2(view.dir.x, view.dir.z);
  for (const r of lampReflections) { r.visible = wet; r.rotation.y = yaw; }
  lampReflMat.opacity = w === 'rain' ? 0.75 : 0.3;
}
const lampReflections = [];
const lampReflMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffd08a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
const lampReflGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
// Street lamp glows (the lamp posts come with the course): a bright head and a pool on the road.
const lamps = new THREE.Group(); scene.add(lamps);
const lampHeadMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd890, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const lampPoolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffc070, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
const lampPoolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const tunnelLights = new THREE.Group(); scene.add(tunnelLights);
function buildLamps() {
  lamps.clear(); tunnelLights.clear(); lampReflections.length = 0;
  for (const l of path.lamps || []) {
    const grp = l.tunnel ? tunnelLights : lamps;
    const head = new THREE.Sprite(lampHeadMat); head.position.set(l.x, path.y + l.y, l.z); head.scale.setScalar(l.tunnel ? 1.1 : 1.6); grp.add(head);
    const ry = l.tunnel ? l.y - 2.25 : world.heightAt(l.x, l.z) + 0.12;
    const pool = new THREE.Mesh(lampPoolGeo, lampPoolMat); pool.position.set(l.x, path.y + ry, l.z); pool.scale.setScalar(l.tunnel ? 4 : 7); pool.renderOrder = 1; grp.add(pool);
    if (!l.tunnel) { // a streak on the wet road, stretched toward the camera (turned in applyWeather)
      const rf = new THREE.Group(), m = new THREE.Mesh(lampReflGeo, lampReflMat); m.scale.set(1.6, 1, 11); m.position.z = 5.5; rf.add(m);
      rf.position.set(l.x, path.y + ry + 0.02, l.z); m.renderOrder = 1; rf.visible = false; grp.add(rf); lampReflections.push(rf);
    }
  }
}
applyWeather('clear');

// Rings on the road under the player's car and under the rival the overtake button aims at.
function ring(color, r0, r1, opacity) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false;
  scene.add(m); return m;
}
const playerRing = ring(0xf5c542, 0.95, 1.2, 0.95), targetRing = ring(0xe5484d, 0.8, 0.92, 0.6);
// Surge flame (Slipstream Master's surge, Push): a cyan cone behind the car, shared geometry.
const flameGeo = new THREE.ConeGeometry(0.22, 0.9, 8).rotateX(-Math.PI / 2).translate(0, 0.35, -0.45);
const flameMat = new THREE.MeshBasicMaterial({ color: 0x5ed3e0, transparent: true, opacity: 0.85 });

// ---------- course ----------
// Buildings and trees between the camera and the road would hide the race: once the camera's angle
// is known, drop tall buildings, houses and roadside trees on the camera's side of the road, close to it.
function declutter() {
  const dx = view.dir.x, dz = view.dir.z, dl = Math.hypot(dx, dz) || 1, m4 = new THREE.Matrix4(), p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  world.group.traverse((o) => {
    const tree = /^nature\/tree_/.test(o.name);
    if (!o.isInstancedMesh || !(tree || /^(city\/building|suburban\/building|harbour\/)/.test(o.name))) return;
    const reach = o.name.includes('skyscraper') ? 26 : o.name.startsWith('city') ? 15 : o.name.startsWith('harbour') ? 7 : tree ? 2.6 : 8;
    for (let k = 0; k < o.count; k++) {
      o.getMatrixAt(k, m4); p.setFromMatrixPosition(m4);
      let best = Infinity, bi = 0;
      for (let i = 0; i < path.n; i += 8) { const d = (path.px[i] - p.x) ** 2 + (path.pz[i] - p.z) ** 2; if (d < best) { best = d; bi = i; } }
      const vx = p.x - path.px[bi], vz = p.z - path.pz[bi], d = Math.sqrt(best);
      if (d < (tree ? path.pw[bi] / 2 + reach : reach) && (vx * dx + vz * dz) / dl > d * 0.3) o.setMatrixAt(k, zero);
    }
    o.instanceMatrix.needsUpdate = true;
  });
}
let world = null, path = null, laps = 2, weather = 'clear';
async function buildCourse(type, size) {
  if (world) { scene.remove(world.group); disposeGroup(world.group); }
  world = await buildWorld({ type, size, scenery: settings.quality === 'low' ? 140 : 220 });
  path = world.path; laps = LAPS[size]; buildLamps(); fx.setSurface(path.style);
  scene.add(world.group);
  ground.material.color.set(world.ground.color); ground.position.y = world.ground.y;
  view.chooseYaw(world.framePts);
  declutter();
  view.frame(world.framePts, path.y + (path.py ? path.py[0] : 0));
  const b = view.bounds, r = Math.max(...world.framePts.map(([x, z]) => Math.hypot(x - b.cx, z - b.cz))) + 10;
  sun.position.set(b.cx + 40, 80, b.cz + 25); sun.target.position.set(b.cx, 0, b.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
}

// ---------- field ----------
let race = null, player = null;
let attract = false, star = null, starUntil = 0; // attract mode: a race of rivals behind the menus
const looks = new Map(); // racer -> car (group, flame, lights) from style.js / fx.js
const pick = (list) => list[Math.floor(rng() * list.length)];
async function buildField(rivalsOnly = false, roster = null, reverseGrid = false, duelRoute = null) {
  for (const car of looks.values()) scene.remove(car.group);
  looks.clear();
  for (const dot of stripDots.values()) dot.remove();
  stripDots.clear();
  fx.clear();
  const pool = [...CLASSES.sport, ...CLASSES.sport, ['car', 'suv-luxury'], ['car', 'taxi'], ['race', 'racer-blue'], ['race', 'racer-yellow']], skillIds = Object.keys(SKILLS);
  const names = [...SN.RIVAL_NAMES].sort(() => rng() - 0.5).filter((n) => !profile || n !== profile.driver.name);
  const [lo, hi] = profile ? G.rivalRange(profile) : [4, 7];
  const roll = () => lo + Math.floor(rng() * (hi - lo + 1));
  const entrants = [];
  if (roster) { // a season: the same field every round, plus you with your boons (or a duel: one rival)
    const me = profile.season && !(offer && offer.trial) ? SN.applyPerks(G.playerEntrant(profile), profile.season) : G.playerEntrant(profile);
    const them = roster.map((e) => SN.applyPersona({ ...e, isPlayer: false }));
    if (duelRoute) entrants.push(...(duelRoute.meLead ? [me, ...them] : [...them, me]));
    else entrants.push(...them, me);
  }
  for (let k = 0; k < (roster ? 0 : FIELD); k++) {
    if (!rivalsOnly && k === FIELD - 4) { entrants.push(G.playerEntrant(profile)); continue; } // start near the back
    const model = pick(pool), [drive, weight] = RIVAL_CARS[model[1]] || ['rwd', 1150];
    entrants.push({
      name: names[k], isPlayer: false, model, rc: roll(), ctl: roll(), nrv: roll(), dft: roll(), eng: roll(), grip: roll(), arm: roll(),
      drive, weight, aero: rng() < 0.3 ? 1 : 0, compound: pick(['soft', 'medium', 'medium', 'hard']),
      skills: rng() < 0.35 + (profile ? profile.races : 5) * 0.03 ? [pick(skillIds)] : [],
      style: { paint: rng() < 0.4 ? pick(G.PAINTS.slice(1)) : 'stock', carbonHood: rng() < 0.2, carbonRoof: rng() < 0.12, spoiler: false, glow: (weather === 'night' || weather === 'dusk') && rng() < 0.3 ? pick(G.GLOWS) : null },
    });
    const e = entrants[entrants.length - 1];
    if (!e.isPlayer) {
      e.persona = SN.randomPersona(); SN.applyPersona(e); if (e.aero) e.style.spoiler = true;
      if (rng() < 0.6) { e.gearing = ['mountain', 'touge', 'snow', 'desert'].includes(path.style) ? 'short' : ['city', 'seaside'].includes(path.style) ? 'long' : 'mid'; e.susp = weather === 'rain' || ['snow', 'desert'].includes(path.style) ? 'soft' : 'stiff'; }
      e.style.number = 2 + Math.floor(rng() * 97); e.style.decal = rng() < 0.4 ? pick(Object.keys(G.DECALS)) : null; e.style.decalColor = pick(G.DECAL_COLORS);
    }
  }
  const r = createRace({ path, laps: duelRoute ? 1 : laps, entrants, weather, reverseGrid, qualify: !duelRoute, duel: !!duelRoute,
    threatTime: SN.threatTimeFor(profile && profile.season && !(offer && offer.daily) ? profile.season : null) });
  for (const racer of r.racers) {
    const car = await makeCar(...racer.model, racer.style || {});
    car.group.scale.setScalar(CAR_W / car.width);
    car.flame = new THREE.Mesh(flameGeo, racer.style && racer.style.flame ? new THREE.MeshBasicMaterial({ color: racer.style.flame, transparent: true, opacity: 0.85 }) : flameMat);
    car.flame.position.z = car.rear; car.flame.visible = false;
    car.group.add(car.flame); car.bob0 = Math.random() * 6;
    fx.attachLights(car);
    scene.add(car.group);
    looks.set(racer, car);
  }
  race = r; player = race.racers.find((x) => x.isPlayer) || null; // assigned last: the render loop reads them
  star = race.racers[0]; starUntil = 0;
}

// Road surface height at distance d along the loop.
function roadY(d) {
  if (!path.py) return path.y;
  const f = ((d / STEP) % path.n + path.n) % path.n, i = Math.floor(f), j = (i + 1) % path.n, t = f - i;
  return path.y + path.py[i] + (path.py[j] - path.py[i]) * t;
}
// Position a car on the road, interpolating between centreline samples so it moves smoothly.
const tmp = new THREE.Vector3();
function placeCar(r) {
  const car = looks.get(r), f = r.d / STEP, i = Math.floor(f) % path.n, j = (i + 1) % path.n, t = f - Math.floor(f);
  let dh = path.ph[j] - path.ph[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const h = path.ph[i] + dh * t;
  const x = path.px[i] + (path.px[j] - path.px[i]) * t, z = path.pz[i] + (path.pz[j] - path.pz[i]) * t;
  // height: on the road, or flying after a jump crest until it comes back down to it
  const ry = roadY(r.d), grade = (roadY(r.d + 1) - roadY(r.d - 1)) / 2;
  const fly = car.fly || (car.fly = { y: ry, vy: 0, air: false, lastD: r.d });
  const ahead = (roadY(r.d + 1.2) - ry) / 1.2;
  if (!fly.air && r.v > 6 && grade > 0.08 && ahead < grade - 0.25) { fly.air = true; fly.vy = r.v * grade * 0.9; fly.y = ry; r.air = 1; if (race.events) race.events.push({ type: 'jump', a: r }); }
  const dtc = Math.max(0, Math.min(0.1, (r.d - fly.lastD + path.length) % path.length / Math.max(1, r.v))); fly.lastD = r.d;
  if (fly.air) { fly.vy -= 14 * dtc; fly.y += fly.vy * dtc; if (fly.y <= ry) { fly.air = false; r.air = 0; fly.y = ry; if (race.events) race.events.push({ type: 'land', a: r }); } }
  else fly.y = ry;
  car.airborne = fly.air;
  car.group.position.set(x + r.lat * Math.cos(h), fly.y, z - r.lat * Math.sin(h));
  car.group.rotation.order = 'YXZ';
  // weight transfer: nose dips under braking, squats on the throttle; the body leans out of bends
  const accel = (r.v - (car.lastV ?? r.v)) / Math.max(1 / 120, dtc || 1 / 60); car.lastV = r.v;
  car.pitch = (car.pitch || 0) + ((Math.max(-0.05, Math.min(0.07, -accel * 0.006))) - (car.pitch || 0)) * 0.15;
  const ci = Math.floor(r.d / STEP) % path.n; let bend = path.ph[(ci + 8) % path.n] - path.ph[ci]; bend = Math.atan2(Math.sin(bend), Math.cos(bend)) / 2;
  car.roll = (car.roll || 0) + (Math.max(-0.09, Math.min(0.09, bend * r.v * r.v * 0.004)) - (car.roll || 0)) * 0.12;
  car.group.rotation.x = (fly.air ? -Math.atan(fly.vy / Math.max(4, r.v)) * 0.8 : -Math.atan(grade)) + car.pitch;
  car.group.rotation.z = car.roll;
  if (!fly.air && r.v > 3) car.group.position.y += Math.sin(r.d * 3.1 + car.bob0) * 0.006 * Math.min(1, r.v / 15);
  // a little steer while changing lanes, and the nose swung into the bend while drifting
  // (capped, and gentler while passing or being passed, so nobody looks like they're spinning out)
  const beingPassed = r.pass || race.racers.some((o) => o.pass && o.pass.b === r);
  const lim = beingPassed ? 0.18 : 0.45;
  car.group.rotation.y = h + Math.max(-lim, Math.min(lim, -(race.laneLat(r.lane, r.d) - r.lat) * 0.3 + r.drift * 0.9));
  car.flame.visible = r.surgeT > 0 || r.pushT > 0;
  if (car.flame.visible) car.flame.scale.set(1, 1, 0.8 + Math.random() * 0.5);
}

// ---------- camera ----------
// The camera button cycles the locked views; dragging or pinching switches to free look.
const CAM_MODES = ['follow', 'race', 'track'];
const CAM_LABEL = { follow: 'Follow', race: 'Race', track: 'Track', free: 'Free' };
let camMode = 'follow', moment = null, shake = 0;
const followZoom = () => Math.max(1, view.bounds.w / 20); // about 20 m across the screen
function keyMoment(r, secs, other = null) { moment = { r, other, until: race.clock + secs }; if (attract) { star = r; starUntil = race.clock + secs + 2; } }
// Where the road is a distance d along it, and how hard it turns over the next 30 m (0 straight … 1 hairpin)
function roadAt(d) { const L = path.length, i = Math.floor(((d % L) + L) % L / L * path.n) % path.n; return [path.px[i], path.pz[i]]; }
function bendAhead(d) {
  const L = path.length, idx = (x) => Math.floor(((x % L) + L) % L / L * path.n) % path.n;
  let turn = 0, h0 = path.ph[idx(d)];
  for (let k = 5; k <= 30; k += 5) { const h = path.ph[idx(d + k)]; turn += Math.abs(Math.atan2(Math.sin(h - h0), Math.cos(h - h0))); h0 = h; }
  return Math.min(1, turn / 2.6);
}
let camBend = 0;
// The player's engine voice, by car
const ENGINE_VOICE = { police: 'v8', suv: 'v8', 'suv-luxury': 'v8', formula: 'scream', 'race-future': 'scream', race: 'scream', speedster: 'scream', 'hatchback-sports': 'buzz', wedge: 'buzz' };
const engineVoice = () => ENGINE_VOICE[profile && profile.current] || 'std';
function updateCamera(dt) {
  if (camMode !== 'free') {
    let zoom = 1, fx0 = view.bounds.cx, fz0 = view.bounds.cz;
    const at = (r, ahead) => { const g = looks.get(r).group; return [g.position.x + Math.sin(g.rotation.y) * ahead, g.position.z + Math.cos(g.rotation.y) * ahead]; };
    const slow = warp.until > performance.now();
    if (slow && moment && moment.other) { // slow motion: frame both cars
      const [ax, az] = at(moment.r, 0), [bx, bz] = at(moment.other, 0);
      fx0 = (ax + bx) / 2; fz0 = (az + bz) / 2; zoom = followZoom() * 1.25;
    } else if (attract) {
      if (race.clock > starUntil) { star = pick(race.racers.filter((r) => !r.finished)) || star; starUntil = race.clock + 7; }
      [fx0, fz0] = at(star, 2); zoom = followZoom() * (screen === 'title' ? 0.55 : 0.8);
    } else if (camMode === 'follow') { // look down the road, not just along the car's nose; pull back for hairpins ahead
      const bend = bendAhead(player.d), [cx, cz] = at(player, 0), [rx, rz] = roadAt(player.d + 4 + player.v * 0.25 * (1 - bend * 0.5));
      camBend += (bend - camBend) * Math.min(1, dt * 1.5);
      fx0 = cx * 0.35 + rx * 0.65; fz0 = cz * 0.35 + rz * 0.65; zoom = followZoom() / (1 + camBend * 0.35);
    }
    else if (camMode === 'race' && moment && race.clock < moment.until) { [fx0, fz0] = at(moment.r, 0); zoom = followZoom() * 0.9; }
    view.tx = fx0; view.tz = fz0; view.tzoom = zoom;
    const focusCar = (slow && moment) ? moment.r : attract ? star : camMode === 'follow' ? player : (moment && race.clock < moment.until ? moment.r : null);
    view.ty = focusCar && looks.get(focusCar) ? looks.get(focusCar).group.position.y : path.y + (path.py ? path.py[0] : 0);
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
  if (photo.on && touches.size === 1) { view.setYaw(view.yaw - dx * 0.008); return; } // photo mode: one finger turns the camera round the car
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
const buzz = (ms) => settings.vibrate && navigator.vibrate && navigator.vibrate(ms);
// A rival says something in character.
function chatter(r) { const pr = SN.PERSONAS[r.persona]; if (pr) popup(r, pick(pr.lines), 'say'); }
// Comic-style pop text over a car.
function popup(r, text, cls = '') {
  if (!looks.get(r)) return;
  const g = looks.get(r).group;
  tmp.set(g.position.x, g.position.y + 1.2, g.position.z).project(view.camera);
  const el = document.createElement('b'); el.textContent = text; el.className = cls;
  el.style.left = `${((tmp.x + 1) / 2 * appW()).toFixed(0)}px`; el.style.top = `${((1 - tmp.y) / 2 * appH()).toFixed(0)}px`;
  $('popups').appendChild(el); setTimeout(() => el.remove(), 1150);
}
// The kinds of road this driver has won on (for the Grand Tour medal)
function wonOn(place) {
  const w = profile.wonOn = profile.wonOn || [];
  if (place === 1 && !player.dnf && courseType && !w.includes(courseType)) w.push(courseType);
  return w.length;
}
// The sound bed under a race: crickets at night, birds in green places by day, wind on snow and sand
function ambienceFor() {
  if (weather === 'rain') return null; // the rain is loud enough
  if (weather === 'night') return path.style === 'city' ? null : 'crickets';
  if (['snow', 'desert'].includes(path.style)) return 'wind';
  return ['forest', 'lake', 'mountain', 'touge', 'island'].includes(path.style) ? 'birds' : null;
}
// The weekly hunt's field: a seeded season roster (so returning rivals and a nemesis can turn up),
// bent by the week's rule.
function huntField(route) {
  const se = SN.newSeason(profile, G.rivalRange(profile), 1), list = SN.roundRivals(se, route);
  for (const e of list) {
    if (route.hunt === 'kings' && !e.nemesis) e.skills = [...new Set([...(e.skills || []), 'drift_king'])];
    if (route.hunt === 'hunter' && e.nemesis) { for (const k of ['rc', 'ctl', 'nrv', 'dft', 'eng', 'grip']) e[k] = Math.min(10, e[k] + 1.5); e.title = 'The Hunter'; }
  }
  if (route.hunt !== 'hunter') { const n = list.find((e) => e.nemesis); if (n) n.nemesis = false; } // only the Hunter week has a nemesis
  return list;
}
function huntRules(route) {
  if (route.hunt === 'glass') for (const r of race.racers) r.dmgMul *= 2;
  if (route.hunt === 'storm') race.setWeather('rain');
}
// ---- time trial and ghosts ----
const ghost = { g: null, car: null, rec: null, marks: [], lastLap: -1, next: 0 };
async function setupGhost(route) {
  if (ghost.car) { scene.remove(ghost.car.group); ghost.car = null; }
  ghost.rec = GH.recorder(); ghost.marks = []; ghost.lastLap = -1; ghost.next = 0;
  const key = route.course + '/' + route.size;
  ghost.g = route.ghost || (profile.ghosts && profile.ghosts[key]) || null;
  if (!ghost.g) return;
  const car = await makeCar(...G.modelOf(profile.current), {});
  car.group.scale.setScalar(CAR_W / car.width);
  car.group.traverse((o) => { if (o.isMesh) { o.material = o.material.clone ? (Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone()) : o.material; for (const m of [].concat(o.material)) { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; } o.castShadow = false; } });
  scene.add(car.group); ghost.car = car;
}
function stepGhost() { // record the player; move the ghost along its best lap
  if (!(offer && offer.trial) || !race.green) return;
  if (race.clock >= ghost.next) { ghost.rec.add(race.clock, player.lap, player.d); ghost.next = race.clock + 0.05; }
  if (player.lap !== ghost.lastLap) { ghost.marks.push(race.clock); ghost.lastLap = player.lap; }
  if (!ghost.car) return;
  const d = player.lap > 0 || player.stats.lapStart > 0 ? GH.ghostAt(ghost.g, race.clock - player.stats.lapStart) : null;
  ghost.car.group.visible = d !== null && !player.finished;
  if (d === null) return;
  const f = d / STEP, i = Math.floor(f) % path.n, j = (i + 1) % path.n, t = f - Math.floor(f);
  ghost.car.group.position.set(path.px[i] + (path.px[j] - path.px[i]) * t, roadY(d), path.pz[i] + (path.pz[j] - path.pz[i]) * t);
  ghost.car.group.rotation.y = path.ph[i];
}
// After a trial: keep the best lap as your ghost if it beats the one you had.
function finishTrial() {
  if (!(offer && offer.trial) || !ghost.rec) return '';
  const best = player.stats.bestLap; if (!isFinite(best)) return '';
  let t0 = null; for (let k = 1; k < ghost.marks.length; k++) if (Math.abs(ghost.marks[k] - ghost.marks[k - 1] - best) < 0.06) { t0 = ghost.marks[k - 1]; break; }
  if (t0 === null) return '';
  const d = ghost.rec.lap(t0, t0 + best, path.length); if (!d) return '';
  const key = offer.course + '/' + offer.size, mine = (profile.ghosts = profile.ghosts || {})[key];
  const vs = offer.ghost && offer.ghost.name ? offer.ghost : null;
  let note = vs ? (best < vs.t ? `You beat ${vs.name}'s ghost by ${(vs.t - best).toFixed(2)} s!` : `${vs.name}'s ghost was ${(best - vs.t).toFixed(2)} s quicker.`) : '';
  if (!mine || best < mine.t - 0.005) { profile.ghosts[key] = { course: offer.course, size: offer.size, t: +best.toFixed(2), name: profile.driver.name, d: d.map((x) => +x.toFixed(1)) }; note += `${note ? ' ' : ''}New ghost saved: ${lapFmt(best)}${mine ? ` (was ${lapFmt(mine.t)})` : ''}.`; }
  G.saveProfile(profile);
  return note;
}
$('trial').addEventListener('click', () => { const c = $('course').value, s = $('size').value; newRace({ trial: true, daily: true, course: c, size: s, weather: 'clear', seed: GH.trialSeed(c, s), twist: 'none' }); });
$('ghostcode').addEventListener('click', () => {
  const c = $('course').value, s = $('size').value, mine = profile.ghosts && profile.ghosts[c + '/' + s];
  const code = prompt(mine ? `Your ghost on ${COURSE_NAME[c]} (${lapFmt(mine.t)}). Copy it to share, or paste a friend's code to race it:` : `Paste a friend's ghost code to race it (run a time trial on ${COURSE_NAME[c]} to make your own):`, mine ? GH.encodeGhost(mine) : '');
  if (!code || (mine && code.trim() === GH.encodeGhost(mine))) return;
  const g = GH.decodeGhost(code); if (!g) { toast("That isn't a ghost code", 'bad'); return; }
  toast(`Racing ${g.name}'s ghost: ${lapFmt(g.t)}`, 'good');
  newRace({ trial: true, daily: true, course: g.course, size: g.size, weather: 'clear', seed: GH.trialSeed(g.course, g.size), twist: 'none', ghost: g });
});
// ---- first-race tutorial: Coach Kenji pauses the race to teach the three buttons, once ----
const COACH = {
  green: ['Green flag!', 'When the big button turns yellow, a rival is close enough to pass. Tap it to try. The closer you are, the better your odds.'],
  pressure: ['Sit on their bumper', "No room? Stay right behind them. Their 'rattled' meter fills, they make a mistake, and the button glows gold. Tap then for a bonus."],
  pace: ['Pace', 'The left button sets your pace. Attack is faster but eats your tires; Save looks after them. Watch the TIRES bar up top.'],
  block: ['They\'re coming for you!', 'A rival is attacking. The button turns red: tap BLOCK before the timer runs out to shut the door.'],
  risk: ['Risk', 'The right button arms a Risk boost: your next overtake gets better odds. You only get a few per race, so save them for a key pass.'],
};
const tutorial = { on: false, seen: new Set(), greenAt: 0 };
function coach(id) {
  if (!tutorial.on || tutorial.seen.has(id) || phase !== 'race' || !$('coach').classList.contains('hidden')) return false;
  tutorial.seen.add(id); paused = true;
  $('coach-face').innerHTML = face('Kenji', 64); $('coach-t').textContent = COACH[id][0]; $('coach-s').textContent = COACH[id][1];
  setClass('coach', 'hidden', false); audio.play('confirm', { volume: 0.4, rate: 1.2 });
  if (tutorial.seen.size >= Object.keys(COACH).length) { settings.tips = settings.tips || {}; settings.tips.tutorial = 1; S.saveSettings(settings); }
  return true;
}
$('coach-ok').addEventListener('click', () => { setClass('coach', 'hidden', true); paused = false; });
function coachTick(mode) { // called from the HUD each frame during a tutorial race
  if (!tutorial.on || !race.green) return;
  if (!tutorial.greenAt) tutorial.greenAt = race.clock;
  const t = race.clock - tutorial.greenAt;
  if (mode === 'threat' && coach('block')) return;
  if (t > 1 && coach('green')) return;
  if (t > 8 && target && target.pressure > 30 && coach('pressure')) return;
  if (t > 16 && coach('pace')) return;
  if (t > 28) coach('risk');
}
// Drifting particles in the air: snow, desert dust, falling leaves in the woods, blossom by the lake
const ambientFor = (st) => (path.autumn || st === 'forest' ? 'leaves' : { snow: 'snow', desert: 'dust', lake: 'petals' }[st] || null);
// The race commentary ticker: one line at a time, a few seconds each.
const CALLERS = ['MC REN', 'DJ AKI', 'VOX MIO'];
let tickerTimer = 0, lastCall = -99;
function say(text, force = false) {
  if (!race || (!force && race.clock - lastCall < 4)) return;
  lastCall = race.clock;
  $('ticker').innerHTML = `<em>${pick(CALLERS)}</em>${text}`; setClass('ticker', 'hidden', false);
  clearTimeout(tickerTimer); tickerTimer = setTimeout(() => setClass('ticker', 'hidden', true), 3200);
}
// First-time tips: each shows once per device (Settings can bring them back).
const TIPS = {
  overtake: ['Overtake', 'Yellow means go: tap to try a pass at the odds shown. Closer = better odds.'],
  perfect: ['Perfect moment', 'When a rival cracks, the button glows gold. Tap right then for +15% on the pass.'],
  pressure: ['Pressure', "No room to pass? Stay right behind them. Their 'rattled' meter fills until they make a mistake, then strike."],
  block: ['Block!', 'A rival is attacking you. Tap the red button before the timer runs out to shut the door.'],
  push: ['Push', 'Clear road ahead: tap Push to drive harder for a few seconds and catch the next car. It wears your tires.'],
  pace: ['Pace', 'Attack is faster but eats tires; Save keeps them alive for the end. Rivals manage theirs too.'],
};
function tip(id) {
  settings.tips = settings.tips || {};
  if (settings.tips[id] || !$('tip').classList.contains('hidden')) return;
  if (race && (race.clock - (tip.last ?? -99) < 20 || (race.green && race.clock - race.greenAt < 4))) return;
  tip.last = race ? race.clock : 0;
  settings.tips[id] = 1; S.saveSettings(settings);
  $('tip-t').textContent = TIPS[id][0]; $('tip-s').textContent = TIPS[id][1];
  setClass('tip', 'hidden', false); clearTimeout(tip.t); tip.t = setTimeout(() => setClass('tip', 'hidden', true), 6000);
}
$('tip').addEventListener('pointerdown', () => setClass('tip', 'hidden', true));
// Minimap: the course outline once per course, dots for every car each frame. Turned to match
// the camera, so "up" on the map is "up" on screen.
const mm = $('minimap').getContext('2d'); let mmBase = null, mmT = null;
function buildMinimap() {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(view.camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(view.camera.quaternion);
  const proj = (x, z) => [x * right.x + z * right.z, -(x * up.x + z * up.z)];
  const pts = []; for (let i = 0; i < path.n; i += 8) pts.push(proj(path.px[i], path.pz[i]));
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (const [a, b] of pts) { a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  const k = 168 / Math.max(a1 - a0, b1 - b0), ox = 100 - (a0 + a1) / 2 * k, oz = 100 - (b0 + b1) / 2 * k;
  mmT = (x, z) => { const [a, b] = proj(x, z); return [ox + a * k, oz + b * k]; };
  mmBase = document.createElement('canvas'); mmBase.width = mmBase.height = 200;
  const g = mmBase.getContext('2d'); g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(ox + a * k, oz + b * k) : g.moveTo(ox + a * k, oz + b * k))); g.closePath();
  g.strokeStyle = '#0b0c12'; g.lineWidth = 12; g.stroke(); g.strokeStyle = '#A3A7B7'; g.lineWidth = 6; g.stroke();
  const [sx, sz] = mmT(path.px[0], path.pz[0]); g.fillStyle = '#F2F2F5'; g.fillRect(sx - 5, sz - 5, 10, 10);
}
function drawMinimap() {
  if (!mmBase) return;
  mm.clearRect(0, 0, 200, 200); mm.drawImage(mmBase, 0, 0);
  for (const r of race.racers) {
    if (r.dnf) continue;
    const g = looks.get(r).group.position, [x, z] = mmT(g.x, g.z);
    mm.fillStyle = r.isPlayer ? '#F5C542' : r.nemesis ? '#EC4899' : r === target ? '#E5484D' : '#F2F2F5';
    mm.beginPath(); mm.arc(x, z, r.isPlayer ? 9 : 6, 0, 7); mm.fill();
    if (r.isPlayer) { mm.strokeStyle = '#0b0c12'; mm.lineWidth = 3; mm.stroke(); }
  }
}

let target = null, lastPlace = 0, placeFlash = 0, driftRun = 0, tireWarned = false;
const freshStats = () => ({ combo: 0, bestCombo: 0, lastPass: -99, comboCash: 0, rattled: 0 });
let stats = freshStats();
// pause and fast-forward
let paused = false, ff = false;
function setFF(on) { ff = on; setClass('ff', 'on', on); }
onTap('ff', () => { if (phase === 'race') setFF(!ff); });
onTap('pause', () => { if (phase !== 'race' && phase !== 'quali') return; paused = true; audio.engineOff(); $('pm-note').textContent = offer && !offer.daily ? 'Quitting a season round counts as a DNF.' : ''; setClass('pausemenu', 'hidden', false); });
$('pm-resume').addEventListener('click', () => { paused = false; setClass('pausemenu', 'hidden', true); if (phase === 'race') audio.engineOn(engineVoice()); });
$('pm-restart').addEventListener('click', () => { paused = false; setClass('pausemenu', 'hidden', true); if (offer && !offer.daily) { toast('No restarts in a season', 'bad'); return; } newRace(offer); });
$('pm-quit').addEventListener('click', () => {
  paused = false; setClass('pausemenu', 'hidden', true);
  if (offer && !offer.daily) { player.dnf = true; player.damage = Math.max(player.damage, 0); endRace(); return; }
  phase = 'done'; audio.engineOff(); openGarage();
});
// The cars are about half real size, so speeds read best scaled up: shown in km/h or mph.
const SPEED_SCALE = 6.3;
const speedText = (v) => settings.units === 'mph' ? `${Math.round(v * SPEED_SCALE / 1.609)} mph` : `${Math.round(v * SPEED_SCALE)} km/h`;
function hud(dt) {
  if (offer && offer.trial) { // time trial: the lap clock and the gap to the ghost
    setText('pos', `L${Math.min(laps, player.lap + 1)}`);
    const lt = race.clock - player.stats.lapStart, gd = ghost.g && race.green ? GH.ghostTimeAt(ghost.g, player.d) - lt : null;
    setText('field', gd === null || player.lap === 0 ? ` / ${laps}` : ` ${gd >= 0 ? '−' : '+'}${Math.abs(gd).toFixed(2)}s`);
    setClass('field', 'ahead', gd !== null && gd >= 0);
  } else if (offer && offer.duel) { // a duel: your role and the gap in seconds instead of a position
    const them = race.racers.find((r) => !r.isPlayer), g = race.gap(player, them) / Math.max(4, player.v);
    setText('pos', offer.meLead ? 'LEAD' : 'CHASE'); setText('field', ` ${g > 0 ? '−' : '+'}${Math.abs(g).toFixed(1)}s`);
  } else {
    setText('pos', `P${player.place || '–'}`);
    setText('field', ` / ${race.racers.filter((r) => !r.dnf).length}`);
  }
  if (phase === 'race' && race.green && laps > 1 && player.lap === laps - 1 && !finalLapShown && !player.finished) {
    finalLapShown = true;
    $('count').textContent = 'FINAL LAP'; setClass('count', 'banner', true); setClass('count', 'roll', false); setClass('count', 'hidden', false);
    setTimeout(() => { setClass('count', 'hidden', true); setClass('count', 'banner', false); }, 1600);
    audio.beep(880, 0.1, 0.25); setTimeout(() => audio.beep(1320, 0.25, 0.25), 140);
  }
  setText('lap', `Lap ${Math.min(laps, Math.max(1, player.lap + 1))}/${laps}${race.green && !player.finished && player.lap >= 0 ? ' · ' + lapFmt(race.clock - player.stats.lapStart).slice(0, -1) : ''}`);
  const tags = [Math.abs(player.drift) > 0.12 ? 'drift' : '', player.towT > 0 ? 'slipstream' : '', player.zoneT > 0 ? 'ZONE' : ''].filter(Boolean);
  setText('speed', `${speedText(player.v)}${tags.length ? ' · ' + tags.join(' · ') : ''}`);
  drawStrip();
  // time to the car ahead and behind, at the player's speed
  const others = race.racers.filter((r) => r !== player && !r.dnf && !r.finished);
  const near = (dir) => others.map((r) => race.gap(player, r) * dir).filter((g) => g > 0).reduce((m, g) => Math.min(m, g), Infinity);
  const secs = (g) => (g === Infinity ? '–' : (g / Math.max(4, player.v)).toFixed(1) + 's');
  setText('gaps', `▲ ${secs(near(1))}   ▼ ${secs(near(-1))}`);
  setText('dmgv', `${Math.round(player.damage)}%`); setStyle('dmgbar', 'width', `${Math.round(player.damage)}%`);
  const tires = Math.round(100 - player.wear);
  setText('tirev', `${player.compound[0].toUpperCase()} · ${tires}%`); setStyle('tirebar', 'width', `${tires}%`);
  // flash the position green or red when it changes
  if (lastPlace && player.place !== lastPlace && phase === 'race') {
    setClass('pos', 'up', player.place < lastPlace); setClass('pos', 'down', player.place > lastPlace); placeFlash = 0.8;
    const pe = $('pos'); pe.classList.remove('pop'); void pe.offsetWidth; pe.classList.add('pop');
  }
  lastPlace = player.place;
  if (placeFlash > 0 && (placeFlash -= dt) <= 0) { setClass('pos', 'up', false); setClass('pos', 'down', false); }
  const racing = phase === 'race' && race.green && !player.finished && !player.dnf;
  setText('pace-lbl', `Pace: ${['Save', 'Steady', 'Attack'][player.pace + 1]}`); setText('pace-n', `${Math.round(100 - player.wear)}%`);
  setClass('pace', 'attack', player.pace > 0); setClass('pace', 'save', player.pace < 0); setClass('pace', 'off', !racing);
  setText('risk-n', `×${player.risk}`); setClass('risk', 'off', !racing || (player.risk <= 0 && !player.riskOn));
  setClass('risk', 'on', player.riskOn);
  setClass('speedlines', 'on', player.surgeT > 0 || player.zoneT > 0 || player.pushT > 0);
  // the faster you go, the more the edges of the screen darken
  setStyle('vignette', 'opacity', (Math.max(0, Math.min(0.55, (player.v - 15) / 12 + (player.pushT > 0 ? 0.2 : 0)))).toFixed(2));
  // worn tires: the readout pulses red, and once a race a nudge towards Save
  const worn = racing && player.wear > 70;
  setClass('tirev', 'low', worn); setClass('pace', 'low', worn && player.pace >= 0);
  if (worn && !tireWarned) { tireWarned = true; toast('Tires are going off: tap Pace to save them', 'bad'); buzz([20, 40, 20]); }
  setClass('speedlines', 'tow', player.towT > 0 && player.surgeT <= 0);
  drawMinimap();
  // drift popups: when a slide ends, how far it went
  if (Math.abs(player.drift) > 0.12) driftRun += player.v * dt;
  else if (driftRun > 10) { popup(player, `DRIFT ${Math.round(driftRun)} m`, 'cyan'); driftRun = 0; } else driftRun = 0;
  // fast-forward switches itself off when something's happening
  if (ff && (race.threat || (target && race.gap(player, target) < 10) || player.finished)) setFF(false);
  // The action button does whatever the moment calls for:
  //   BLOCK (red, timer)  a rival is going for you: tap to shut the door
  //   OVERTAKE (yellow)   someone within reach and room to pass; odds drop the further back you are
  //   PRESSURE (grey)     someone ahead but no room: sitting on them fills their pressure meter
  //   PUSH (cyan)         clear road: drive harder for a few seconds to catch up (wears tires)
  const threat = race.threat && race.threat.b === player ? race.threat : null;
  target = racing ? race.attackTarget(player) : null;
  let mode = 'idle', odds = '', label = 'Overtake', meter = 0, sub = racing ? '' : phase === 'race' && !race.green ? 'Rolling start · hold position' : '';
  if (racing && threat) {
    mode = 'threat'; label = player.defendOn ? 'BLOCKING!' : 'BLOCK!';
    sub = `${threat.a.name} is going for it`; meter = Math.max(0, (threat.until - race.clock) / THREAT_TIME);
    odds = player.defendOn ? '🛡' : '';
  } else if (racing && player.pass) { mode = 'busy'; sub = `Passing ${player.pass.b.name}…`; }
  else if (target) {
    const room = race.freeLane(player, target) !== null, pct = race.overtakeChance(player, target), g = race.gap(player, target);
    meter = Math.max(0, target.pressure) / 100;
    if (race.clock - player.lastTry < RETRY_TIME) { mode = 'busy'; sub = 'Get ready…'; }
    else if (room) { mode = 'ready'; odds = `${pct}%`; sub = `vs ${target.name} · ${g > 7 ? 'from range · ' : ''}${target.mistakeT > 0 ? 'THEY SLIPPED!' : race.straightness(player.d) > 0.5 ? 'straight' : 'bend'}`; }
    else {
      mode = 'wait'; label = target.mistakeT > 0 ? 'They slipped!' : 'Pressure';
      const m = race.nextPassingPlace(player.d, player);
      sub = `${target.mistakeT > 0 ? `${target.name} is off line` : `${target.name} ${Math.max(0, Math.round(target.pressure))}% rattled`} · ${m === Infinity ? 'no room' : m < 8 ? 'opening up' : 'room in ' + Math.round(m / 10) * 10 + ' m'}`;
    }
    setText('tag', `${target.name} · ${mode === 'ready' ? pct + '%' : Math.max(0, Math.round(target.pressure)) + '% rattled'}`);
  } else if (racing) {
    if (player.pushT > 0) { mode = 'pushing'; label = 'Pushing!'; sub = 'Tires wearing fast'; meter = player.pushT / PUSH_TIME; }
    else if (player.pushCool > 0) { mode = 'idle'; label = 'Push'; sub = `Recharging · ${Math.ceil(player.pushCool)} s`; meter = 1 - player.pushCool / PUSH_COOL; }
    else { mode = 'push'; label = 'Push'; const ga = near(1) / Math.max(4, player.v); sub = near(1) === Infinity ? (player.place === 1 ? 'Clear road · you lead!' : 'Clear road · chase them down') : `${ga.toFixed(1)} s to the car ahead${ga > 2.5 ? ' · or ▶▶ to skip ahead' : ''}`; }
  }
  for (const c of ['off', 'wait', 'threat', 'push', 'pushing']) setClass('overtake', c, false);
  coachTick(mode);
  const perfectNow = mode === 'ready' && !!target && target.mistakeT > MISTAKE_TIME - PERFECT_WINDOW;
  setClass('overtake', 'perfect', perfectNow); if (perfectNow) tip('perfect'); // the perfect moment: tap now
  if (mode === 'threat') setClass('overtake', 'threat', true);
  else if (mode === 'push') setClass('overtake', 'push', true);
  else if (mode === 'pushing') setClass('overtake', 'pushing', true);
  else if (mode !== 'ready') { setClass('overtake', 'off', true); setClass('overtake', 'wait', mode === 'wait'); }
  setText('ot-lbl', label); setText('ot-odds', odds); setText('ot-sub', sub);
  setStyle('ot-meter', 'width', `${Math.round(meter * 100)}%`);
  if (mode === 'ready') tip('overtake'); else if (mode === 'push' && race.clock - race.greenAt > 8) tip('push'); else if (player.wear > 35) tip('pace');
  // name tag over the targeted rival
  targetRing.visible = !!target;
  setClass('tag', 'hidden', !target);
  if (target) {
    const g = looks.get(target).group;
    tmp.set(g.position.x, g.position.y + 1.6, g.position.z).project(view.camera);
    const tx = Math.max(54, Math.min(appW() - 54, (tmp.x + 1) / 2 * appW())), ty = Math.max(view.top + 24, (1 - tmp.y) / 2 * appH());
    $('tag').style.transform = `translate(${tx.toFixed(0)}px, ${ty.toFixed(0)}px) translate(-50%, -100%)`;
    targetRing.position.set(g.position.x, roadY(target.d) + 0.03, g.position.z);
  }
}
onTap('overtake', () => {
  if (phase !== 'race' || player.finished || player.dnf || !race.green) return;
  if (!race.threat && race.clock - (race.threatEndedAt ?? -9) < 0.7) return; // a late Block tap shouldn't launch an overtake
  if (race.threat && race.threat.b === player) { if (race.defend(player)) { buzz(25); audio.play('confirm', { volume: 0.6 }); popup(player, 'BLOCK!', 'pink'); } return; }
  if (!target) { if (offer && offer.hunt === 'nopush') { toast('No Push this week', 'bad'); return; } if (race.usePush(player)) { buzz(15); audio.play('nitro', { volume: 0.35, rate: 1.4 }); popup(player, 'PUSH!', 'cyan'); } return; }
  if (race.clock - player.lastTry < RETRY_TIME) return;
  if (race.attemptOvertake(player, target) === 'blocked') { tip('pressure'); toast(`No room: stay close and rattle ${target.name}`, 'bad'); }
});
onTap('pace', () => {
  if (phase !== 'race' || !race.green || player.finished) return;
  player.pace = player.pace === 0 ? 1 : player.pace === 1 ? -1 : 0;
  buzz(10); tip('pace');
  toast(['Saving tires', 'Steady pace', 'Attack! Tires will suffer'][player.pace + 1], player.pace > 0 ? 'bad' : 'good');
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

// ---------- big moments: cut-ins and slow motion ----------
// Cut-in: a slanted banner with the driver and the move they just pulled, one at a time.
const cutQueue = [];
let cutBusy = false;
const skillSeen = new Map(); // racer+skill → race time of its last cut-in
function cutin(r, title, sub, cls = null, ms = 1500) {
  if (cutQueue.length > 2) return;
  cutQueue.push({ r, title, sub, cls, ms });
  if (!cutBusy) nextCutin();
}
function nextCutin() {
  const c = cutQueue.shift(); if (!c) { cutBusy = false; return; }
  cutBusy = true;
  const el = $('cutin');
  el.className = (c.cls || (c.r.isPlayer ? 'mine' : 'theirs')) + (c.r && c.r.name ? ' hasface' : '');
  $('cut-face').innerHTML = c.r && c.r.name ? face(c.r.name, 74) : '';
  $('cut-name').textContent = c.r.isPlayer ? 'YOU' : c.r.name.toUpperCase();
  $('cut-title').textContent = c.title; $('cut-sub').textContent = c.sub || '';
  void el.offsetWidth; el.classList.add('show');
  setTimeout(() => { el.classList.remove('show'); setTimeout(nextCutin, 250); }, c.ms);
}
// Slow motion for a moment of real time (the simulation runs slower, the camera frames it).
const warp = { until: 0, scale: 1 };
function slowmo(secs, scale) { warp.until = performance.now() + secs * 1000; warp.scale = scale; }

// What happened in the simulation this frame, turned into messages, effects and camera moments.
function handleEvents() {
  for (const e of race.events) {
    const involvesMe = !!player && ((e.a && e.a.isPlayer) || (e.b && e.b.isPlayer));
    if (attract) { // behind the menus: just the spectacle
      if (e.type === 'overtake' && e.contact) { const ga = looks.get(e.a).group.position, gb = looks.get(e.b).group.position; fx.sparks(tmp.set((ga.x + gb.x) / 2, ga.y, (ga.z + gb.z) / 2)); }
      if (e.type === 'battle' || (e.type === 'overtake' && e.ok)) keyMoment(e.a, 2.5, e.b);
      continue;
    }
    if (e.type === 'green') {
      $('count').textContent = 'GO!'; setClass('count', 'roll', false);
      setTimeout(() => setClass('count', 'hidden', true), 900);
      audio.beep(1320, 0.35, 0.3); buzz(30); audio.cheer(2.6, 0.14);
      say(pick(['And they\'re off!', 'Green flag! Here we go!', 'The last car crosses: GO GO GO!']), true);
      continue;
    }
    if (e.type === 'jump') {
      if (e.a.isPlayer) { popup(e.a, 'AIR!', 'cyan'); slowmo(0.6, 0.45); hiMoment(3, e.a, null, 'the jump'); player.stats.jumps++; }
      else if (Math.abs(race.gap(player, e.a)) < 30) popup(e.a, 'AIR!', 'cyan');
      continue;
    }
    if (e.type === 'land') { if (e.a.isPlayer) { shake = 0.25; buzz(30); audio.play('hit', { volume: 0.35, rate: 0.7 }); } const p0 = looks.get(e.a).group.position; fx.sparks(tmp.set(p0.x, p0.y, p0.z), 10); continue; }
    if (e.type === 'threat') {
      if (e.b.isPlayer) { popup(e.a, '!!', 'pink'); tip('block'); buzz([30, 30, 30]); audio.beep(520, 0.08, 0.2); setTimeout(() => audio.beep(520, 0.08, 0.2), 120); if (rng() < 0.4) chatter(e.a); }
      continue;
    }
    if (e.type === 'mistake') {
      if (e.b.isPlayer && seasonRace()) SN.remember(profile.season, e.a.name, 'rattled');
      if (e.b.isPlayer) { popup(e.a, 'RATTLED!', 'pink'); toast(`${e.a.name} cracked! Go now!`, 'good'); stats.rattled++; buzz(20); audio.play('skill', { volume: 0.4, rate: 1.3 }); say(`${e.a.name} cracks under the pressure!`); }
      else if (e.a.isPlayer) { popup(e.a, 'RAN WIDE', 'pink'); toast(`${e.b.name} rattled you: you ran wide`, 'bad'); }
      else if (Math.abs(race.gap(player, e.a)) < 30) popup(e.a, 'Ran wide!', 'pink');
      continue;
    }
    if (e.type === 'fastest') {
      if (e.a.isPlayer) { popup(e.a, 'FASTEST LAP!', 'green'); toast('Fastest lap of the race!', 'good'); say(`Purple sector! ${e.a.name} sets the fastest lap!`); }
      else if (race.clock > race.greenAt + 20) say(`${e.a.name} goes fastest: ${e.time.toFixed(2)} s`);
      continue;
    }
    if (e.type === 'overtake') {
      const mine = e.a.isPlayer;
      if (e.contact) { // the cars touch: sparks between them
        const ga = looks.get(e.a).group.position, gb = looks.get(e.b).group.position;
        fx.sparks(tmp.set((ga.x + gb.x) / 2, ga.y, (ga.z + gb.z) / 2));
      }
      if (involvesMe && !mine && !e.ok && e.blocked && seasonRace()) SN.remember(profile.season, e.a.name, 'blocked');
      if (involvesMe && !mine && !e.ok && e.blocked) { // the player shut the door
        toast(e.fizzled ? `${e.a.name} backs off` : `Blocked ${e.a.name}!`, 'good'); popup(player, 'DENIED!', 'green'); stats.combo = 0;
        hiMoment(2, e.b, e.a, `blocking ${e.a.name}`);
        say(pick([`${e.a.name} tries… and ${player.name} slams the door!`, `What a block from ${player.name}!`]));
        keyMoment(e.a, 2.0, e.b); buzz(20);
        if (e.contact) { audio.play('hit', { volume: 0.6 }); shake = 0.2; }
        continue;
      }
      if (involvesMe) {
        const good = mine === e.ok;
        // a won overtake is announced when it starts; 'passed' below confirms it once the car is by
        toast(mine ? (e.ok ? `Going past ${e.b.name}… (${e.chance}%)` : `${e.contact ? 'Contact! ' : ''}${e.b.name} shut the door (${e.chance}%)`)
          : (e.ok ? `${e.a.name} is coming past` : `You held off ${e.a.name}`), good ? 'good' : 'bad');
        keyMoment(e.a, 2.6, e.b);
        if (mine && e.contact) { shake = 0.35; buzz(60); }
        if (e.contact) audio.play('hit', { volume: 0.7 });
      } else if (Math.abs(race.gap(player, e.a)) < 25) keyMoment(e.a, 2.0, e.b);
    } else if (e.type === 'passed' && involvesMe && (e.a.nemesis || e.b.nemesis) && nemesisMoments < 3) {
      nemesisMoments++;
      if (e.a.nemesis) { cutin(e.a, e.a.title, pick(['"Too slow."', '"Is that all?"', '"Watch closely."', '"This road is mine."']), 'nemesis', 1800); toast(`${e.a.name} got past you`, 'bad'); }
      else { cutin(player, 'Passed the nemesis!', `${e.b.name}: "...Interesting."`, 'mine', 1800); toast(`Passed ${e.b.name}!`, 'good'); audio.play('pass', { volume: 0.7 }); }
      slowmo(0.8, 0.4); keyMoment(e.a, 2.2, e.b);
    } else if (e.type === 'passed' && involvesMe) {
      toast(e.a.isPlayer ? `Passed ${e.b.name}!` : `${e.a.name} got past you`, e.a.isPlayer ? 'good' : 'bad');
      if (seasonRace()) SN.remember(profile.season, e.a.isPlayer ? e.b.name : e.a.name, e.a.isPlayer ? 'iPassed' : 'passedMe');
      if (e.a.isPlayer || e.b.isPlayer) audio.whoosh(e.a.isPlayer ? 0.4 : 0.25);
      if (e.a.isPlayer) {
        buzz(25); audio.play('pass', { volume: 0.6 });
        // combos: passes in quick succession build a combo worth cash at the end
        stats.combo = race.clock - stats.lastPass < 10 ? stats.combo + 1 : 1; stats.lastPass = race.clock;
        stats.bestCombo = Math.max(stats.bestCombo, stats.combo);
        popup(player, stats.combo > 1 ? `${stats.combo}× COMBO!` : 'PASS!', stats.combo > 1 ? 'pink' : '');
        buzz(stats.combo > 1 ? [15, 40, 15, 40, 25] : [20, 30, 20]); // a pass you can feel
        hiMoment(3 + (e.b.nemesis ? 3 : 0) + stats.combo, e.a, e.b, e.b.nemesis ? `passing the nemesis ${e.b.name}` : `passing ${e.b.name}`);
        if (stats.combo > 1) { stats.comboCash += 25 * stats.combo; audio.play('coin', { volume: 0.5, rate: 0.9 + stats.combo * 0.1 }); }
        if (rng() < 0.5) chatter(e.b);
        say(pick([`${e.a.name} dives past ${e.b.name}!`, `A beauty from ${e.a.name}!`, `${e.b.name} can only watch ${e.a.name} go by!`]));
      } else { stats.combo = 0; if (rng() < 0.5) chatter(e.a); }
    } else if (e.type === 'perfect') {
      popup(e.a, 'PERFECT!', 'gold'); buzz([10, 30, 10]); audio.play('skill', { volume: 0.5, rate: 1.5 }); stats.perfects = (stats.perfects || 0) + 1;
    } else if (e.type === 'skill') {
      // your own moves always get a cut-in; a rival's only when it's used on you
      // A move used on someone gets a cut-in at most every 20 s; a passive one (Drift King through a
      // hairpin) only the first time each race, after that just a small floating label.
      const key = e.a.name + e.skill, last = skillSeen.get(key), passive = !e.b;
      if ((e.a.isPlayer || (e.b && e.b.isPlayer)) && (last === undefined || (!passive && race.t - last > 20))) {
        skillSeen.set(key, race.t);
        const s = SKILLS[e.skill];
        cutin(e.a, s.label, e.b ? (e.a.isPlayer ? `on ${e.b.name}` : 'on you') : s.what);
        if (e.a.isPlayer) slowmo(0.5, 0.5);
        audio.play('skill', { volume: 0.5, rate: e.a.isPlayer ? 1 : 0.8 });
      } else if (e.a.isPlayer) popup(e.a, SKILLS[e.skill].label.toUpperCase(), 'cyan');
    } else if (e.type === 'battle' && involvesMe) {
      toast('Side by side!', 'good'); keyMoment(e.a, 1.4, e.b); slowmo(1.1, 0.35); hiMoment(2, e.a, e.b, 'side by side');
      say(`Door to door: ${e.a.name} and ${e.b.name}!`, true);
    } else if (e.type === 'photo' && (involvesMe || e.a.place <= 3)) {
      toast(`Photo finish! ${e.a.isPlayer ? 'You' : e.a.name} by ${(e.margin * 1000).toFixed(0)} ms`, involvesMe && e.a.isPlayer ? 'good' : 'bad');
      keyMoment(e.a, 1.5, e.b); slowmo(1.6, 0.15); shake = 0.15;
      if (involvesMe) hiMoment(7, e.a, e.b, 'photo finish');
      if (e.a.isPlayer) stats.photoWin = true;
      if (involvesMe) { $('count').textContent = 'PHOTO FINISH'; setClass('count', 'banner', true); setClass('count', 'hidden', false); setTimeout(() => { setClass('count', 'hidden', true); setClass('count', 'banner', false); }, 1500); }
    } else if (e.type === 'dnf') {
      if (e.a.isPlayer) { toast('Wrecked!', 'bad'); buzz([80, 40, 80]); audio.play('wreck'); setTimeout(endRace, 1500); }
      else toast(`${e.a.name} is out!`, 'bad');
      fx.sparks(looks.get(e.a).group.position, 40);
      keyMoment(e.a, 2.0);
    } else if (e.type === 'finish' && e.a.place === 1 && !e.a.isPlayer) {
      say(offer && offer.duel ? `${e.a.name} crosses the line first!` : `${e.a.name} takes the win!`, true);
    } else if (e.type === 'finish' && e.a.isPlayer) {
      const duelRun = offer && offer.duel;
      say(duelRun ? (player.place === 1 ? `${player.name} crosses first!` : `${player.name} crosses the line second.`) : player.place === 1 ? `${player.name} WINS IT!` : `${player.name} home in P${player.place}.`, true);
      if (player.place === 1) hiMoment(5, player, race.finishOrder[1] || null, 'the win');
      if (!duelRun) toast(player.place === 1 ? 'You win!' : `Finished P${player.place}`, 'good');
      audio.play(player.place === 1 ? 'win' : player.place <= 3 ? 'finish' : 'lose', { volume: 0.8 }); audio.engineOff(); audio.screech(0);
      if (player.place <= 3) audio.cheer(3.2, 0.2);
      setTimeout(endRace, 1800);
    }
  }
  race.events.length = 0;
}

// ---------- garage ----------
let tab = 'tune';
const money = (n) => '$' + n.toLocaleString('en-US');
const pips = (base, total) => `<span class="pips">${Array.from({ length: 10 }, (_, k) => `<i class="${k < base ? 'b' : k < total ? 'f' : ''}"></i>`).join('')}</span>`;
const btn = (label, act, key, can = true, extra = '') => `<button class="buy ${can ? '' : 'off'} ${extra}" data-act="${act}" data-key="${key}" type="button">${label}</button>`;
function statRow(label, what, base, total, cost, action, key) {
  return `<div class="row"><div class="info"><div class="name"><span>${label}</span><span>${total}</span></div>${pips(base, total)}<div class="what">${what}</div></div>
    ${btn(cost === null ? 'Max' : '+1 · ' + money(cost), action, key, cost !== null && cost <= profile.cash)}</div>`;
}
function modRow(key) {
  const m = G.MODS[key], lvl = profile.cars[profile.current][key] || 0, cost = G.modCost(profile, key);
  const label = cost === null ? (m.max > 1 ? `Level ${lvl}` : 'Fitted') : money(cost);
  return `<div class="row"><div class="info"><div class="name"><span>${m.label}${m.max > 1 ? ` <small class="muted">${lvl}/${m.max}</small>` : ''}</span></div><div class="what">${m.what}</div></div>
    ${btn(label, 'mod', key, cost !== null && cost <= profile.cash)}</div>`;
}
function renderGarage() {
  const p = profile, car = G.CARS[p.current], st = G.carStats(p), up = p.cars[p.current];
  $('g-cash').textContent = money(p.cash);
  $('g-record').textContent = `${p.races} races · ${p.wins} wins · ${p.podiums} podiums`;
  $('g-car').textContent = car.label;
  $('g-blurb').textContent = `${G.DRIVE_LABEL[car.drive]} · ${G.carWeight(p)} kg. ${car.blurb}`;
  $('g-dmg').textContent = `${up.damage}%`; $('g-dmgbar').style.width = `${up.damage}%`;
  const rc = G.repairCost(p);
  $('g-repair').textContent = rc ? `Repair · ${money(rc)}` : 'No damage';
  $('g-repair').classList.toggle('off', !rc || rc > p.cash);
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  let html = '';
  if (tab === 'tune') { // car base stat shown in blue, upgrades in cyan
    html = '<p class="small muted">Blue is the car as built, cyan is your upgrades.</p>'
      + G.CAR_PARTS.map((part) => statRow(part.label, part.what, car[part.key], st[part.key], G.upgradeCost(p, part.key), 'upgrade', part.key)).join('')
      + modRow('turbo') + modRow('aero')
      + `<div class="row col"><div class="name">Tire compound <small class="muted">for the next race</small></div><div class="chips">${Object.entries(G.COMPOUNDS).map(([k, w]) => btn(w.split(':')[0], 'compound', k, true, up.compound === k ? 'sel' : 'ghost')).join('')}</div><div class="what">${G.COMPOUNDS[up.compound]}</div></div>`
      + Object.entries(G.SETUP).map(([key, s]) => `<div class="row col"><div class="name">${s.label} <small class="muted">free, change any time</small></div><div class="chips">${Object.entries(s.options).map(([k, o]) => btn(o.label, 'setup', key + ':' + k, true, (up[key] || s.def) === k ? 'sel' : 'ghost')).join('')}</div><div class="what">${s.options[up[key] || s.def].what}</div></div>`).join('');
  } else if (tab === 'style') {
    html = `<div class="row col"><div class="name">Paint</div><div class="swatches">${[...G.PAINTS, ...profile.extraPaints].map((c) => `<button type="button" class="sw ${up.paint === c ? 'sel' : ''}" data-act="paint" data-key="${c}" style="background:${c === 'stock' ? 'conic-gradient(#e5484d,#f5c542,#7fd46a,#3b82f6,#e5484d)' : c}" aria-label="${c === 'stock' ? 'Factory colour' : 'Paint ' + c}"></button>`).join('')}</div></div>`
      + `<div class="row col"><div class="name">Finish</div><div class="decals">${Object.entries(FINISHES).map(([f, l]) => `<button type="button" class="buy ${(up.finish || 'gloss') === f ? 'sel' : 'ghost'}" data-act="finish" data-key="${f}">${l}</button>`).join('')}</div></div>`
      + `<div class="row"><div class="info"><div class="name"><span>Tinted windows</span></div><div class="what">Dark glass all round.</div></div>${btn(up.tint ? 'On' : 'Off', 'tint', 0, true, up.tint ? 'sel' : 'ghost')}</div>`
      + `<div class="row"><div class="info"><div class="name"><span>Race number</span><span>${up.number || '–'}</span></div><div class="what">On both doors and the roof. 0 for none.</div></div><div class="numbtns">${btn('−', 'num', -1, true, 'ghost')}${btn('+', 'num', 1, true, 'ghost')}${btn('🎲', 'num', 0, true, 'ghost')}</div></div>`
      + (() => { const layers = up.decals && up.decals.length ? up.decals : up.decal ? [up.decal] : [];
        return `<div class="row col"><div class="name">Livery <small class="muted">stack up to 3 · tap again to remove</small></div><div class="decals">${['none', ...Object.keys(G.DECALS)].map((d) => { const k = layers.indexOf(d);
          return `<button type="button" class="buy ${(d === 'none' ? !layers.length : k >= 0) ? 'sel' : 'ghost'}" data-act="decal" data-key="${d}">${d === 'none' ? 'None' : G.DECALS[d]}${k >= 0 && layers.length > 1 ? ` <sup>${k + 1}</sup>` : ''}</button>`; }).join('')}</div>`; })()
      + (up.decal || up.number ? `<div class="swatches">${G.DECAL_COLORS.map((c) => `<button type="button" class="sw ${up.decalColor === c ? 'sel' : ''}" data-act="decalc" data-key="${c}" style="background:${c}" aria-label="Livery colour ${c}"></button>`).join('')}</div>` : '') + `</div>`
      + (up.number ? `<div class="row col"><div class="name">Number font</div><div class="decals">${Object.entries(G.NUM_FONT_LABELS).map(([f, l]) => btn(l, 'numfont', f, true, (up.numFont || 'italic') === f ? 'sel' : 'ghost')).join('')}</div></div>` : '')
      + `<div class="row col"><div class="name">Sponsor sticker <small class="muted">earned from sponsor deals and weekly hunts</small></div><div class="decals">${btn('None', 'sticker', '', true, up.sticker ? 'ghost' : 'sel')}${(p.stickers || []).map((k) => btn(G.STICKER_LABELS[k], 'sticker', k, true, up.sticker === k ? 'sel' : 'ghost')).join('') || '<span class="muted small">None yet: complete a sponsor deal in a season</span>'}</div></div>`
      + modRow('carbonHood') + modRow('carbonRoof')
      + (up.aero ? `<div class="row col"><div class="name">Spoiler style</div><div class="decals">${btn('Wing', 'spoilert', 'a', true, (up.spoilerType || 'a') === 'a' ? 'sel' : 'ghost')}${btn('Ducktail', 'spoilert', 'b', true, up.spoilerType === 'b' ? 'sel' : 'ghost')}</div></div>` : '')
      + `<div class="row col"><div class="name">Rims</div><div class="swatches"><button type="button" class="sw ${up.rims ? '' : 'sel'}" data-act="rims" data-key="" aria-label="Stock rims">–</button>${G.RIMS.map((c) => `<button type="button" class="sw ${up.rims === c ? 'sel' : ''}" data-act="rims" data-key="${c}" style="background:${c}" aria-label="Rims ${c}"></button>`).join('')}</div></div>`
      + `<div class="row col"><div class="name">Boost flame <small class="muted">(Push and surges)</small></div><div class="swatches">${G.FLAMES.map((c) => `<button type="button" class="sw ${(up.flame || G.FLAMES[0]) === c ? 'sel' : ''}" data-act="flame" data-key="${c}" style="background:${c}" aria-label="Flame ${c}"></button>`).join('')}</div></div>`
      + modRow('glow')
      + (up.glow ? `<div class="row col"><div class="name">Glow colour</div><div class="swatches">${G.GLOWS.map((c) => `<button type="button" class="sw ${up.glowColor === c ? 'sel' : ''}" data-act="glowc" data-key="${c}" style="background:${c}" aria-label="Glow ${c}"></button>`).join('')}</div></div>` : '');
  } else if (tab === 'driver') {
    html = G.DRIVER_SKILLS.map((sk) => statRow(sk.label, sk.what, 0, p.driver[sk.key], G.trainCost(p, sk.key), 'train', sk.key)).join('');
  } else if (tab === 'skills') {
    html = `<p class="small muted">Signature moves. Equip up to ${G.SKILL_SLOTS}; they trigger by themselves in the race.</p>` + Object.entries(SKILLS).map(([id, s]) => {
      const owned = p.skills.owned.includes(id), on = p.skills.equipped.includes(id);
      const b = owned ? btn(on ? 'Equipped' : 'Equip', 'equip', id, true, on ? 'sel' : 'ghost') : btn(money(G.SKILL_PRICE[id]), 'skill', id, G.SKILL_PRICE[id] <= p.cash);
      return `<div class="row"><div class="info"><div class="name"><span>${s.label}</span></div><div class="what">${s.what}</div></div>${b}</div>`;
    }).join('');
  } else {
    html = Object.entries(G.CARS).sort((a, b) => a[1].price - b[1].price).map(([id, c]) => { // cheapest first
      const owned = !!p.cars[id], here = p.current === id, s2 = G.carStats(p, id);
      const lockedCar = !owned && !SN.carOpen(p, id), need = SN.CAR_UNLOCK[id];
      const b = here ? btn('Driving', 'none', id, false) : owned ? btn('Drive', 'select', id) : lockedCar ? btn(`🔒 ${need.titles} title${need.titles > 1 ? 's' : ''}`, 'none', id, false) : btn(money(c.price), 'buy', id, c.price <= p.cash);
      return `<div class="row"><img class="thumb" data-thumb="${id}" alt=""><div class="info"><div class="name"><span>${c.label}</span><small class="muted">${G.DRIVE_LABEL[c.drive]} · ${owned ? G.carWeight(p, id) : c.weight} kg</small></div><div class="stats3"><span>Engine ${s2.eng}</span><span>Tires ${s2.grip}</span><span>Armour ${s2.arm}</span></div><div class="what">${c.blurb}</div></div>${b}</div>`;
    }).join('');
  }
  $('g-rows').innerHTML = html;
  document.querySelectorAll('#g-rows img[data-thumb]').forEach(async (img) => { img.src = await carThumb(img.dataset.thumb); });
  showPreview();
}
$('g-rows').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const { act, key } = b.dataset, p = profile;
  const up2 = () => p.cars[p.current];
  const actions = {
    upgrade: () => G.upgrade(p, key), train: () => G.train(p, key), buy: () => G.buyCar(p, key), select: () => G.selectCar(p, key),
    num: () => G.setNumber(p, +key === 0 ? 1 + Math.floor(Math.random() * 99) : ((up2().number || 0) + +key + 100) % 100),
    decal: () => G.toggleDecal(p, key), numfont: () => G.setNumFont(p, key), sticker: () => G.setSticker(p, key || null), decalc: () => G.setDecalColor(p, key), finish: () => G.setFinish(p, key), tint: () => G.setTint(p), spoilert: () => G.setSpoilerType(p, key), flame: () => G.setFlame(p, key), rims: () => G.setRims(p, key || null),
    mod: () => G.buyMod(p, key), paint: () => G.setPaint(p, key), glowc: () => G.setGlowColor(p, key), compound: () => G.setCompound(p, key), setup: () => G.setSetup(p, ...key.split(':')),
    skill: () => G.buySkill(p, key), equip: () => G.toggleSkill(p, key) || (toast(`Only ${G.SKILL_SLOTS} skills at once: unequip one first`, 'bad'), true), none: () => true,
  };
  const cash = p.cash;
  const done = actions[act]();
  const c2 = p.cars[p.current];
  for (const id of G.awardMedals(p, { stats: {}, cars: Object.keys(p.cars).length, styled: !!(c2.number && c2.decal && c2.finish && c2.finish !== 'gloss') })) toast(`Medal: ${G.MEDALS[id].label} +$${G.MEDALS[id].cash}`, 'good');
  if (!done) { toast('Not enough cash', 'bad'); audio.play('error', { volume: 0.6 }); } else if (p.cash < cash) audio.play('coin', { volume: 0.6 });
  renderGarage();
});
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderGarage(); }));
$('g-repair').addEventListener('click', () => { if (G.repair(profile)) { audio.play('coin', { volume: 0.6 }); renderGarage(); } else if (G.repairCost(profile)) { toast('Not enough cash', 'bad'); audio.play('error', { volume: 0.6 }); } });

// Little pictures of each car for the car list: rendered once each, then cached.
const thumbs = new Map();
let thumbR = null;
function carThumb(id) {
  const style = profile.cars[id] ? G.carStyle(profile, id) : {}, key = id + JSON.stringify(style);
  if (thumbs.has(key)) return thumbs.get(key);
  const job = (async () => {
    if (!thumbR) {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(168, 104, false);
      const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.4)); const s = new THREE.DirectionalLight(0xffffff, 1.6); s.position.set(3, 5, 4); sc.add(s);
      const cam = new THREE.PerspectiveCamera(24, 168 / 104, 0.1, 50); cam.position.set(3.4, 2.2, 3.6); cam.lookAt(0, 0.15, 0);
      thumbR = { r, sc, cam };
    }
    const car = await makeCar(...G.modelOf(id), style);
    car.group.scale.setScalar(1.6 / car.width); thumbR.sc.add(car.group);
    thumbR.r.render(thumbR.sc, thumbR.cam); const url = thumbR.r.domElement.toDataURL();
    thumbR.sc.remove(car.group);
    return url;
  })();
  thumbs.set(key, job);
  return job;
}
// A small turntable showing the current car, exactly as styled.
const pv = { renderer: new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true, alpha: true }), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(26, 2, 0.1, 50), car: null, key: null, spin: 0.6, drag: null };
pv.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
function sizePreview() { const w = $('preview').clientWidth || 340; pv.renderer.setSize(w, 170, false); pv.camera.aspect = w / 170; pv.camera.updateProjectionMatrix(); }
// a turntable: a lit disc under the car
{ const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, '#5ED3E0aa'); gr.addColorStop(0.55, '#5ED3E033'); gr.addColorStop(1, '#5ED3E000'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); disc.position.y = -0.28; pv.scene.add(disc); }
$('preview').addEventListener('pointerdown', (e) => { pv.drag = e.clientX; $('preview').setPointerCapture(e.pointerId); });
$('preview').addEventListener('pointermove', (e) => { if (pv.drag === null || !pv.car) return; pv.car.group.rotation.y += (e.clientX - pv.drag) * 0.012; pv.spin = (e.clientX - pv.drag) * 0.6; pv.drag = e.clientX; });
$('preview').addEventListener('pointerup', () => { pv.drag = null; });
pv.scene.environment = new THREE.PMREMGenerator(pv.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
pv.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
const pvSun = new THREE.DirectionalLight(0xffffff, 1.6); pvSun.position.set(3, 5, 4); pv.scene.add(pvSun);
pv.camera.position.set(0, 1.9, 5.4); pv.camera.lookAt(0, 0.1, 0);
async function showPreview() {
  const id = profile.current, style = G.carStyle(profile), key = id + JSON.stringify(style);
  if (pv.key === key) return;
  pv.key = key;
  const car = await makeCar(...G.modelOf(id), style);
  if (pv.key !== key) return; // a newer change arrived while loading
  if (pv.car) pv.scene.remove(pv.car.group);
  car.group.scale.setScalar(1.6 / car.width);
  if (pv.car) car.group.rotation.y = pv.car.group.rotation.y;
  pv.car = car; pv.scene.add(car.group);
}

// ---------- flow ----------
// Screens: title → menu → garage → race → results → garage … Behind every menu a race of rivals
// runs by itself (attract mode), so the app always has something moving.
const SCREENS = ['title', 'menu', 'newname', 'profiles', 'pdetail', 'settings', 'credits', 'medals', 'garage', 'season', 'draft', 'event', 'send', 'pit', 'heat', 'clspick', 'duelres', 'quali', 'results'];
let screen = 'title';
function show(id) {
  screen = id || 'race';
  if (!['results', 'quali', 'race'].includes(screen)) { setClass('hud', 'hidden', true); setClass('controls', 'hidden', true); setClass('minimap', 'hidden', true); setClass('ticker', 'hidden', true); }
  for (const s of SCREENS) setClass(s, 'hidden', s !== id);
  if (id === 'garage') { renderGarage(); renderSeasonCard(); $('g-name').textContent = profile.driver.name; requestAnimationFrame(sizePreview); }
  measure();
}
let finalLapShown = false, nemesisMoments = 0, raceSize = 'm';
const recordKey = () => `${courseType}-${raceSize}`;
const lapFmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
let phase = 'attract', attractBusy = false, courseType = 'mountain';
const COURSE_NAME = { cliff: 'Cliff road', harbour: 'Night harbour', touge: 'Hairpin touge', forest: 'Forest loop', mountain: 'Mountain pass', lake: 'Lake road', island: 'Island coast', seaside: 'Seaside highway', circuit: 'Race circuit', snow: 'Snow pass', desert: 'Desert canyon', city: 'City expressway' };
async function startAttract() {
  if (attractBusy) return;
  attractBusy = true; attract = true; phase = 'attract';
  setClass('hud', 'hidden', true); setClass('controls', 'hidden', true); setClass('count', 'hidden', true);
  setClass('minimap', 'hidden', true); setClass('ticker', 'hidden', true); setClass('tip', 'hidden', true);
  playerRing.visible = false; targetRing.visible = false; setClass('tag', 'hidden', true); setClass('speedlines', 'on', false);
  audio.engineOff();
  setSeed(seed++);
  weather = pick(['clear', 'clear', 'night', 'rain', 'dusk', 'fog']); applyWeather(weather);
  await buildCourse(pick(['mountain', 'touge', 'forest', 'lake', 'seaside', 'island', 'circuit', 'snow', 'desert', 'city', 'cliff', 'harbour']), 'm');
  await buildField(true);
  race.racers.forEach(placeCar);
  moment = null; setCam('follow');
  const g = looks.get(star).group;
  view.tx = g.position.x; view.tz = g.position.z; view.tzoom = followZoom() * 0.85; view.jump();
  fx.setWeather(weather, g.position); fx.setParticles(ambientFor(path.style), g.position);
  attractBusy = false; measure();
}
const seasonRace = () => !!(offer && !offer.daily && !offer.duel && profile.season);
let offer = null; // the season route (or daily challenge) being raced, or null for a quick race
let stormed = false;
function stormCheck() {
  if (!offer || offer.twist !== 'storm' || stormed || !race.green) return;
  const lead = race.racers.reduce((a, b) => (race.prog(b) > race.prog(a) ? b : a));
  if (lead.lap >= laps - 1) {
    stormed = true; weather = 'rain'; race.setWeather('rain'); applyWeather('rain'); fx.setWeather('rain', looks.get(player).group.position);
    toast('The rain is here!', 'bad'); say('Here comes the rain! Everything changes!', true); audio.play('hit', { volume: 0.3, rate: 0.5 });
  }
}
async function newRace(route = null) {
  if (attractBusy) return;
  phase = 'loading'; attract = false; offer = route;
  for (const s of SCREENS) setClass(s, 'hidden', true);
  setClass('loading', 'hidden', false);
  setSeed(route && (route.daily || route.trial) ? route.seed : seed++);
  const w = route ? route.weather : $('weather').value;
  weather = w === 'random' ? pick(['clear', 'clear', 'rain', 'night', 'dusk', 'fog']) : w;
  applyWeather(weather);
  courseType = route ? route.course : $('course').value; raceSize = route ? route.size : $('size').value;
  await buildCourse(courseType, raceSize);
  if (route && route.trial) { await buildField(false, []); laps = 3; race.laps = 3; await setupGhost(route); }
  else if (route && route.duel) { await buildField(false, [route.rival], false, route); laps = 1; race.laps = 1; }
  else if (route && route.hunt) { setSeed(route.seed + 1); await buildField(false, huntField(route)); huntRules(route); }
  else if (route && route.daily) { setSeed(route.seed + 1); await buildField(); }
  else if (route) await buildField(false, SN.roundRivals(profile.season, route), route.twist === 'reverse');
  else await buildField();
  tutorial.on = new URLSearchParams(location.search).has('speed') ? false : !offer || (offer && !offer.duel && !offer.trial) ? !(settings.tips && settings.tips.tutorial) && (profile.races || 0) < 3 : false; tutorial.seen.clear(); tutorial.greenAt = 0; setClass('coach', 'hidden', true);
  moment = null; lastPlace = 0; finalLapShown = false; tireWarned = false; nemesisMoments = 0; stats = freshStats(); skillSeen.clear(); stormed = false; driftRun = 0; setFF(false); paused = false;
  buildMinimap(); rec.frames = []; rec.moments = []; rec.next = 0;
  race.racers.forEach(placeCar);
  setCam('follow');
  const g = looks.get(player).group;
  view.tx = g.position.x; view.tz = g.position.z; view.tzoom = followZoom(); view.jump();
  fx.setWeather(weather, g.position, !!(route && route.hunt === 'storm')); fx.setParticles(ambientFor(path.style), g.position);
  setClass('loading', 'hidden', true);
  playerRing.visible = true;
  // qualifying results: the order everyone rolls out in
  if (route && route.duel) { // a duel: no qualifying, just who leads
    $('q-title').textContent = `${duel.kind === 'boss' ? 'Nemesis duel' : 'Duel'} · run ${duel.run}`;
    $('q-list').innerHTML = `<div class="vs">${face(profile.driver.name, 76)}<span class="score">${duel.me} – ${duel.them}</span>${face(route.rival.name, 76)}</div>`;
    $('q-sub').textContent = `${COURSE_NAME[courseType]} · ${Math.round(path.length)} m · one lap. ${route.meLead ? `You LEAD: finish ${DUEL_GAP.toFixed(1)} s clear of ${route.rival.name} to win the run.` : `You CHASE: get past ${route.rival.name} to win the run. Stay close to keep it even.`}`;
    $('q-go').textContent = 'Start the run';
    phase = 'quali'; show('quali'); setClass('minimap', 'hidden', true); audio.play('confirm', { volume: 0.5 });
    return;
  }
  $('q-title').textContent = 'Qualifying'; $('q-go').textContent = 'Rolling start';
  const pole = race.qualifying[0].time, fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  $('q-list').innerHTML = race.qualifying.map(({ racer, time }, k) => `<li class="${racer.isPlayer ? 'me' : ''} ${k === 0 ? 'pole' : ''}"><span>${k + 1}</span><b><i class="face-sm">${face(racer.name, 24)}</i>${racer.isPlayer ? racer.name + ' (you)' : racer.name}${racer.persona && !racer.isPlayer ? `<span class="persona">${SN.PERSONAS[racer.persona].label}</span>` : ''}</b><em>${k === 0 ? fmt(time) + ' · pole' : '+' + (time - pole).toFixed(2)}</em></li>`).join('');
  const reverse = offer && offer.twist === 'reverse';
  $('q-sub').textContent = `${offer && offer.trial ? `Time trial · ${ghost.g ? `ghost: ${ghost.g.name} ${lapFmt(ghost.g.t)} · ` : 'no ghost yet: set a lap · '}` : offer && offer.hunt ? `Weekly hunt · ${SN.HUNT_RULES[offer.hunt].label}: ${SN.HUNT_RULES[offer.hunt].what} · ` : offer && offer.daily ? `Daily challenge · ${SN.TWISTS[offer.twist].label} · ` : offer ? `Round ${profile.season.round + 1}/${SN.ROUNDS} · ${SN.TWISTS[offer.twist].label} · ` : ''}${COURSE_NAME[courseType] || 'Course'} · ${Math.round(path.length)} m · ${laps} lap${laps > 1 ? 's' : ''}${weather !== 'clear' ? ' · ' + { rain: 'rain', night: 'night', dusk: 'sunset', fog: 'fog' }[weather] : ''}. ${reverse ? 'Reverse grid: fastest at the back.' : 'Fastest lap starts at the front.'} You start P${player.grid}.${profile.records[recordKey()] ? ` Your record here: ${lapFmt(profile.records[recordKey()])}.` : ''}`;
  phase = 'quali'; show('quali'); setClass('minimap', 'hidden', true);
  audio.play('confirm', { volume: 0.5 });
  // the nemesis introduces themselves
  const nem = race.racers.find((r) => r.nemesis);
  if (nem) setTimeout(() => { cutin(nem, nem.title, `"${nem.line}"`, 'nemesis', 2600); audio.play('skill', { volume: 0.6, rate: 0.7 }); }, 400);
}
// Rolling start: everyone eases off the grid in single file at pace; when the last car crosses
// the line it's green and the race is on.
$('q-go').addEventListener('click', () => {
  if (phase !== 'quali') return;
  show(null);
  setClass('hud', 'hidden', false); setClass('controls', 'hidden', false);
  measure();
  phase = 'race'; setClass('minimap', 'hidden', false);
  $('count').innerHTML = 'ROLLING START<small>No passing until the last car crosses the line</small>';
  setClass('count', 'roll', true); setClass('count', 'hidden', false);
  audio.music(offer && offer.duel ? 'duel' : weather === 'night' || weather === 'dusk' ? 'night' : rng() < 0.5 ? 'race' : 'race2'); audio.engineOn(engineVoice());
  if (weather !== 'clear') toast({ rain: 'Rain: less grip for everyone', night: 'Night race', dusk: 'Racing into the sunset', fog: 'Fog: hard to judge a pass (-5%)' }[weather], 'good');
});
function endRace() {
  if (phase === 'done') return;
  if (offer && offer.duel) return endDuelRun();
  phase = 'done';
  audio.engineOff();
  const rows = race.standings(), pi = rows.indexOf(player);
  const season = seasonRace();
  const trial = !!(offer && offer.trial); // a time trial is practice: no prize, no medals, wins or wear
  const mul = trial ? 0 : season ? SN.prizeMultiplier(profile.season, offer) : offer && offer.daily ? 1.5 : 1;
  const prize = trial ? 0 : G.recordRace(profile, pi + 1, player.damage, player.dnf, mul);
  const ps = { ...player.stats, rattled: stats.rattled };
  const fastest = !!(race.fastest && race.fastest.racer === player);
  const nem = race.racers.find((r) => r.nemesis);
  const beatNemesis = !!nem && !player.dnf && rows.indexOf(player) < rows.indexOf(nem);
  // race bonuses: combos and the fastest lap
  const bonus = player.dnf || trial ? 0 : stats.comboCash + (fastest ? 50 : 0);
  profile.cash += bonus;
  let round = null;
  if (season) {
    const se = profile.season, car = profile.cars[profile.current];
    for (const r of rows) if (!r.isPlayer) SN.remember(se, r.name, rows.indexOf(r) < pi || player.dnf ? 'beatMe' : 'iBeat');
    round = SN.recordRound(se, offer, rows.map((r) => r.name), player.name, player.dnf, ps);
    profile.cash += round.grudgeBonus + round.contractCash; profile.cash = Math.max(0, profile.cash);
    if (round.contractCash > 0) { const k = G.earnSticker(profile); if (k) round.contractNote += ` · new sponsor sticker: ${G.STICKER_LABELS[k]}!`; }
    SN.afterRaceRepairs(se, car);
    // beat a nemesis: their paint is yours
    if (beatNemesis && nem.style.paint && !profile.extraPaints.includes(nem.style.paint) && !G.PAINTS.includes(nem.style.paint)) { profile.extraPaints.push(nem.style.paint); round.paintUnlocked = true; }
  }
  // track records: your best lap on this course and length
  let recordNote = ''; const trialNote = finishTrial();
  if (!player.dnf && ps.bestLap < Infinity && !(offer && offer.duel)) {
    const old = profile.records[recordKey()];
    if (!old || ps.bestLap < old - 0.005) { profile.records[recordKey()] = +ps.bestLap.toFixed(3); recordNote = old ? `New track record: ${lapFmt(ps.bestLap)} (was ${lapFmt(old)})` : `First lap time set: ${lapFmt(ps.bestLap)}`; }
  }
  let dailyNote = '';
  if (offer && offer.hunt) {
    if (profile.hunt !== offer.date) {
      profile.hunt = offer.date;
      const reward = player.dnf ? 0 : [1000, 600, 350][pi] || 150;
      profile.cash += reward; dailyNote = `Weekly hunt reward: +$${reward}`;
      if (pi === 0 && !player.dnf) { const k = G.earnSticker(profile); if (k) dailyNote += ` and the ${G.STICKER_LABELS[k]} sticker`; }
    }
  } else if (offer && offer.daily && !offer.trial && profile.daily !== offer.date) {
    profile.daily = offer.date;
    const reward = player.dnf ? 0 : [400, 300, 200][pi] || 100;
    profile.cash += reward; dailyNote = `Daily challenge reward: +$${reward}`;
  }
  const medals = trial ? [] : G.awardMedals(profile, { place: player.dnf ? 99 : pi + 1, wrecked: player.dnf, stats: ps, gained: player.grid - (pi + 1), fastest, combo: stats.bestCombo,
    rattled: stats.rattled, weather: race.weather, champion: false, daily: !!(offer && offer.daily && !offer.trial && !offer.hunt), beatNemesis, photoWin: stats.photoWin,
    course: courseType, wonOn: wonOn(pi + 1), damage: player.damage, cars: Object.keys(profile.cars).length });
  G.saveProfile(profile);
  $('result-stats').innerHTML = [
    ['Overtakes', `${ps.passes}${ps.fails ? `/${ps.passes + ps.fails}` : ''}`], ['Blocks', `${ps.defends}/${ps.blocks}`], ['Best combo', stats.bestCombo ? `${stats.bestCombo}×` : '–'],
    ['Best lap', ps.bestLap < Infinity ? `${ps.bestLap.toFixed(2)} s${fastest ? ' ★' : ''}` : '–'], ['Top speed', speedText(ps.topV)], ['Drift', `${Math.round(ps.drift)} m`],
  ].map(([k, v]) => `<div><b>${v}</b>${k}</div>`).join('');
  $('result-medals').innerHTML = [
    bonus ? `<div class="medal"><i>💰</i><span>Race bonus +$${bonus}${stats.comboCash ? ` (combos $${stats.comboCash})` : ''}${fastest ? ' (fastest lap $50)' : ''}</span></div>` : '',
    dailyNote ? `<div class="medal"><i>📅</i><span>${dailyNote}</span></div>` : '',
    recordNote ? `<div class="medal"><i>⏱</i><span>${recordNote}</span></div>` : '',
    trialNote ? `<div class="medal"><i>👻</i><span>${trialNote}</span></div>` : '',
    round && round.contractNote ? `<div class="medal"><i>📝</i><span>${round.contractNote}</span></div>` : '',
    round && round.paintUnlocked ? `<div class="medal"><i>🎨</i><span>Nemesis paint unlocked: <b style="color:${nem.style.paint}">■</b> ${nem.name}'s colour is in your Style tab</span></div>` : '',
    ...medals.map((id) => `<div class="medal"><i>🏅</i><span><b>${G.MEDALS[id].label}</b> · ${G.MEDALS[id].what} · +$${G.MEDALS[id].cash}</span></div>`),
  ].join('');
  if (medals.length) setTimeout(() => audio.play('win', { volume: 0.5 }), 1200);
  $('result-title').textContent = player.dnf ? 'Wrecked!' : pi === 0 ? 'You win!' : `You finished P${pi + 1}`;
  $('result-cash').textContent = player.dnf ? 'No prize money · the car needs repairs' : `+$${prize}${player.damage >= 1 ? ` · ${Math.round(player.damage)}% damage to repair` : ''}`;
  const gained = player.grid - (pi + 1);
  if (!player.dnf) $('result-cash').textContent += ` · ${gained > 0 ? `gained ${gained} place${gained > 1 ? 's' : ''}` : gained < 0 ? `lost ${-gained}` : 'held your place'}`;
  // the podium: the top three on their steps, and confetti if you're one of them
  $('podium').innerHTML = [1, 0, 2].map((k) => rows[k] ? `<div class="step s${k + 1} ${rows[k].isPlayer ? 'me' : ''}">${face(rows[k].name, 64)}<b>${esc(rows[k].name)}</b><i>${k + 1}</i></div>` : '').join('');
  if (!player.dnf && pi < 3) confetti(pi === 0 ? 90 : 45);
  countUp($('result-cash'), prize);
  $('result-list').innerHTML = rows.map((r, k) => `<li class="${r.isPlayer ? 'me' : ''}"><span>${k + 1}</span><i class="face-sm">${face(r.name, 22)}</i>${r.name}${r.skills.length ? ` <small class="muted">${SKILLS[r.skills[0]].label}</small>` : ''}${r.dnf ? ' · out' : ''}</li>`).join('');
  $('result-season').innerHTML = round ? seasonResultHtml(round) : '';
  setClass('minimap', 'hidden', true); setClass('ticker', 'hidden', true); setClass('tip', 'hidden', true); setFF(false); setStyle('vignette', 'opacity', '0');
  $('again').textContent = round ? 'Continue' : offer && offer.trial ? 'Go again' : offer && offer.daily ? 'Done' : 'Race again';
  setClass('setup', 'hidden', !!round || !!(offer && offer.daily)); setClass('again', 'wide', !!round || !!(offer && offer.daily));
  setClass('controls', 'hidden', true);
  targetRing.visible = false; setClass('tag', 'hidden', true); setClass('speedlines', 'on', false);
  if (prize) setTimeout(() => audio.play('coin', { volume: 0.7 }), 600);
  if (round && !round.made) setTimeout(() => audio.play('lose', { volume: 0.7 }), 900);
  show('results');
}
// Confetti: a burst of coloured paper over the results.
function confetti(n) {
  const box = $('confetti'); box.innerHTML = '';
  const cols = ['#F5C542', '#EC4899', '#5ED3E0', '#7FD46A', '#F2F2F5', '#E5484D'];
  for (let k = 0; k < n; k++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}%`; p.style.background = cols[k % cols.length];
    p.style.animationDelay = `${Math.random() * 0.6}s`; p.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
    p.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`); p.style.setProperty('--r', `${Math.random() * 900 - 450}deg`);
    box.appendChild(p);
  }
  setTimeout(() => { box.innerHTML = ''; }, 4200);
}
// Count a cash figure up from zero inside an element's text ("+$123 …").
function countUp(el, to) {
  if (!to) return;
  const rest = el.textContent.replace(/^\+\$\d+/, ''), t0 = performance.now();
  const tick = (now) => { const f = Math.min(1, (now - t0) / 900), v = Math.round(to * (1 - (1 - f) ** 3)); el.textContent = `+$${v}${rest}`; if (f < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
$('start').addEventListener('click', () => newRace());
// A one-off duel against a random rival, outside any season, on the course picked above.
$('qduel').addEventListener('click', () => {
  const [lo, hi] = G.rivalRange(profile), roll = () => Math.round(lo + rng() * (hi - lo));
  const name = pick(SN.RIVAL_NAMES.filter((n) => n !== profile.driver.name)), model = pick(CLASSES.sport), [drive, weight] = RIVAL_CARS[model[1]] || ['rwd', 1150];
  const rival = { name, model, drive, weight, rc: roll(), ctl: roll(), nrv: roll(), dft: roll(), eng: roll(), grip: roll(), arm: roll(), skills: rng() < 0.5 ? [pick(Object.keys(SKILLS))] : [], persona: SN.randomPersona(),
    style: { paint: pick(G.PAINTS.slice(1)), number: 2 + Math.floor(rng() * 97), decal: pick(Object.keys(G.DECALS)), decalColor: pick(G.DECAL_COLORS) } };
  showStory([[name, pick(['You. Me. One road.', 'Heard you think you\'re fast.', 'Let\'s settle this.'])]], () => startDuel({ rival, course: $('course').value, kind: 'duel' }));
});
$('again').addEventListener('click', () => {
  if (!offer) return newRace();
  if (offer.trial) return newRace({ ...offer, ghost: offer.ghost && offer.ghost.name !== profile.driver.name ? offer.ghost : null });
  if (offer.daily) return openGarage();
  const se = profile.season;
  if (se.over) showSeasonEnd(); else showDraft();
});
$('setup').addEventListener('click', openGarage);
function openGarage() {
  if (updateReady) { location.reload(); return; }
  audio.music('title');
  setClass('hud', 'hidden', true); setClass('controls', 'hidden', true);
  show('garage');
  if (!attract) startAttract();
}

// ---------- seasons ----------
const esc = (t) => String(t).replace(/[<&>]/g, '');
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const face = (name, size = 96) => portraitSVG(name, name === profile.driver.name ? (profile.look || {}) : {}, size);
function tableHtml(se, cutAt = 0, limit = 10) {
  return SN.standings(se).slice(0, limit).map((r, k) => {
    const rival = se.roster.find((x) => x.name === r.name);
    return `<li class="${r.name === profile.driver.name ? 'me' : rival && rival.nemesis ? 'nem' : ''} ${cutAt && k === cutAt - 1 ? 'cut' : ''}"><span>${k + 1}</span><b><i class="face-sm">${face(r.name, 26)}</i>${esc(r.name)}${rival && rival.nemesis ? ' ★' : ''}${rival && rival.grudge ? ' 😠' : ''}</b><em>${r.pts}</em></li>`;
  }).join('');
}
function seasonResultHtml(rd) {
  const se = profile.season, pos = SN.standings(se).findIndex((r) => r.name === profile.driver.name) + 1;
  const verdict = rd.final ? (se.champion ? '<b style="color:#F5C542">CHAMPION!</b> · the nemesis duel awaits' : 'Final round done · the nemesis duel awaits')
    : rd.made ? `<b style="color:#7FD46A">Through</b> (needed top ${rd.cut})` : `<b style="color:#F0646C">Eliminated</b>${rd.place ? ` · needed top ${rd.cut}` : ''}`;
  return `<p class="small">+${rd.points} points · ${ord(pos)} in the championship · ${verdict}${rd.beatNemesis ? ' · beat the nemesis' : ''}${rd.grudgeBonus ? ` · +$${rd.grudgeBonus} grudge bonus` : ''}</p>`;
}
function routeCard(o) {
  const t = SN.TWISTS[o.twist];
  return `<div class="card"><span class="tw">${t.label}</span><b>${COURSE_NAME[o.course]}</b>
    <small>${{ s: 'Short · 3 laps', m: 'Medium · 2 laps', l: 'Long · 1 lap' }[o.size]} · ${{ clear: 'Clear', rain: 'Rain', night: 'Night', dusk: 'Sunset', fog: 'Fog' }[o.weather]}</small><small>${t.what}</small></div>`;
}
function nodeInfo(node) {
  const se = profile.season;
  switch (node.kind) {
    case 'race': return { title: `Race · round ${Math.min(se.rounds, se.round + 1)}`, html: routeCard(node.route), go: 'Race here' };
    case 'shop': return { title: 'Pit shop', html: '<p class="small">Three boons for cash. Prices rise with each level.</p>', go: 'Visit the shop' };
    case 'event': return { title: 'Something happens…', html: '<p class="small">A chance meeting in the paddock. Who knows.</p>', go: 'Find out' };
    case 'rest': return { title: 'Rest stop', html: `<p class="small">Repair ${(se.heat || 0) >= 4 ? '25' : '50'}% of your damage and gain a boon reroll.</p>`, go: 'Rest' };
    case 'duel': return { title: `Duel · ${node.rival}`, html: `<div class="vs">${face(profile.driver.name, 60)}<span>VS</span>${face(node.rival, 60)}</div><p class="small">1-on-1 on the ${COURSE_NAME[node.course].toLowerCase()}: one run chasing, one leading. Win: pick a boon and +$250. Lose: -$150.</p>`, go: 'Accept the duel' };
    default: { const nem = se.roster.find((r) => r.nemesis); return { title: `Nemesis duel · ${nem.name}`, html: `<div class="vs">${face(profile.driver.name, 60)}<span>VS</span>${face(nem.name, 60)}</div><p class="small">The last battle of the season on ${nem.name}'s home road. Win: +8 Fame, $800 and their paint. You can also walk away.</p>`, go: 'Face the nemesis' }; }
  }
}
// The map: ten steps bottom to top. Taken nodes are lit, the ones you can take next pulse.
let pickedNode = null;
function drawMap() {
  const se = profile.season, M = se.map, W = 320, rowH = 46, H = M.length * rowH + 10;
  const xy = (L, k) => [40 + (W - 40) / (M[L].length + 1) * (k + 1), H - 26 - L * rowH];
  let labels = '';
  let raceNo = 0;
  M.forEach((layer, L) => { const y = H - 26 - L * rowH; const t = layer[0].kind === 'race' ? `R${++raceNo}` : layer[0].kind === 'boss' ? '👑' : 'pit';
    labels += `<rect x="0" y="${y - 11}" width="30" height="22" rx="6" fill="${L === se.pos.L + 1 ? '#F5C542' : '#23252F'}"/><text x="15" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="${L === se.pos.L + 1 ? '#16171F' : '#A3A7B7'}">${t}</text>`; });
  const avail = new Set(SN.nextNodes(se).map((k) => `${se.pos.L + 1}:${k}`));
  let lines = '', nodes = '';
  M.forEach((layer, L) => layer.forEach((n, k) => {
    const [x, y] = xy(L, k);
    if (L < M.length - 1) for (const j of n.links) {
      const [x2, y2] = xy(L + 1, j), taken = n.visited && M[L + 1][j].visited;
      const my = (y + y2) / 2;
      lines += `<path d="M${x} ${y} C${x} ${my} ${x2} ${my} ${x2} ${y2}" fill="none" stroke="${taken ? '#F5C542' : avail.has(`${L + 1}:${j}`) && (se.pos.L === L && se.pos.k === k) ? '#F2F2F5' : '#4a4d5c'}" stroke-width="${taken ? 3.5 : 2}" ${taken ? '' : 'stroke-dasharray="4 4"'}/>`;
    }
    const here = se.pos.L === L && se.pos.k === k, can = avail.has(`${L}:${k}`), sel = pickedNode && pickedNode.L === L && pickedNode.k === k;
    const col = n.kind === 'race' ? '#F5C542' : n.kind === 'boss' ? '#EC4899' : n.kind === 'duel' ? '#E5484D' : '#5ED3E0';
    nodes += `<g class="node ${can ? 'avail' : ''}" data-l="${L}" data-k="${k}">
      ${can || sel ? `<circle class="ring" cx="${x}" cy="${y}" r="19" fill="none" stroke="${sel ? '#fff' : col}" stroke-width="2.5"/>` : ''}
      <circle cx="${x}" cy="${y}" r="16" fill="${here ? col : n.visited ? '#3a3420' : '#23252F'}" stroke="${col}" stroke-width="2" opacity="${!can && !n.visited && !here && L <= se.pos.L ? 0.35 : 1}"/>
      <text x="${x}" y="${y + 6}" text-anchor="middle" font-size="17">${SN.NODE[n.kind].icon}</text></g>`;
  }));
  $('s-map').innerHTML = `<svg viewBox="0 0 ${W} ${H}"><rect x="34" y="0" width="${W - 34}" height="${H}" rx="12" fill="#16171F"/>${labels}${lines}${nodes}</svg>
    <div class="legend">${['race', 'shop', 'event', 'rest', 'duel', 'boss'].map((k) => `<span>${SN.NODE[k].icon} ${SN.NODE[k].label}</span>`).join('')}</div>`;
}
$('s-map').addEventListener('click', (e) => {
  const g = e.target.closest('.node'); if (!g) return;
  const L = +g.dataset.l, k = +g.dataset.k, se = profile.season;
  if (L !== se.pos.L + 1 || !SN.nextNodes(se).includes(k)) { toast(L <= se.pos.L ? 'Already behind you' : 'Not reachable from here yet', 'bad'); return; }
  pickedNode = { L, k }; drawMap();
  const node = se.map[L][k], info = nodeInfo(node);
  $('s-pick').innerHTML = `<div class="card"><span class="tw">${SN.NODE[node.kind].label}</span><b>${info.title}</b>${info.html}</div><button id="s-take" class="go" type="button">${info.go}</button>${node.kind === 'boss' ? '<button id="s-skip" class="link center" type="button">Walk away and end the season</button>' : ''}`;
  $('s-pick').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
$('s-pick').addEventListener('click', (e) => {
  if (e.target.id === 's-skip') { profile.season.over = true; showSeasonEnd(); return; }
  if (e.target.id !== 's-take' || !pickedNode) return;
  const se = profile.season, node = SN.moveTo(se, pickedNode.k); pickedNode = null; G.saveProfile(profile);
  if (node.kind === 'race') {
    const route = node.route;
    showStory(SN.storyBeat(se, profile.driver.name, route), () => newRace(route));
  } else if (node.kind === 'shop') showPit(node);
  else if (node.kind === 'event') { se.event = node.event; showEvent(); }
  else if (node.kind === 'rest') { SN.rest(se, profile.cars[profile.current]); G.saveProfile(profile); toast('Rested: car patched up, +1 reroll', 'good'); audio.play('coin', { volume: 0.5 }); showSeason(); }
  else if (node.kind === 'duel') {
    const r = se.roster.find((x) => x.name === node.rival);
    showStory([[r.name, pick([`You and me, ${profile.driver.name}. One road, no excuses.`, 'I\'ve been waiting for this.', 'Let\'s see what you\'ve really got.'])]],
      () => startDuel({ rival: SN.roundRivals(se, { twist: 'none' }).find((x) => x.name === r.name), course: node.course, kind: 'duel' }));
  } else if (node.kind === 'boss') {
    const nem = SN.roundRivals(se, { twist: 'grudge' }).find((x) => x.nemesis);
    showStory([[nem.name, 'So it comes down to this.'], [nem.name, `My road. My rules. Show me why they call you ${profile.driver.name}.`]],
      () => startDuel({ rival: nem, course: pick(['touge', 'mountain', 'snow']), kind: 'boss', night: true }));
  }
});
function showSeason() {
  const se = profile.season; if (!se) return openGarage();
  if (se.over || (se.bossDone)) return showSeasonEnd();
  if (se.draft) return showDraft();
  const nem = se.roster.find((r) => r.nemesis);
  $('s-round').textContent = `Season · Round ${Math.min(se.rounds, se.round + 1)}/${se.rounds}${se.heat ? ` · Heat ${se.heat}` : ''}`;
  $('s-step').textContent = `step ${Math.max(0, se.pos.L + 1)}/10`;
  $('s-nemesis').innerHTML = `<div class="nemrow">${face(nem.name, 64)}<div><span class="k">NEMESIS</span><b>${esc(nem.name)}</b><i>${esc(nem.title)}</i><small>${SKILLS[nem.skills[0]].label} · ${se.points[nem.name]} pts</small></div></div>`;
  $('s-cut').textContent = se.round >= se.rounds - 1 ? 'the final: win it all' : `finish top ${SN.cutFor(se, se.round)} in the next race or you're out`;
  $('s-table').innerHTML = tableHtml(se, 0, 5);
  const perks = Object.entries(se.perks);
  $('s-perks').innerHTML = perks.length ? perks.map(([id, n]) => `<span class="chip ${SN.PERKS[id].curse ? 'curse' : ''}">${SN.PERKS[id].label}${n > 1 ? ' ×' + n : ''}${id === 'borrowed' && se.borrowed ? ': ' + SKILLS[se.borrowed].label : ''}</span>`).join('') : '<span class="small muted">None yet. Make the cut to draft one.</span>';
  $('s-syn').textContent = SN.activeSynergies(se).map((x) => `✦ ${x.label}: ${x.what}`).join(' · ');
  $('s-deal').textContent = [se.contract ? `📝 ${SN.CONTRACTS[se.contract.kind].label}: ${SN.CONTRACTS[se.contract.kind].what.toLowerCase()} → +$${se.contract.reward}` : '',
    se.challenge ? `⚔ $${se.challenge.stake} bet: beat ${se.challenge.name}` : ''].filter(Boolean).join(' · ');
  pickedNode = null; $('s-pick').innerHTML = '<p class="small muted">Tap a glowing node to see what\'s there.</p>';
  drawMap();
  show('season');
}
$('s-garage').addEventListener('click', openGarage);
// pit shop node
let pitNode = null;
function showPit(node) {
  pitNode = node;
  $('pit-cash').textContent = `You have $${profile.cash.toLocaleString('en-US')}`;
  $('pit-cards').innerHTML = node.shop.length ? node.shop.map((o, k) => { const c = SN.wouldComplete(profile.season, o.id); return `<button type="button" class="card boon ${profile.cash < o.price ? 'off' : ''} ${SN.PERKS[o.id].curse ? 'curse' : ''}" data-shop="${k}"><span class="tw">$${o.price}${c ? ` · completes ${c.label}!` : ''}</span><b>${SN.PERKS[o.id].label}</b><small>${SN.PERKS[o.id].what}</small></button>`; }).join('')
    : '<p class="small muted">Sold out.</p>';
  show('pit');
}
$('pit-cards').addEventListener('click', (e) => {
  const b = e.target.closest('[data-shop]'); if (!b || !pitNode) return;
  const se = profile.season, o = pitNode.shop[+b.dataset.shop];
  se.shop = pitNode.shop;
  if (!SN.buyShop(se, +b.dataset.shop, profile, profile.cars[profile.current])) { toast('Not enough cash', 'bad'); audio.play('error', { volume: 0.6 }); return; }
  G.saveProfile(profile); audio.play('coin', { volume: 0.7 }); toast(`${SN.PERKS[o.id].label}!`, 'good'); showPit(pitNode);
});
$('pit-leave').addEventListener('click', showSeason);
// events (a map node)
function showEvent() {
  const ev = profile.season.event; if (!ev) return showSeason();
  const d = SN.describeEvent(ev);
  $('ev-title').textContent = d.title; $('ev-text').textContent = d.text;
  $('ev-choices').innerHTML = d.choices.map((c, k) => `<button type="button" class="card" data-k="${k}"><b>${c.label}</b><small>${c.sub}</small></button>`).join('');
  show('event'); audio.play('confirm', { volume: 0.5 });
}
$('ev-choices').addEventListener('click', (e) => {
  const b = e.target.closest('[data-k]'); if (!b) return;
  const msg = SN.resolveEvent(profile.season, +b.dataset.k, profile, profile.cars[profile.current]);
  G.saveProfile(profile); if (msg) toast(msg, msg.startsWith('Not') ? 'bad' : 'good');
  showSeason();
});
$('s-retire').addEventListener('click', () => {
  if (!confirm('Retire from this season? You keep your cash and car; boons are lost. You still earn Fame for the rounds you survived.')) return;
  profile.season.over = true; showSeasonEnd();
});
// starting a season: pick a Heat level once you've won a title
function startSeason(heat = null) {
  const max = SN.maxHeat(profile);
  if (heat === null && max > 0) {
    $('h-cards').innerHTML = SN.HEAT.slice(0, max + 1).map((h, k) => `<button type="button" class="card ${k ? 'curse' : ''}" data-h="${k}"><span class="tw">${h.label}${k ? ` · Fame ×${1 + 0.25 * k} · cash ×${(1 + 0.15 * k).toFixed(2)}` : ''}</span><b>${SN.HEAT.slice(1, k + 1).map((x) => x.what).join(' · ') || h.what}</b></button>`).join('');
    show('heat'); return;
  }
  if (pendingClass === null) { // then pick a class
    pendingHeat = heat || 0;
    $('cl-cards').innerHTML = Object.entries(SN.CLASSES).map(([id, c]) => { const open = SN.classOpen(profile, id), u = c.unlock;
      return `<button type="button" class="card ${open ? '' : 'locked'}" data-cl="${id}" ${open ? '' : 'disabled'}><span class="tw">${c.icon} ${c.label}</span><b>${open ? c.what : `Locked: ${u.titles ? `win ${u.titles} title` : `finish ${u.seasons} season`}`}</b></button>`; }).join('');
    show('clspick'); return;
  }
  profile.season = SN.newSeason(profile, G.rivalRange(profile), heat || 0, pendingClass); pendingClass = null;
  G.saveProfile(profile);
  audio.play('confirm', { volume: 0.7 });
  const nem = profile.season.roster.find((r) => r.nemesis);
  showStory([[nem.name, nem.line], [nem.name, `${nem.title}. Remember the name. This season is mine.`]], showSeason);
}
let pendingClass = null, pendingHeat = 0;
$('h-cards').addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (b) startSeason(+b.dataset.h); });
$('cl-cards').addEventListener('click', (e) => { const b = e.target.closest('[data-cl]'); if (b && !b.disabled) { pendingClass = b.dataset.cl; startSeason(pendingHeat); } });
$('g-go').addEventListener('click', () => (profile.season ? showSeason() : startSeason()));
function renderSeasonCard() {
  const se = profile.season;
  $('g-season').innerHTML = se ? `<div class="seasoncard">Season in progress · <b>Round ${Math.min(se.rounds, se.round + 1)}/${se.rounds}</b> · ${ord(SN.standings(se).findIndex((r) => r.name === profile.driver.name) + 1)} in the championship · ${Object.keys(se.perks).length} boons</div>`
    : `<div class="seasoncard"><b>${SN.RANKS[SN.rankOf(profile.fame)].label}</b> · ${profile.fame} Fame · ${profile.seasons} seasons · ${profile.titles} titles. Five races on a branching road: shops, events, duels, and a nemesis at the end.${(() => { const u = SN.nextUnlock(profile); return u ? `<br><span class="unlock">🔓 Next: <b>${u.what}</b> · ${u.how}</span>` : ''; })()}</div>`;
  $('g-go').textContent = se ? 'Continue season' : 'Start a season';
}
function showDraft() {
  const se = profile.season;
  if (!se.draft) return showSeason();
  $('d-cards').innerHTML = se.draft.map((id) => {
    const pk = SN.PERKS[id], n = se.perks[id] || 0, c = SN.wouldComplete(se, id);
    return `<button type="button" class="card boon ${pk.curse ? 'curse' : ''}" data-id="${id}"><span class="tw">${pk.curse ? 'Cursed boon' : 'Boon'}${n ? ` · level ${n + 1}` : ''}${c ? ` · completes ${c.label}!` : ''}</span><b>${pk.label}</b><small>${pk.what}</small>${c ? `<small class="syn">✦ ${c.label}: ${c.what}</small>` : ''}</button>`;
  }).join('');
  $('d-reroll').textContent = se.rerolls > 0 ? `Reroll (${se.rerolls} left)` : 'No rerolls · rank up or rest for more';
  $('d-reroll').classList.toggle('off', se.rerolls <= 0);
  show('draft');
}
$('d-cards').addEventListener('click', (e) => {
  const b = e.target.closest('[data-id]'); if (!b) return;
  const se = profile.season, before = SN.activeSynergies(se).length;
  const msg = SN.takePerk(se, b.dataset.id, profile, profile.cars[profile.current]);
  G.saveProfile(profile); audio.play('skill', { volume: 0.6 });
  const combos = SN.activeSynergies(se);
  if (combos.length > before) { const c = combos[combos.length - 1]; cutin({ name: profile.driver.name, isPlayer: true }, `COMBO: ${c.label}`, c.what, 'mine', 2200); }
  else toast(msg || `${SN.PERKS[b.dataset.id].label}!`, 'good');
  showSeason();
});
$('d-reroll').addEventListener('click', () => { if (SN.reroll(profile.season)) { G.saveProfile(profile); showDraft(); } });
function showSeasonEnd() {
  const se = profile.season, rw = SN.seasonRewards(se, profile.driver.name);
  const before = SN.rankOf(profile.fame);
  SN.carryRivals(profile, se); // rivals remember this season
  const unlockedBefore = SN.nextUnlock(profile);
  profile.fame += rw.fame; profile.cash += rw.cash; profile.seasons++; if (rw.champion) profile.titles++;
  for (const c of SN.ladderPaints(profile)) if (!profile.extraPaints.includes(c)) profile.extraPaints.push(c);
  const unlockedNow = unlockedBefore && unlockedBefore !== SN.nextUnlock(profile) && (SN.nextUnlock(profile) || {}).what !== unlockedBefore.what ? unlockedBefore.what : null;
  const after = SN.rankOf(profile.fame);
  $('e-title').textContent = rw.champion ? 'CHAMPION!' : rw.finished ? `Season over · ${ord(rw.pos)}` : 'Eliminated';
  $('e-sub').textContent = (rw.champion ? `You took the title${se.heat ? ` at Heat ${se.heat}` : ''}. The roads will remember this.` : rw.finished ? 'You made it to the end. Next time, the title.'
    : `Out after ${se.results.length} race${se.results.length > 1 ? 's' : ''}. Cash, cars and upgrades are yours to keep; build up and go again.`) + (rw.bossWon ? ` And you beat ${se.roster.find((r) => r.nemesis).name} on their own road.` : '');
  $('e-table').innerHTML = tableHtml(se, 0, 5);
  $('e-rewards').innerHTML = `<div><b>+${rw.fame}</b>Fame</div><div><b>+$${rw.cash}</b>season bonus</div><div><b>${rw.wins}</b>race wins</div><div><b>${SN.RANKS[after].label}</b>${after > before ? 'rank up!' : 'rank'}</div>`;
  const champMedal = rw.champion ? G.awardMedals(profile, { stats: {}, champion: true, heat: se.heat || 0 }) : [];
  if (champMedal.length) $('e-rewards').innerHTML += `<div><b>🏅</b>${G.MEDALS.champion.label} +$${G.MEDALS.champion.cash}</div>`;
  if (rw.champion && (se.heat || 0) === SN.maxHeat(profile) - 1 && se.heat < 5) $('e-rewards').innerHTML += `<div><b>🔥</b>Heat ${se.heat + 1} unlocked</div>`;
  if (unlockedNow) $('e-rewards').innerHTML += `<div><b>🔓</b>Unlocked: ${unlockedNow}</div>`;
  profile.season = null; G.saveProfile(profile);
  audio.play(rw.champion ? 'win' : rw.finished ? 'finish' : 'lose', { volume: 0.8 });
  show('send');
  if (after > before) setTimeout(() => toast(`Rank up: ${SN.RANKS[after].label}! +1 boon reroll per season`, 'good'), 900);
}
$('e-done').addEventListener('click', openGarage);

// ---------- highlight replays ----------
// While racing, every car's state is recorded ten times a second, and big moments are scored.
// After the race, "Highlight" replays the best one in slow motion with a cinematic frame.
const rec = { frames: [], moments: [], next: 0 };
function recordFrame() {
  if (race.clock < rec.next) return;
  rec.next = race.clock + 0.1;
  const f = new Float32Array(race.racers.length * 6 + 1); f[0] = race.clock;
  race.racers.forEach((r, k) => f.set([r.d, r.lap, r.lat, r.lane, r.drift, r.v], 1 + k * 6));
  rec.frames.push(f); if (rec.frames.length > 4000) rec.frames.shift();
}
function hiMoment(score, a, b, label) { if (race && race.green) rec.moments.push({ t: race.clock, score, a, b, label }); }
let replay = null;
function playHighlight() {
  if (!rec.moments.length || !rec.frames.length) { toast('No highlight this time', 'bad'); return; }
  const m = rec.moments.reduce((x, y) => (y.score >= x.score ? y : x));
  const save = race.racers.map((r) => ({ d: r.d, lap: r.lap, lat: r.lat, lane: r.lane, drift: r.drift, v: r.v }));
  replay = { m, t: Math.max(rec.frames[0][0], m.t - 3.5), end: Math.min(rec.frames[rec.frames.length - 1][0], m.t + 2.5), save, prevPhase: phase };
  phase = 'replay'; show(null); setClass('results', 'hidden', true); setClass('replaybar', 'hidden', false);
  setClass('hud', 'hidden', true); setClass('controls', 'hidden', true);
  $('replaybar').querySelector('span').textContent = `▶ REPLAY · ${m.label} · tap to skip`;
  for (const c of looks.values()) c.fly = null;
  measure(); audio.play('skill', { volume: 0.4, rate: 0.7 });
}
function stepReplay(real) {
  replay.t += real * 0.6;
  const fr = rec.frames, t = replay.t;
  let i = 0; while (i < fr.length - 1 && fr[i + 1][0] < t) i++;
  const f = fr[i];
  race.racers.forEach((r, k) => { const o = 1 + k * 6; r.d = f[o]; r.lap = f[o + 1]; r.lat = f[o + 2]; r.lane = f[o + 3]; r.drift = f[o + 4]; r.v = f[o + 5]; });
  race.racers.forEach(placeCar);
  const ga = looks.get(replay.m.a).group.position, gb = replay.m.b ? looks.get(replay.m.b).group.position : ga;
  view.tx = (ga.x + gb.x) / 2; view.tz = (ga.z + gb.z) / 2; view.ty = ga.y; view.tzoom = followZoom() * 1.5;
  if (t >= replay.end) endReplay();
}
function endReplay() {
  if (!replay) return;
  race.racers.forEach((r, k) => Object.assign(r, replay.save[k]));
  for (const c of looks.values()) c.fly = null;
  race.racers.forEach(placeCar);
  phase = replay.prevPhase; replay = null;
  setClass('replaybar', 'hidden', true); show('results'); measure();
}
$('replaybar').addEventListener('pointerdown', endReplay);
$('replaybar').style.pointerEvents = 'auto';
$('r-replay').addEventListener('click', playHighlight);

// ---------- share card ----------
// A 1080×1350 image: the track as it looks now, your portrait, the result and your stats.
async function shareResult() {
  renderer.render(scene, view.camera);
  const shot = new Image(); shot.src = renderer.domElement.toDataURL('image/jpeg', 0.9);
  const faceImg = new Image(); faceImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(face(profile.driver.name, 300));
  await Promise.all([shot.decode(), faceImg.decode()].map((p) => p.catch(() => {})));
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const g = c.getContext('2d');
  g.fillStyle = '#0b0c12'; g.fillRect(0, 0, 1080, 1350);
  // track shot, cropped to fill the top
  const sw = shot.width, sh = shot.height, k = Math.max(1080 / sw, 820 / sh);
  g.drawImage(shot, (1080 - sw * k) / 2, (820 - sh * k) / 2 + 60, sw * k, sh * k);
  const grad = g.createLinearGradient(0, 600, 0, 900); grad.addColorStop(0, '#0b0c1200'); grad.addColorStop(1, '#0b0c12'); g.fillStyle = grad; g.fillRect(0, 600, 1080, 300);
  g.fillStyle = '#0b0c12'; g.fillRect(0, 0, 1080, 120);
  g.font = 'italic 900 72px system-ui, sans-serif'; g.fillStyle = '#F2F2F5'; g.fillText('AUTO', 50, 95); const w = g.measureText('AUTO').width; g.fillStyle = '#F5C542'; g.fillText('LITE', 50 + w, 95);
  g.font = '700 30px system-ui, sans-serif'; g.fillStyle = '#5ED3E0'; g.textAlign = 'right'; g.fillText(COURSE_NAME[courseType] || '', 1030, 90); g.textAlign = 'left';
  g.drawImage(faceImg, 50, 880, 260, 260);
  g.fillStyle = '#F5C542'; g.font = 'italic 900 96px system-ui, sans-serif'; g.fillText($('result-title').textContent.replace('You finished ', '').slice(0, 14), 340, 970);
  g.fillStyle = '#F2F2F5'; g.font = '800 44px system-ui, sans-serif'; g.fillText(profile.driver.name, 340, 1035);
  g.fillStyle = '#A3A7B7'; g.font = '600 30px system-ui, sans-serif';
  const st = [...$('result-stats').querySelectorAll('div')].map((d) => d.innerText.replace('\n', ' ')).slice(0, 6);
  st.forEach((t, i) => g.fillText(t, 340 + (i % 2) * 360, 1095 + Math.floor(i / 2) * 44));
  g.fillStyle = '#EC4899'; g.font = '800 26px system-ui, sans-serif'; g.fillText('dianteclark.github.io/autolite', 50, 1310);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'autolite-result.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Autolite' }); return; } catch { /* cancelled */ } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'autolite-result.png'; a.click();
  toast('Saved the result image', 'good');
}
$('r-share').addEventListener('click', shareResult);
// ---- photo mode: pose the scene after a race, turn the camera, add a filter, save a picture ----
const PHOTO_FILTERS = [['Natural', 'none'], ['Vivid', 'saturate(1.5) contrast(1.1)'], ['Film', 'sepia(0.35) contrast(1.05) saturate(1.2)'], ['Mono', 'grayscale(1) contrast(1.2)'], ['Neon', 'hue-rotate(-20deg) saturate(1.8) contrast(1.15)']];
const photo = { on: false, filter: 0, car: 0, yaw0: 0, cars: [] };
function enterPhoto() {
  photo.on = true; photo.yaw0 = view.yaw; photo.cars = [player, ...race.finishOrder.filter((r) => r !== player).slice(0, 4)]; photo.car = 0;
  setClass('results', 'hidden', true); for (const id of ['hud', 'controls', 'minimap', 'ticker']) setClass(id, 'hidden', true);
  setClass('photobar', 'hidden', false); setClass('photobar', 'clean', false); setCam('free'); aimPhoto(); view.tzoom = followZoom() * 2.4; playerRing.visible = false; targetRing.visible = false;
}
function aimPhoto() { const g = looks.get(photo.cars[photo.car]).group; view.tx = g.position.x; view.tz = g.position.z; view.ty = g.position.y; $('ph-car').textContent = `Car: ${photo.car ? photo.cars[photo.car].name : 'You'}`; }
function exitPhoto() {
  photo.on = false; view.setYaw(photo.yaw0); playerRing.visible = true; renderer.domElement.style.filter = ''; setClass('photobar', 'hidden', true); setCam('follow'); setClass('results', 'hidden', false);
}
$('r-photo').addEventListener('click', enterPhoto);
$('ph-close').addEventListener('click', exitPhoto);
$('ph-hide').addEventListener('click', () => $('photobar').classList.toggle('clean'));
$('ph-car').addEventListener('click', () => { photo.car = (photo.car + 1) % photo.cars.length; aimPhoto(); });
$('ph-filter').addEventListener('click', () => { photo.filter = (photo.filter + 1) % PHOTO_FILTERS.length; renderer.domElement.style.filter = PHOTO_FILTERS[photo.filter][1]; $('ph-filter').textContent = `Filter: ${PHOTO_FILTERS[photo.filter][0]}`; });
$('ph-shot').addEventListener('click', async () => {
  renderer.render(scene, view.camera);
  const src = renderer.domElement, c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d');
  g.filter = PHOTO_FILTERS[photo.filter][1]; g.drawImage(src, 0, 0); g.filter = 'none';
  const k = c.width / 1080; g.font = `italic 900 ${48 * k}px system-ui, sans-serif`; g.textBaseline = 'bottom';
  g.fillStyle = '#F2F2F5CC'; g.fillText('AUTO', 30 * k, c.height - 30 * k); g.fillStyle = '#F5C542CC'; g.fillText('LITE', 30 * k + g.measureText('AUTO').width, c.height - 30 * k);
  audio.play('click', { volume: 0.6, rate: 0.6 }); buzz(20); $('app').classList.add('flash'); setTimeout(() => $('app').classList.remove('flash'), 180);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)), file = new File([blob], 'autolite-photo.jpg', { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Autolite' }); return; } catch { /* cancelled */ } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'autolite-photo.jpg'; a.click(); toast('Photo saved', 'good');
});

// ---------- story scenes ----------
let storyQueue = [], storyDone = null;
function showStory(lines, then) {
  storyQueue = lines.slice(); storyDone = then;
  for (const s of SCREENS) setClass(s, 'hidden', true);
  nextStory();
}
function nextStory() {
  const l = storyQueue.shift();
  if (!l) { setClass('story', 'hidden', true); const f = storyDone; storyDone = null; if (f) f(); return; }
  const [name, text] = l;
  $('st-face').innerHTML = face(name, 110); $('st-name').textContent = name; $('st-text').textContent = '';
  setClass('story', 'hidden', false); $('story').style.animation = 'none'; void $('story').offsetWidth; $('story').style.animation = '';
  let i = 0; clearInterval(nextStory.t); nextStory.full = text;
  nextStory.t = setInterval(() => { i += 2; $('st-text').textContent = text.slice(0, i); if (i >= text.length) clearInterval(nextStory.t); }, 22);
  audio.play('click', { volume: 0.3, rate: 0.8 });
}
// tap: finish the line if it's still typing, otherwise the next line
$('story').addEventListener('pointerdown', () => {
  if (nextStory.full && $('st-text').textContent.length < nextStory.full.length) { clearInterval(nextStory.t); $('st-text').textContent = nextStory.full; return; }
  clearInterval(nextStory.t); nextStory();
});

// ---------- duels ----------
// Two runs on one road: you chase first, then lead. The chaser wins a run by finishing ahead;
// the leader wins it by finishing at least DUEL_GAP seconds clear; anything else is even.
// Level after two runs: sudden death runs, up to four in all.
const DUEL_GAP = 1.0;
let duel = null;
function startDuel(spec) {
  duel = { ...spec, run: 1, me: 0, them: 0, log: [] };
  runDuel();
}
function runDuel() {
  const meLead = duel.run % 2 === 0;
  newRace({ duel: true, course: duel.course, size: 'm', weather: duel.night ? 'night' : pick(['clear', 'clear', 'dusk', 'night']), twist: 'none', meLead, rival: duel.rival });
}
function endDuelRun() {
  phase = 'done'; audio.engineOff();
  const me = player, them = race.racers.find((r) => !r.isPlayer), meLead = offer.meLead;
  const leader = meLead ? me : them, chaser = meLead ? them : me;
  const t = (r) => (r.finished ? r.finishTime : race.clock + Math.max(0, race.laps * path.length - race.prog(r)) / Math.max(1, r.v)); // estimate if still running
  let res;
  if (me.dnf) res = 'them'; else if (them.dnf) res = 'me';
  else if (t(chaser) < t(leader)) res = chaser === me ? 'me' : 'them';
  else if (t(chaser) - t(leader) >= DUEL_GAP) res = leader === me ? 'me' : 'them';
  else res = 'even';
  const gap = Math.abs(t(me) - t(them));
  if (res === 'me') duel.me++; else if (res === 'them') duel.them++;
  duel.log.push(res);
  profile.cars[profile.current].damage = Math.min(100, Math.round(Math.max(profile.cars[profile.current].damage, me.damage)));
  const decided = (duel.run >= 2 && duel.me !== duel.them) || duel.run >= 4 || me.dnf;
  $('dr-k').textContent = `${duel.kind === 'boss' ? 'Nemesis duel' : 'Duel'} · run ${duel.run}`;
  $('dr-title').textContent = res === 'me' ? 'You take the run!' : res === 'them' ? `${them.name} takes the run` : 'Even run';
  $('dr-vs').innerHTML = `${face(profile.driver.name, 76)}<span class="score">${duel.me} – ${duel.them}</span>${face(them.name, 76)}`;
  $('dr-text').textContent = res === 'even' ? `${meLead ? 'You led' : 'You chased'} and finished ${gap.toFixed(2)} s apart: not enough to settle it.`
    : res === 'me' ? (meLead ? `You pulled ${gap.toFixed(2)} s clear.` : 'You got past and stayed there.') : (meLead ? `${them.name} got past you.` : `${them.name} pulled ${gap.toFixed(2)} s clear.`);
  duel.done = decided;
  if (decided) {
    const won = duel.me > duel.them;
    $('dr-title').textContent = won ? 'DUEL WON!' : duel.me === duel.them ? 'Duel drawn' : 'Duel lost';
    duelPayout(won, duel.me === duel.them);
    $('dr-go').textContent = 'Continue';
  } else $('dr-go').textContent = `Run ${duel.run + 1}: you ${duel.run % 2 === 1 ? 'lead' : 'chase'}`;
  setClass('controls', 'hidden', true); setClass('minimap', 'hidden', true); setClass('ticker', 'hidden', true);
  targetRing.visible = false; setClass('tag', 'hidden', true);
  audio.play(res === 'me' ? 'win' : res === 'them' ? 'lose' : 'finish', { volume: 0.7 });
  show('duelres');
}
function duelPayout(won, draw) {
  const se = profile.season;
  if (won) for (const id of G.awardMedals(profile, { stats: {}, duelWon: true })) toast(`Medal: ${G.MEDALS[id].label} +$${G.MEDALS[id].cash}`, 'good');
  if (!se) { profile.cash += won ? 200 : 0; G.saveProfile(profile); $('dr-text').textContent += won ? ' +$200.' : ''; return; }
  const r = duel.rival.name;
  if (won) SN.remember(se, r, 'iBeat'); else if (!draw) SN.remember(se, r, 'beatMe');
  if (duel.kind === 'boss') { se.bossDone = true; se.bossWon = won; if (won) { const nem = se.roster.find((x) => x.nemesis); if (!profile.extraPaints.includes(nem.style.paint)) profile.extraPaints.push(nem.style.paint); } }
  else if (won) { profile.cash += 250; se.draft = SN.draftPerks(se); $('dr-text').textContent += ' +$250 and a boon.'; }
  else if (!draw) { profile.cash = Math.max(0, profile.cash - 150); $('dr-text').textContent += ' -$150.'; }
  G.saveProfile(profile);
}
$('dr-go').addEventListener('click', () => {
  if (!duel) return openGarage();
  if (!duel.done) { duel.run++; runDuel(); return; }
  const wasSeason = !!profile.season; duel = null; offer = null;
  if (wasSeason) showSeason(); else openGarage();
});

// title: the first tap also unlocks sound (browsers need a tap before audio may play)
function leaveTitle() {
  if (screen !== 'title') return;
  audio.unlock(); audio.music('title'); audio.play('confirm', { volume: 0.7 });
  profile ? showMenu() : showNewName();
}
$('title').addEventListener('pointerdown', leaveTitle);
addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') leaveTitle(); });
// every button clicks
app.addEventListener('pointerdown', (e) => { if (e.target.closest('button') && screen !== 'title') audio.play('click', { volume: 0.35 }); }, true);

function avatar(el, name) { el.innerHTML = portraitSVG(name, profile && profile.driver.name === name ? (profile.look || {}) : {}, 44); el.classList.add('pic'); }
function showMenu() {
  avatar($('m-avatar'), profile.driver.name);
  $('m-name').textContent = profile.driver.name;
  $('m-stats').textContent = `${SN.RANKS[SN.rankOf(profile.fame)].label} · $${profile.cash.toLocaleString('en-US')} · ${profile.wins} wins${profile.titles ? ` · ${profile.titles} title${profile.titles > 1 ? 's' : ''}` : ''}`;
  $('m-play').textContent = profile.season ? 'Continue season' : profile.races ? 'Continue' : 'Play';
  const hn = SN.huntRoute(), hr = SN.HUNT_RULES[hn.hunt];
  $('m-hunt-t').textContent = `${hr.label} · ${COURSE_NAME[hn.course]}`;
  $('m-hunt-s').textContent = profile.hunt === hn.date ? 'Hunted this week · a new hunt on Monday (you can still practise it)' : `${hr.what} Win pays $1,000`;
  $('m-hunt').classList.toggle('done', profile.hunt === hn.date);
  const d = dailyRoute();
  $('m-daily-t').textContent = `${COURSE_NAME[d.course]} · ${SN.TWISTS[d.twist].label}`;
  $('m-daily-s').textContent = profile.daily === d.date ? 'Done for today · come back tomorrow (you can still practise it)' : `Same road for everyone today · top 3 pays $200–400`;
  $('m-daily').classList.toggle('done', profile.daily === d.date);
  show('menu');
}
$('m-play').addEventListener('click', openGarage);
$('m-profile').addEventListener('click', showProfiles);
$('m-profiles').addEventListener('click', showProfiles);
$('m-settings').addEventListener('click', showSettings);
$('m-credits').addEventListener('click', () => show('credits'));
// Daily challenge: course, twist, weather and rivals all come from today's date.
function dailyRoute() {
  const t = new Date(), date = `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
  let h = 7; for (const ch of date) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const courses = ['mountain', 'touge', 'forest', 'lake', 'island', 'seaside', 'cliff', 'harbour', 'circuit', 'snow', 'desert', 'city'], twists = ['none', 'sprint', 'endurance', 'midnight', 'sunset', 'storm', 'reverse'];
  const twist = twists[h % twists.length], course = courses[(h >>> 4) % courses.length];
  const weather = twist === 'midnight' ? 'night' : twist === 'sunset' ? 'dusk' : 'clear';
  return { daily: true, date, seed: h % 100000, course, twist, weather, size: twist === 'sprint' ? 's' : twist === 'endurance' ? 'l' : 'm' };
}
$('m-daily').addEventListener('click', () => newRace(dailyRoute()));
$('m-hunt').addEventListener('click', () => newRace(SN.huntRoute()));
$('m-medals').addEventListener('click', () => {
  const ids = Object.keys(G.MEDALS);
  $('md-count').textContent = `Medals ${profile.medals.length}/${ids.length}`;
  $('md-list').innerHTML = ids.map((id) => { const m = G.MEDALS[id], got = profile.medals.includes(id); return `<div class="md ${got ? '' : 'locked'}"><i>${got ? '🏅' : '🔒'}</i><span><b>${m.label}</b><small>${m.what}</small></span><em>$${m.cash}</em></div>`; }).join('');
  show('medals');
});
$('g-back').addEventListener('click', showMenu);
document.querySelectorAll('#profiles .back, #settings .back, #credits .back, #medals .back').forEach((b) => b.addEventListener('click', () => { audio.play('back', { volume: 0.5 }); profile ? showMenu() : showNewName(); }));
document.querySelector('#pdetail .back').addEventListener('click', () => { audio.play('back', { volume: 0.5 }); showProfiles(); });

// first run
// New driver: a name, a look (anime portrait) and a driving style.
const nn = { seed: 'look' + Math.random(), over: {}, style: 'balanced' };
function nnLook() { return lookFor(nn.seed, nn.over); }
function renderNewName() {
  $('nn-face').innerHTML = portraitSVG(nn.seed, nn.over, 96);
  $('nn-styles').innerHTML = Object.entries(G.ARCHETYPES).map(([id, a]) => `<button type="button" class="card ${nn.style === id ? 'sel' : ''}" data-st="${id}"><b>${a.label}</b><small>${a.what}</small></button>`).join('');
}
function showNewName(prefill = '') { $('nn-input').value = prefill; nn.seed = 'look' + Math.random(); nn.over = {}; nn.picked = false; renderNewName(); show('newname'); }
// typing a known name gives the face that name's gender, until the player picks one themselves
$('nn-input').addEventListener('input', () => {
  if (nn.picked) return;
  const g = genderOfName($('nn-input').value); if (!g || nnLook().gender === g) return;
  nn.over = { ...nn.over, gender: g }; delete nn.over.hairStyle; delete nn.over.extra; renderNewName();
});
$('nn-reroll').addEventListener('click', () => { const g = nn.picked ? nnLook().gender : genderOfName($('nn-input').value); nn.seed = 'look' + Math.random(); nn.over = g ? { gender: g } : {}; renderNewName(); });
$('nn-gender').addEventListener('click', () => { const l = nnLook(); nn.over = { gender: l.gender === 'f' ? 'm' : 'f' }; nn.picked = true; renderNewName(); });
$('nn-hair').addEventListener('click', () => { const l = nnLook(); nn.over.hairStyle = HAIR_STYLES[(HAIR_STYLES.indexOf(l.hairStyle) + 1) % HAIR_STYLES.length]; renderNewName(); });
$('nn-extra').addEventListener('click', () => { const l = nnLook(); nn.over.extra = EXTRAS[(EXTRAS.indexOf(l.extra) + 1) % EXTRAS.length]; renderNewName(); });
$('nn-styles').addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) { nn.style = b.dataset.st; renderNewName(); } });
function createFrom(input) {
  const name = S.cleanName($(input).value);
  if (!name) { toast('Type a name first', 'bad'); audio.play('error', { volume: 0.6 }); return; }
  profile = G.createProfile(name, nn.style, nnLook()); $(input).value = '';
  audio.play('confirm', { volume: 0.7 }); showMenu();
}
$('nn-go').addEventListener('click', () => createFrom('nn-input'));
$('nn-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') createFrom('nn-input'); });
$('nn-import').addEventListener('click', showProfiles);

// profiles
function showProfiles() {
  const list = S.listProfiles(), active = profile ? profile.id : null;
  $('p-list').innerHTML = list.length ? list.map((p) => { const id = p.id; return `<button type="button" class="row prow ${id === active ? 'active' : ''}" data-id="${id}">
    <span class="avatar pic">${portraitSVG(p.driver.name, p.look || {}, 38)}</span>
    <span class="info"><span class="name"><span>${p.driver.name.replace(/[<&]/g, '')}</span>${id === active ? '<small class="muted">playing</small>' : ''}</span>
    <span class="what">$${p.cash.toLocaleString('en-US')} · ${p.races} races · ${p.wins} wins</span></span><span class="chev">›</span></button>`; }).join('')
    : '<p class="small muted">No profiles on this device yet.</p>';
  show('profiles');
}
let detailId = null;
$('p-list').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) showDetail(b.dataset.id); });
function showDetail(id) {
  const p = S.listProfiles().find((x) => x.id === id); if (!p) return showProfiles();
  detailId = id;
  $('pd-title').textContent = p.driver.name; $('pd-name').value = p.driver.name;
  $('pd-code').textContent = G.transferCode(p);
  $('pd-share').classList.toggle('hidden', !navigator.share);
  $('pd-play').textContent = profile && profile.id === id ? 'Back to the menu' : 'Play as this driver';
  show('pdetail');
}
$('p-create').addEventListener('click', () => showNewName(S.cleanName($('p-newname').value)));
$('p-import').addEventListener('click', () => {
  try {
    profile = G.importProfile($('p-code').value); $('p-code').value = '';
    audio.play('confirm', { volume: 0.7 }); toast(`Loaded ${profile.driver.name}`, 'good'); showMenu();
  } catch (err) { toast(err.message, 'bad'); audio.play('error', { volume: 0.6 }); }
});
$('pd-rename').addEventListener('click', () => {
  const other = S.listProfiles().find((x) => x.id === detailId); if (!other) return;
  const target = profile && profile.id === detailId ? profile : other;
  if (!G.renameProfile(target, $('pd-name').value)) { toast('Type a name first', 'bad'); return; }
  toast('Saved', 'good'); showDetail(detailId);
});
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers: fall back */ }
  const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* nothing */ } t.remove(); return ok;
}
$('pd-copy').addEventListener('click', async () => {
  const ok = await copyText($('pd-code').textContent);
  toast(ok ? 'Code copied. Paste it somewhere safe.' : 'Copy failed: press and hold the code to copy it', ok ? 'good' : 'bad');
});
$('pd-share').addEventListener('click', () => {
  const name = $('pd-title').textContent;
  navigator.share({ title: `Autolite save · ${name}`, text: `My Autolite save (${name}). Load it from Profiles → Load a transfer code:\n${$('pd-code').textContent}` }).catch(() => {});
});
$('pd-play').addEventListener('click', () => { S.setActive(detailId); profile = G.loadProfile(); pv.key = null; showMenu(); });
$('pd-delete').addEventListener('click', () => {
  const name = $('pd-title').textContent;
  if (!confirm(`Delete ${name}? All their progress on this device is lost unless you saved the transfer code.`)) return;
  S.deleteProfile(detailId); profile = G.loadProfile(); pv.key = null;
  audio.play('wreck', { volume: 0.5 });
  profile ? showProfiles() : showNewName();
});

// settings
function showSettings() {
  $('s-music').value = settings.music; $('s-sfx').value = settings.sfx;
  $('s-engine').checked = settings.engine; $('s-vibrate').checked = settings.vibrate; $('s-shadows').checked = settings.shadows;
  $('s-units').value = settings.units || 'kmh'; $('s-quality').value = settings.quality || 'high';
  $('s-erase-confirm').value = ''; $('s-erase').classList.add('off');
  show('settings');
}
function saveSet() {
  Object.assign(settings, { music: +$('s-music').value, sfx: +$('s-sfx').value, engine: $('s-engine').checked, vibrate: $('s-vibrate').checked, shadows: $('s-shadows').checked,
    units: $('s-units').value, quality: $('s-quality').value });
  renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'low' ? 1.25 : 2)); renderer.setSize(appW(), appH());
  S.saveSettings(settings); audio.setVolumes(settings);
  renderer.shadowMap.enabled = settings.shadows; sun.castShadow = settings.shadows;
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
}
$('s-tips').addEventListener('click', () => { settings.tips = {}; S.saveSettings(settings); toast('Tips will show again', 'good'); });
['s-music', 's-sfx', 's-engine', 's-vibrate', 's-shadows', 's-units', 's-quality'].forEach((id) => $(id).addEventListener('change', saveSet));
$('s-sfx').addEventListener('change', () => audio.play('coin', { volume: 0.7 }));
$('s-erase-confirm').addEventListener('input', () => $('s-erase').classList.toggle('off', $('s-erase-confirm').value.trim().toUpperCase() !== 'ERASE'));
$('s-erase').addEventListener('click', () => {
  if ($('s-erase-confirm').value.trim().toUpperCase() !== 'ERASE') { toast('Type ERASE first', 'bad'); return; }
  S.wipeEverything(); location.reload();
});

function measure() {
  const top = app.getBoundingClientRect().top;
  view.width = appW(); view.height = appH();
  view.top = $('hud').classList.contains('hidden') ? 0 : $('hud').getBoundingClientRect().bottom - top;
  const bottomEl = !$('controls').classList.contains('hidden') ? $('controls') : !$('results').classList.contains('hidden') ? $('results') : null;
  view.bottom = bottomEl ? appH() - (bottomEl.getBoundingClientRect().top - top) : 0;
  // messages sit just above the buttons; cut-ins and the commentary ticker just under the HUD
  $('toast').style.top = `${appH() - view.bottom - 46}px`;
  $('cutin').style.top = `${view.top + 40}px`;
  $('ticker').style.top = `${view.top + 8}px`; $('minimap').style.top = `${view.top + 8}px`;
  $('tip').style.top = `${appH() - view.bottom - 104}px`; // just above the buttons it explains
}
addEventListener('resize', () => { renderer.setSize(appW(), appH()); measure(); });

// ---------- loop ----------
let last = performance.now();
function loop(now) {
  const real = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = paused ? 0 : real * TIMESCALE * (warp.until > now ? warp.scale : 1) * (ff ? 2.5 : 1);
  if (race && phase === 'attract' && !attractBusy) {
    audio.ambience(null, real);
    race.step(dt); handleEvents();
    race.racers.forEach(placeCar);
    updateCamera(real);
    fx.update(dt, race.racers, looks, roadY(player ? player.d : 0), view.camera.position.clone().addScaledVector(view.dir, -1500), (view.camera.right - view.camera.left));
    if (race.racers.every((r) => r.finished || r.dnf) || race.clock > 300) startAttract(); // next show
  } else if (race && phase !== 'attract' && phase !== 'loading' && (phase !== 'replay' || replay)) {
    if (phase === 'replay') stepReplay(real);
    else if ((phase === 'race' || phase === 'done') && dt > 0) { race.step(dt); handleEvents(); stormCheck(); if (phase === 'race') { recordFrame(); stepGhost(); } }
    if (phase === 'race' && !player.finished && !player.dnf) { audio.engineUpdate(player.v, player.surgeT > 0 || player.pushT > 0); audio.screech(Math.abs(player.drift) > 0.12 && player.v > 5 ? Math.min(1, Math.abs(player.drift) * 2) : 0); }
    else audio.screech(0);
    audio.ambience(phase === 'race' || phase === 'quali' ? ambienceFor() : null, real);
    if (phase !== 'replay') race.racers.forEach(placeCar);
    const pg = looks.get(player).group;
    playerRing.position.set(pg.position.x, roadY(player.d) + 0.03, pg.position.z);
    if (phase !== 'replay') { hud(dt); updateCamera(real); } else view.update(real);
    fx.update(dt, race.racers, looks, roadY(player ? player.d : 0), view.camera.position.clone().addScaledVector(view.dir, -1500), (view.camera.right - view.camera.left));
  } else view.update(real);
  renderer.render(scene, view.camera);
  if (screen === 'garage' && pv.car) {
    if (pv.pose !== undefined) pv.car.group.rotation.y = pv.pose; else if (pv.drag === null) { pv.spin += (0.6 - pv.spin) * Math.min(1, real * 1.5); pv.car.group.rotation.y += real * pv.spin; }
    pv.renderer.render(pv.scene, pv.camera);
  }
  requestAnimationFrame(loop);
}
$('build').textContent = 'Build ' + BUILD;
// Home-screen apps keep the old page around. On launch and whenever the app comes back to the
// front, ask the server for the current build; if it's newer, reload while on a menu.
let updateReady = false;
async function checkUpdate() {
  if (BUILD === 'dev') return;
  try {
    const html = await (await fetch('race.html?check=' + Date.now(), { cache: 'no-store' })).text();
    const live = (html.match(/src\/race\.js\?v=([\w-]+)/) || [])[1];
    if (live && live !== BUILD) updateReady = true;
  } catch { /* offline: keep playing */ }
  if (updateReady && phase === 'attract') location.reload();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setTimeout(checkUpdate, 1500);
measure();
setSeed(seed);
await startAttract();
requestAnimationFrame(loop);
// for poking at the race from the browser console
window.autolite = { pvPose: (a) => { pv.spin = 0; pv.pose = a; }, openGarage: () => openGarage(), renderGarage: () => renderGarage(), get race() { return race; }, get path() { return path; }, get profile() { return profile; }, view, setCam: (m) => setCam(m), startDuel: (s) => startDuel(s), get player() { return player; }, get phase() { return phase; }, get screen() { return screen; }, mesh: (r) => looks.get(r).group };
