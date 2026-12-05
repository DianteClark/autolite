// The player's garage: cash, driver, owned cars and their upgrades and styling. Each profile is
// kept by saves.js (in the browser, with transfer codes). No rendering or DOM here.
import { SKILLS } from './sim.js?v=20261205-154823';
import * as S from './saves.js?v=20261205-154823';

export const MAX_STAT = 10;
export const SKILL_SLOTS = 2;

// Cars you can own: base stats, weight (kg) and drive layout. Price 0 is the starter car.
export const CARS = {
  'hatchback-sports': { kit: 'car', label: 'Hot hatch', price: 0, eng: 4, grip: 6, arm: 5, weight: 1050, drive: 'fwd', blurb: 'Light, nimble and forgiving. Front-drive: steady, but no drifter.' },
  'sedan-sports': { kit: 'car', label: 'Sports sedan', price: 700, eng: 6, grip: 5, arm: 6, weight: 1350, drive: 'rwd', blurb: 'Rear-drive all-rounder that can take a hit and loves to slide.' },
  'race': { kit: 'car', label: 'Race car', price: 1400, eng: 7, grip: 7, arm: 3, weight: 900, drive: 'rwd', blurb: 'Featherweight and sharp. Fragile in a scrap.' },
  'race-future': { kit: 'car', label: 'Prototype', price: 2400, eng: 9, grip: 6, arm: 3, weight: 1000, drive: 'awd', blurb: 'All-wheel-drive rocket. Grips instead of sliding.' },
  'sedan': { kit: 'car', label: 'Family sedan', price: 250, eng: 3, grip: 4, arm: 6, weight: 1250, drive: 'rwd', blurb: 'Your uncle\'s old saloon. Rear-drive, slow, and secretly a great drifter.' },
  'taxi': { kit: 'car', label: 'Street cab', price: 450, eng: 4, grip: 4, arm: 8, weight: 1300, drive: 'fwd', blurb: 'Built to survive the city. Shrugs off contact others would wreck on.' },
  'suv-luxury': { kit: 'car', label: 'Rally SUV', price: 1100, eng: 6, grip: 5, arm: 8, weight: 1600, drive: 'awd', blurb: 'Heavy all-wheel-drive bruiser. Slow up hills, unstoppable in the rain.' },
  'police': { kit: 'car', label: 'Interceptor', price: 1800, eng: 8, grip: 6, arm: 7, weight: 1500, drive: 'rwd', blurb: 'A retired pursuit car. Big V8, heavy doors, and it slides like a dream.' },
  'suv': { kit: 'car', label: 'Trail SUV', price: 600, eng: 4, grip: 5, arm: 7, weight: 1550, drive: 'awd', blurb: 'Cheap, tough, all-wheel drive. Not fast, but snow and rain barely touch it.' },
  'speedster': { kit: 'toy', model: 'vehicle-speedster', label: 'Speedster', price: 3000, eng: 8, grip: 8, arm: 2, weight: 850, drive: 'rwd', blurb: 'A low roadster built for the touge. Sharp, light, unforgiving.' },
  'wedge': { kit: 'toy', model: 'vehicle-racer-low', label: 'Wedge GT', price: 1600, eng: 6, grip: 7, arm: 4, weight: 800, drive: 'rwd', blurb: 'An 80s doorstop with pop-up attitude. Featherlight and drifts on a whim.' },
  'formula': { kit: 'race', model: 'racer-red', label: 'Formula', price: 4200, eng: 9, grip: 9, arm: 1, weight: 700, drive: 'rwd', blurb: 'An open-wheel missile. Untouchable on grip, made of paper.' },
};
export const modelOf = (id) => [CARS[id].kit, CARS[id].model || id];
export const DRIVE_LABEL = { fwd: 'Front-drive', rwd: 'Rear-drive', awd: 'All-wheel drive' };
export const CAR_PARTS = [
  { key: 'eng', label: 'Engine', what: 'Top speed and acceleration; overtakes on straights' },
  { key: 'grip', label: 'Tires', what: 'Speed through bends; overtakes in bends' },
  { key: 'arm', label: 'Armour', what: 'Less damage from contact' },
];
export const DRIVER_SKILLS = [
  { key: 'rc', label: 'Racecraft', what: 'The biggest factor in every overtake' },
  { key: 'ctl', label: 'Control', what: 'Speed through bends; overtakes in bends' },
  { key: 'nrv', label: 'Nerve', what: 'Makes the Risk boost stronger' },
  { key: 'dft', label: 'Drift', what: 'Slide through hairpins and keep your speed' },
];
// Bolt-ons: each is bought per car. Weight changes are in kg.
export const MODS = {
  turbo: { label: 'Turbo', what: 'Harder acceleration out of bends, a little more top speed (two levels)', price: [260, 420], max: 2 },
  aero: { label: 'Rear spoiler', what: '+5% grip in bends, -3% top speed', price: [180], max: 1, kg: 10 },
  carbonHood: { label: 'Carbon hood', what: '-40 kg: quicker everywhere', price: [220], max: 1, kg: -40 },
  carbonRoof: { label: 'Carbon roof', what: '-30 kg, lower centre of gravity', price: [200], max: 1, kg: -30 },
  glow: { label: 'Underglow', what: 'Pure style. Best at night.', price: [120], max: 1 },
};
export const COMPOUNDS = { soft: 'Soft: most grip, wears fast', medium: 'Medium: balanced', hard: 'Hard: less grip, lasts' };
export const PAINTS = ['stock', '#e5484d', '#f08a3c', '#f5c542', '#7fd46a', '#3ec7c2', '#3b82f6', '#8b5cf6', '#ec4899', '#f2f2f5', '#2a2c35'];
export const GLOWS = ['#5ed3e0', '#ec4899', '#7fd46a', '#f5c542'];
export const SKILL_PRICE = { late_brake: 350, inside_line: 450, wall: 400, slip_master: 380, drift_king: 420, zone: 600 };
export const PRIZE = [300, 220, 160, 120, 90, 70, 50, 40, 30, 20];

