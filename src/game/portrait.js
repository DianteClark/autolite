// Anime-style driver portraits, drawn as SVG from a seed (so every driver always looks the same).
// Original style: pointed chin, big eyes with highlights, spiky or swept hair, a racing jacket.
// No DOM needed: returns an SVG string.

function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rand(seed) { let s = seed || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export const SKIN = ['#fde3cf', '#f6d2b8', '#eabf9c', '#d9a37f', '#b67c58', '#8c5a3c'];
export const HAIR = ['#1b1c22', '#2b2f3d', '#5b3a26', '#a0632f', '#e2b04a', '#f0e6d2', '#c23b4f', '#4a6fd6', '#7a4fd0', '#2fa39a', '#e86aa6', '#d0d4dc'];
export const EYES = ['#3b6fd6', '#5a3a22', '#2f8f6a', '#b8432f', '#7a4fd0', '#d09a2a', '#2a2c35'];
export const BROWS = ['fierce', 'calm', 'raised'];
export const MOUTHS = ['smirk', 'line', 'grin', 'open'];
export const JACKETS = ['#e5484d', '#3b82f6', '#f5c542', '#2a2c35', '#7fd46a', '#ec4899', '#f2f2f5', '#8b5cf6'];
export const HAIR_STYLES = ['spiky', 'swept', 'bob', 'long', 'pony', 'short', 'mohawk', 'buns'];
// Every named driver's gender, so faces match names. Anyone else gets one from their seed.
export const GENDER = {
  Reina: 'f', Mika: 'f', Yuna: 'f', Violet: 'f', Kiwi: 'f', Nova: 'f', Juno: 'f', Coral: 'f', Lumen: 'f',
  Kaito: 'm', Ryuji: 'm', Takeshi: 'm', Brick: 'm', Ghost: 'm', Rook: 'm', Blaze: 'm', Moss: 'm', Pike: 'm', Zed: 'm', Ash: 'm',
  Akane: 'f', Luna: 'f', Sora: 'f', Kenji: 'm', Hana: 'f', Rin: 'f', Emi: 'f', Ivy: 'f', Sasha: 'f', Haruki: 'm', Jin: 'm', Daichi: 'm', Haru: 'm', Dex: 'm', Rocco: 'm', Vince: 'm', Kenta: 'm', Marco: 'm',
  Aya: 'f', Mei: 'f', Yuki: 'f', Nadia: 'f', Tess: 'f', Zara: 'f', Kiko: 'f', Riku: 'm', Shin: 'm', Leon: 'm', Taro: 'm', Gus: 'm', Bo: 'm', Tomo: 'm',
};
const HAIR_F = ['long', 'bob', 'pony', 'buns', 'long', 'pony'], HAIR_M = ['spiky', 'short', 'mohawk', 'swept', 'spiky', 'short'];
const EXTRA_F = ['none', 'none', 'none', 'earring', 'earring', 'headband', 'glasses'], EXTRA_M = ['none', 'none', 'none', 'headband', 'glasses', 'scar', 'shades', 'bandage'];
// The nemeses have signature looks.
const SIGNATURE = {
  Kaito: { hair: '#f0e6d2', hairStyle: 'spiky', eyes: '#3b6fd6', extra: 'none', brows: 'fierce', mouth: 'smirk', jacket: '#f2f2f5' },
  Reina: { hair: '#d0d4dc', hairStyle: 'long', eyes: '#7a4fd0', extra: 'earring', brows: 'calm', mouth: 'smirk', jacket: '#8b5cf6' },
  Ryuji: { hair: '#1b1c22', hairStyle: 'short', eyes: '#5a3a22', extra: 'scar', brows: 'fierce', mouth: 'line', jacket: '#2a2c35' },
  Mika: { hair: '#e86aa6', hairStyle: 'pony', eyes: '#2f8f6a', extra: 'none', brows: 'raised', mouth: 'grin', jacket: '#ec4899' },
  Takeshi: { hair: '#a0632f', hairStyle: 'spiky', eyes: '#d09a2a', extra: 'headband', brows: 'fierce', mouth: 'grin', jacket: '#e5484d' },
  Yuna: { hair: '#2fa39a', hairStyle: 'buns', eyes: '#3b6fd6', extra: 'none', brows: 'calm', mouth: 'line', jacket: '#3ec7c2' },
  Haruki: { hair: '#2b2f3d', hairStyle: 'swept', eyes: '#b8432f', extra: 'shades', brows: 'fierce', mouth: 'smirk', jacket: '#2a2c35' },
  Akane: { hair: '#c23b4f', hairStyle: 'long', eyes: '#b8432f', extra: 'none', brows: 'fierce', mouth: 'line', jacket: '#e5484d' },
  Jin: { hair: '#4a6fd6', hairStyle: 'short', eyes: '#2a2c35', extra: 'glasses', brows: 'calm', mouth: 'line', jacket: '#3b82f6' },
  Kenji: { hair: '#b8bcc6', hairStyle: 'swept', eyes: '#5a3a22', extra: 'scar', brows: 'calm', mouth: 'smirk', jacket: '#3f7a3a' },
  Sora: { hair: '#2b2f3d', hairStyle: 'pony', eyes: '#d09a2a', extra: 'headband', brows: 'raised', mouth: 'grin', jacket: '#f5c542' },
  Luna: { hair: '#f0e6d2', hairStyle: 'bob', eyes: '#7a4fd0', extra: 'earring', brows: 'raised', mouth: 'smirk', jacket: '#8b5cf6' },
};
export const EXTRAS = ['none', 'headband', 'glasses', 'scar', 'earring', 'shades', 'bandage'];

// Look parameters for a seed; `over` lets the player's chosen look override any of them.
// Common first names, so a player who types their own gets a matching face by default
const NAMES_F = 'akiko ami aiko asuka ayaka chiaki chika eri hikari hina hitomi kana kaori kasumi kei keiko kumiko mai mako mana mari mayu megumi miki mio misaki mizuki momo nana nao natsuki noriko rei rika risa saki sakura sayaka shiori sumire tomoko yoko yui yuko yumi '
  + 'alice amy anna ava bella chloe claire ella emma eva grace hannah isabella jade jasmine jess jessica julia kate katie kayla laura lily lisa lucy maria maya mia molly nina olivia rachel rose ruby sara sarah sofia sophie zoe aaliyah destiny jada kiara nia tiana imani',
  NAMES_M = 'akira bunta daiki go hayato hiro hiroshi ichiro itsuki iori kazuki keisuke kenji koji makoto masa naoki ren ryo ryosuke ryu satoshi shinji shota sho sora soichi taiga takumi takuya tatsuya tomo toshi yamato yuto yusuke yuji wataru '
  + 'adam alex ben brandon carlos chris daniel david dante diante deandre dre drew eli eric ethan jack jake james jason jay jordan josh kevin kyle leo liam lucas luke malik marcus mason matt max mike nate noah omar ryan sam sean tony tyler will';
const GUESS = {}; NAMES_F.split(' ').forEach((n) => { GUESS[n] = 'f'; }); NAMES_M.split(' ').forEach((n) => { GUESS[n] = 'm'; });
export const genderOfName = (name) => GENDER[name] || GUESS[String(name).trim().toLowerCase()] || null;
export function lookFor(seed, over = {}) {
  const r = rand(hash(seed));
  const p = (a) => a[Math.floor(r() * a.length)];
  const gender = over.gender || GENDER[seed] || (r() < 0.5 ? 'f' : 'm');
  const F = gender === 'f';
  return {
    gender, skin: p(SKIN), hair: p(HAIR), hairStyle: p(F ? HAIR_F : HAIR_M), eyes: p(EYES), extra: p(F ? EXTRA_F : EXTRA_M),
    brows: r() < 0.5 ? 'fierce' : r() < 0.5 ? 'calm' : 'raised', mouth: p(MOUTHS), jacket: p(JACKETS),
    ...(SIGNATURE[seed] || {}), ...over,
  };
}

let uid = 0;
export function portraitSVG(seed, over = {}, size = 96) {
  const L = lookFor(seed, over), id = 'pg' + (uid++), F = L.gender === 'f';
  const dark = shade(L.hair, -0.35), skinShade = shade(L.skin, -0.12);
  const parts = [];
  // background
  parts.push(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(L.jacket, 0.35)}"/><stop offset="1" stop-color="${shade(L.jacket, -0.45)}"/></linearGradient></defs>`);
  parts.push(`<rect width="100" height="100" rx="18" fill="url(#${id})"/>`);
  parts.push(`<path d="M8 100 L22 56 L50 50 L78 56 L92 100 Z" fill="#ffffff22"/>`); // speed streak
  // hair behind the head (long styles)
  if (L.hairStyle === 'long') parts.push(`<path d="M24 38 Q20 80 30 92 L70 92 Q80 80 76 38 Z" fill="${dark}"/>`);
  if (L.hairStyle === 'buns') parts.push(`<circle cx="28" cy="24" r="9" fill="${L.hair}"/><circle cx="72" cy="24" r="9" fill="${L.hair}"/><circle cx="28" cy="24" r="9" fill="none" stroke="${dark}" stroke-width="1.2"/><circle cx="72" cy="24" r="9" fill="none" stroke="${dark}" stroke-width="1.2"/>`);
  if (L.hairStyle === 'pony') parts.push(`<path d="M70 30 Q90 40 84 70 Q80 58 72 50 Z" fill="${dark}"/>`);
  // shoulders and jacket with a collar stripe
  parts.push(`<path d="M14 100 Q16 80 34 76 L50 84 L66 76 Q84 80 86 100 Z" fill="${L.jacket}"/>`);
  parts.push(`<path d="M34 76 L50 92 L66 76 L62 74 L50 86 L38 74 Z" fill="${shade(L.jacket, -0.3)}"/>`);
  parts.push(`<rect x="44" y="66" width="12" height="14" fill="${skinShade}"/>`);
  // face: pointed anime chin
  parts.push(F ? `<path d="M31 40 Q30 62 41 72 Q47 78.5 50 79.5 Q53 78.5 59 72 Q70 62 69 40 Q69 22 50 22 Q31 22 31 40 Z" fill="${L.skin}"/>`
    : `<path d="M29 40 Q29 64 38 73 Q45 79 50 79.5 Q55 79 62 73 Q71 64 71 40 Q71 22 50 22 Q29 22 29 40 Z" fill="${L.skin}"/>`);
  parts.push(`<path d="M30 52 Q32 64 40 72 Q47 79 50 80 Q42 74 36 62 Z" fill="${skinShade}" opacity="0.5"/>`);
  // ears
  parts.push(`<ellipse cx="29.5" cy="50" rx="3" ry="5" fill="${skinShade}"/><ellipse cx="70.5" cy="50" rx="3" ry="5" fill="${skinShade}"/>`);
  // eyes: big, with iris, pupil and two highlights
  const eye = (cx, flip) => {
    const s = flip ? -1 : 1;
    return `<path d="M${cx - 7} 51 Q${cx} 44 ${cx + 7} 50 Q${cx + 6} 57 ${cx} 57.5 Q${cx - 6} 57 ${cx - 7} 51 Z" fill="#ffffff"/>` +
      `<ellipse cx="${cx + s * 0.5}" cy="52.5" rx="3.6" ry="4.6" fill="${L.eyes}"/>` +
      `<ellipse cx="${cx + s * 0.5}" cy="53.5" rx="1.7" ry="2.4" fill="#111"/>` +
      `<circle cx="${cx + s * 0.5 - 1.3}" cy="50.6" r="1.3" fill="#fff"/><circle cx="${cx + s * 0.5 + 1.4}" cy="55" r="0.6" fill="#fff"/>` +
      `<path d="M${cx - 7.5} 50.5 Q${cx} 43 ${cx + 7.5} 49.5" stroke="#1a1a20" stroke-width="${F ? 2.6 : 1.8}" fill="none" stroke-linecap="round"/>` +
      (F ? `<path d="M${cx + s * 7.2} ${50 - (flip ? 1 : 0)} l${s * 2.6} -2.4 M${cx + s * 6} ${48} l${s * 2} -2.6" stroke="#1a1a20" stroke-width="1.4" stroke-linecap="round"/>` : '');
  };
  parts.push(eye(41, false), eye(59, true));
  // brows
  const brow = { fierce: ['M34 44 L46 47', 'M66 44 L54 47'], calm: ['M34 44 Q40 42 46 44', 'M54 44 Q60 42 66 44'], raised: ['M34 42 Q40 39 46 42', 'M54 42 Q60 39 66 42'] }[L.brows];
  const bw = F ? 1.5 : 2.8;
  parts.push(`<g transform="translate(0 ${F ? -1.5 : 0})"><path d="${brow[0]}" stroke="${dark}" stroke-width="${bw}" stroke-linecap="round" fill="none"/><path d="${brow[1]}" stroke="${dark}" stroke-width="${bw}" stroke-linecap="round" fill="none"/></g>`);
  // nose and mouth
  parts.push(`<path d="M50 58 L48.5 63 L51 63" stroke="${shade(L.skin, -0.3)}" stroke-width="1" fill="none"/>`);
  const mouth = { smirk: 'M45 69 Q50 70 55 67', line: 'M46 69 L54 69', grin: 'M44 67 Q50 73 56 67', open: 'M46 68 Q50 72 54 68 Q50 70.5 46 68' }[L.mouth];
  parts.push(`<path d="${mouth}" stroke="${F ? '#c2566a' : '#6a3030'}" stroke-width="${F ? 1.8 : 1.4}" fill="${L.mouth === 'open' || L.mouth === 'grin' ? '#7a3434' : 'none'}" stroke-linecap="round"/>`);
  if (F) parts.push(`<ellipse cx="37" cy="62" rx="3.5" ry="1.6" fill="#f08a9a" opacity="0.45"/><ellipse cx="63" cy="62" rx="3.5" ry="1.6" fill="#f08a9a" opacity="0.45"/>`);
  // extras under the hair
  if (L.extra === 'scar') parts.push(`<path d="M62 44 L66 56 M61 48 L66 47 M62 52 L67 51" stroke="#a04a4a" stroke-width="1.1"/>`);
  if (L.extra === 'bandage') parts.push(`<rect x="36" y="59" width="9" height="4" rx="1" fill="#f4e7d0" transform="rotate(-18 40 61)"/>`);
  if (L.extra === 'earring') parts.push(`<circle cx="70" cy="56" r="1.6" fill="#f5c542"/>`);
  // front hair
  const H = {
    spiky: `M26 46 L24 26 L33 31 L33 14 L43 24 L50 8 L57 24 L67 14 L67 31 L76 26 L74 46 L68 32 L62 42 L56 30 L50 42 L44 30 L38 42 L32 32 Z`,
    swept: `M27 48 Q24 18 52 16 Q78 16 74 46 L70 36 Q64 30 52 34 Q44 37 38 46 L36 36 Q32 40 30 50 Z`,
    bob: `M26 60 Q22 20 50 18 Q78 20 74 60 L69 58 L68 38 Q60 34 54 40 L50 34 L46 40 Q40 34 32 38 L31 58 Z`,
    long: `M27 56 Q22 18 50 17 Q78 18 73 56 L68 40 Q62 32 55 38 L50 31 L45 38 Q38 32 32 40 Z`,
    pony: `M28 46 Q25 18 50 18 Q75 18 72 46 L66 34 L58 38 L50 30 L42 38 L34 34 Z`,
    short: `M29 44 Q28 20 50 19 Q72 20 71 44 L67 34 Q58 28 50 32 Q42 28 33 34 Z`,
    buns: `M28 50 Q25 20 50 19 Q75 20 72 50 L68 38 Q60 32 54 38 L50 32 L46 38 Q40 32 32 38 Z`,
    mohawk: `M30 40 Q30 28 50 26 Q70 28 70 40 Q60 34 50 35 Q40 34 30 40 Z M44 30 L46 8 L50 14 L54 6 L56 30 Z`,
  }[L.hairStyle];
  parts.push(`<path d="${H}" fill="${L.hair}"/>`);
  parts.push(`<path d="${H}" fill="none" stroke="${dark}" stroke-width="1.2" stroke-linejoin="round"/>`);
  parts.push(`<path d="M40 22 Q46 19 52 21" stroke="#ffffff66" stroke-width="2" fill="none" stroke-linecap="round"/>`); // hair shine
  if (L.extra === 'headband') parts.push(`<path d="M28 38 Q50 30 72 38 L72 42 Q50 34 28 42 Z" fill="#e5484d"/><path d="M72 40 L82 36 L80 44 Z" fill="#e5484d"/>`);
  if (L.extra === 'glasses') parts.push(`<g fill="none" stroke="#1a1a20" stroke-width="1.6"><rect x="33" y="47" width="15" height="10" rx="3"/><rect x="52" y="47" width="15" height="10" rx="3"/><path d="M48 51 L52 51"/></g>`);
  if (L.extra === 'shades') parts.push(`<path d="M32 47 L48 47 L46 56 L35 56 Z M52 47 L68 47 L65 56 L54 56 Z" fill="#16171f"/><path d="M48 49 L52 49" stroke="#16171f" stroke-width="1.6"/><path d="M35 49 L40 49" stroke="#ffffff55" stroke-width="1.2"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${parts.join('')}</svg>`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.max(0, Math.min(255, Math.round(amt > 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return '#' + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
}
