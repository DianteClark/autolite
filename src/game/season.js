// Seasons: the roguelite run. A season is five rounds against the same field of rivals, led
// by a nemesis. Between rounds you choose your next road from two route cards and draft a boon
// (a run-only perk). Finish below the cut line, or wreck, and the season is over. Cash, cars
// and upgrades stay with you; boons don't. Each season earns Fame, which raises your rank.
// Pure data and rules: no DOM. Everything in a season is plain JSON so it saves with the profile.
import { rng } from '../lib/rng.js?v=20261205-154231';
import { SKILLS } from './sim.js?v=20261205-154231';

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
  { name: 'Haruki', title: 'The Midnight Comet', skill: 'zone', line: 'Blink and I\'m gone. Everyone blinks.', paint: '#2a2c35' },
  { name: 'Akane', title: 'Queen of the Rain', skill: 'wall', line: 'When the road gets wet, the weak fall away.', paint: '#e5484d' },
  { name: 'Jin', title: 'The Quiet Storm', skill: 'inside_line', line: '...', paint: '#3b82f6' },
  { name: 'Luna', title: 'Moonlight Drifter', skill: 'drift_king', line: 'Sideways is the only way I know.', paint: '#f2f2f5' },
  { name: 'Kenji', title: 'The Old Fox', skill: 'late_brake', line: 'I was winning on this road before you were born.', paint: '#7fd46a' },
  { name: 'Sora', title: 'Sky Piercer', skill: 'slip_master', line: 'Your slipstream is my runway.', paint: '#f5c542' },
];
export const RIVAL_NAMES = ['Violet', 'Brick', 'Ghost', 'Kiwi', 'Nova', 'Rook', 'Juno', 'Blaze', 'Moss', 'Pike', 'Zed', 'Lumen', 'Ash', 'Coral',
  'Hana', 'Rin', 'Emi', 'Ivy', 'Sasha', 'Daichi', 'Haru', 'Dex', 'Rocco', 'Vince', 'Kenta', 'Marco',
  'Aya', 'Mei', 'Yuki', 'Nadia', 'Tess', 'Zara', 'Kiko', 'Riku', 'Shin', 'Leon', 'Taro', 'Gus', 'Bo', 'Tomo'];
const RIVAL_MODELS = [['car', 'race', 'rwd', 900], ['car', 'race-future', 'awd', 1000], ['car', 'sedan-sports', 'rwd', 1350], ['car', 'hatchback-sports', 'fwd', 1050],
  ['car', 'sedan-sports', 'rwd', 1350], ['car', 'hatchback-sports', 'fwd', 1050], ['car', 'suv-luxury', 'awd', 1600], ['car', 'taxi', 'fwd', 1300], ['race', 'racer-blue', 'rwd', 850], ['race', 'racer-yellow', 'rwd', 850],
  ['car', 'police', 'rwd', 1500], ['car', 'suv', 'awd', 1550], ['toy', 'vehicle-speedster', 'rwd', 850], ['toy', 'vehicle-racer-low', 'rwd', 800]];
const PAINTS = ['#e5484d', '#f08a3c', '#f5c542', '#7fd46a', '#3ec7c2', '#3b82f6', '#8b5cf6', '#ec4899'];

// Boons: run-only perks drafted after each round. `max` is how many times one can stack.
export const PERKS = {
  launch: { label: 'Short Gears', what: 'Turbo +1: harder acceleration out of bends', max: 2 },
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
  // cursed boons: a big upside with a real cost
  glass: { label: 'Glass Cannon', what: 'Engine +2, but contact damage doubles', max: 1, curse: true },
  hothead: { label: 'Hothead', what: 'Nerve +3, Control -2', max: 1, curse: true },
  hungry: { label: 'Hungry Tires', what: '+5% top speed, tires wear 50% faster', max: 1, curse: true },
  allin: { label: 'All-In', what: '+12% to every overtake, but every failed one ends in contact', max: 1, curse: true },
};
// Pairs of boons that unlock something extra together.
export const SYNERGIES = [
  { ids: ['apex', 'rubber'], label: 'Apex Predator', what: '+6% more on overtakes in bends' },
  { ids: ['straight', 'ignition'], label: 'Rocket Run', what: '+6% more on overtakes on straights' },
  { ids: ['ghost', 'whisper'], label: 'Silk Hands', what: 'tires wear 30% slower again' },
  { ids: ['nerves', 'gambler'], label: 'Born Gambler', what: 'Risk boosts are 10% stronger' },
  { ids: ['cage', 'glass'], label: 'Armoured Cannon', what: "cancels Glass Cannon's double damage" },
  { ids: ['launch', 'ignition'], label: 'Torque Monster', what: 'Turbo +1 more' },
  { ids: ['hothead', 'allin'], label: 'Berserker', what: '+8% more to every overtake' },
  { ids: ['crowd', 'straight'], label: 'Showtime', what: '+20% more prize money' },
  { ids: ['pit', 'cage'], label: 'Iron Car', what: 'repairs another 20% after every race' },
  { ids: ['hungry', 'whisper'], label: 'Fed Tires', what: "cancels Hungry Tires' extra wear" },
];
export const activeSynergies = (s) => SYNERGIES.filter((x) => x.ids.every((id) => s.perks[id]));
const syn = (s, label) => activeSynergies(s).some((x) => x.label === label);
// The synergy a boon would complete, if any (shown on draft cards).
export const wouldComplete = (s, id) => SYNERGIES.find((x) => x.ids.includes(id) && !x.ids.every((k) => s.perks[k]) && x.ids.every((k) => k === id || s.perks[k]));

