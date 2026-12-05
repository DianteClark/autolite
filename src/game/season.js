// Seasons: the roguelite run. A season is five rounds against the same field of rivals, led
// by a nemesis. Between rounds you choose your next road from two route cards and draft a boon
// (a run-only perk). Finish below the cut line, or wreck, and the season is over. Cash, cars
// and upgrades stay with you; boons don't. Each season earns Fame, which raises your rank.
// Pure data and rules: no DOM. Everything in a season is plain JSON so it saves with the profile.
import { rng } from '../lib/rng.js?v=20261205-032935';
import { SKILLS } from './sim.js?v=20261205-032935';

export const ROUNDS = 5;
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
// finish this high or the season ends (the final has no cut: it's for the title)
export const CUT = [8, 7, 6, 5, 10];

export const RANKS = [
  { fame: 0, label: 'Rookie' }, { fame: 12, label: 'Challenger' }, { fame: 30, label: 'Contender' },
  { fame: 60, label: 'Ace' }, { fame: 100, label: 'Legend' },
];
export const rankOf = (fame = 0) => RANKS.reduce((r, x, k) => (fame >= x.fame ? k : r), 0);

// The nemesis: one named rival who leads the field all season.
export const NEMESES = [
  { name: 'Kaito', title: 'Phantom of the Pass', skill: 'drift_king', line: "You'll only ever see my tail lights.", paint: '#f2f2f5' },
  { name: 'Reina', title: 'The Silver Wolf', skill: 'late_brake', line: 'Brake when I brake. If you dare.', paint: '#8b5cf6' },
  { name: 'Ryuji', title: 'Iron Wall of Akagi', skill: 'wall', line: 'Nobody gets by me. Nobody.', paint: '#2a2c35' },
  { name: 'Mika', title: 'Slipstream Witch', skill: 'slip_master', line: "Thanks for the tow. I'll take it from here.", paint: '#ec4899' },
  { name: 'Takeshi', title: 'Lord of the Inside Line', skill: 'inside_line', line: 'There is always a gap. I find it.', paint: '#f08a3c' },
  { name: 'Yuna', title: 'The Zone Queen', skill: 'zone', line: 'On the last lap, I stop being human.', paint: '#3ec7c2' },
];
const RIVAL_NAMES = ['Violet', 'Brick', 'Ghost', 'Kiwi', 'Nova', 'Rook', 'Juno', 'Blaze', 'Moss', 'Pike', 'Zed', 'Lumen', 'Ash', 'Coral'];
const RIVAL_MODELS = [['car', 'race', 'rwd', 900], ['car', 'race-future', 'awd', 1000], ['car', 'sedan-sports', 'rwd', 1350], ['car', 'hatchback-sports', 'fwd', 1050]];
const PAINTS = ['#e5484d', '#f08a3c', '#f5c542', '#7fd46a', '#3ec7c2', '#3b82f6', '#8b5cf6', '#ec4899'];

// Boons: run-only perks drafted after each round. `max` is how many times one can stack.
export const PERKS = {
  bottle: { label: 'Spare Bottle', what: '+1 nitro charge every race', max: 3 },
  gambler: { label: "Gambler's Spirit", what: '+1 Risk boost every race', max: 2 },
  apex: { label: 'Late Apex', what: '+8% overtakes in bends', max: 3 },
  straight: { label: 'Full Throttle', what: '+8% overtakes on straights', max: 3 },
  ignition: { label: 'Tuned Ignition', what: 'Engine +1 this season', max: 2 },
  rubber: { label: 'Sticky Rubber', what: 'Tires +1 this season', max: 2 },
  cage: { label: 'Roll Cage', what: 'Armour +2 this season', max: 2 },
  nerves: { label: 'Iron Nerves', what: 'Nerve +2: Risk hits harder, rivals rattle less', max: 2 },
  ghost: { label: 'Ghost Line', what: 'Control +2: cleaner lines, fewer touches', max: 2 },
  whisper: { label: 'Tire Whisperer', what: 'Tires wear half as fast', max: 1 },
  crowd: { label: 'Crowd Favourite', what: '+40% prize money this season', max: 2 },
  pit: { label: 'Pit Crew', what: 'Repairs 40% damage now, and 10% after every race', max: 1 },
  borrowed: { label: 'Borrowed Technique', what: "Learn a rival's signature skill for the season", max: 1 },
};

