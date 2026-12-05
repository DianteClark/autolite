// Headless race check: generates courses, runs full races with the real simulation, and fails
// if cars overlap, get stuck, or never finish. Run: node --import ./tools/three-loader.mjs tools/sim-test.mjs
import { setSeed, rng } from '../src/lib/rng.js';
import { CAR_W } from '../src/lib/models.js';
import { buildCourse, generateLayout, buildPath } from '../src/lib/courses.js';
import { createRace, SKILLS } from '../src/game/sim.js';

const stat = (s) => 3 + (s % 5);
let failures = 0;
const allEvents = [];
for (const type of ['mountain', 'lake', 'island', 'seaside', 'circuit', 'snow', 'desert', 'city', 'touge', 'forest', 'cliff', 'harbour']) {
  for (const seed of [1, 2, 3]) {
    setSeed(seed * 7919);
    let path;
    if (type === 'circuit') { path = buildPath(generateLayout('m')); path.pw = new Float32Array(path.n).fill(3.68); }
    else path = buildCourse(type, 'm');
    const skillIds = Object.keys(SKILLS);
    const entrants = Array.from({ length: 10 }, (_, k) => ({
      name: 'R' + k, isPlayer: false, rc: stat(k), ctl: stat(k + 1), nrv: stat(k + 2), dft: stat(k + 6), eng: stat(k + 3), grip: stat(k + 4), arm: stat(k + 5),
      drive: ['rwd', 'fwd', 'awd'][k % 3], weight: 950 + 50 * k, aero: k % 2, compound: ['soft', 'medium', 'hard'][(k + seed) % 3],
      skills: [skillIds[k % skillIds.length]],
    }));
    entrants[6].isPlayer = true; // a stand-in player who presses buttons now and then
    const race = createRace({ path, laps: 2, entrants, weather: seed === 2 ? 'rain' : 'clear' });
    const seenEvents = new Set();
    let t = 0, overlaps = 0, overtakes = 0, passes = 0, completed = 0, contacts = 0, snaps = 0, greenAt = -1;
    const lastProg = new Map(race.racers.map((r) => [r, race.prog(r)]));
    while (t < 600 && race.finishOrder.length + race.racers.filter((r) => r.dnf).length < 10) {
      race.step(1 / 30); t += 1 / 30;
      const me = race.racers.find((r) => r.isPlayer);
      if (race.threat && race.threat.b === me && rng() < 0.05) race.defend(me);
      const tgt = race.attackTarget(me);
      if (tgt && rng() < 0.01 && t - (me.lastTry || 0) > 1.2) race.attemptOvertake(me, tgt);
      if (!tgt && rng() < 0.005) race.usePush(me);
      for (const e of race.events) { seenEvents.add(e.type === 'skill' ? 'skill:' + e.skill : e.type); if (e.type === 'overtake') { overtakes++; if (e.ok) passes++; if (e.contact) contacts++; } if (e.type === 'green') greenAt = t; if (e.type === 'passed' && (race.gap(e.b, e.a) > 0 || e.b.finished || e.b.dnf)) completed++; }
      race.events.length = 0;
      // a car that jumps (backwards, or forwards faster than it drives) would glitch on screen
      for (const r of race.racers) { const p = race.prog(r), dp = p - lastProg.get(r); if (!r.dnf && (dp < -0.05 || dp > Math.max(r.v, r.prevV) / 30 + 0.3)) { snaps++; if (process.env.DBG) console.log('SNAP', type, seed, t.toFixed(2), r.name, dp.toFixed(2), r.pass ? 'pass' : '', 'v', r.v.toFixed(1), 'ahead', race.racers.filter((o) => o !== r).map((o) => [o.name, race.gap(r, o)]).filter(([, g]) => g > -1 && g < 4).map(([n, g]) => n + ':' + g.toFixed(2)).join(' ')); } lastProg.set(r, p); }
      const on = race.racers.filter((r) => !r.finished && !r.dnf);
      for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
        const pair = (on[i].pass && on[i].pass.b === on[j]) || (on[j].pass && on[j].pass.b === on[i]);
        if (!pair && Math.abs(race.gap(on[i], on[j])) < 2.4 && Math.abs(on[i].lat - on[j].lat) < CAR_W * 0.65) { overlaps++; if (process.env.DBG) console.log('OV', type, seed, t.toFixed(2), on[i].name, on[j].name, race.gap(on[i], on[j]).toFixed(2), on[i].lat.toFixed(2), on[j].lat.toFixed(2), on[i].pass ? 'ip:' + on[i].pass.b.name : '', on[j].pass ? 'jp:' + on[j].pass.b.name : '', (path.pw[race.idxAt(on[i].d)] / CAR_W).toFixed(2)); }
      }
    }
    const done = race.finishOrder.length, dnf = race.racers.filter((r) => r.dnf).length;
    const pending = race.racers.filter((r) => r.pass).length;
    const ok = done + dnf === 10 && overlaps === 0 && completed + pending >= passes && greenAt > 0 && greenAt < 15 && snaps === 0;
    if (!ok) failures++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${type.padEnd(8)} seed ${seed}: ${path.length.toFixed(0)} m, ${t.toFixed(0)} s, finished ${done}, wrecked ${dnf}, overlaps ${overlaps}, overtakes won ${passes}/${overtakes}, completed ${completed}, contacts ${contacts}, snaps ${snaps}, green ${greenAt.toFixed(1)} s, pole ${race.qualifying[0].racer.name} ${race.qualifying[0].time.toFixed(1)} s${seed === 2 ? ' (rain)' : ''}`);
    allEvents.push(...seenEvents);
  }
}
console.log('events seen:', [...new Set(allEvents)].sort().join(', '));
process.exit(failures ? 1 : 0);
