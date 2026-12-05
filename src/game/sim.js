// Race simulation: no rendering, no DOM. Cars follow the road's centreline at a distance `d`
// (metres) on lap `lap`, and sit `lat` metres to the side of it. Everything the player sees is
// drawn from this state, and tools/sim-test.mjs runs it headless.
//
// Entrant stats (1–10 unless noted): driver rc (Racecraft), ctl (Control), nrv (Nerve),
// dft (Drift); car eng (Engine), grip (Tires), arm (Armour); weight (kg), drive ('fwd'|'rwd'|'awd'),
// aero (spoiler, 0/1), compound ('soft'|'medium'|'hard'), turbo (extra nitro charges),
// skills (array of SKILLS ids), damage (% carried in from earlier races).
import { rng } from '../lib/rng.js?v=20261205-032935';
import { CAR_W } from '../lib/models.js?v=20261205-032935';
import { STEP } from '../lib/courses.js?v=20261205-032935';

// Lanes are -1 (one edge), 0 (middle), 1 (other edge). A car's sideways position is its lane
// times the room the road leaves at that point, so everyone squeezes into single file where the
// road narrows and spreads out where it widens. Two cars fit side by side from about 2 cars wide.
export const LANES = [-1, 0, 1];
const LANE_MAX = 1.1;             // metres from the centre line at most
const SIDE = CAR_W * 0.9;         // closer than this sideways and two cars are in each other's way
const SQUEEZE = CAR_W * 0.7;      // what an Inside Line driver will squeeze through
const FOLLOW_GAP = 4.8;           // metres, centre to centre, where a car starts backing off
const MIN_GAP = 3.3;              // metres, centre to centre: about a car length of daylight
const ROOM_AHEAD = 14;            // metres of road that must stay wide enough to complete a pass
const NITRO_PASS_BONUS = 15;      // nitro from close behind turns into an overtake with this bonus
export const RETRY_TIME = 1.2;    // seconds between one overtake attempt and the next
const NITRO_TIME = 2.5, DEFEND_TIME = 8;
const PASS_TIME = 6;              // seconds a won overtake has to complete before it is forced
const DRIFT_CURVE = 0.055;        // 1/radius above which a bend is tight enough to drift (~18 m)
const HARD_GAP = 2.5;             // metres, centre to centre: closer than this the cars would touch
const MERGE_LOOK = 16;            // metres ahead a car checks for the road closing to single file
export const PACE = 9;            // m/s behind the start line during the rolling start
const PACE_GAP = 6;               // metres between cars in the rolling-start line

// Driver skills. Each is a signature move that triggers in the race and shows a cut-in.
export const SKILLS = {
  late_brake: { label: 'Late Braker', what: '+12% to overtakes into a bend' },
  inside_line: { label: 'Inside Line', what: 'Squeezes past on tighter roads, +5% in bends' },
  wall: { label: 'The Wall', what: 'Rivals have -12% trying to pass you' },
  slip_master: { label: 'Slipstream Master', what: 'Stronger tow; a long draft earns a nitro' },
  drift_king: { label: 'Drift King', what: 'Drifts harder and faster through hairpins' },
  zone: { label: 'In The Zone', what: 'Once per race on the last lap: every stat +2 for 6 s' },
};
const DRIVE_DRIFT = { rwd: 2, fwd: -1, awd: -2 };      // how willing each layout is to slide
const DRIVE_GRIP = { rwd: 0, fwd: 0.3, awd: 0.8 };     // and how planted it is otherwise
export const COMPOUND = { soft: { grip: 1.5, wear: 70 }, medium: { grip: 0, wear: 40 }, hard: { grip: -1, wear: 18 } }; // wear: % per race

