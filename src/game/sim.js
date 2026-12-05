// Race simulation: no rendering, no DOM. Cars follow the road's centreline at a distance `d`
// (metres) on lap `lap`, and sit `lat` metres to the side of it. Everything the player sees is
// drawn from this state, and tools/sim-test.mjs runs it headless.
//
// Entrant stats (1–10 unless noted): driver rc (Racecraft), ctl (Control), nrv (Nerve),
// dft (Drift); car eng (Engine), grip (Tires), arm (Armour); weight (kg), drive ('fwd'|'rwd'|'awd'),
// aero (spoiler, 0/1), compound ('soft'|'medium'|'hard'), turbo (0–2: harder acceleration, a little top speed),
// skills (array of SKILLS ids), damage (% carried in from earlier races).
import { rng } from '../lib/rng.js?v=20261205-150438';
import { CAR_W } from '../lib/models.js?v=20261205-150438';
import { STEP } from '../lib/courses.js?v=20261205-150438';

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
export const RETRY_TIME = 1.2;    // seconds between one overtake attempt and the next
const DEFEND_TIME = 8;
const PASS_TIME = 6;              // seconds a won overtake has to complete before it is forced
const DRIFT_CURVE = 0.055;        // 1/radius above which a bend is tight enough to drift (~18 m)
const HARD_GAP = 2.5;             // metres, centre to centre: closer than this the cars would touch
const MERGE_LOOK = 16;            // metres ahead a car checks for the road closing to single file
export const PACE = 9;            // m/s behind the start line during the rolling start
const PACE_GAP = 6;               // metres between cars in the rolling-start line
export const ATTACK_RANGE = 14;   // metres: how far back you can launch an overtake (worse odds from further)
const PRESSURE_RANGE = 10;        // metres: sitting this close behind someone puts them under pressure
export const PERFECT_WINDOW = 0.8;  // seconds after a rival cracks when an overtake tap counts as perfect (+15%)
export const MISTAKE_TIME = 2.5;         // seconds a pressured driver is off line after a mistake
export const THREAT_TIME = 1.6;   // seconds the player has to block a rival's attack
export const PUSH_TIME = 4, PUSH_COOL = 7;

// Driver skills. Each is a signature move that triggers in the race and shows a cut-in.
export const SKILLS = {
  late_brake: { label: 'Late Braker', what: '+12% to overtakes into a bend' },
  inside_line: { label: 'Inside Line', what: 'Squeezes past on tighter roads, +5% in bends' },
  wall: { label: 'The Wall', what: 'Rivals have -12% trying to pass you' },
  slip_master: { label: 'Slipstream Master', what: 'Stronger tow; a long draft fires a 3-second surge' },
  drift_king: { label: 'Drift King', what: 'Drifts harder and faster through hairpins' },
  zone: { label: 'In The Zone', what: 'Once per race on the last lap: every stat +2 for 6 s' },
};
const DRIVE_DRIFT = { rwd: 2, fwd: -1, awd: -2 };      // how willing each layout is to slide
const DRIVE_GRIP = { rwd: 0, fwd: 0.3, awd: 0.8 };     // and how planted it is otherwise
export const COMPOUND = { soft: { grip: 1.5, wear: 70 }, medium: { grip: 0, wear: 40 }, hard: { grip: -1, wear: 18 } }; // wear: % per race