const freshCar = () => ({ number: 0, decal: null, decalColor: '#f2f2f5', finish: 'gloss', tint: 0, spoilerType: 'a', flame: '#5ed3e0', eng: 0, grip: 0, arm: 0, damage: 0, turbo: 0, aero: 0, carbonHood: 0, carbonRoof: 0, glow: 0, glowColor: GLOWS[0], paint: 'stock', compound: 'medium' });
// Driving styles to start a profile with: stats, a signature skill, and a little cash.
export const ARCHETYPES = {
  balanced: { label: 'All-rounder', what: 'Even stats and $250 more to spend', stats: { rc: 4, ctl: 4, nrv: 4, dft: 3 }, skill: null, cash: 250 },
  racer: { label: 'Racecraft', what: 'Reads the race: Racecraft 6, starts with Slipstream Master', stats: { rc: 6, ctl: 4, nrv: 3, dft: 2 }, skill: 'slip_master', cash: 0 },
  drifter: { label: 'Drifter', what: 'Lives sideways: Drift 6, starts with Drift King', stats: { rc: 3, ctl: 4, nrv: 3, dft: 6 }, skill: 'drift_king', cash: 0 },
  brawler: { label: 'Brawler', what: 'Never backs down: Nerve 6, starts with Late Braker', stats: { rc: 4, ctl: 3, nrv: 6, dft: 2 }, skill: 'late_brake', cash: 0 },
  tactician: { label: 'Technician', what: 'Clean and precise: Control 6, starts with Inside Line', stats: { rc: 4, ctl: 6, nrv: 3, dft: 2 }, skill: 'inside_line', cash: 0 },
};
export function fresh(name = 'Driver', style = 'balanced', look = null) {
  const A = ARCHETYPES[style] || ARCHETYPES.balanced;
  const car = freshCar(); car.number = 2 + Math.floor(Math.random() * 97);
  return {
    style, look,
    cash: 400 + A.cash, races: 0, wins: 0, podiums: 0, fame: 0, seasons: 0, titles: 0, season: null, medals: [], records: {}, daily: '', extraPaints: [],
    driver: { name: S.cleanName(name) || 'Driver', ...A.stats },
    skills: { owned: A.skill ? [A.skill] : [], equipped: A.skill ? [A.skill] : [] },
    current: 'hatchback-sports',
    cars: { 'hatchback-sports': car },
  };
}
// Older saves are filled in with anything added since.
function upgradeSave(p) {
  p.driver = { dft: 3, ...p.driver };
  p.skills = p.skills || { owned: [], equipped: [] };
  p.fame = p.fame || 0; p.seasons = p.seasons || 0; p.titles = p.titles || 0; if (p.season === undefined) p.season = null;
  p.medals = p.medals || []; p.records = p.records || {}; p.daily = p.daily || ''; p.extraPaints = p.extraPaints || [];
  if (p.season && !p.season.map) p.season = null; // seasons from before the season map can't continue
  if (p.season) for (const id of Object.keys(p.season.perks)) if (id === 'bottle') { p.season.perks.launch = p.season.perks.bottle; delete p.season.perks.bottle; }
  for (const id of Object.keys(p.cars)) p.cars[id] = { ...freshCar(), ...p.cars[id] };
  return p;
}
// The profile being played, or null if there isn't one yet.
export function loadProfile() { const p = S.activeProfile(); return p ? upgradeSave(p) : null; }
export function saveProfile(p) { S.putProfile(p); }
export function createProfile(name, style, look) { return S.addProfile(fresh(name, style, look)); }
// Turn a transfer code into a new profile on this device (throws with a readable message).
export function importProfile(code) { return S.addProfile(upgradeSave(S.decodeSave(code))); }
export const transferCode = (p) => S.encodeSave(p);
export function renameProfile(p, name) { const n = S.cleanName(name); if (!n) return false; p.driver.name = n; saveProfile(p); return true; }