// Route cards: where the next round is run, and a twist that changes it.
export const TWISTS = {
  none: { label: 'Standard', what: 'A straight fight.' },
  double: { label: 'Big Purse', what: 'Prize money doubled.' },
  grudge: { label: 'Grudge Match', what: 'Beat the nemesis for a $250 bonus. They are fired up: +1 everything.' },
  reverse: { label: 'Reverse Grid', what: 'Fastest qualifiers start at the back.' },
  sprint: { label: 'Sprint', what: 'Short course, three laps. Elbows out.' },
  endurance: { label: 'Endurance', what: 'One long lap. Tires and nerve matter.' },
  storm: { label: 'Storm', what: 'Rain. Less grip, more mistakes. Double points.' },
  midnight: { label: 'Midnight Run', what: 'Night race under the lights. +50% prize.' },
};
const COURSES = ['mountain', 'lake', 'island', 'seaside', 'circuit'];
const pick = (a) => a[Math.floor(rng() * a.length)];
const shuffle = (a) => a.map((x) => [rng(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
const clampStat = (v) => Math.max(1, Math.min(10, Math.round(v)));

export function newSeason(p, range) {
  const [lo, hi] = range;
  const roll = (bonus = 0) => clampStat(lo + rng() * (hi - lo + 1) - 0.5 + bonus);
  const me = p.driver.name.toLowerCase();
  const nem = pick(NEMESES.filter((x) => x.name.toLowerCase() !== me));
  const names = shuffle(RIVAL_NAMES.filter((x) => x.toLowerCase() !== me)).slice(0, 8);
  const mk = (name, bonus, extra = {}) => {
    const [kit, model, drive, weight] = pick(RIVAL_MODELS);
    return {
      name, model: [kit, model], drive, weight, rc: roll(bonus), ctl: roll(bonus), nrv: roll(bonus), dft: roll(bonus), eng: roll(bonus), grip: roll(bonus), arm: roll(bonus),
      aero: rng() < 0.3 ? 1 : 0, compound: pick(['soft', 'medium', 'medium', 'hard']), skills: rng() < 0.4 ? [pick(Object.keys(SKILLS))] : [],
      style: { paint: rng() < 0.5 ? pick(PAINTS) : 'stock', carbonHood: rng() < 0.2, carbonRoof: rng() < 0.12, spoiler: false, glow: null }, ...extra,
    };
  };
  const roster = names.map((n) => mk(n, 0));
  const nemesis = mk(nem.name, 1.5, { nemesis: true, title: nem.title, line: nem.line, skills: [nem.skill], model: ['car', 'race-future'], drive: 'awd', weight: 1000 });
  nemesis.style = { paint: nem.paint, carbonHood: true, carbonRoof: true, spoiler: true, glow: '#ec4899' }; nemesis.aero = 1;
  roster.push(nemesis);
  for (const r of roster) if (r.aero) r.style.spoiler = true;
  const s = {
    round: 0, rounds: ROUNDS, roster, points: Object.fromEntries([...roster.map((r) => [r.name, 0]), [p.driver.name, 0]]),
    perks: {}, rerolls: rankOf(p.fame), results: [], prizeMul: 1, over: false, champion: false, offers: [], draft: null, borrowed: null,
  };
  s.offers = routeOffers(s);
  return s;
}

export function routeOffers(s) {
  const final = s.round === s.rounds - 1;
  const twists = shuffle(Object.keys(TWISTS).filter((t) => t !== 'none'));
  const courses = shuffle(COURSES);
  return [0, 1].map((k) => {
    const twist = final && k === 0 ? 'grudge' : rng() < 0.25 ? 'none' : twists[k];
    const size = twist === 'sprint' ? 's' : twist === 'endurance' ? 'l' : 'm';
    const weather = twist === 'storm' ? 'rain' : twist === 'midnight' ? 'night' : rng() < 0.15 ? 'night' : 'clear';
    return { course: courses[k], size, weather, twist };
  });
}

// The rivals for this round: everyone a little sharper as the season goes on.
export function roundRivals(s, offer) {
  const grow = s.round * 0.4;
  return s.roster.map((r) => {
    const b = grow + (offer.twist === 'grudge' && r.nemesis ? 1 : 0);
    const e = { ...r, style: { ...r.style } };
    for (const k of ['rc', 'ctl', 'nrv', 'dft', 'eng', 'grip', 'arm']) e[k] = clampStat(r[k] + b);
    if (offer.weather === 'night' && !e.style.glow && rng() < 0.3) e.style.glow = pick(['#5ed3e0', '#ec4899', '#7fd46a']);
    return e;
  });
}

// Boons change the player's entrant for every race this season.
export function applyPerks(e, s) {
  const n = (id) => s.perks[id] || 0;
  e.turbo = (e.turbo || 0) + n('bottle');
  e.extraRisk = n('gambler');
  e.otBend = 8 * n('apex'); e.otStraight = 8 * n('straight');
  e.eng = Math.min(10, e.eng + n('ignition')); e.grip = Math.min(10, e.grip + n('rubber')); e.arm = Math.min(10, e.arm + 2 * n('cage'));
  e.nrv = Math.min(10, e.nrv + 2 * n('nerves')); e.ctl = Math.min(10, e.ctl + 2 * n('ghost'));
  e.wearMul = n('whisper') ? 0.5 : 1;
  if (s.borrowed && !e.skills.includes(s.borrowed)) e.skills = [...e.skills, s.borrowed];
  return e;
}
export const prizeMultiplier = (s, offer) => (1 + 0.4 * (s.perks.crowd || 0)) * (offer.twist === 'double' ? 2 : offer.twist === 'midnight' ? 1.5 : 1);

// After a round. `order` is everyone's names in finishing order (wrecked last). Returns a
// summary: points scored, championship position, whether you made the cut.
export function recordRound(s, offer, order, playerName, wrecked) {
  const mul = offer.twist === 'storm' ? 2 : 1;
  order.forEach((name, k) => { s.points[name] = (s.points[name] || 0) + (POINTS[k] || 0) * mul; });
  const place = order.indexOf(playerName) + 1, cut = CUT[s.round];
  const nemesis = s.roster.find((r) => r.nemesis), beatNemesis = !wrecked && place < order.indexOf(nemesis.name) + 1;
  const made = !wrecked && place <= cut;
  s.results.push({ course: offer.course, twist: offer.twist, place, wrecked });
  const final = s.round === s.rounds - 1;
  s.round++;
  if (!made || final) {
    s.over = true;
    s.champion = final && made && standings(s)[0].name === playerName;
  } else { s.offers = routeOffers(s); s.draft = draftPerks(s); }
  return { place, cut, made, final, points: (POINTS[place - 1] || 0) * mul * (wrecked ? 0 : 1), beatNemesis, grudgeBonus: offer.twist === 'grudge' && beatNemesis ? 250 : 0 };
}
export function standings(s) {
  return Object.entries(s.points).map(([name, pts]) => ({ name, pts })).sort((a, b) => b.pts - a.pts);
}
export function draftPerks(s) {
  const open = Object.keys(PERKS).filter((id) => (s.perks[id] || 0) < PERKS[id].max && !(id === 'borrowed' && s.borrowed));
  return shuffle(open).slice(0, 3);
}
// Take a boon. Returns a short message, if any (e.g. which skill was borrowed).
export function takePerk(s, id, p, car) {
  s.perks[id] = (s.perks[id] || 0) + 1; s.draft = null;
  if (id === 'pit') car.damage = Math.max(0, Math.round(car.damage * 0.6));
  if (id === 'borrowed') {
    const pool = Object.keys(SKILLS).filter((k) => !p.skills.equipped.includes(k));
    s.borrowed = pick(pool); return `Learned ${SKILLS[s.borrowed].label}`;
  }
  return '';
}
export function reroll(s) { if (s.rerolls <= 0) return false; s.rerolls--; s.draft = draftPerks(s); return true; }
export function afterRaceRepairs(s, car) { if (s.perks.pit) car.damage = Math.max(0, car.damage - 10); }

// Season over: Fame and a cash bonus for how far you got and where you placed.
export function seasonRewards(s, playerName) {
  const table = standings(s), pos = table.findIndex((r) => r.name === playerName) + 1;
  const survived = s.results.filter((r) => !r.wrecked).length;
  const wins = s.results.filter((r) => r.place === 1 && !r.wrecked).length;
  const finished = s.round >= s.rounds && !s.results[s.results.length - 1].wrecked && s.results[s.results.length - 1].place <= CUT[s.rounds - 1];
  const fame = survived * 2 + wins * 3 + (finished ? 4 : 0) + (s.champion ? 10 : 0);
  const cash = (finished ? [1200, 800, 600, 400, 300][pos - 1] || 200 : 0) + survived * 50;
  return { pos, fame, cash, finished, champion: s.champion, wins, survived };
}