export function createRace({ path, laps, entrants, weather = 'clear', qualify = true, reverseGrid = false }) {
  const L = path.length, n = path.n;
  const wet = weather === 'rain';
  // how sharp the road is at each sample: 1 / radius, measured over 4 m, and which way it turns
  const curv = new Float32Array(n), turn = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    let dh = path.ph[(i + 8) % n] - path.ph[(i - 8 + n) % n];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); curv[i] = Math.abs(dh) / 4; turn[i] = Math.sign(dh);
  }
  const idxAt = (d) => ((Math.floor(d / STEP) % n) + n) % n;
  const isStraight = (d) => straightness(d) > 0.5;
  // Share of the next 30 m that is straight (0..1): changes smoothly, so the odds don't flicker.
  function straightness(d) { let s = 0; for (let k = 0; k < 30; k += 2) s += curv[idxAt(d + k)] < 0.03 ? 1 : 0; return s / 15; }
  const freeHalf = (d) => Math.max(0, Math.min(path.pw[idxAt(d)], path.pw[idxAt(d + 4)]) / 2 - CAR_W / 2);
  const laneLat = (lane, d) => lane * Math.min(LANE_MAX, freeHalf(d));
  // Room either side over the next `len` metres: the narrowest point decides.
  const roomAhead = (d, len) => { let m = Infinity; for (let k = 0; k <= len; k += 2) m = Math.min(m, freeHalf(d + k)); return m; };
  const has = (r, skill) => r.skills.includes(skill);
  const sepNeeded = (r) => (has(r, 'inside_line') ? SQUEEZE : SIDE);
  // Metres to the next place the road is wide enough for r to get alongside (0 if here).
  function nextPassingPlace(d, r) {
    const need = (r ? sepNeeded(r) : SIDE) / 2 + 0.02;
    for (let k = 0; k < 600; k += 2) if (roomAhead(d + k, ROOM_AHEAD) >= need) return k;
    return Infinity;
  }
  const prog = (r) => r.lap * L + r.d;
  const gap = (a, b) => prog(b) - prog(a); // positive: b is ahead of a
  const onTrack = (r) => !r.dnf && !r.finished;
  const stat = (r, k) => r[k] + (r.zoneT > 0 ? 2 : 0); // a stat, including In The Zone

  const race = {
    clock: 0, laps, weather, finishOrder: [], events: [], green: false, qualifying: [],
    racers: entrants.map((e) => ({
      rc: 5, ctl: 5, nrv: 5, dft: 4, eng: 5, grip: 5, arm: 5, weight: 1200, drive: 'rwd', aero: 0, compound: 'medium', turbo: 0, skills: [],
      ...e, d: 0, lap: -1, lane: 0, lat: 0, target: 0, v: 0, prevV: 0,
      damage: e.damage || 0, wear: 0, drift: 0, braking: false, nitroT: 0, zoneT: 0, zoneUsed: false, towT: 0, towTime: 0, towNitro: false,
      nitro: (e.isPlayer ? 2 : 1) + (e.turbo || 0), risk: (e.isPlayer ? 1 : 0) + (e.extraRisk || 0), riskOn: false,
      otBend: e.otBend || 0, otStraight: e.otStraight || 0, wearMul: e.wearMul || 1,
      pass: null, defensive: new Map(), heldT: 0, lastTry: -10, lastSkill: -10, finished: false, dnf: false, place: 0,
    })),
  };
  function skillEvent(r, skill, other = null) {
    if (race.clock - r.lastSkill < 6) return; // one cut-in per driver every few seconds
    r.lastSkill = race.clock;
    race.events.push({ type: 'skill', a: r, b: other, skill });
  }

  // ---- speeds (m/s) from stats ----
  const weightF = (r) => 1150 / r.weight; // lighter cars accelerate and turn better
  const tireGrip = (r) => r.grip + COMPOUND[r.compound].grip - r.wear / 100 * 3 + DRIVE_GRIP[r.drive] - (wet ? 2 : 0);
  const topSpeed = (r) => (14 + stat(r, 'eng') * 1.15) * (r.nitroT > 0 ? 1.3 : 1) * (1 - r.damage / 400) * (r.aero ? 0.97 : 1);
  const cornerGrip = (r) => (8 + tireGrip(r) + stat(r, 'ctl') * 0.5) * Math.sqrt(weightF(r)) * (r.aero ? 1.05 : 1);
  // How well this driver and car drift (about 0–12): skill, layout, and light cars slide more.
  const driftAbility = (r) => stat(r, 'dft') + DRIVE_DRIFT[r.drive] + (has(r, 'drift_king') ? 2 : 0) + (weightF(r) - 1) * 4 - (wet ? 1 : 0);
  function targetSpeed(r) {
    let v = topSpeed(r);
    const driftGain = 1 + Math.max(0, driftAbility(r) - 3) * 0.025; // good drifters carry speed through hairpins
    for (let k = 0; k <= 20; k++) { // look 20 m ahead for bends
      const c = curv[idxAt(r.d + k)];
      if (c > 1e-3) v = Math.min(v, Math.sqrt(cornerGrip(r) / c) * (c > DRIFT_CURVE ? driftGain : 1) + k * 0.8);
    }
    return v;
  }

  // One flying lap alone, using the same speed model as the race, plus a little driver
  // inconsistency (less with more Control). Returns seconds.
  function qualifyingLap(r) {
    const dt = 1 / 20, save = { d: r.d, v: r.v };
    r.d = 0; r.v = 10; let t = 0;
    while (r.d < L && t < 600) {
      const vt = targetSpeed(r), acc = vt > r.v ? (4 + r.eng * 0.35) * weightF(r) : -14;
      r.v = Math.max(1, r.v + Math.sign(vt - r.v) * Math.min(Math.abs(vt - r.v), Math.abs(acc) * dt));
      r.d += r.v * dt; t += dt;
    }
    Object.assign(r, save);
    return t * (1 + (rng() - 0.5) * 0.03 * (1.4 - r.ctl / 10));
  }

  // ---- overtaking ----
  // Chance (docs/DESIGN.md): 50%, +5 per Racecraft point, +3 per Engine point on a straight or per
  // Grip and Control point in a bend, -10 in traffic, +10 on a damaged rival, -10 if they are
  // defending against you, Risk adds 20 + Nerve, then weather and skills. Clamped to 10–90.
  function overtakeChance(a, b, trigger = false) {
    let p = 50 + 5 * (stat(a, 'rc') - stat(b, 'rc'));
    const f = straightness(a.d); // straights favour the engine, bends favour tires and control
    p += f * 3 * (stat(a, 'eng') - stat(b, 'eng')) + (1 - f) * 3 * ((tireGrip(a) - tireGrip(b)) + (stat(a, 'ctl') - stat(b, 'ctl')));
    const traffic = race.racers.filter((c) => c !== a && c !== b && onTrack(c) && Math.abs(gap(a, c)) < 6).length;
    if (traffic >= 2) p -= 10;
    if (b.damage >= 30) p += 10;
    if ((a.defensive.get(b) || 0) > race.clock) p -= 10;
    if (a.riskOn) p += 20 + stat(a, 'nrv');
    if (a.nitroPass) p += NITRO_PASS_BONUS;
    if (wet) p -= 5;
    p += f * a.otStraight + (1 - f) * a.otBend; // season boons
    if (has(a, 'late_brake') && f < 0.5) { p += 12; if (trigger) skillEvent(a, 'late_brake', b); }
    if (has(a, 'inside_line') && f < 0.5) { p += 5; if (trigger && roomAhead(a.d, ROOM_AHEAD) < SIDE / 2 + 0.02) skillEvent(a, 'inside_line', b); }
    if (has(b, 'wall')) { p -= 12; if (trigger) skillEvent(b, 'wall', a); }
    return Math.max(10, Math.min(90, Math.round(p)));
  }
  // The car directly ahead of r in its part of the road, if within `within` metres.
  function carAhead(r, within = FOLLOW_GAP + 1.5) {
    let best = null, bg = within;
    for (const o of race.racers) if (o !== r && onTrack(o) && !passing(r, o)) {
      const g = gap(r, o);
      if (g > 0 && g < bg && (Math.abs(o.lat - r.lat) < SIDE || singleFile(r, g))) { best = o; bg = g; }
    }
    return best;
  }
  // Will the road between r and a car g metres ahead (and a little beyond) be too narrow for two?
  // Then the car behind must drop in behind now, not when the road has already closed.
  // Look far enough ahead to drop back in time at this speed.
  const singleFile = (r, g) => roomAhead(r.d, Math.max(MERGE_LOOK, g + 8, r.v * 1.4 + 6)) * 2 < SIDE * 1.1;
  // True while a is completing a won overtake on b (or b on a): the two ignore each other.
  const passing = (a, b) => (a.pass && a.pass.b === b) || (b.pass && b.pass.b === a);
  // The lane (-1 edge, 0 middle, 1 other edge) r could take to pass the car ahead, or null if
  // there is no room. The car being passed moves over to give room, so two cars fit once the road
  // is about two cars wide (three once it is about three). The room has to last for the next
  // ROOM_AHEAD metres so the pass can finish. Inside Line drivers squeeze through tighter gaps.
  function freeLane(r) {
    const ahead = carAhead(r, 8), sep = sepNeeded(r);
    const room = Math.min(LANE_MAX, roomAhead(r.d, ROOM_AHEAD));
    if (room < sep / 2 + 0.02) return null;
    const order = (ahead && ahead.lat > 0) || (!ahead && r.lat < 0) ? [-1, 0, 1] : [1, 0, -1]; // away from the car ahead first
    for (const lane of order) {
      const lat = lane * room;
      if (ahead) { // where the car ahead ends up once it gives way
        const yieldLat = lane === 0 ? (ahead.lat >= 0 ? room : -room) : -lane * room;
        if (Math.abs(lat - yieldLat) < sep) continue;
      }
      if (!race.racers.some((o) => o !== r && o !== ahead && onTrack(o) && Math.abs(o.lat - lat) < SIDE && gap(r, o) > -2.5 && gap(r, o) < 4)) return lane;
    }
    return null;
  }
  // Returns 'blocked' (no room, nothing happens), 'ok' or 'fail'.
  function attemptOvertake(a, b) {
    if (a.pass) return 'blocked'; // already going past someone
    // one move on a car at a time: a second pass would make it give way into the first passer
    if (b.pass || race.racers.some((o) => o.pass && o.pass.b === b)) return 'blocked';
    const lane = freeLane(a);
    if (lane === null) return 'blocked';
    if (!race.green) return 'blocked'; // no passing on the rolling start
    const chance = overtakeChance(a, b, true), riskWasOn = a.riskOn;
    a.riskOn = false; a.lastTry = race.clock;
    const ok = rng() * 100 < chance;
    // A won overtake always completes: the passer pulls out and gets by, the other car gives way.
    if (ok) {
      a.target = lane; a.pass = { b, until: race.clock + PASS_TIME };
      b.target = lane === 0 ? (b.lat >= 0 ? 1 : -1) : -lane;
    }
    // A failed move: the defender shuts the door. Usually the attacker lifts and tucks back in;
    // sometimes (more for low Control, in the wet, or with Risk on) they touch.
    const contact = !ok && rng() < 0.25 + (10 - stat(a, 'ctl')) * 0.03 + (wet ? 0.1 : 0) + (riskWasOn ? 0.15 : 0);
    if (!ok) {
      a.v *= contact ? 0.72 : 0.88;
      if (contact) {
        a.damage = Math.min(100, a.damage + Math.max(2, 10 - a.arm) * (wet ? 1.3 : 1));
        b.damage = Math.min(100, b.damage + Math.max(0, 4 - b.arm / 2));
      }
      a.defensive.set(b, race.clock + DEFEND_TIME);
    }
    race.events.push({ type: 'overtake', a, b, ok, chance, contact });
    return ok ? 'ok' : 'fail';
  }
  // Nitro: a speed boost. From close behind someone it becomes an overtake attempt with a bonus;
  // if there is no room to pass it is kept for later ('boxed').
  function useNitro(r) {
    if (r.nitro <= 0 || !onTrack(r)) return 'none';
    if (!race.green) return 'blocked';
    const ahead = carAhead(r, 7);
    if (ahead && race.clock - r.lastTry >= RETRY_TIME) {
      if (freeLane(r) === null) return 'boxed';
      r.nitro--; r.nitroT = NITRO_TIME; r.nitroPass = true;
      const res = attemptOvertake(r, ahead); r.nitroPass = false;
      race.events.push({ type: 'nitro', a: r });
      return res;
    }
    r.nitro--; r.nitroT = NITRO_TIME; race.events.push({ type: 'nitro', a: r });
    return 'boost';
  }
  function useRisk(r) { if (!race.green || r.risk <= 0 || r.riskOn || !onTrack(r)) return false; r.risk--; r.riskOn = true; return true; }

  // ---- one simulation step ----
  const battles = new Map(); // pair key -> seconds side by side (negative while cooling down)
  function step(dt) {
    race.clock += dt;
    for (const r of race.racers) {
      r.prevV = r.v;
      if (r.dnf) { r.v = Math.max(0, r.v - 10 * dt); r.d += r.v * dt; r.drift *= 0.9; continue; }
      if (r.finished) { // cool-down lap at an easy pace; finished cars no longer race anyone
        r.v += (Math.min(9, targetSpeed(r)) - r.v) * Math.min(1, dt);
        r.drift *= 0.9;
      } else {
        let vt = race.green ? targetSpeed(r) : Math.min(PACE, targetSpeed(r));
        if (r.pass) { // finishing a won overtake: get past, then the pass is done
          const b = r.pass.b, g = gap(b, r);
          if (g > MIN_GAP + 0.5 || !onTrack(b)) { r.pass = null; race.events.push({ type: 'passed', a: r, b }); }
          else vt = Math.max(vt, b.v + 3.5); // (the car being passed lifts off: see below)
        }
        // a car being passed lifts off while the passer is alongside
        // (harder if the pass is taking too long, e.g. traffic ahead of the passer)
        for (const o of race.racers) if (o.pass && o.pass.b === r && Math.abs(gap(r, o)) < 4) vt = Math.min(vt, Math.max(2, o.v - (race.clock > o.pass.until ? 4 : 1.5)));
        // slipstream: tucked in behind someone on a straight, you're a little faster
        const tow = carAhead(r, 9);
        if (tow && straightness(r.d) > 0.6) {
          vt *= has(r, 'slip_master') ? 1.1 : 1.06; r.towT = 0.3; r.towTime += dt;
          if (has(r, 'slip_master') && !r.towNitro && r.towTime > 3) { r.towNitro = true; r.nitro++; skillEvent(r, 'slip_master', tow); }
        } else r.towT = Math.max(0, r.towT - dt);
        const ahead = carAhead(r);
        if (ahead) {
          const g = gap(r, ahead);
          if (g < FOLLOW_GAP) vt = Math.min(vt, ahead.v - (FOLLOW_GAP - g) * 2);
          r.heldT += dt;
          // In The Zone: once, on the last lap, when stuck behind someone
          if (has(r, 'zone') && !r.zoneUsed && r.lap === laps - 1 && r.heldT > 1.5) { r.zoneUsed = true; r.zoneT = 6; skillEvent(r, 'zone', ahead); }
          // rivals decide for themselves; the player uses the button
          // Rivals pick their moments: they wait a while behind, and only go for it when the odds
          // are worth it to them (braver drivers accept worse odds) and there is room.
          if (!r.isPlayer && race.green && !r.pass && r.heldT > 1.5 + (10 - r.nrv) * 0.2 && race.clock - r.lastTry > 3 + (10 - r.nrv) * 0.25
            && g < FOLLOW_GAP + 1 && overtakeChance(r, ahead) >= 56 - r.nrv * 3 && freeLane(r) !== null) attemptOvertake(r, ahead);
        } else r.heldT = 0;
        if (!r.isPlayer && race.green && r.nitro > 0 && isStraight(r.d) && r.place > 3 && rng() < dt * 0.05) useNitro(r);
        const acc = vt > r.v ? (4 + stat(r, 'eng') * 0.35) * weightF(r) : -14;
        r.v = Math.max(0, r.v + Math.sign(vt - r.v) * Math.min(Math.abs(vt - r.v), acc > 0 ? acc * dt : -acc * dt));
        // drifting: in tight bends, sideways in proportion to ability (shown on screen; wears tires)
        const i = idxAt(r.d + 2), c = curv[i], ability = driftAbility(r);
        const want = c > DRIFT_CURVE && ability > 3 && r.v > 7 ? turn[i] * Math.min(0.55, 0.12 + (ability - 3) * 0.05) : 0;
        if (want && Math.abs(r.drift) < 0.05 && has(r, 'drift_king')) skillEvent(r, 'drift_king');
        r.drift += (want - r.drift) * Math.min(1, dt * 5);
        if (Math.abs(r.drift) < 0.01) r.drift = 0;
        // tires wear with distance, faster when sliding
        if (race.green) r.wear = Math.min(100, r.wear + r.v * dt / (laps * L) * COMPOUND[r.compound].wear * r.wearMul * (1 + Math.abs(r.drift) * 1.5));
      }
      r.braking = r.v < r.prevV - 2 * dt;
      r.nitroT -= dt; r.zoneT = Math.max(0, r.zoneT - dt);
      r.d += r.v * dt;
      if (r.d >= L) { r.d -= L; r.lap++; if (r.lap >= laps && !r.finished) finish(r); }
      // ease toward the target lane; its position shrinks toward the middle as the road narrows
      r.lane += Math.sign(r.target - r.lane) * Math.min(Math.abs(r.target - r.lane), 2.0 * dt);
      const wantLat = laneLat(r.lane, r.d);
      r.lat += Math.sign(wantLat - r.lat) * Math.min(Math.abs(wantLat - r.lat), 3 * dt);
      if (r.damage >= 100 && !r.finished) { r.dnf = true; race.events.push({ type: 'dnf', a: r }); }
    }
    separate(dt);
    updatePlaces();
    if (race.green) findBattles(dt);
    // the last car over the line: green flag
    if (!race.green && race.racers.every((r) => r.lap >= 0)) { race.green = true; race.greenAt = race.clock; race.events.push({ type: 'green' }); }
  }
  // Two cars side by side for a while is a battle, worth a slow-motion moment.
  function findBattles(dt) {
    const on = race.racers.filter(onTrack), seen = new Set();
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j];
      if (Math.abs(gap(a, b)) > 1.6 || Math.abs(a.lat - b.lat) < SIDE * 0.8) continue;
      const key = Math.min(a.grid, b.grid) * 100 + Math.max(a.grid, b.grid);
      seen.add(key);
      const t = (battles.get(key) || 0) + dt; battles.set(key, t);
      if (t > 1.2 && t - dt <= 1.2) race.events.push({ type: 'battle', a, b });
    }
    for (const [k, t] of battles) if (!seen.has(k)) battles.set(k, Math.max(-15, Math.min(0, t) - dt));
  }
  // places: finishers in finishing order, then everyone still racing by distance covered
  function updatePlaces() {
    const running = race.racers.filter(onTrack).sort((a, b) => prog(b) - prog(a));
    running.forEach((r, k) => { r.place = race.finishOrder.length + k + 1; });
  }
  // Cars never drive through each other. Front to back: a car closer than MIN_GAP behind a car
  // in the same part of the road can go no faster than it; closer than HARD_GAP (touching) it is
  // eased back a little each step rather than snapped, so nothing jumps on screen.
  function separate(dt = 0) {
    const order = race.racers.filter(onTrack).sort((a, b) => prog(b) - prog(a));
    for (let k = 1; k < order.length; k++) {
      const r = order[k];
      for (let j = k - 1; j >= 0; j--) {
        const o = order[j], g = prog(o) - prog(r);
        if (g >= MIN_GAP) break;
        if (Math.abs(o.lat - r.lat) < SIDE && !passing(o, r)) {
          r.v = Math.min(r.v, o.v - (MIN_GAP - g) * 0.8);
          if (r.v < 0) r.v = 0;
          if (g < HARD_GAP) {
            const back = dt ? Math.min(HARD_GAP - g, 6 * dt) : HARD_GAP - g, p = prog(r) - back;
            r.lap = Math.floor(p / L); r.d = p - r.lap * L;
          }
          break;
        }
      }
    }
  }
  function finish(r) {
    // photo finish: the car just ahead crossed the line moments ago
    const prev = race.finishOrder[race.finishOrder.length - 1];
    if (prev && race.clock - prev.finishTime < 0.5) race.events.push({ type: 'photo', a: prev, b: r, margin: race.clock - prev.finishTime });
    r.finished = true; r.finishTime = race.clock; race.finishOrder.push(r); r.place = race.finishOrder.length;
    r.target = r.lane = Math.sign(r.lat) || 1; // pull over to one side for the cool-down
    race.events.push({ type: 'finish', a: r });
  }
  // Final order: finishers, then the rest by distance, wrecked cars last.
  function standings() {
    const rest = race.racers.filter((r) => !r.finished).sort((a, b) => (a.dnf - b.dnf) || (prog(b) - prog(a)));
    return [...race.finishOrder, ...rest];
  }

  // Qualifying: every car runs one flying lap alone (below); the fastest starts at the front.
  // Rolling start: single file behind the line at PACE, no passing; when the last car crosses
  // the line the race goes green and everyone is off.
  if (qualify) {
    for (const r of race.racers) r.qualTime = qualifyingLap(r);
    race.racers.sort((a, b) => a.qualTime - b.qualTime);
    if (reverseGrid) race.racers.reverse();
    race.qualifying = race.racers.map((r) => ({ racer: r, time: r.qualTime }));
  }
  race.racers.forEach((r, k) => {
    r.grid = k + 1;
    r.d = L - 3 - k * PACE_GAP;
    r.lane = r.target = 0; r.lat = 0; r.v = PACE;
  });
  updatePlaces();
  Object.assign(race, { nextPassingPlace, straightness, step, standings, overtakeChance, carAhead, freeLane, attemptOvertake, useNitro, useRisk, idxAt, isStraight, laneLat, gap, prog });
  return race;
}