export function createRace({ path, laps, entrants, weather = 'clear', qualify = true, reverseGrid = false, threatTime = THREAT_TIME, duel = false }) {
  const L = path.length, n = path.n;
  let wet = weather === 'rain'; // can change mid-race (setWeather)
  // how sharp the road is at each sample: 1 / radius, measured over 4 m, and which way it turns
  const curv = new Float32Array(n), turn = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    let dh = path.ph[(i + 8) % n] - path.ph[(i - 8 + n) % n];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); curv[i] = Math.abs(dh) / 4; turn[i] = Math.sign(dh);
  }
  const idxAt = (d) => ((Math.floor(d / STEP) % n) + n) % n;
  // hills: grade at each sample (rise over run); climbing costs speed, more for heavy, weak cars
  const grade = new Float32Array(n);
  if (path.py) for (let i = 0; i < n; i++) grade[i] = (path.py[(i + 8) % n] - path.py[(i - 8 + n) % n]) / (16 * STEP);
  // surface: ice on the snow pass (less grip, longer slides), sand in the canyon (tires wear faster)
  const ICE = path.style === 'snow', SAND = path.style === 'desert';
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
      damage: e.damage || 0, wear: 0, drift: 0, braking: false, surgeT: 0, zoneT: 0, zoneUsed: false, towT: 0, towTime: 0, towSurge: false,
      risk: (e.isPlayer ? 1 : 0) + (e.extraRisk || 0), riskOn: false,
      otBend: e.otBend || 0, otStraight: e.otStraight || 0, wearMul: e.wearMul || 1, dmgMul: e.dmgMul || 1, speedMul: e.speedMul || 1, allIn: !!e.allIn, riskBonus: e.riskBonus || 0,
      pass: null, defensive: new Map(), heldT: 0, lastTry: -10, lastSkill: -10, finished: false, dnf: false, place: 0,
      pressure: 0, mistakeT: 0, pushT: 0, pushCool: 0, air: 0, pace: 0, // pace: -1 save tires, 0 steady, 1 attack
      stats: { passes: 0, fails: 0, blocks: 0, defends: 0, drift: 0, topV: 0, bestLap: Infinity, lapStart: 0, mistakes: 0, jumps: 0 },
    })),
  };
  function skillEvent(r, skill, other = null) {
    if (race.clock - r.lastSkill < 6) return; // one cut-in per driver every few seconds
    r.lastSkill = race.clock;
    race.events.push({ type: 'skill', a: r, b: other, skill });
  }

  // ---- speeds (m/s) from stats ----
  const weightF = (r) => 1150 / r.weight; // lighter cars accelerate and turn better
  // setup: soft suspension helps on loose or wet surfaces, stiff on dry tarmac
  const suspGrip = (r) => (r.susp === 'soft' ? (wet || ICE || SAND ? 0.8 : -0.4) : r.susp === 'stiff' ? (wet || ICE || SAND ? -0.8 : 0.5) : 0);
  const tireGrip = (r) => r.grip + COMPOUND[r.compound].grip - r.wear / 100 * 3 + DRIVE_GRIP[r.drive] - (wet ? 2 : 0) - (ICE ? 1.5 : 0) + suspGrip(r);
  const topSpeed = (r) => (14 + stat(r, 'eng') * 1.15 + (r.turbo || 0) * 0.5) * r.speedMul * (r.gearing === 'long' ? 1.04 : r.gearing === 'short' ? 0.965 : 1) * (r.surgeT > 0 ? 1.08 : 1) * (1 + 0.03 * r.pace) * (r.pushT > 0 ? 1.12 : 1) * (1 - r.damage / 400) * (r.aero ? 0.97 : 1);
  const cornerGrip = (r) => (8 + tireGrip(r) + stat(r, 'ctl') * 0.5) * Math.sqrt(weightF(r)) * (r.aero ? 1.05 : 1) * (r.pushT > 0 ? 1.07 : 1) * (r.mistakeT > 0 ? 0.8 : 1);
  // How well this driver and car drift (about 0–12): skill, layout, and light cars slide more.
  const driftAbility = (r) => stat(r, 'dft') + DRIVE_DRIFT[r.drive] + (has(r, 'drift_king') ? 2 : 0) + (weightF(r) - 1) * 4 - (wet ? 1 : 0) + (ICE ? 2 : 0);
  // Power-to-weight decides how much a climb slows you; descents give a little back.
  const slopeF = (r, d) => {
    const g = grade[idxAt(d + 3)];
    return g > 0 ? 1 - g * (2.4 - stat(r, 'eng') * 0.13 - (r.turbo || 0) * 0.1 - (r.gearing === 'short' ? 0.35 : r.gearing === 'long' ? -0.25 : 0)) * (r.weight / 1150) : 1 - g * 0.9;
  };
  function targetSpeed(r) {
    let v = topSpeed(r) * slopeF(r, r.d);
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
    const dist = gap(a, b); if (dist > FOLLOW_GAP + 1) p -= (dist - FOLLOW_GAP - 1) * 2; // attacking from further back
    p += Math.max(0, b.pressure) * 0.1 + (b.mistakeT > 0 ? 20 : 0); // a rattled driver leaves the door open
    const f = straightness(a.d); // straights favour the engine, bends favour tires and control
    p += f * 3 * (stat(a, 'eng') - stat(b, 'eng')) + (1 - f) * 3 * ((tireGrip(a) - tireGrip(b)) + (stat(a, 'ctl') - stat(b, 'ctl')));
    const traffic = race.racers.filter((c) => c !== a && c !== b && onTrack(c) && Math.abs(gap(a, c)) < 6).length;
    if (traffic >= 2) p -= 10;
    if (b.damage >= 30) p += 10;
    if ((a.defensive.get(b) || 0) > race.clock) p -= 10;
    if (a.riskOn) p += 20 + stat(a, 'nrv') + a.riskBonus;
    if (wet) p -= 5;
    if (race.weather === 'fog') p -= 5;
    p += f * a.otStraight + (1 - f) * a.otBend; // season boons
    if (has(a, 'late_brake') && f < 0.5) { p += 12; if (trigger) skillEvent(a, 'late_brake', b); }
    if (has(a, 'inside_line') && f < 0.5) { p += 5; if (trigger && roomAhead(a.d, ROOM_AHEAD) < SIDE / 2 + 0.02) skillEvent(a, 'inside_line', b); }
    if (has(b, 'wall')) { p -= 12; if (trigger) skillEvent(b, 'wall', a); }
    if (b.defendOn) p -= 25 + stat(b, 'nrv'); // the player blocked
    return Math.max(10, Math.min(90, Math.round(p)));
  }
  // The car directly ahead of r in its part of the road, if within `within` metres.
  function carAhead(r, within = FOLLOW_GAP + 1.5) {
    let best = null, bg = within;
    for (const o of race.racers) if (o !== r && onTrack(o) && !passing(r, o)) {
      const g = gap(r, o);
      if (g > 0 && g < bg && (Math.abs(o.lat - r.lat) < SIDE || willMeet(r, o, g))) { best = o; bg = g; }
    }
    return best;
  }
  // Will the road between r and a car g metres ahead (and a little beyond) be too narrow for two?
  // Then the car behind must drop in behind now, not when the road has already closed.
  // Look far enough ahead to drop back in time at this speed.
  // Where both cars' lanes put them as the road narrows ahead: if they would come within SIDE
  // of each other sideways, the car behind treats the other as ahead of it now.
  function willMeet(r, o, g) {
    const len = Math.max(MERGE_LOOK, g + 8, r.v * 1.4 + 6);
    for (let k = 0; k <= len; k += 3) if (Math.abs(laneLat(r.lane, r.d + k) - laneLat(o.lane, r.d + k)) < SIDE * 1.05) return true;
    return false;
  }
  // True while a is completing a won overtake on b (or b on a): the two ignore each other.
  const passing = (a, b) => (a.pass && a.pass.b === b) || (b.pass && b.pass.b === a);
  // The lane (-1 edge, 0 middle, 1 other edge) r could take to pass the car ahead, or null if
  // there is no room. The car being passed moves over to give room, so two cars fit once the road
  // is about two cars wide (three once it is about three). The room has to last for the next
  // ROOM_AHEAD metres so the pass can finish. Inside Line drivers squeeze through tighter gaps.
  function freeLane(r, ahead = carAhead(r, 8)) {
    const sep = sepNeeded(r);
    const room = Math.min(LANE_MAX, roomAhead(r.d, ROOM_AHEAD));
    if (room < sep / 2 + 0.02) return null;
    const order = (ahead && ahead.lat > 0) || (!ahead && r.lat < 0) ? [-1, 0, 1] : [1, 0, -1]; // away from the car ahead first
    for (const lane of order) {
      const lat = lane * room;
      if (ahead) { // where the car ahead ends up once it gives way
        const yieldLat = lane === 0 ? (ahead.lat >= 0 ? room : -room) : -lane * room;
        if (Math.abs(lat - yieldLat) < sep) continue;
      }
      if (!race.racers.some((o) => o !== r && o !== ahead && onTrack(o) && Math.abs(o.lat - lat) < SIDE && gap(r, o) > -2.5 && gap(r, o) < Math.max(4, gap(r, ahead || r) + 8))) return lane;
    }
    return null;
  }
  // Returns 'blocked' (no room, nothing happens), 'ok' or 'fail'.
  // The car r can attack: the one ahead in its part of the road, up to ATTACK_RANGE away.
  const attackTarget = (r) => carAhead(r, ATTACK_RANGE);
  function attemptOvertake(a, b, resolveNow = false) {
    if (a.pass) return 'blocked'; // already going past someone
    // one move on a car at a time: a second pass would make it give way into the first passer
    if (b.pass || race.racers.some((o) => o.pass && o.pass.b === b)) return 'blocked';
    const lane = freeLane(a, b);
    if (lane === null) return 'blocked';
    if (!race.green) return 'blocked'; // no passing on the rolling start
    // A rival going for the player: a short warning first, so the player can block.
    if (b.isPlayer && !a.isPlayer && !resolveNow) {
      if (race.threat) return 'blocked';
      race.threat = { a, b, until: race.clock + threatTime, chance: overtakeChance(a, b) };
      a.lastTry = race.clock;
      race.events.push({ type: 'threat', a, b, chance: race.threat.chance });
      return 'pending';
    }
    // a perfect tap: going for it in the first moment after the rival cracks under pressure
    const perfect = a.isPlayer && b.mistakeT > MISTAKE_TIME - PERFECT_WINDOW;
    const chance = Math.min(97, overtakeChance(a, b, true) + (perfect ? 15 : 0)), riskWasOn = a.riskOn;
    if (perfect) race.events.push({ type: 'perfect', a, b });
    a.riskOn = false; a.lastTry = race.clock;
    const ok = rng() * 100 < chance;
    // A won overtake always completes: the passer pulls out and gets by, the other car gives way.
    if (ok) {
      a.target = lane; a.pass = { b, until: race.clock + PASS_TIME };
      b.target = lane === 0 ? (b.lat >= 0 ? 1 : -1) : -lane;
    }
    // A failed move: the defender shuts the door. Usually the attacker lifts and tucks back in;
    // sometimes (more for low Control, in the wet, or with Risk on) they touch.
    const contact = !ok && (a.allIn || rng() < 0.25 + (10 - stat(a, 'ctl')) * 0.03 + (wet ? 0.1 : 0) + (riskWasOn ? 0.15 : 0));
    if (!ok) {
      a.v *= contact ? 0.72 : 0.88;
      if (contact) {
        a.damage = Math.min(100, a.damage + Math.max(2, 10 - a.arm) * (wet ? 1.3 : 1) * a.dmgMul);
        b.damage = Math.min(100, b.damage + Math.max(0, 4 - b.arm / 2) * b.dmgMul);
      }
      a.defensive.set(b, race.clock + DEFEND_TIME);
    }
    if (ok) a.stats.passes++; else a.stats.fails++;
    if (!ok && b.defendOn) b.stats.defends++;
    if (contact) { a.stats.contacts = (a.stats.contacts || 0) + 1; b.stats.contacts = (b.stats.contacts || 0) + 1; }
    race.events.push({ type: 'overtake', a, b, ok, chance, contact, blocked: !!b.defendOn });
    return ok ? 'ok' : 'fail';
  }
  // The player answers a threat: block (once per attack).
  function defend(r) {
    const t = race.threat; if (!t || t.b !== r || r.defendOn) return false;
    r.defendOn = true; r.stats.blocks++; return true;
  }
  // Push: on a clear road, drive harder for a few seconds (tires pay for it).
  function usePush(r) {
    if (!race.green || r.pushCool > 0 || !onTrack(r)) return false;
    r.pushT = PUSH_TIME; r.pushCool = PUSH_COOL; return true;
  }
  function useRisk(r) { if (!race.green || r.risk <= 0 || r.riskOn || !onTrack(r)) return false; r.risk--; r.riskOn = true; return true; }

  // ---- one simulation step ----
  const battles = new Map(); // pair key -> seconds side by side (negative while cooling down)
  function step(dt) {
    race.clock += dt;
    // a rival's attack on the player resolves when the warning runs out
    const t = race.threat;
    if (t && (race.clock >= t.until || !onTrack(t.a) || !onTrack(t.b))) {
      race.threat = null; race.threatEndedAt = race.clock;
      if (onTrack(t.a) && onTrack(t.b) && gap(t.a, t.b) > -1 && gap(t.a, t.b) < ATTACK_RANGE) {
        const res = attemptOvertake(t.a, t.b, true);
        if (res === 'blocked') race.events.push({ type: 'overtake', a: t.a, b: t.b, ok: false, chance: t.chance, contact: false, blocked: true, fizzled: true });
      }
      t.b.defendOn = false;
    }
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
          else vt = Math.max(vt, b.v + 5); // (the car being passed lifts off: see below)
        }
        // a car being passed lifts off while the passer is alongside
        // (harder if the pass is taking too long, e.g. traffic ahead of the passer)
        for (const o of race.racers) if (o.pass && o.pass.b === r && Math.abs(gap(r, o)) < 4) vt = Math.min(vt, Math.max(2, o.v - (race.clock > o.pass.until ? 5 : 2.5)));
        // slipstream: tucked in behind someone on a straight, you're a little faster
        const tow = carAhead(r, 9);
        if (tow && straightness(r.d) > 0.6) {
          vt *= has(r, 'slip_master') ? 1.1 : 1.06; r.towT = 0.3; r.towTime += dt;
          if (has(r, 'slip_master') && !r.towSurge && r.towTime > 3) { r.towSurge = true; r.surgeT = 3; skillEvent(r, 'slip_master', tow); }
        } else {
          r.towT = Math.max(0, r.towT - dt);
          if (race.green && straightness(r.d) > 0.6 && carAhead(r, 30)) vt *= 1.03; // a distant draft: chasers slowly reel cars in
        }
        // pressure: sitting close behind someone rattles them until they make a mistake
        const prey = carAhead(r, PRESSURE_RANGE);
        if (prey && race.green && !prey.finished && prey.mistakeT <= 0) {
          prey.pressure += dt * Math.max(7, 17 + 2 * (stat(r, 'rc') - stat(prey, 'nrv')) + (r.isPlayer ? 3 : 0));
          prey.pressedT = 0.3;
        // after a mistake a driver gathers themselves: the next one takes half as long again to build
          if (prey.pressure >= 100) { prey.pressure = -50; prey.mistakeT = MISTAKE_TIME; prey.stats.mistakes++; race.events.push({ type: 'mistake', a: prey, b: r }); }
        }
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
        const acc = vt > r.v ? (4 + stat(r, 'eng') * 0.35) * weightF(r) * (1 + 0.12 * (r.turbo || 0)) * (r.gearing === 'short' ? 1.18 : r.gearing === 'long' ? 0.86 : 1) : -14;
        r.v = Math.max(0, r.v + Math.sign(vt - r.v) * Math.min(Math.abs(vt - r.v), acc > 0 ? acc * dt : -acc * dt));
        // drifting: in tight bends, sideways in proportion to ability (shown on screen; wears tires)
        const i = idxAt(r.d + 2), c = curv[i], ability = driftAbility(r);
        const want = c > DRIFT_CURVE && ability > 3 && r.v > 7 ? turn[i] * Math.min(0.55, 0.12 + (ability - 3) * 0.05) : 0;
        if (want && Math.abs(r.drift) < 0.05 && has(r, 'drift_king')) skillEvent(r, 'drift_king');
        r.drift += (want - r.drift) * Math.min(1, dt * 5);
        if (Math.abs(r.drift) < 0.01) r.drift = 0;
        // tires wear with distance, faster when sliding
        if (race.green) r.wear = Math.min(100, r.wear + r.v * dt / (laps * L) * COMPOUND[r.compound].wear * r.wearMul * (r.pushT > 0 ? 3 : 1) * [0.5, 1, 1.7][r.pace + 1] * (SAND ? 1.3 : 1) * (1 + Math.abs(r.drift) * 1.5));
        if (race.green && r.drift) { r.stats.drift += r.v * dt * Math.min(1, Math.abs(r.drift) * 3); }
        if (r.mistakeT > 0) vt = Math.min(vt, r.v); // off line: no gaining speed
        if (!(r.pressedT > 0)) r.pressure = r.pressure > 0 ? Math.max(0, r.pressure - dt * 6) : Math.min(0, r.pressure + dt * 6);
        r.pressedT = (r.pressedT || 0) - dt;
        r.stats.topV = Math.max(r.stats.topV, r.v);
        // rivals manage their tires too: attack when fresh near the end, save when worn
        if (!r.isPlayer && race.green) r.pace = r.wear > 65 && r.lap < laps - 1 ? -1 : r.lap === laps - 1 && r.wear < 50 ? 1 : 0;
      }
      r.braking = r.v < r.prevV - 2 * dt;
      r.surgeT = Math.max(0, r.surgeT - dt); r.zoneT = Math.max(0, r.zoneT - dt); r.mistakeT = Math.max(0, r.mistakeT - dt);
      r.pushT = Math.max(0, r.pushT - dt); r.pushCool = Math.max(0, r.pushCool - dt);
      r.d += r.v * dt;
      if (r.d >= L) {
        r.d -= L; r.lap++;
        if (r.lap >= 1 && race.green) { // a full lap: is it the fastest of the race?
          const lt = race.clock - r.stats.lapStart; r.stats.bestLap = Math.min(r.stats.bestLap, lt);
          if (lt < (race.fastest ? race.fastest.time : Infinity)) { race.fastest = { racer: r, time: lt }; race.events.push({ type: 'fastest', a: r, time: lt }); }
        }
        r.stats.lapStart = race.clock;
        if (r.lap >= laps && !r.finished) finish(r);
      }
      // ease toward the target lane; its position shrinks toward the middle as the road narrows
      r.lane += Math.sign(r.target - r.lane) * Math.min(Math.abs(r.target - r.lane), 2.0 * dt);
      const wantLat = laneLat(r.lane, r.d);
      const nl = r.lat + Math.sign(wantLat - r.lat) * Math.min(Math.abs(wantLat - r.lat), 3 * dt);
      // never slide sideways into a car that's alongside (unless the road itself is closing in)
      const squeezed = Math.abs(wantLat) < Math.abs(r.lat) - 1e-3 && Math.abs(laneLat(Math.sign(r.lane) || 0, r.d)) < Math.abs(r.lat);
      if (squeezed || !race.racers.some((o) => o !== r && onTrack(o) && !passing(r, o) && Math.abs(gap(r, o)) < MIN_GAP
        && Math.abs(nl - o.lat) < SIDE && Math.abs(nl - o.lat) < Math.abs(r.lat - o.lat))) r.lat = nl;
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
  race.duel = duel; race.threatTime = threatTime;
  race.racers.forEach((r, k) => {
    r.grid = k + 1;
    r.d = L - 3 - k * (duel ? 4.2 : PACE_GAP);
    r.lane = r.target = 0; r.lat = 0; r.v = PACE;
  });
  updatePlaces();
  const setWeather = (w) => { race.weather = w; wet = w === 'rain'; };
  Object.assign(race, { setWeather, nextPassingPlace, straightness, step, standings, overtakeChance, carAhead, attackTarget, freeLane, attemptOvertake, useRisk, defend, usePush, idxAt, isStraight, laneLat, gap, prog });
  return race;
}
