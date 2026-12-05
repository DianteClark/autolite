// Race simulation: no rendering, no DOM. Cars follow the road's centreline at a distance `d`
// (metres) on lap `lap`, and sit `lat` metres to the side of it. Everything the player sees is
// drawn from this state, and tools/sim-test.mjs runs it headless.
import { rng } from '../lib/rng.js?v=20261205-020634';
import { CAR_W } from '../lib/models.js?v=20261205-020634';
import { STEP } from '../lib/courses.js?v=20261205-020634';

// Lanes are -1 (one edge), 0 (middle), 1 (other edge). A car's sideways position is its lane
// times the room the road leaves at that point, so everyone squeezes into single file where the
// road narrows and spreads out where it widens. Two cars fit side by side from about 2 cars wide.
export const LANES = [-1, 0, 1];
const LANE_MAX = 1.1;             // metres from the centre line at most
const SIDE = CAR_W * 0.9;         // closer than this sideways and two cars are in each other's way
const FOLLOW_GAP = 4.8;           // metres, centre to centre, where a car starts backing off
const MIN_GAP = 3.3;              // metres, centre to centre: about a car length of daylight
const ROOM_AHEAD = 14;            // metres of road that must stay wide enough to complete a pass
const NITRO_PASS_BONUS = 15;      // nitro from close behind turns into an overtake with this bonus
export const RETRY_TIME = 1.2;    // seconds between one overtake attempt and the next
const NITRO_TIME = 2.5, DEFEND_TIME = 8;
const PASS_TIME = 6;              // seconds a won overtake has to complete before it is forced