// ---- what the race uses ----
export function carWeight(p, id = p.current) {
  const c = p.cars[id];
  return CARS[id].weight + Object.entries(MODS).reduce((w, [k, m]) => w + (m.kg && c[k] ? m.kg : 0), 0);
}
export function carStats(p, id = p.current) {
  const base = CARS[id], up = p.cars[id] || freshCar();
  return { eng: Math.min(MAX_STAT, base.eng + up.eng), grip: Math.min(MAX_STAT, base.grip + up.grip), arm: Math.min(MAX_STAT, base.arm + up.arm) };
}
export function carStyle(p, id = p.current) {
  const c = p.cars[id];
  return { paint: c.paint, carbonHood: !!c.carbonHood, carbonRoof: !!c.carbonRoof, spoiler: !!c.aero, glow: c.glow ? c.glowColor : null, number: c.number || 0, decal: c.decal || null, decals: c.decals && c.decals.length ? c.decals : c.decal ? [c.decal] : [], numFont: c.numFont || 'italic', sticker: c.sticker || null, decalColor: c.decalColor || '#f2f2f5', finish: c.finish || 'gloss', tint: !!c.tint, spoilerType: c.spoilerType || 'a', flame: c.flame || '#5ed3e0', rims: c.rims || null };
}
export function playerEntrant(p) {
  const c = p.cars[p.current];
  return {
    name: p.driver.name, isPlayer: true, model: modelOf(p.current), ...p.driver, ...carStats(p),
    weight: carWeight(p), drive: CARS[p.current].drive, aero: c.aero, compound: c.compound, turbo: c.turbo, gearing: c.gearing || 'mid', susp: c.susp || 'mid',
    skills: [...p.skills.equipped], damage: c.damage, style: carStyle(p),
  };
}