// Route cards: where the next round is run, and a twist that changes it.
export const TWISTS = {
  none: { label: 'Standard', what: 'A straight fight.' },
  double: { label: 'Big Purse', what: 'Prize money doubled.' },
  grudge: { label: 'Grudge Match', what: 'Beat the nemesis for a $250 bonus. They are fired up: +1 everything.' },
  reverse: { label: 'Reverse Grid', what: 'Fastest qualifiers start at the back.' },
  sprint: { label: 'Sprint', what: 'Short course, three laps. Elbows out.' },
  endurance: { label: 'Endurance', what: 'One long lap. Tires and nerve matter.' },
  storm: { label: 'Storm Front', what: 'Starts dry; the rain comes on the final lap. Double points.' },
  midnight: { label: 'Midnight Run', what: 'Night race under the street lamps. +50% prize.' },
  sunset: { label: 'Golden Hour', what: 'Racing into the sunset. +25% prize.' },
  mist: { label: 'Mountain Mist', what: 'Thick fog: passes are harder for everyone. +30% prize.' },
};
const COURSES = ['mountain', 'touge', 'forest', 'lake', 'island', 'seaside', 'cliff', 'harbour', 'circuit', 'snow', 'desert', 'city'];
const pick = (a) => a[Math.floor(rng() * a.length)];
const shuffle = (a) => a.map((x) => [rng(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
const clampStat = (v) => Math.max(1, Math.min(10, Math.round(v)));

// Heat: optional difficulty after your first title. Each level adds to the last.
export const HEAT = [
  { label: 'Heat 0', what: 'The standard season' },
  { label: 'Heat 1', what: 'Rivals +0.5 on every stat' },
  { label: 'Heat 2', what: 'Cut lines one place tighter' },
  { label: 'Heat 3', what: 'Block window shorter (1.1 s)' },
  { label: 'Heat 4', what: 'Pit shops cost 50% more, rest stops heal half' },
  { label: 'Heat 5', what: 'Nemesis +1 more; every rival has a skill' },
];
export const maxHeat = (p) => Math.min(5, p.titles || 0);

// ---- driver classes: picked at the start of each season ----
// Each gives a starting boon, a small stat lean for the season, and a pool of boons the draft favours.
export const CLASSES = {
  drifter: { label: 'Drifter', icon: '🌀', what: 'Starts with Late Apex. Drift +2 this season. Bend boons come up more.', start: 'apex', lean: { dft: 2 }, pool: ['apex', 'ghost', 'rubber', 'whisper'] },
  slipstreamer: { label: 'Slipstreamer', icon: '💨', what: 'Starts with Full Throttle. Engine +1. Straight-line boons come up more.', start: 'straight', lean: { eng: 1 }, pool: ['straight', 'ignition', 'launch', 'hungry'] },
  brawler: { label: 'Brawler', icon: '🥊', what: "Starts with Gambler's Spirit. Nerve +2. Risky boons come up more.", start: 'gambler', lean: { nrv: 2 }, pool: ['gambler', 'nerves', 'allin', 'hothead', 'glass'], unlock: { seasons: 1 } },
  blocker: { label: 'Blocker', icon: '🛡', what: 'Starts with a Roll Cage. Block window +0.4 s. Defensive boons come up more.', start: 'cage', lean: { arm: 1 }, block: 0.4, pool: ['cage', 'pit', 'whisper', 'ghost'], unlock: { titles: 1 } },
};
export const classOpen = (p, id) => { const u = CLASSES[id].unlock; return !u || (p.seasons || 0) >= (u.seasons || 0) && (p.titles || 0) >= (u.titles || 0); };

// ---- the unlock ladder: what each step of progress opens up ----
export const LADDER = [
  { need: { seasons: 1 }, what: 'Brawler class' },
  { need: { titles: 1 }, what: 'Heat 1, the Blocker class and the Speedster' },
  { need: { titles: 2 }, what: 'Heat 2 and the Formula' },
  { need: { seasons: 5 }, what: 'Gold paint', paint: '#d4a017' },
  { need: { titles: 3 }, what: 'Heat 3 and chrome paint', paint: '#c8ccd4' },
  { need: { titles: 5 }, what: 'Heat 5: the full gauntlet' },
];
const met = (p, n) => (p.seasons || 0) >= (n.seasons || 0) && (p.titles || 0) >= (n.titles || 0);
export function nextUnlock(p) { const u = LADDER.find((x) => !met(p, x.need)); return u ? { ...u, how: u.need.titles ? `Win ${u.need.titles} title${u.need.titles > 1 ? 's' : ''}` : `Finish ${u.need.seasons} season${u.need.seasons > 1 ? 's' : ''}` } : null; }
// paints the ladder has unlocked
export const ladderPaints = (p) => LADDER.filter((x) => x.paint && met(p, x.need)).map((x) => x.paint);
export const CAR_UNLOCK = { speedster: { titles: 1 }, formula: { titles: 2 } };
export const carOpen = (p, id) => !CAR_UNLOCK[id] || !!p.cars[id] || met(p, CAR_UNLOCK[id]);

// ---- rival arcs: rivals remember you from season to season ----
// p.rivals[name] = { met, beat (you beat them), lost (they beat you), last }
export function carryRivals(p, s) {
  const book = p.rivals = p.rivals || {};
  for (const r of s.roster) {
    if (r.nemesis) continue;
    const m = s.memory[r.name] || {}, e = book[r.name] || (book[r.name] = { met: 0, beat: 0, lost: 0 });
    e.met++; e.beat += (m.iBeat || 0) + (m.iPassed || 0) > (m.beatMe || 0) + (m.passedMe || 0) ? 1 : 0; e.lost += (m.beatMe || 0) + (m.passedMe || 0) > (m.iBeat || 0) + (m.iPassed || 0) ? 1 : 0;
    e.grudge = !!r.grudge; e.persona = r.persona; e.last = p.seasons;
  }
}
// Who comes back: rivals you've met before; one who has a history with you may step up as the nemesis.
function returningRivals(p) {
  const book = p.rivals || {};
  return Object.entries(book).filter(([, e]) => e.met >= 1).sort((a, b) => (b[1].beat + b[1].lost + (b[1].grudge ? 2 : 0)) - (a[1].beat + a[1].lost + (a[1].grudge ? 2 : 0))).map(([n, e]) => ({ name: n, ...e }));
}
export const cutFor = (s, round) => (round >= s.rounds - 1 ? 10 : Math.max(3, CUT[round] - ((s.heat || 0) >= 2 ? 1 : 0)));
export const threatTimeFor = (s) => ((s && s.heat >= 3) ? 1.1 : 1.6) + (s && s.cls && CLASSES[s.cls] && CLASSES[s.cls].block || 0);
export function newSeason(p, range, heat = 0, cls = null) {
  const [lo, hi] = range.map((x, k) => x + (heat >= 1 ? 0.5 : 0) + (k ? 0 : 0));
  const roll = (bonus = 0) => clampStat(lo + rng() * (hi - lo + 1) - 0.5 + bonus);
  const me = p.driver.name.toLowerCase();
  // a rival you have beaten three seasons running, or who has beaten you three times, steps up as the nemesis
  const back = returningRivals(p).filter((r) => r.name.toLowerCase() !== me), riser = back.find((r) => r.beat >= 3 || r.lost >= 3);
  const nem = riser && rng() < 0.6 ? { name: riser.name, title: riser.lost >= 3 ? 'The One Who Got Away' : 'The Rival', skill: pick(Object.keys(SKILLS)), line: riser.lost >= 3 ? 'You still can\'t touch me. Let\'s make it official.' : 'Three seasons you\'ve beaten me. Not this one.', paint: pick(PAINTS), riser: true }
    : pick(NEMESES.filter((x) => x.name.toLowerCase() !== me));
  const regulars = back.filter((r) => r.name !== nem.name).slice(0, 3).map((r) => r.name);
  const names = [...regulars, ...shuffle(RIVAL_NAMES.filter((x) => x.toLowerCase() !== me && x !== nem.name && !regulars.includes(x)))].slice(0, 8);
  const mk = (name, bonus, extra = {}) => {
    const [kit, model, drive, weight] = pick(RIVAL_MODELS);
    return {
      name, model: [kit, model], drive, weight, rc: roll(bonus), ctl: roll(bonus), nrv: roll(bonus), dft: roll(bonus), eng: roll(bonus), grip: roll(bonus), arm: roll(bonus),
      aero: rng() < 0.3 ? 1 : 0, compound: pick(['soft', 'medium', 'medium', 'hard']), skills: rng() < 0.4 ? [pick(Object.keys(SKILLS))] : [],
      style: { paint: rng() < 0.5 ? pick(PAINTS) : 'stock', carbonHood: rng() < 0.2, carbonRoof: rng() < 0.12, spoiler: false, glow: null }, ...extra,
    };
  };
  const book = p.rivals || {};
  const roster = names.map((n) => { // returning rivals have grown, and keep their grudges and manner
    const e = book[n];
    return mk(n, e ? Math.min(1.5, 0.3 * e.met) : 0, { persona: e && e.persona ? e.persona : pick(Object.keys(PERSONAS)), grudge: !!(e && e.grudge), returning: !!e });
  });
  const nemesis = mk(nem.name, 1.5, { persona: 'ace', nemesis: true, riser: !!nem.riser, title: nem.title, line: nem.line, skills: [nem.skill], model: ['car', 'race-future'], drive: 'awd', weight: 1000 });
  nemesis.style = { paint: nem.paint, carbonHood: true, carbonRoof: true, spoiler: true, glow: '#ec4899' }; nemesis.aero = 1;
  if (heat >= 5) { for (const k of ['rc', 'ctl', 'nrv', 'dft', 'eng', 'grip', 'arm']) nemesis[k] = clampStat(nemesis[k] + 1); for (const r of roster) if (!r.skills.length) r.skills = [pick(Object.keys(SKILLS))]; }
  roster.push(nemesis);
  for (const r of roster) { if (r.aero) r.style.spoiler = true; r.style.number = 2 + Math.floor(rng() * 97); r.style.decal = rng() < 0.45 ? pick(['stripes', 'flames', 'bolt', 'checker', 'sakura', 'tiger', 'gt', 'waves', 'sun']) : null; r.style.decalColor = pick(['#f2f2f5', '#16171f', '#f5c542', '#5ed3e0']); if (rng() < 0.3) r.style.rims = pick(['#f2f2f5', '#16171f', '#f5c542']); if (rng() < 0.35) r.style.sticker = pick(['kaze', 'ryu', 'neon', 'toge', 'hoshi', 'kumo']); if (r.style.decal && rng() < 0.25) r.style.decals = [r.style.decal, pick(['checker', 'stripes', 'gt'])]; }
  nemesis.style.decal = { Kaito: 'gt', Reina: 'bolt', Ryuji: 'tiger', Mika: 'sakura', Takeshi: 'flames', Yuna: 'waves', Haruki: 'bolt', Akane: 'flames', Jin: 'stripes', Luna: 'sakura', Kenji: 'checker', Sora: 'sun' }[nemesis.name] || 'bolt'; nemesis.style.decalColor = '#f2f2f5'; nemesis.style.number = 1;
  const s = {
    round: 0, rounds: ROUNDS, roster, points: Object.fromEntries([...roster.map((r) => [r.name, 0]), [p.driver.name, 0]]),
    perks: {}, rerolls: rankOf(p.fame), results: [], prizeMul: 1, over: false, champion: false, offers: [], draft: null, borrowed: null,
    shop: [], contract: null, event: null, challenge: null, heat, memory: {}, pos: { L: -1, k: 0 }, bossReady: false, bossDone: false, bossWon: false,
  };
  s.cls = cls && CLASSES[cls] ? cls : null;
  if (s.cls) s.perks[CLASSES[s.cls].start] = 1; // the class's starting boon
  s.map = buildMap(s);
  return s;
}

export function routeOffers(s, final = s.round === s.rounds - 1) {
  const twists = shuffle(Object.keys(TWISTS).filter((t) => t !== 'none'));
  const courses = shuffle(COURSES);
  return [0, 1, 2].map((k) => {
    const twist = final && k === 0 ? 'grudge' : rng() < 0.25 ? 'none' : twists[k];
    const size = twist === 'sprint' ? 's' : twist === 'endurance' ? 'l' : 'm';
    const weather = twist === 'mist' ? 'fog' : twist === 'midnight' ? 'night' : twist === 'sunset' ? 'dusk' : twist === 'storm' ? 'clear' : rng() < 0.12 ? 'night' : rng() < 0.15 ? 'dusk' : rng() < 0.12 ? 'rain' : 'clear';
    return { course: courses[k], size, weather: (courses[k] === 'city' || courses[k] === 'harbour') && weather === 'clear' && rng() < (courses[k] === 'harbour' ? 0.9 : 0.7) ? 'night' : weather, twist };
  });
}

// The rivals for this round: everyone a little sharper as the season goes on.
export function roundRivals(s, offer) {
  const grow = s.round * 0.4 + ((s.heat || 0) >= 1 ? 0.5 : 0);
  return s.roster.map((r) => {
    const b = grow + (offer.twist === 'grudge' && r.nemesis ? 1 : 0);
    const e = { ...r, style: { ...r.style } };
    for (const k of ['rc', 'ctl', 'nrv', 'dft', 'eng', 'grip', 'arm']) e[k] = clampStat(r[k] + b);
    // smart rivals set their cars up for the road
    if (rng() < 0.7) e.gearing = ['mountain', 'touge', 'snow', 'desert'].includes(offer.course) ? 'short' : ['city', 'seaside'].includes(offer.course) ? 'long' : 'mid';
    if (rng() < 0.7) e.susp = offer.weather === 'rain' || ['snow', 'desert'].includes(offer.course) ? 'soft' : 'stiff';
    if (offer.weather === 'night' && !e.style.glow && rng() < 0.3) e.style.glow = pick(['#5ed3e0', '#ec4899', '#7fd46a']);
    return e;
  });
}

// Boons change the player's entrant for every race this season.
export function applyPerks(e, s) {
  const n = (id) => s.perks[id] || 0;
  const lean = s.cls && CLASSES[s.cls] ? CLASSES[s.cls].lean : {}; // the class's stat lean
  for (const k in lean) e[k] = Math.min(10, (e[k] || 0) + lean[k]);
  e.turbo = (e.turbo || 0) + n('launch');
  e.extraRisk = n('gambler');
  e.otBend = 8 * n('apex'); e.otStraight = 8 * n('straight');
  e.eng = Math.min(10, e.eng + n('ignition')); e.grip = Math.min(10, e.grip + n('rubber')); e.arm = Math.min(10, e.arm + 2 * n('cage'));
  e.nrv = Math.min(10, e.nrv + 2 * n('nerves')); e.ctl = Math.min(10, e.ctl + 2 * n('ghost'));
  e.wearMul = (n('whisper') ? 0.5 : 1) * (n('hungry') && !syn(s, 'Fed Tires') ? 1.5 : 1) * (syn(s, 'Silk Hands') ? 0.7 : 1);
  if (n('glass')) e.eng = Math.min(10, e.eng + 2);
  e.dmgMul = n('glass') && !syn(s, 'Armoured Cannon') ? 2 : 1;
  if (n('hothead')) { e.nrv = Math.min(10, e.nrv + 3); e.ctl = Math.max(1, e.ctl - 2); }
  e.speedMul = n('hungry') ? 1.05 : 1;
  e.allIn = !!n('allin');
  e.otBend += (n('allin') ? 12 : 0) + (syn(s, 'Apex Predator') ? 6 : 0) + (syn(s, 'Berserker') ? 8 : 0);
  e.otStraight += (n('allin') ? 12 : 0) + (syn(s, 'Rocket Run') ? 6 : 0) + (syn(s, 'Berserker') ? 8 : 0);
  e.riskBonus = syn(s, 'Born Gambler') ? 10 : 0;
  if (syn(s, 'Torque Monster')) e.turbo = (e.turbo || 0) + 1;
  if (s.borrowed && !e.skills.includes(s.borrowed)) e.skills = [...e.skills, s.borrowed];
  return e;
}
export const prizeMultiplier = (s, offer) => (1 + 0.4 * (s.perks.crowd || 0) + (syn(s, 'Showtime') ? 0.2 : 0)) * (1 + 0.15 * (s.heat || 0)) * (offer.twist === 'double' ? 2 : offer.twist === 'midnight' ? 1.5 : offer.twist === 'sunset' ? 1.25 : offer.twist === 'mist' ? 1.3 : 1);

// After a round. `order` is everyone's names in finishing order (wrecked last). Returns a
// summary: points scored, championship position, whether you made the cut.
export function recordRound(s, offer, order, playerName, wrecked, stats = {}) {
  const mul = offer.twist === 'storm' ? 2 : 1;
  order.forEach((name, k) => { s.points[name] = (s.points[name] || 0) + (POINTS[k] || 0) * mul; });
  const place = order.indexOf(playerName) + 1, cut = cutFor(s, s.round);
  const nemesis = s.roster.find((r) => r.nemesis), beatNemesis = !wrecked && place < order.indexOf(nemesis.name) + 1;
  const made = !wrecked && place <= cut;
  s.results.push({ course: offer.course, twist: offer.twist, place, wrecked });
  // sponsor contract and rival challenge from the last event
  let contractCash = 0, contractNote = '';
  if (s.contract) {
    const c = s.contract, met = !wrecked && CONTRACTS[c.kind].met({ place, stats, beatNemesis });
    contractCash = met ? c.reward : -(c.penalty || 0); contractNote = `${CONTRACTS[c.kind].label}: ${met ? `+$${c.reward}` : c.penalty ? `-$${c.penalty}` : 'missed'}`;
    s.contract = null;
  }
  if (s.challenge) {
    const won = !wrecked && place < order.indexOf(s.challenge.name) + 1;
    contractCash += won ? s.challenge.stake : -s.challenge.stake; contractNote += `${contractNote ? ' · ' : ''}Challenge vs ${s.challenge.name}: ${won ? '+' : '-'}$${s.challenge.stake}`;
    s.challenge = null;
  }
  const final = s.round === s.rounds - 1;
  s.round++;
  if (!made) s.over = true;
  else if (final) { s.champion = standings(s)[0].name === playerName; s.bossReady = true; }
  else s.draft = draftPerks(s);
  return { contractCash, contractNote, place, cut, made, final, points: (POINTS[place - 1] || 0) * mul * (wrecked ? 0 : 1), beatNemesis, grudgeBonus: offer.twist === 'grudge' && beatNemesis ? 250 : 0 };
}
export function standings(s) {
  return Object.entries(s.points).map(([name, pts]) => ({ name, pts })).sort((a, b) => b.pts - a.pts);
}
export function draftPerks(s) {
  const open = Object.keys(PERKS).filter((id) => (s.perks[id] || 0) < PERKS[id].max && !(id === 'borrowed' && s.borrowed));
  const blessed = shuffle(open.filter((id) => !PERKS[id].curse)), cursed = shuffle(open.filter((id) => PERKS[id].curse));
  // a boon that completes a combo shows up more often; sometimes one cursed boon is on offer
  const combo = blessed.filter((id) => wouldComplete(s, id));
  // your class's own boons turn up more often
  const mine = s.cls && CLASSES[s.cls] ? blessed.filter((id) => CLASSES[s.cls].pool.includes(id)) : [];
  const out = [...new Set([...(combo.length && rng() < 0.6 ? [combo[0]] : []), ...(mine.length && rng() < 0.7 ? [mine[0]] : []), ...blessed])].slice(0, 3);
  if (cursed.length && rng() < 0.35) out[2] = cursed[0];
  return out.filter(Boolean);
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
export function afterRaceRepairs(s, car) { if (s.perks.pit) car.damage = Math.max(0, car.damage - 10 - (syn(s, 'Iron Car') ? 20 : 0)); }

// Season over: Fame and a cash bonus for how far you got and where you placed.
export function seasonRewards(s, playerName) {
  const table = standings(s), pos = table.findIndex((r) => r.name === playerName) + 1;
  const survived = s.results.filter((r) => !r.wrecked).length;
  const wins = s.results.filter((r) => r.place === 1 && !r.wrecked).length;
  const finished = s.round >= s.rounds && !s.results[s.results.length - 1].wrecked && s.results[s.results.length - 1].place <= cutFor(s, s.rounds - 1);
  const heatMul = 1 + 0.25 * (s.heat || 0);
  const fame = Math.round((survived * 2 + wins * 3 + (finished ? 4 : 0) + (s.champion ? 10 : 0) + (s.bossWon ? 8 : 0)) * heatMul);
  const cash = Math.round(((finished ? [1200, 800, 600, 400, 300][pos - 1] || 200 : 0) + survived * 50 + (s.bossWon ? 800 : 0)) * (1 + 0.15 * (s.heat || 0)));
  return { pos, fame, cash, finished, champion: s.champion, wins, survived, bossWon: s.bossWon };
}

// ---- the weekly hunt: one special race a week, the same for everyone, with a twist in the rules ----
export const HUNT_RULES = {
  glass: { label: 'Glass Cars', what: 'Every car takes double damage from contact.' },
  storm: { label: 'Night Storm', what: 'Night and rain from the green flag.' },
  kings: { label: 'Drift Kings', what: 'Every rival has Drift King.' },
  nopush: { label: 'No Push', what: 'Push is off. Pressure and timing only.' },
  hunter: { label: 'The Hunter', what: 'A nemesis-grade driver joins the field. Beat them.' },
};
export function huntRoute(now = new Date()) {
  const week = Math.floor((now.getTime() / 86400000 + 3) / 7), key = `W${week}`; // weeks start on Monday
  let h = 11; for (const ch of key) h = (h * 37 + ch.charCodeAt(0)) >>> 0;
  const rules = Object.keys(HUNT_RULES), rule = rules[h % rules.length], course = COURSES[(h >>> 5) % COURSES.length];
  return { daily: true, hunt: rule, date: key, seed: (h % 90000) + 7, course, twist: 'none', weather: rule === 'storm' ? 'night' : 'clear', size: 'm' };
}

// ---- rival personalities ----
export const PERSONAS = {
  aggressive: { label: 'Aggressive', lines: ['"Move!"', '"Out of my way!"', '"Too slow, rookie!"', '"I don\'t brake for anyone."', '"Door to door, let\'s go!"', '"You flinched."'] },
  defensive: { label: 'Defensive', lines: ['"Not today."', '"You\'re not getting by."', '"Nice try."', '"This line is mine."', '"Wall\'s closed."', '"Patience…"'] },
  clean: { label: 'Clean', lines: ['"Good line."', '"Respect."', '"Fair fight."', '"Clean pass. I\'ll take it back."', '"See you at the hairpin."', '"Nice and tidy."'] },
  showboat: { label: 'Showboat', lines: ['"Watch this!"', '"For the cameras!"', '"Style points!"', '"Wave for the drone!"', '"Did they get that?"', '"Sideways is faster!"'] },
  ace: { label: 'Ace', lines: ['"Hmph."', '"Is that all?"', '"Interesting."', '"Show me more."', '"You\'re learning."', '"…"'] },
};
// How a personality tunes a driver for one race (applied to a copy of the entrant).
export function applyPersona(e) {
  if (e.persona === 'aggressive') e.nrv = Math.min(10, e.nrv + 2), e.ctl = Math.max(1, e.ctl - 1);
  if (e.persona === 'defensive') e.rc = Math.min(10, e.rc + 1);
  if (e.persona === 'clean') e.ctl = Math.min(10, e.ctl + 2), e.nrv = Math.max(1, e.nrv - 1);
  if (e.persona === 'showboat') e.dft = Math.min(10, e.dft + 2);
  return e;
}
export const randomPersona = () => pick(['aggressive', 'defensive', 'clean', 'showboat']);

// ---- in-season pit shop: boons for cash ----
export function shopOffers(s) {
  const open = Object.keys(PERKS).filter((id) => (s.perks[id] || 0) < PERKS[id].max && id !== 'borrowed');
  const mul = (s.heat || 0) >= 4 ? 1.5 : 1;
  return shuffle(open).slice(0, 3).map((id) => ({ id, price: Math.round((140 + 60 * (s.perks[id] || 0) + Math.floor(rng() * 4) * 20) * mul / 10) * 10 }));
}
export function buyShop(s, k, p, car) {
  const o = s.shop[k]; if (!o || p.cash < o.price) return false;
  p.cash -= o.price; takePerk(s, o.id, p, car); s.shop.splice(k, 1); return true;
}

// ---- between-round events ----
export const CONTRACTS = {
  podium: { label: 'Podium contract', what: 'Finish in the top 3', met: (x) => x.place <= 3 },
  passes: { label: 'Overtake contract', what: 'Make 3 overtakes', met: (x) => (x.stats.passes || 0) >= 3 },
  clean: { label: 'Clean-race contract', what: 'No contact all race', met: (x) => (x.stats.contacts || 0) === 0 },
  nemesis: { label: 'Rivalry contract', what: 'Finish ahead of the nemesis', met: (x) => x.beatNemesis },
  defend: { label: 'Defence contract', what: 'Block 2 attacks', met: (x) => (x.stats.defends || 0) >= 2 },
};
// Each event: a title, a story line, and 2–3 choices. A choice's `apply` changes the season
// and/or the profile and returns a short result line.
export function rollEvent(s) {
  const rival = pick(s.roster.filter((r) => !r.nemesis));
  const kinds = ['sponsor', 'tuner', 'challenge', 'mechanic', 'nightdrive', 'rumor', 'photoshoot', 'junkyard', 'mentor', 'carmeet', 'gamble', ...(s.roster.some((r) => r.grudge) ? ['truce', 'truce'] : [])];
  const kind = pick(kinds), c1 = pick(Object.keys(CONTRACTS)), c2 = pick(Object.keys(CONTRACTS).filter((k) => k !== c1));
  const grudge = s.roster.find((r) => r.grudge);
  return { kind, rival: kind === 'truce' && grudge ? grudge.name : rival.name, c1, c2, r1: 250 + Math.floor(rng() * 6) * 50, r2: 450 + Math.floor(rng() * 6) * 50 };
}
export function describeEvent(ev) {
  const C = CONTRACTS;
  switch (ev.kind) {
    case 'sponsor': return { title: 'A sponsor calls', text: 'A tyre company wants your car on their posters. They have two deals on the table.', choices: [
      { label: `${C[ev.c1].label}`, sub: `${C[ev.c1].what} next round: +$${ev.r1}` },
      { label: `${C[ev.c2].label} (high stakes)`, sub: `${C[ev.c2].what}: +$${ev.r2}, or pay $150 if you miss` },
      { label: 'No thanks', sub: 'Race for yourself' }] };
    case 'tuner': return { title: 'Back-alley tuner', text: 'A quiet garage under the expressway. "I can get more out of that engine. Cash only."', choices: [
      { label: 'Engine +1 for the season', sub: '$220' }, { label: 'Tires +1 for the season', sub: '$200' }, { label: 'Walk away', sub: 'Keep your cash' }] };
    case 'challenge': return { title: `${ev.rival} throws down`, text: `${ev.rival} corners you in the pits: "Next round. You and me. Loser pays."`, choices: [
      { label: 'Accept: $200 on it', sub: `Finish ahead of ${ev.rival} next round` }, { label: 'Accept: $400 on it', sub: 'Double or nothing' }, { label: 'Ignore them', sub: 'No bet' }] };
    case 'mechanic': return { title: 'Old mechanic', text: 'A retired pit chief offers to look over your car. "On the house, kid. Pick one."', choices: [
      { label: 'Fix the bodywork', sub: 'Repair 60% of damage' }, { label: 'Re-gear the gearbox', sub: 'Turbo +1 for the season: punchier out of bends' }] };
    case 'nightdrive': return { title: 'Midnight practice', text: 'The pass is empty at 3 a.m. You could drive it alone… or sleep.', choices: [
      { label: 'Drive all night', sub: 'Control +1 permanently, but your car takes 15% damage' }, { label: 'Get some sleep', sub: '+1 boon reroll' }] };
    case 'photoshoot': return { title: 'Magazine shoot', text: 'A racing magazine wants your car on the cover. "Make it look fast."', choices: [
      { label: 'Pose with the car', sub: '+$150 and +2 Fame' }, { label: 'Hand them your rival\'s number', sub: 'Nothing for you; they take it badly' }] };
    case 'junkyard': return { title: 'The junkyard', text: 'Behind the scrap yard, a pile of wrecked race cars. Something good might be in there.', choices: [
      { label: 'Dig for parts ($100)', sub: 'Half the time: Armour +1 for the season. Otherwise, nothing' }, { label: 'Leave it', sub: 'Keep your cash' }] };
    case 'mentor': return { title: 'An old legend', text: 'A retired champion watches your last race. "Your hands are good. Your head is not. Yet."', choices: [
      { label: 'Racecraft lesson ($300)', sub: 'Racecraft +1 permanently' }, { label: 'Drift lesson ($300)', sub: 'Drift +1 permanently' }, { label: 'Thank them and go', sub: 'Nothing' }] };
    case 'carmeet': return { title: 'Car meet under the bridge', text: 'Headlights, music, a crowd around every car. Someone is selling a used Pit Crew kit; someone else just wants to race for pinks… well, for cash.', choices: [
      { label: 'Buy the pit kit ($180)', sub: 'Pit Crew boon: repairs now and after every race' }, { label: 'Show off the car', sub: '+1 Fame and +$60 in tips' }, { label: 'Head home early', sub: '+1 boon reroll' }] };
    case 'gamble': return { title: 'The fortune teller', text: 'An old woman by the shrine reads your palm. "Tomorrow the road will test you. Pay, and I will tell you how."', choices: [
      { label: 'Pay her ($120)', sub: 'Gambler\'s Spirit boon: +1 Risk boost every race' }, { label: 'Laugh it off', sub: 'Nothing… probably' }] };
    case 'truce': return { title: `${ev.rival} wants to talk`, text: `${ev.rival} finds you by the vending machines. "This feud is costing us both. Call it even?"`, choices: [
      { label: 'Shake hands', sub: `${ev.rival} lets the grudge go` }, { label: 'Put a bounty on it', sub: `Beat ${ev.rival} next race for $300; lose and pay $150` }] };
    default: return { title: 'Rumours in the paddock', text: 'Word is the nemesis is struggling with their tires this week.', choices: [
      { label: 'Study their lines', sub: 'Racecraft +1 permanently ($250)' }, { label: 'Spread a rumour back', sub: 'The nemesis loses 5 points' }, { label: 'Stay focused', sub: 'Nothing happens' }] };
  }
}
export function resolveEvent(s, k, p, car) {
  const ev = s.event; s.event = null; if (!ev) return '';
  const pay = (n) => { if (p.cash < n) return false; p.cash -= n; return true; };
  switch (ev.kind) {
    case 'sponsor':
      if (k === 0) { s.contract = { kind: ev.c1, reward: ev.r1 }; return `Signed: ${CONTRACTS[ev.c1].what.toLowerCase()} for $${ev.r1}`; }
      if (k === 1) { s.contract = { kind: ev.c2, reward: ev.r2, penalty: 150 }; return `Signed: ${CONTRACTS[ev.c2].what.toLowerCase()} for $${ev.r2}`; }
      return '';
    case 'tuner':
      if (k === 0) return pay(220) ? (takePerk(s, 'ignition', p, car), 'Engine +1 for the season') : 'Not enough cash';
      if (k === 1) return pay(200) ? (takePerk(s, 'rubber', p, car), 'Tires +1 for the season') : 'Not enough cash';
      return '';
    case 'challenge': if (k < 2) { s.challenge = { name: ev.rival, stake: k ? 400 : 200 }; return `Bet on: beat ${ev.rival}`; } return '';
    case 'mechanic': if (k === 0) { car.damage = Math.round(car.damage * 0.4); return 'Bodywork fixed'; } s.perks.launch = (s.perks.launch || 0) + 1; return 'Shorter gears fitted';
    case 'nightdrive': if (k === 0) { p.driver.ctl = Math.min(10, p.driver.ctl + 1); car.damage = Math.min(100, car.damage + 15); return 'Control +1'; } s.rerolls++; return '+1 reroll';
    case 'photoshoot': if (k === 0) { p.cash += 150; p.fame = (p.fame || 0) + 2; return 'On the cover: +$150, +2 Fame'; } { const r = s.roster.find((x) => x.name === ev.rival); if (r) { r.grudge = true; r.persona = 'aggressive'; } return `${ev.rival} saw that`; }
    case 'junkyard': if (k === 0) { if (!pay(100)) return 'Not enough cash'; if (rng() < 0.5) { s.perks.cage = Math.min(2, (s.perks.cage || 0) + 1); return 'Found a roll cage!'; } return 'Nothing but rust'; } return '';
    case 'mentor': if (k < 2) { if (!pay(300)) return 'Not enough cash'; const key = k ? 'dft' : 'rc'; p.driver[key] = Math.min(10, p.driver[key] + 1); return k ? 'Drift +1' : 'Racecraft +1'; } return '';
    case 'carmeet':
      if (k === 0) return (s.perks.pit || 0) >= PERKS.pit.max ? 'You already have a crew' : pay(180) ? (takePerk(s, 'pit', p, car), 'Pit crew hired') : 'Not enough cash';
      if (k === 1) { p.fame = (p.fame || 0) + 1; p.cash += 60; return '+1 Fame, +$60'; }
      s.rerolls++; return '+1 reroll';
    case 'gamble': if (k === 0) return (s.perks.gambler || 0) >= PERKS.gambler.max ? 'She smiles: "You already know."' : pay(120) ? (takePerk(s, 'gambler', p, car), "Gambler's Spirit") : 'Not enough cash'; return '';
    case 'truce': { const r = s.roster.find((x) => x.name === ev.rival); if (k === 0) { if (r) { r.grudge = false; r.persona = 'clean'; } return 'Truce'; } s.challenge = { name: ev.rival, stake: 300 }; return `Bounty on ${ev.rival}`; }
    default:
      if (k === 0) { if (!pay(250)) return 'Not enough cash'; p.driver.rc = Math.min(10, p.driver.rc + 1); return 'Racecraft +1'; }
      if (k === 1) { const n = s.roster.find((r) => r.nemesis); s.points[n.name] = Math.max(0, s.points[n.name] - 5); return `${n.name} -5 points`; }
      return '';
  }
}

// ---- the season map ----
// Ten steps: race, pit stop, race, pit stop … the final race, then a boss duel with the nemesis.
// Each step has 2–3 nodes; each node links to one or two in the next step, so the road you
// take decides which races, shops, events, rests and duels you meet.
export const NODE = {
  race: { icon: '🏁', label: 'Race' }, shop: { icon: '🛒', label: 'Pit shop' }, event: { icon: '❓', label: 'Event' },
  rest: { icon: '🔧', label: 'Rest stop' }, duel: { icon: '⚔', label: 'Duel' }, boss: { icon: '👑', label: 'Nemesis duel' },
};
export function buildMap(s) {
  const layers = [];
  for (let L = 0; L < 10; L++) {
    const kind = L === 9 ? 'boss' : L % 2 === 0 ? 'race' : 'pit';
    if (kind === 'boss') { layers.push([{ kind: 'boss', links: [] }]); continue; }
    if (kind === 'race') {
      const routes = routeOffers(s, L === 8), count = L === 8 ? 2 : 2 + (rng() < 0.5 ? 1 : 0);
      layers.push(routes.slice(0, count).map((route) => ({ kind: 'race', route, links: [] })));
    } else {
      const kinds = shuffle(['shop', 'event', 'rest', 'duel', 'event', 'shop']).filter((k, i, a) => a.indexOf(k) === i).slice(0, 3);
      layers.push(kinds.map((k) => {
        const node = { kind: k, links: [] };
        if (k === 'duel') { const r = pick(s.roster.filter((x) => !x.nemesis)); node.rival = r.name; node.course = pick(['mountain', 'touge', 'snow', 'desert', 'forest']); }
        if (k === 'event') node.event = rollEvent(s);
        if (k === 'shop') node.shop = shopOffers(s);
        return node;
      }));
    }
  }
  for (let L = 0; L < 9; L++) {
    const a = layers[L], b = layers[L + 1];
    a.forEach((node, i) => {
      const t = a.length === 1 ? 0 : i / (a.length - 1), j = Math.round(t * (b.length - 1));
      node.links = [j]; if (rng() < 0.5 && b.length > 1) node.links.push(Math.min(b.length - 1, Math.max(0, j + (rng() < 0.5 ? -1 : 1))));
      node.links = [...new Set(node.links)];
    });
    b.forEach((_, j) => { if (!a.some((n) => n.links.includes(j))) a[Math.min(a.length - 1, Math.round(j / Math.max(1, b.length - 1) * (a.length - 1)))].links.push(j); });
  }
  layers[8].forEach((n) => { n.links = [0]; });
  return layers;
}
// Which nodes can be taken next (indices into the next layer).
export function nextNodes(s) {
  const { L, k } = s.pos;
  if (L >= 9) return [];
  if (L < 0) return s.map[0].map((_, i) => i);
  return s.map[L][k].links;
}
export function moveTo(s, k) { s.pos = { L: s.pos.L + 1, k }; s.map[s.pos.L][k].visited = true; return s.map[s.pos.L][k]; }
export function rest(s, car) { car.damage = Math.round(car.damage * ((s.heat || 0) >= 4 ? 0.75 : 0.5)); s.rerolls++; }

// ---- rival memory: what happened between you and each rival this season ----
export function remember(s, name, key, n = 1) {
  const m = s.memory[name] || (s.memory[name] = { beatMe: 0, iBeat: 0, rattled: 0, blocked: 0, passedMe: 0, iPassed: 0 });
  m[key] += n;
  // a rival you keep rattling or blocking takes it personally
  const r = s.roster.find((x) => x.name === name);
  if (r && !r.nemesis && (m.rattled + m.blocked >= 3) && !r.grudge) { r.grudge = true; r.persona = 'aggressive'; r.nrv = clampStat(r.nrv + 1); }
}
// A short pre-race scene: who speaks and what they say, from the season so far.
export function storyBeat(s, playerName, route) {
  const nem = s.roster.find((r) => r.nemesis), round = s.round;
  const lines = [];
  const grudges = s.roster.filter((r) => r.grudge && !r.nemesis);
  const mem = (n) => s.memory[n] || {};
  if (round === 0) lines.push([nem.name, nem.line], [nem.name, `So you're ${playerName}. Try to keep up on the ${COURSE_LABEL[route.course]}.`]);
  else if (round === s.rounds - 1) lines.push([nem.name, standings(s)[0].name === nem.name ? 'The title is already mine. This is a formality.' : `${standings(s)[0].name === playerName ? 'You lead the table. Not for long.' : 'One race left. Let\'s see who wants it.'}`]);
  else if (mem(nem.name).iBeat > mem(nem.name).beatMe) lines.push([nem.name, pick(['You got lucky last time.', 'I watched your lines. I know your tricks now.', 'Interesting… you\'re faster than I thought.'])]);
  else lines.push([nem.name, pick(['Still here? Good. I like an audience.', 'You drive like you\'re scared of the walls.', 'Stay behind me and you might learn something.'])]);
  const back = s.roster.filter((r) => r.returning && !r.nemesis);
  if (round === 0 && nem.riser) lines.push([nem.name, `We've been at this for seasons, ${playerName}. Now there's a crown on it.`]);
  if (round === 0 && back.length) { const r = pick(back); lines.push([r.name, pick([`${playerName}. Back again? So am I. I've been practising.`, 'Remember me? I remember you.', `Last season was a warm-up, ${playerName}.`])]); }
  else if (grudges.length) { const g = pick(grudges); lines.push([g.name, pick([`You think you can push me around, ${playerName}? Not today.`, 'I remember every time you got in my way.', 'This time I\'m not backing off.'])]); }
  else if (round > 0) { const r = pick(s.roster.filter((x) => !x.nemesis)); lines.push([r.name, pick(PERSONAS[r.persona] ? PERSONAS[r.persona].lines : ['"See you out there."']).replace(/"/g, '')]); }
  return lines;
}
const COURSE_LABEL = { cliff: 'cliff road', harbour: 'harbour', touge: 'touge', forest: 'forest loop', mountain: 'mountain pass', lake: 'lake road', island: 'island coast', seaside: 'seaside highway', circuit: 'circuit', snow: 'snow pass', desert: 'canyon', city: 'expressway' };