export function createRace({ path, laps, entrants }) {
  const L = path.length, n = path.n;
  // how sharp the road is at each sample: 1 / radius, measured over 4 m
  const curv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let dh = path.ph[(i + 8) % n] - path.ph[(i - 8 + n) % n];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); curv[i] = Math.abs(dh) / 4;
  }
  const idxAt = (d) => ((Math.floor(d / STEP) % n) + n) % n;
  const isStraight = (d) => straightness(d) > 0.5;
  // Share of the next 30 m that is straight (0..1): changes smoothly, so the odds don't flicker.
  function straightness(d) { let s = 0; for (let k = 0; k < 30; k += 2) s += curv[idxAt(d + k)] < 0.03 ? 1 : 0; return s / 15; }
  const freeHalf = (d) => Math.max(0, Math.min(path.pw[idxAt(d)], path.pw[idxAt(d + 4)]) / 2 - CAR_W / 2);
  const laneLat = (lane, d) => lane * Math.min(LANE_MAX, freeHalf(d));
  // Room either side over the next `len` metres: the narrowest point decides.
  const roomAhead = (d, len) => { let m = Infinity; for (let k = 0; k <= len; k += 2) m = Math.min(m, freeHalf(d + k)); return m; };
  // Metres to the next place the road is wide enough for two cars side by side (0 if here).
  function nextPassingPlace(d) { for (let k = 0; k < 600; k += 2) if (roomAhead(d + k, ROOM_AHEAD) >= SIDE / 2 + 0.02) return k; return Infinity; }
  const prog = (r) => r.lap * L + r.d;
  const gap = (a, b) => prog(b) - prog(a); // positive: b is ahead of a
  const onTrack = (r) => !r.dnf && !r.finished;

  const race = {
    clock: 0, laps, finishOrder: [], events: [],
    racers: entrants.map((e) => ({
      ...e, d: 0, lap: -1, lane: 0, lat: 0, target: 0, v: 0,
      damage: e.damage || 0, nitro: e.isPlayer ? 2 : 1, nitroT: 0, risk: e.isPlayer ? 1 : 0, riskOn: false,
      pass: null, defensive: new Map(), heldT: 0, lastTry: -10, finished: false, dnf: false, place: 0,
    })),
  };
  // grid: rows of two, 5 m apart, behind the start line
  race.racers.forEach((r, k) => {
    r.grid = k + 1;
    r.d = L - 6 - Math.floor(k / 2) * 5;
    r.lane = r.target = k % 2 ? 1 : -1; r.lat = laneLat(r.lane, r.d);
  });

  // ---- speeds (m/s) from stats ----
  const topSpeed = (r) => (14 + r.eng * 1.15) * (r.nitroT > 0 ? 1.3 : 1) * (1 - r.damage / 400);
  const cornerGrip = (r) => 8 + r.grip * 1.0 + r.ctl * 0.5; // lateral m/s²
  function targetSpeed(r) {
    let v = topSpeed(r);
    for (let k = 0; k <= 20; k++) { // look 20 m ahead for bends
      const c = curv[idxAt(r.d + k)];
      if (c > 1e-3) v = Math.min(v, Math.sqrt(cornerGrip(r) / c) + k * 0.8);
    }
    return v;
  }

  // ---- overtaking ----
  // Chance (docs/DESIGN.md): 50%, +5 per Racecraft point, +3 per Engine point on a straight or per
  // Grip and Control point in a bend, -10 in traffic, +10 on a damaged rival, -10 if they are
  // defending against you, Risk adds 20 + Nerve. Clamped to 10–90.
  function overtakeChance(a, b) {
    let p = 50 + 5 * (a.rc - b.rc);
    const f = straightness(a.d); // straights favour the engine, bends favour tires and control
    p += f * 3 * (a.eng - b.eng) + (1 - f) * 3 * ((a.grip - b.grip) + (a.ctl - b.ctl));
    const traffic = race.racers.filter((c) => c !== a && c !== b && onTrack(c) && Math.abs(gap(a, c)) < 6).length;
    if (traffic >= 2) p -= 10;
    if (b.damage >= 30) p += 10;
    if ((a.defensive.get(b) || 0) > race.clock) p -= 10;
    if (a.riskOn) p += 20 + a.nrv;
    if (a.nitroPass) p += NITRO_PASS_BONUS;
    return Math.max(10, Math.min(90, Math.round(p)));
  }
  // The car directly ahead of r in its part of the road, if within `within` metres.
  function carAhead(r, within = FOLLOW_GAP + 1.5) {
    let best = null, bg = within;
    for (const o of race.racers) if (o !== r && onTrack(o) && !passing(r, o)) {
      const g = gap(r, o);
      if (g > 0 && g < bg && Math.abs(o.lat - r.lat) < SIDE) { best = o; bg = g; }
    }
    return best;
  }
  // True while a is completing a won overtake on b (or b on a): the two ignore each other.
  const passing = (a, b) => (a.pass && a.pass.b === b) || (b.pass && b.pass.b === a);
  // The lane (-1 edge, 0 middle, 1 other edge) r could take to pass the car ahead, or null if
  // there is no room. The car being passed moves over to give room, so two cars fit once the road
  // is about two cars wide (three once it is about three). The room has to last for the next
  // ROOM_AHEAD metres so the pass can finish.
  function freeLane(r) {
    const ahead = carAhead(r, 8);
    const room = Math.min(LANE_MAX, roomAhead(r.d, ROOM_AHEAD));
    if (room < SIDE / 2 + 0.02) return null;
    const order = (ahead && ahead.lat > 0) || (!ahead && r.lat < 0) ? [-1, 0, 1] : [1, 0, -1]; // away from the car ahead first
    for (const lane of order) {
      const lat = lane * room;
      if (ahead) { // where the car ahead ends up once it gives way
        const yieldLat = lane === 0 ? (ahead.lat >= 0 ? room : -room) : -lane * room;
        if (Math.abs(lat - yieldLat) < SIDE) continue;
      }
      if (!race.racers.some((o) => o !== r && o !== ahead && onTrack(o) && Math.abs(o.lat - lat) < SIDE && gap(r, o) > -2.5 && gap(r, o) < 4)) return lane;
    }
    return null;
  }
  // Returns 'blocked' (no room, nothing happens), 'ok' or 'fail'.
  function attemptOvertake(a, b) {
    if (a.pass) return 'blocked'; // already going past someone
    const lane = freeLane(a);
    if (lane === null) return 'blocked';
    const chance = overtakeChance(a, b);
    a.riskOn = false; a.lastTry = race.clock;
    const ok = rng() * 100 < chance;
    // A won overtake always completes: the passer pulls out and gets by, the other car gives way.
    if (ok) {
      a.target = lane; a.pass = { b, until: race.clock + PASS_TIME };
      b.target = lane === 0 ? (b.lat >= 0 ? 1 : -1) : -lane; // the other car gives way
    }
    else {
      a.v *= 0.72; a.damage = Math.min(100, a.damage + Math.max(2, 10 - a.arm));
      a.defensive.set(b, race.clock + DEFEND_TIME);
    }
    race.events.push({ type: 'overtake', a, b, ok, chance });
    return ok ? 'ok' : 'fail';
  }
  // Nitro: a speed boost. From close behind someone it becomes an overtake attempt with a bonus;
  // if there is no room to pass it is kept for later ('boxed').
  function useNitro(r) {
    if (r.nitro <= 0 || !onTrack(r)) return 'none';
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
  function useRisk(r) { if (r.risk <= 0 || r.riskOn || !onTrack(r)) return false; r.risk--; r.riskOn = true; return true; }

  // ---- one simulation step ----
  function step(dt) {
    race.clock += dt;
    for (const r of race.racers) {
      if (r.dnf) { r.v = Math.max(0, r.v - 10 * dt); r.d += r.v * dt; continue; }
      if (r.finished) { // cool-down lap at an easy pace; finished cars no longer race anyone
        r.v += (Math.min(9, targetSpeed(r)) - r.v) * Math.min(1, dt);
      } else {
        let vt = targetSpeed(r);
        if (r.pass) { // finishing a won overtake: get past, then the pass is done
          const b = r.pass.b, g = gap(b, r);
          if (g > MIN_GAP + 0.5 || !onTrack(b)) { r.pass = null; race.events.push({ type: 'passed', a: r, b }); }
          else if (race.clock > r.pass.until) { // took too long (e.g. the road closed in): put it ahead
            const p = prog(b) + MIN_GAP + 0.6; r.lap = Math.floor(p / L); r.d = p - r.lap * L;
            r.pass = null; race.events.push({ type: 'passed', a: r, b });
          } else vt = Math.max(vt, b.v + 3.5);
        }
        // a car being passed lifts off while the passer is alongside
        for (const o of race.racers) if (o.pass && o.pass.b === r && Math.abs(gap(r, o)) < 4) vt = Math.min(vt, Math.max(2, o.v - 1.5));
        // slipstream: tucked in behind someone on a straight, you're a little faster
        const tow = carAhead(r, 9);
        if (tow && straightness(r.d) > 0.6) { vt *= 1.06; r.towT = 0.3; } else r.towT = Math.max(0, (r.towT || 0) - dt);
        const ahead = carAhead(r);
        if (ahead) {
          const g = gap(r, ahead);
          if (g < FOLLOW_GAP) vt = Math.min(vt, ahead.v - (FOLLOW_GAP - g) * 2);
          r.heldT += dt;
          // rivals decide for themselves; the player uses the button
          if (!r.isPlayer && !r.pass && r.heldT > 0.9 + (10 - r.nrv) * 0.08 && race.clock - r.lastTry > RETRY_TIME + 0.4) attemptOvertake(r, ahead);
        } else r.heldT = 0;
        if (!r.isPlayer && r.nitro > 0 && isStraight(r.d) && r.place > 3 && rng() < dt * 0.05) useNitro(r);
        const acc = vt > r.v ? 4 + r.eng * 0.35 : -14;
        r.v = Math.max(0, r.v + Math.sign(vt - r.v) * Math.min(Math.abs(vt - r.v), acc > 0 ? acc * dt : -acc * dt));
      }
      r.nitroT -= dt;
      r.d += r.v * dt;
      if (r.d >= L) { r.d -= L; r.lap++; if (r.lap >= laps && !r.finished) finish(r); }
      // ease toward the target lane; its position shrinks toward the middle as the road narrows
      r.lane += Math.sign(r.target - r.lane) * Math.min(Math.abs(r.target - r.lane), 2.0 * dt);
      const want = laneLat(r.lane, r.d);
      r.lat += Math.sign(want - r.lat) * Math.min(Math.abs(want - r.lat), 3 * dt);
      if (r.damage >= 100 && !r.finished) { r.dnf = true; race.events.push({ type: 'dnf', a: r }); }
    }
    separate();
    updatePlaces();
  }
  // places: finishers in finishing order, then everyone still racing by distance covered
  function updatePlaces() {
    const running = race.racers.filter(onTrack).sort((a, b) => prog(b) - prog(a));
    running.forEach((r, k) => { r.place = race.finishOrder.length + k + 1; });
  }
  // Cars never drive through each other: front to back, anyone too close behind a car in the
  // same part of the road is put back to MIN_GAP and matched to its speed.
  function separate() {
    const order = race.racers.filter(onTrack).sort((a, b) => prog(b) - prog(a));
    for (let k = 1; k < order.length; k++) {
      const r = order[k];
      for (let j = k - 1; j >= 0; j--) {
        const o = order[j], g = prog(o) - prog(r);
        if (g >= MIN_GAP) break;
        if (Math.abs(o.lat - r.lat) < SIDE && !passing(o, r)) {
          const p = prog(o) - MIN_GAP;
          r.lap = Math.floor(p / L); r.d = p - r.lap * L; r.v = Math.min(r.v, o.v);
          break;
        }
      }
    }
  }
  function finish(r) {
    r.finished = true; race.finishOrder.push(r); r.place = race.finishOrder.length;
    r.target = r.lane = Math.sign(r.lat) || 1; // pull over to one side for the cool-down
    race.events.push({ type: 'finish', a: r });
  }
  // Final order: finishers, then the rest by distance, wrecked cars last.
  function standings() {
    const rest = race.racers.filter((r) => !r.finished).sort((a, b) => (a.dnf - b.dnf) || (prog(b) - prog(a)));
    return [...race.finishOrder, ...rest];
  }

  separate();
  updatePlaces();
  Object.assign(race, { nextPassingPlace, straightness, step, standings, overtakeChance, carAhead, freeLane, attemptOvertake, useNitro, useRisk, idxAt, isStraight, laneLat, gap, prog });
  return race;
}