// ---- prices ----
// Each level costs more than the last; better stats cost more to improve further.
export const upgradeCost = (p, part) => { const s = carStats(p)[part]; return s >= MAX_STAT ? null : 40 + 30 * s; };
export const trainCost = (p, skill) => { const s = p.driver[skill]; return s >= MAX_STAT ? null : 30 + 30 * s; };
export const repairCost = (p) => Math.ceil(p.cars[p.current].damage * 2.5);
export const modCost = (p, mod) => { const lvl = p.cars[p.current][mod] || 0, m = MODS[mod]; return lvl >= m.max ? null : m.price[lvl]; };

// ---- actions: each returns true if it happened ----
function spend(p, cost) { if (cost === null || cost > p.cash) return false; p.cash -= cost; return true; }
const car = (p) => p.cars[p.current];
export function upgrade(p, part) { if (!spend(p, upgradeCost(p, part))) return false; car(p)[part]++; saveProfile(p); return true; }
export function train(p, skill) { if (!spend(p, trainCost(p, skill))) return false; p.driver[skill]++; saveProfile(p); return true; }
export function repair(p) { const c = repairCost(p); if (!c || !spend(p, c)) return false; car(p).damage = 0; saveProfile(p); return true; }
export function buyMod(p, mod) { if (!spend(p, modCost(p, mod))) return false; car(p)[mod] = (car(p)[mod] || 0) + 1; saveProfile(p); return true; }
export function setPaint(p, paint) { car(p).paint = paint; saveProfile(p); return true; }
export function setGlowColor(p, color) { car(p).glowColor = color; saveProfile(p); return true; }
export const DECALS = { stripes: 'Twin stripes', flames: 'Flames', bolt: 'Lightning', checker: 'Checkers', sakura: 'Sakura', tiger: 'Tiger', gt: 'GT stripe', waves: 'Waves', sun: 'Rising sun' };
export const DECAL_COLORS = ['#f2f2f5', '#16171f', '#f5c542', '#5ed3e0', '#ec4899', '#e5484d'];
// Setup: free choices that suit some roads more than others.
export const SETUP = {
  gearing: { label: 'Gearing', def: 'mid', options: {
    short: { label: 'Short', what: 'Punchy out of bends and up hills; tops out sooner. Mountain passes.' },
    mid: { label: 'Balanced', what: 'A bit of both.' },
    long: { label: 'Long', what: 'Higher top speed, lazier out of bends. Highways and the city.' } } },
  susp: { label: 'Suspension', def: 'mid', options: {
    soft: { label: 'Soft', what: 'Forgiving: more grip in the wet and on ice and sand, less on dry tarmac.' },
    mid: { label: 'Road', what: 'Middle of the road.' },
    stiff: { label: 'Stiff', what: 'Sharp on dry tarmac, a handful in the wet.' } } },
};
export function setSetup(p, key, v) { if (!SETUP[key] || !SETUP[key].options[v]) return false; car(p)[key] = v; saveProfile(p); return true; }
export const FLAMES = ['#5ed3e0', '#f08a3c', '#ec4899', '#7fd46a', '#8b5cf6', '#f2f2f5'];
export function setFinish(p, f) { car(p).finish = f; saveProfile(p); return true; }
export function setTint(p) { car(p).tint = car(p).tint ? 0 : 1; saveProfile(p); return true; }
export function setSpoilerType(p, t) { car(p).spoilerType = t; saveProfile(p); return true; }
export const RIMS = ['#f2f2f5', '#16171f', '#f5c542', '#e5484d', '#5ed3e0', '#ec4899'];
export function setRims(p, c) { car(p).rims = c; saveProfile(p); return true; }
export function setFlame(p, c) { car(p).flame = c; saveProfile(p); return true; }
export function setNumber(p, n) { car(p).number = Math.max(0, Math.min(99, n | 0)); saveProfile(p); return true; }
export function setDecal(p, d) { car(p).decal = d === 'none' ? null : d; car(p).decals = d === 'none' ? [] : [d]; saveProfile(p); return true; }
// Stack liveries: tap one to add it on top (up to three), tap it again to peel it off.
export function toggleDecal(p, d) {
  const c = car(p), list = (c.decals && c.decals.length ? c.decals : c.decal ? [c.decal] : []).slice();
  if (d === 'none') list.length = 0; else if (list.includes(d)) list.splice(list.indexOf(d), 1); else { if (list.length >= 3) list.shift(); list.push(d); }
  c.decals = list; c.decal = list[0] || null; saveProfile(p); return true;
}
export const NUM_FONT_LABELS = { italic: 'Italic', block: 'Block', mono: 'Mono', round: 'Round' };
export function setNumFont(p, f) { car(p).numFont = f; saveProfile(p); return true; }
export const STICKER_LABELS = { kaze: 'Kaze Tires', ryu: 'Ryu Oil', neon: 'Neon Fizz', toge: 'Toge Works', hoshi: 'Hoshi Brakes', kumo: 'Kumo Racing' };
export function earnSticker(p) { // a sponsor you haven't got yet; null when you have them all
  p.stickers = p.stickers || []; const left = Object.keys(STICKER_LABELS).filter((k) => !p.stickers.includes(k));
  if (!left.length) return null; const k = left[Math.floor(Math.random() * left.length)]; p.stickers.push(k); saveProfile(p); return k;
}
export function setSticker(p, k) { car(p).sticker = k || null; saveProfile(p); return true; }
export function setDecalColor(p, c) { car(p).decalColor = c; saveProfile(p); return true; }
export function setCompound(p, compound) { car(p).compound = compound; saveProfile(p); return true; }
export function buyCar(p, id) {
  if (p.cars[id] || !spend(p, CARS[id].price)) return false;
  const prev = p.cars[p.current] || {}; // your number and livery follow you to the new car
  p.cars[id] = { ...freshCar(), number: prev.number || 0, decal: prev.decal || null, decalColor: prev.decalColor || '#f2f2f5' }; p.current = id; saveProfile(p); return true;
}
export function selectCar(p, id) { if (!p.cars[id]) return false; p.current = id; saveProfile(p); return true; }
export function buySkill(p, id) {
  if (p.skills.owned.includes(id) || !spend(p, SKILL_PRICE[id])) return false;
  p.skills.owned.push(id);
  if (p.skills.equipped.length < SKILL_SLOTS) p.skills.equipped.push(id);
  saveProfile(p); return true;
}
// Equip or unequip a skill you own. Returns false if both slots are full.
export function toggleSkill(p, id) {
  const eq = p.skills.equipped;
  if (eq.includes(id)) p.skills.equipped = eq.filter((s) => s !== id);
  else if (eq.length < SKILL_SLOTS && p.skills.owned.includes(id)) eq.push(id);
  else return false;
  saveProfile(p); return true;
}
export { SKILLS };

