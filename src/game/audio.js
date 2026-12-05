// Sound: synthesized synthwave music (no audio files), Kenney sound effects, and an engine hum
// that follows your car's speed. Browsers only allow sound after a tap, so unlock() must be
// called from one (the title screen's "tap to start").

const SFX = ['click', 'confirm', 'error', 'back', 'coin', 'hit', 'wreck', 'pass', 'nitro', 'skill', 'win', 'finish', 'lose'];

// Two songs, written as chord progressions plus a few patterns. Notes are MIDI numbers.
const SONGS = {
  title: { // slow and big: Am – F – C – G, with a lead melody
    bpm: 92, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [45, 41, 48, 43],
    lead: [76, null, 74, 72, null, 69, null, 72, 74, null, 72, 69, null, 67, null, 64,
      72, null, 71, 69, null, 64, null, 67, 69, null, 67, 64, null, 62, 64, null],
    drums: 'half', intro: 4,
  },
  race: { // driving: Dm – Bb – F – C, sixteenth-note bass
    bpm: 128, chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], bass: [38, 34, 41, 36],
    lead: null, drums: 'four', intro: 2,
  },
  race2: { // brighter: Am – G – F – E, with a hook
    bpm: 132, chords: [[57, 60, 64], [55, 59, 62], [53, 57, 60], [52, 56, 59]], bass: [45, 43, 41, 40],
    lead: [81, null, 79, null, 76, null, 79, 81, null, 84, null, 83, 81, null, 79, null, 77, null, 76, null, 74, null, 76, 77, null, 80, null, 79, 76, null, null, null],
    drums: 'four', intro: 4,
  },
  night: { // night roads: Fm – Db – Ab – Eb, smoky lead
    bpm: 112, chords: [[53, 56, 60], [49, 53, 56], [56, 60, 63], [51, 55, 58]], bass: [41, 37, 44, 39],
    lead: [72, null, null, 75, null, 72, 70, null, 68, null, null, 70, null, 72, null, null, 75, null, 77, null, 75, null, 72, null, 70, null, 68, null, 67, null, null, null],
    drums: 'four', intro: 2,
  },
  duel: { // one on one: Em – C – D – B, fast and tense
    bpm: 144, chords: [[52, 55, 59], [48, 52, 55], [50, 54, 57], [47, 51, 54]], bass: [40, 36, 38, 35],
    lead: [76, 79, 83, null, 81, 79, 76, null, 76, 79, 84, null, 83, 81, 79, null, 74, 78, 81, null, 79, 78, 74, null, 75, 78, 83, null, 81, 78, 75, null],
    drums: 'four', intro: 1,
  },
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function createAudio() {
  let ctx = null, master, musicBus, sfxBus, delay, verb, engine = null;
  const buffers = new Map();
  const settings = { music: 0.6, sfx: 0.8, engine: true };
  let song = null, songName = null, nextBeat = 0, beat = 0;

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    musicBus = ctx.createGain(); sfxBus = ctx.createGain();
    // a little space: a feedback echo for the arpeggio and a generated reverb for pads
    delay = ctx.createDelay(1); const fb = ctx.createGain(); fb.gain.value = 0.32; delay.connect(fb); fb.connect(delay);
    const dOut = ctx.createGain(); dOut.gain.value = 0.35; delay.connect(dOut); dOut.connect(musicBus);
    verb = ctx.createConvolver(); verb.buffer = impulse(2.6); const vOut = ctx.createGain(); vOut.gain.value = 0.5; verb.connect(vOut); vOut.connect(musicBus);
    musicBus.connect(master); sfxBus.connect(master);
    applyVolumes();
    for (const name of SFX) load(name);
    setInterval(schedule, 25);
  }
  function impulse(secs) {
    const len = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    return b;
  }
  async function load(name) {
    try {
      const res = await fetch(`assets/audio/${name}.m4a`);
      buffers.set(name, await ctx.decodeAudioData(await res.arrayBuffer()));
    } catch { /* a browser that can't decode AAC just stays quiet for this sound */ }
  }
  function applyVolumes() {
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(settings.music * 0.55, ctx.currentTime, 0.1);
    sfxBus.gain.setTargetAtTime(settings.sfx, ctx.currentTime, 0.05);
  }
  function setVolumes(s) { Object.assign(settings, s); applyVolumes(); if (!settings.engine) engineOff(); }

  // ---- sound effects ----
  function play(name, { volume = 1, rate = 1 } = {}) {
    if (!ctx || !buffers.has(name)) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buffers.get(name); src.playbackRate.value = rate; g.gain.value = volume;
    src.connect(g); g.connect(sfxBus); src.start();
  }
  // short synthesized beep, for the countdown
  function beep(freq, len = 0.12, vol = 0.4) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + len + 0.02);
  }

  // ---- engine hum: two detuned saws through a filter, pitch follows speed ----
  // Each car has a voice: pitch, second-oscillator interval, waveforms, filter brightness, gear length, and a lope
  const VOICES = {
    std: { pitch: 1, ratio: 1.51, w: ['sawtooth', 'sawtooth'], bright: 1, gear: 9, lope: 0 },
    v8: { pitch: 0.62, ratio: 0.5, w: ['sawtooth', 'square'], bright: 0.7, gear: 11, lope: 0.35 }, // a lumpy V8 rumble
    scream: { pitch: 1.7, ratio: 2.0, w: ['sawtooth', 'sawtooth'], bright: 1.6, gear: 13, lope: 0 }, // a high race scream
    buzz: { pitch: 1.2, ratio: 1.5, w: ['square', 'sawtooth'], bright: 1.15, gear: 8, lope: 0 }, // a buzzy little four
  };
  function engineOn(voice = 'std') {
    if (!ctx || engine || !settings.engine) return;
    const v = VOICES[voice] || VOICES.std;
    const g = ctx.createGain(); g.gain.value = 0; g.connect(sfxBus);
    const lope = ctx.createGain(); lope.gain.value = 1; lope.connect(g);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.connect(lope);
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); [o1.type, o2.type] = v.w;
    o1.connect(f); o2.connect(f); o1.start(); o2.start();
    let lfo = null;
    if (v.lope) { lfo = ctx.createOscillator(); const lg = ctx.createGain(); lfo.frequency.value = 7; lg.gain.value = v.lope; lfo.connect(lg); lg.connect(lope.gain); lfo.start(); }
    engine = { g, f, o1, o2, lfo, v };
  }
  function engineOff() { if (!engine) return; const e = engine; engine = null; e.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1); setTimeout(() => { e.o1.stop(); e.o2.stop(); if (e.lfo) e.lfo.stop(); }, 400); }
  function engineUpdate(speed, nitro) { // speed in m/s
    if (!engine) return;
    const v = engine.v, t = ctx.currentTime, rpm = (45 + (speed % v.gear) * 9 + speed * 2.2) * v.pitch; // the modulo fakes gear changes
    engine.o1.frequency.setTargetAtTime(rpm, t, 0.05); engine.o2.frequency.setTargetAtTime(rpm * v.ratio, t, 0.05);
    if (engine.lfo) engine.lfo.frequency.setTargetAtTime(5 + speed * 0.4, t, 0.1);
    engine.f.frequency.setTargetAtTime((300 + speed * 30 + (nitro ? 900 : 0)) * v.bright, t, 0.05);
    engine.g.gain.setTargetAtTime(0.05 + Math.min(0.07, speed * 0.003), t, 0.1);
  }

  // ---- racing noises, synthesized: tire screech, pass whoosh, crowd ----
  let noiseBuf = null, screechNode = null;
  const noiseBuffer = () => { if (noiseBuf) return noiseBuf; noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return noiseBuf; };
  function screech(level) { // 0..1, while the player's car is sliding
    if (!ctx) return;
    if (!screechNode && level > 0) {
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(); src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 6;
      const g = ctx.createGain(); g.gain.value = 0; src.connect(f); f.connect(g); g.connect(sfxBus); src.start();
      screechNode = { src, f, g };
    }
    if (screechNode) {
      const t = ctx.currentTime; screechNode.g.gain.setTargetAtTime(level * 0.09, t, 0.06); screechNode.f.frequency.setTargetAtTime(1900 + level * 900, t, 0.1);
      if (level <= 0 && screechNode.g.gain.value < 0.002) { screechNode.src.stop(); screechNode = null; }
    }
  }
  function whoosh(vol = 0.35) {
    if (!ctx) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = noiseBuffer();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.25); f.frequency.exponentialRampToValueAtTime(600, t + 0.55);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.2); g.gain.linearRampToValueAtTime(0, t + 0.6);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t); src.stop(t + 0.65);
  }
  function cheer(secs = 2.2, vol = 0.18) { // a crowd: filtered noise that swells and wobbles
    if (!ctx) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = noiseBuffer(); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.4); g.gain.setValueAtTime(vol, t + secs - 0.8); g.gain.linearRampToValueAtTime(0, t + secs);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5.5; lg.gain.value = vol * 0.35; lfo.connect(lg); lg.connect(g.gain); lfo.start(t); lfo.stop(t + secs);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t); src.stop(t + secs);
  }
  // ---- ambience: a soft bed under the race (birds, crickets, wind), called every frame ----
  let ambKind = null, ambT = 0, wind = null;
  function ambience(kind, dt) {
    if (!ctx) return;
    if (kind !== ambKind) { // wind is a steady bed; the rest are one-shots
      ambKind = kind;
      if (wind) { wind.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4); wind.src.stop(ctx.currentTime + 2); wind = null; }
      if (kind === 'wind') {
        const src = ctx.createBufferSource(); src.buffer = noiseBuffer(); src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; const g = ctx.createGain(); g.gain.value = 0;
        const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.13; lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
        src.connect(f); f.connect(g); g.connect(sfxBus); src.start(); g.gain.setTargetAtTime(0.05, ctx.currentTime, 1.5); wind = { src, g };
      }
    }
    if (kind !== 'birds' && kind !== 'crickets') return;
    ambT -= dt; if (ambT > 0) return;
    const t = ctx.currentTime;
    if (kind === 'birds') { // a two- or three-note chirp, somewhere off to one side
      ambT = 1.5 + Math.random() * 4;
      const o = ctx.createOscillator(), g = ctx.createGain(), pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
      const base = 2400 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 2);
      g.gain.setValueAtTime(0, t);
      for (let k = 0; k < n; k++) { const s = t + k * 0.11; o.frequency.setValueAtTime(base * (1 + k * 0.12), s); o.frequency.exponentialRampToValueAtTime(base * (1.35 + k * 0.1), s + 0.07); g.gain.linearRampToValueAtTime(0.025, s + 0.01); g.gain.linearRampToValueAtTime(0, s + 0.08); }
      o.connect(g); g.connect(pan); pan.connect(sfxBus); o.start(t); o.stop(t + n * 0.11 + 0.1);
    } else { // crickets: a quick pulsed trill
      ambT = 0.7 + Math.random() * 1.2;
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 4300 + Math.random() * 500;
      g.gain.setValueAtTime(0, t); for (let k = 0; k < 4; k++) { g.gain.linearRampToValueAtTime(0.012, t + k * 0.05 + 0.01); g.gain.linearRampToValueAtTime(0, t + k * 0.05 + 0.035); }
      o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.25);
    }
  }
  // ---- music ----
  function music(name) {
    if (songName === name) return;
    songName = name; song = name ? SONGS[name] : null;
    if (!ctx) return;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0, ctx.currentTime);
    musicBus.gain.linearRampToValueAtTime(settings.music * 0.55, ctx.currentTime + 1.2);
    nextBeat = ctx.currentTime + 0.1; beat = 0;
  }
  // schedules notes a little ahead of time, one sixteenth note at a time
  function schedule() {
    if (!ctx || !song) return;
    const sixteenth = 60 / song.bpm / 4;
    while (nextBeat < ctx.currentTime + 0.15) { playStep(beat, nextBeat, sixteenth); nextBeat += sixteenth; beat++; }
  }
  function playStep(step, t, s16) {
    const bar = Math.floor(step / 16), inBar = step % 16, ci = bar % 4, chord = song.chords[ci];
    const full = bar >= song.intro;
    if (inBar === 0) pad(chord, t, s16 * 16);
    // bass: eighths in the title song, sixteenths in the race song
    if (song.drums === 'four' || inBar % 2 === 0) bass(song.bass[ci] + (inBar % 4 === 2 && song.drums === 'four' ? 12 : 0), t, s16 * (song.drums === 'four' ? 0.9 : 1.8));
    // arpeggio over the chord, up two octaves
    const arpNotes = [chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[1] + 24];
    if (full || song.drums === 'four') arp(arpNotes[inBar % 4], t, s16 * 0.9);
    if (full) drums(inBar, t, song.drums);
    if (full && song.lead) { const n = song.lead[(step / 2 | 0) % song.lead.length]; if (inBar % 2 === 0 && n) lead(n, t, s16 * 2.6); }
  }
  function voice(type, freq, t, len, vol, { cutoff = 2000, attack = 0.01, release = 0.1, dest = musicBus, detune = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    f.type = 'lowpass'; f.frequency.value = cutoff;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, len - release)); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(f); f.connect(g); g.connect(dest);
    o.start(t); o.stop(t + len + 0.05);
    return g;
  }
  function pad(chord, t, len) {
    for (const n of chord) for (const d of [-9, 9]) {
      const g = voice('sawtooth', hz(n), t, len, 0.035, { cutoff: 1100, attack: 0.5, release: 0.6, detune: d });
      g.connect(verb);
    }
  }
  function bass(n, t, len) { voice('sawtooth', hz(n), t, len, 0.16, { cutoff: 520, attack: 0.005, release: 0.05 }); }
  function arp(n, t, len) { const g = voice('square', hz(n), t, len, 0.035, { cutoff: 2600, release: 0.04 }); g.connect(delay); }
  function lead(n, t, len) {
    const g = voice('sawtooth', hz(n), t, len, 0.07, { cutoff: 3200, attack: 0.03, release: 0.15, detune: 6 });
    g.connect(verb); g.connect(delay);
  }
  function drums(i, t, style) {
    const kick = style === 'four' ? i % 4 === 0 : i === 0 || i === 10;
    const snare = style === 'four' ? i === 4 || i === 12 : i === 8;
    if (kick) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.32);
    }
    if (snare) { noise(t, 0.18, 0.22, 'bandpass', 1800).connect(verb); }
    if (i % 2 === 0 || style === 'four') noise(t, 0.04, style === 'four' ? 0.05 : 0.04, 'highpass', 7000);
  }
  function noise(t, len, vol, type, freq) {
    noiseBuffer();
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f); f.connect(g); g.connect(musicBus); src.start(t); src.stop(t + len + 0.02);
    return g;
  }

  // pause everything while the page is hidden (phone locked, app switched)
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });
  return { unlock, play, beep, music, ambience, setVolumes, engineOn, engineOff, engineUpdate, screech, whoosh, cheer, get unlocked() { return !!ctx; } };
}
