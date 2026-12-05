// How long won overtakes take to complete, across courses (run: node --import ./tools/three-loader.mjs tools/pass-time.mjs).
import { setSeed } from '../src/lib/rng.js';
import { buildCourse } from '../src/lib/courses.js';
import { createRace } from '../src/game/sim.js';
let total = 0, n = 0, long = 0;
for (const type of ['mountain', 'island', 'seaside', 'city']) for (let seed = 1; seed <= 3; seed++) {
  setSeed(seed); const path = buildCourse(type, 'm');
  const ents = Array.from({ length: 10 }, (_, k) => ({ name: 'R' + k, rc: 4 + (k % 5), ctl: 5, nrv: 3 + (k % 6), dft: 4, eng: 4 + (k % 4), grip: 5, arm: 5, weight: 1100, drive: 'rwd', compound: 'medium', skills: [] }));
  const race = createRace({ path, laps: 2, entrants: ents });
  const start = new Map(); let t = 0;
  while (t < 400 && race.finishOrder.length < 10) { race.step(1 / 30); t += 1 / 30;
    for (const e of race.events) { if (e.type === 'overtake' && e.ok) start.set(e.a, t); if (e.type === 'passed' && start.has(e.a)) { const d = t - start.get(e.a); total += d; n++; if (d > 4) long++; start.delete(e.a); } }
    race.events.length = 0; }
}
console.log('passes', n, 'avg', (total / n).toFixed(2), 's', 'over 4 s:', long);