// After a race: prize money, record, and the damage the car comes back with.
export function recordRace(p, place, damage, wrecked, mul = 1) {
  const prize = wrecked ? 0 : Math.round((PRIZE[place - 1] || 0) * mul);
  p.cash += prize; p.races++;
  if (!wrecked && place === 1) p.wins++;
  if (!wrecked && place <= 3) p.podiums++;
  car(p).damage = Math.min(100, Math.round(wrecked ? Math.max(damage, 60) : damage));
  saveProfile(p);
  return prize;
}
// Rivals get tougher as you race more: their stats are rolled from this range.
export function rivalRange(p) { const tier = Math.min(4, Math.floor(p.races / 3)); return [3 + Math.floor(tier * 0.75), Math.min(9, 5 + tier)]; } // first races: 3–5

// ---- medals: one-off achievements, each worth a cash reward ----
// check(x): x = { place, wrecked, stats (the player's race stats), field, fastest, gained, season round info }
export const MEDALS = {
  first_win: { label: 'First Blood', what: 'Win a race', cash: 200, check: (x) => x.place === 1 },
  clean_win: { label: 'Spotless', what: 'Win without any contact', cash: 300, check: (x) => x.place === 1 && !(x.stats.contacts > 0) },
  from_back: { label: 'Charge from the Back', what: 'Gain 5 places in one race', cash: 250, check: (x) => x.gained >= 5 },
  five_passes: { label: 'Overtake Machine', what: '5 overtakes in one race', cash: 250, check: (x) => x.stats.passes >= 5 },
  wall: { label: 'Brick Wall', what: 'Block 3 attacks in one race', cash: 200, check: (x) => x.stats.defends >= 3 },
  fastest: { label: 'Purple Sector', what: 'Set the fastest lap', cash: 150, check: (x) => x.fastest },
  drifter: { label: 'Sideways', what: 'Drift 150 m in one race', cash: 150, check: (x) => x.stats.drift >= 150 },
  combo3: { label: 'Chain Reaction', what: 'A 3-overtake combo', cash: 200, check: (x) => x.combo >= 3 },
  rattle: { label: 'Mind Games', what: 'Make 2 rivals crack under pressure', cash: 150, check: (x) => x.rattled >= 2 },
  wet_win: { label: 'Rain Master', what: 'Win in the rain', cash: 250, check: (x) => x.place === 1 && x.weather === 'rain' },
  night_win: { label: 'Night Owl', what: 'Win at night', cash: 200, check: (x) => x.place === 1 && x.weather === 'night' },
  champion: { label: 'Champion', what: 'Win a season', cash: 1000, check: (x) => x.champion },
  daily: { label: 'Daily Grinder', what: 'Finish a daily challenge in the top 3', cash: 150, check: (x) => x.daily && x.place <= 3 },
  nemesis: { label: 'Giant Killer', what: 'Finish ahead of a nemesis', cash: 200, check: (x) => x.beatNemesis },
  duelist: { label: 'Duelist', what: 'Win a duel', cash: 250, check: (x) => x.duelWon },
  airtime: { label: 'Airtime', what: 'Take the jump twice in one race', cash: 150, check: (x) => (x.stats.jumps || 0) >= 2 },
  collector: { label: 'Collector', what: 'Own four cars', cash: 300, check: (x) => x.cars >= 4 },
  stylist: { label: 'Stylist', what: 'Race number, livery and a special finish on one car', cash: 100, check: (x) => x.styled },
  heat: { label: 'Feel the Heat', what: 'Win a season at Heat 1 or higher', cash: 800, check: (x) => x.champion && x.heat >= 1 },
  photo: { label: 'By a Nose', what: 'Win a photo finish', cash: 200, check: (x) => x.photoWin },
  touge: { label: 'Touge King', what: 'Win on the hairpin touge', cash: 250, check: (x) => x.place === 1 && x.course === 'touge' },
  tour: { label: 'Grand Tour', what: 'Win on six different kinds of road', cash: 500, check: (x) => (x.wonOn || 0) >= 6 },
  garage: { label: 'Car Nut', what: 'Own eight cars', cash: 600, check: (x) => x.cars >= 8 },
  survivor: { label: 'Survivor', what: 'Finish a race with over 60% damage', cash: 150, check: (x) => !x.wrecked && x.place < 99 && x.damage > 60 },
};
// Award any medals earned; returns the new ones.
export function awardMedals(p, x) {
  const got = Object.entries(MEDALS).filter(([id, m]) => !p.medals.includes(id) && m.check(x)).map(([id]) => id);
  for (const id of got) { p.medals.push(id); p.cash += MEDALS[id].cash; }
  if (got.length) saveProfile(p);
  return got;
}
