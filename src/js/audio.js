// WebAudio Sfx and generative Music.
'use strict';
/* ============================================================
   Sound (WebAudio, started from a click)
   ============================================================ */
const Sfx = {
  // Everything is synthesised: looping layers (mountain wind, speed rush, snow glide, powder, edge scrape, spin whoosh,
  // rail and box grinds, lift motor) mixed by update() each frame, plus one-shots for pops, landings, bails and the UI.
  ctx: null, on: true, railKind: 'rail',
  init() {
    if (this.ctx) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)(), sr = ctx.sampleRate;
      const noise = (secs, brown) => { const b = ctx.createBuffer(1, sr * secs, sr), d = b.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } return b; };
      this.buf = noise(2); this.brown = noise(4, true);
      const master = ctx.createGain(); master.gain.value = SFX_BASE * S.volMaster * S.volSfx;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = .004; comp.release.value = .2;
      master.connect(comp); comp.connect(ctx.destination);
      // open mountain air: a short generated reverb that the one-shots send into
      const ir = ctx.createBuffer(2, sr * 1.8, sr);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
      const verb = ctx.createConvolver(); verb.buffer = ir; const vlp = ctx.createBiquadFilter(); vlp.type = 'lowpass'; vlp.frequency.value = 4500; const vret = ctx.createGain(); vret.gain.value = .24;
      verb.connect(vlp); vlp.connect(vret); vret.connect(master);
      this.ctx = ctx; this.master = master; this.verb = verb;
      const filt = (type, f, Q = .7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; return n; };
      // texture: random amplitude wobble (slow gusts or fast crunchy grain) on a layer
      const texture = (fc, amt) => { // slow textures play the noise slowed down so the loop doesn't repeat audibly
        const g = ctx.createGain(); g.gain.value = 1; const s = ctx.createBufferSource(), rate = fc < 3 ? .08 : 1; s.buffer = this.buf; s.loop = true; s.playbackRate.value = rate;
        const lp = filt('lowpass', fc, .5), d = ctx.createGain(); d.gain.value = amt / (.577 * Math.sqrt(2 * fc / (sr * rate))); s.connect(lp); lp.connect(d); d.connect(g.gain); s.start(0, Math.random() * 2); return g; };
      const layer = (buf, chain) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; let head = s; for (const n of chain) { head.connect(n); head = n; } const lvl = ctx.createGain(); lvl.gain.value = 0; head.connect(lvl); lvl.connect(master); s.start(0, Math.random() * (buf.duration - .1)); return lvl; };
      const L = this.L = {};
      L.amb = layer(this.brown, [filt('lowpass', 520), texture(.35, .55)]);                                   // the mountain's own wind, in gusts
      L.rushF = filt('bandpass', 400, .6); L.rush = layer(this.buf, [L.rushF]);                              // wind past your ears
      L.glideF = filt('bandpass', 1600, .55); L.glide = layer(this.buf, [L.glideF, texture(38, .5)]);         // base hissing over groomed snow
      L.powder = layer(this.brown, [filt('lowpass', 950), texture(11, .35)]);                                // deep soft rush in powder
      L.scrapeF = filt('bandpass', 3200, 1.3); L.scrape = layer(this.buf, [filt('highpass', 1800), L.scrapeF, texture(17, .65)]); // edge scrape and skid chatter
      L.whooshF = filt('bandpass', 500, 1.6); L.whoosh = layer(this.buf, [L.whooshF]);                       // air rushing past a fast spin
      const ring = ctx.createGain(); for (const [f, a] of [[1870, 1], [2960, .7], [4420, .45], [7300, .25]]) { const bp = filt('bandpass', f, 22), g = ctx.createGain(); g.gain.value = a * 3; bp.connect(g); g.connect(ring); L['m' + f] = bp; }
      { const s = ctx.createBufferSource(); s.buffer = this.buf; s.loop = true; for (const f of [1870, 2960, 4420, 7300]) s.connect(L['m' + f]); const tx = texture(42, .35); ring.connect(tx); L.metal = ctx.createGain(); L.metal.gain.value = 0; tx.connect(L.metal); L.metal.connect(master); s.start(); }
      L.boxG = layer(this.buf, [filt('bandpass', 760, 2.2), filt('lowpass', 2400), texture(24, .55)]);      // plastic and wood boxes
      const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 62; const hf = filt('lowpass', 220); L.hum = ctx.createGain(); L.hum.gain.value = 0; hum.connect(hf); hf.connect(L.hum); L.hum.connect(master); hum.start();
      const wh = ctx.createOscillator(); wh.frequency.value = 182; L.whine = ctx.createGain(); L.whine.gain.value = 0; wh.connect(L.whine); L.whine.connect(master); wh.start(); // cable sheave whine
    } catch (e) { this.ctx = null; }
  },
  update(speed, air, carve, grind, surface = 'groomed', lift = false, spin = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime, on = this.on ? 1 : 0, L = this.L;
    const set = (g, v, tc = .08) => g.gain.setTargetAtTime(on * v, t, tc);
    const sp = Math.min(1, speed / 25), ground = !air && !grind && !lift && speed > .5;
    const soft = surface === 'powder' ? 1 : surface === 'offpiste' ? .55 : 0, snowing = R && R.snowing, night = R && R.night;
    set(L.amb, (night ? .03 : .045) * (snowing ? 1.35 : 1) * (lift ? 1.5 : 1), .6);
    L.rushF.frequency.setTargetAtTime(260 + speed * 38 + (air ? 320 : 0), t, .1);
    set(L.rush, (.004 + sp * sp * .085 + (air ? .035 : 0)) * (snowing ? .8 : 1));
    L.glideF.frequency.setTargetAtTime(1300 + speed * 35 - soft * 500, t, .1);
    set(L.glide, ground ? (.02 + sp * .09) * (1 - soft * .65) : 0, .05);
    set(L.powder, ground ? soft * (.04 + sp * .15) : 0, .08);
    const c = Math.min(1, carve);
    L.scrapeF.frequency.setTargetAtTime(2500 + c * 1900 - soft * 1100, t, .05);
    set(L.scrape, ground ? c * (.04 + sp * .13) * (1 - soft * .5) : 0, .035);
    L.whooshF.frequency.setTargetAtTime(380 + spin * 115, t, .05);
    set(L.whoosh, air ? Math.min(1, spin / 9) * .13 : 0, .05);
    const rs = Math.min(1, speed / 14);
    set(L.metal, grind && this.railKind !== 'box' ? .03 + rs * .07 : 0, .03);
    set(L.boxG, grind && this.railKind === 'box' ? .08 + rs * .16 : 0, .03);
    set(L.hum, lift ? .04 : 0, .3); set(L.whine, lift ? .01 : 0, .3);
  },
  /* one-shot building blocks: a bus with some reverb send, a filtered noise hit, a pitched tone, a bell */
  ok() { return this.ctx && this.on; },
  _out(dry = 1, wet = .3) { const ctx = this.ctx, g = ctx.createGain(); g.connect(this.master); if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verb); } g.gain.value = dry; return g; },
  _noise(t, dur, type, f, q, peak, attack, out) {
    const ctx = this.ctx, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = this.buf; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + (attack || .002)); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    s.connect(fl); fl.connect(g); g.connect(out || this.master); s.start(t, Math.random() * 1.5); s.stop(t + dur + .05); return fl;
  },
  _tone(t, dur, f0, f1, peak, type, out) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * .8);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + .004); g.gain.exponentialRampToValueAtTime(.0005, t + dur); o.connect(g); g.connect(out || this.master); o.start(t); o.stop(t + dur + .05);
  },
  _bell(t, f, peak, out, dur = 1.1) { for (const [m, a, d] of [[1, 1, 1], [2.76, .28, .5], [5.4, .1, .3]]) this._tone(t, dur * d, f * m, f * m, peak * a, 'sine', out); },
  pop(charge = 0) {
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .22), k = .6 + Math.min(1, charge) * .6;
    this._noise(t, .03, 'highpass', 1800, .7, .45 * k, .001, o);       // tail snaps off the snow
    this._tone(t, .09, 175, 70, .4 * k, 'sine', o);                     // board flex
    this._noise(t + .01, .22, 'bandpass', 2600, .8, .14 * k, .01, o);   // spray off the tail
  },
  land(impact, clean = true) {
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .28), k = .35 + impact * .9;
    this._tone(t, .28, 105, 42, .5 * k, 'sine', o);
    this._noise(t, .16 + impact * .2, 'lowpass', 900 + impact * 600, .6, .42 * k, .004, o);
    this._noise(t + .02, .35, 'bandpass', 3000, .6, .11 * k, .02, o);
    if (clean) this._noise(t, .03, 'highpass', 2500, .7, .22 * k, .001, o);                                         // base slaps flat
    else this._noise(t + .03, .45, 'bandpass', 2200, 2, .2 * k, .02, o).frequency.exponentialRampToValueAtTime(900, t + .45); // edge catches and scrubs
  },
  thud(k = .6) {
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .25);
    this._tone(t, .22, 95, 40, .45 * k, 'sine', o); this._noise(t, .18, 'lowpass', 1100, .7, .38 * k, .004, o); this._noise(t + .01, .3, 'bandpass', 2600, .7, .12 * k, .02, o);
  },
  bail() {
    if (!this.ok()) return; const t = this.ctx.currentTime;
    let tt = t; for (let i = 0; i < 3; i++) { this._schedule(tt - t, () => this.thud(1 - i * .25)); tt += .14 + Math.random() * .16; } // tumbling
    const o = this._out(1, .4); [[330, 0], [247, .14]].forEach(([f, d]) => this._tone(t + .05 + d, .32, f, f * .97, .05, 'triangle', o)); // deflated two-note bonk
  },
  _schedule(delay, fn) { if (delay <= 0) fn(); else setTimeout(fn, delay * 1000); },
  railOn(kind) {
    if (!this.ok()) return; this.railKind = kind === 'box' ? 'box' : 'rail'; const t = this.ctx.currentTime, o = this._out(1, .35);
    if (this.railKind === 'box') { this._tone(t, .14, 185, 120, .38, 'sine', o); this._noise(t, .08, 'bandpass', 900, 2, .32, .001, o); }
    else { this._tone(t, .1, 140, 90, .25, 'sine', o); for (const [f, a] of [[1870, .3], [2960, .22], [4420, .14], [640, .25]]) this._noise(t, .55, 'bandpass', f, 30, a * 2, .001, o); } // metallic clank and ring
  },
  railOff() { if (!this.ok()) return; this._noise(this.ctx.currentTime, .05, 'highpass', 2000, .7, .14, .001, this._out(1, .2)); },
  oob() { // crashing into tussock or trees: rustle, snaps and a thump
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .3);
    this.thud(.9);
    for (let i = 0; i < 9; i++) this._noise(t + i * .055 + Math.random() * .05, .07, 'bandpass', 2600 + Math.random() * 2600, 3, .16 * (1 - i / 11), .003, o);
    this._noise(t, .7, 'bandpass', 3800, .7, .08, .05, o);
  },
  liftLoad() {
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .35);
    this._tone(t, .22, 120, 80, .38, 'sine', o); this._noise(t, .15, 'lowpass', 700, .7, .3, .003, o);
    for (const f of [1400, 2300]) this._noise(t + .03, .25, 'bandpass', f, 18, .18, .001, o);
  },
  liftClack() { // the chair's grip rolling over a tower's sheaves
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(.8, .3);
    for (const d of [0, .085, .16]) { this._noise(t + d, .05, 'bandpass', 1500, 4, .16, .001, o); this._tone(t + d, .06, 320, 260, .07, 'triangle', o); }
  },
  ui() { if (!this.ok()) return; const t = this.ctx.currentTime; this._tone(t, .05, 1250, 1100, .05, 'triangle', this._out(1, 0)); },
  burst(strength, freq = 300) { // generic snow hit, kept for older call sites
    if (!this.ok()) return; this._noise(this.ctx.currentTime, .35, 'lowpass', freq, .7, .5 * strength, .002, this._out(1, .2));
  },
  chime(good = true, step = 0) { // landed trick: two soft bell notes that climb with the combo
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .45);
    if (!good) { [[330, 0], [247, .12]].forEach(([f, d]) => this._tone(t + d, .3, f, f * .97, .05, 'triangle', o)); return; }
    const up = Math.pow(2, Math.min(step, 7) * 2 / 12); [[784, 0], [1175, .07]].forEach(([f, d]) => this._bell(t + d, f * up, .055, o, .8));
  },
  bank(mult) { // combo banked: a quick rising arpeggio, longer for bigger combos
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .5), notes = [523, 659, 784, 1047, 1319, 1568];
    notes.slice(0, Math.min(6, 2 + mult)).forEach((f, i) => this._bell(t + i * .06, f, .05, o, .9));
  },
  ach() { // achievement: a bright little fanfare
    if (!this.ok()) return; const t = this.ctx.currentTime, o = this._out(1, .55);
    [[523, 0], [659, .09], [784, .18], [1047, .3]].forEach(([f, d]) => { this._bell(t + d, f, .06, o, 1.2); this._tone(t + d, .5, f / 2, f / 2, .03, 'triangle', o); });
  },
  medal(md) { // results: bronze, silver and gold get longer, higher flourishes
    if (!this.ok()) return; const t = this.ctx.currentTime + .25, o = this._out(1, .55);
    const run = [[392, 523, 659], [392, 523, 659, 784], [392, 523, 659, 784, 1047]][md] || [];
    run.forEach((f, i) => { this._bell(t + i * .11, f, .065, o, 1.4); this._tone(t + i * .11, .7, f / 2, f / 2, .025, 'triangle', o); });
    if (md === 2) for (let i = 0; i < 6; i++) this._bell(t + .6 + i * .05, 2093 * Math.pow(2, i / 12), .02, o, .6); // sparkle
  }
};

/* ----- background music: a generative lo-fi loop (electric piano, sine bass, soft swung drums, a sparse
   bell melody and vinyl crackle), synthesised live so there are no audio files; it varies every few bars ----- */
const Music = {
  on: store.get('slpl-music') !== '0', vol: MUSIC_BASE * S.volMaster * S.volMusic, timer: null, step: 0, next: 0, nodes: null, mel: 76,
  style: (s => vip && (s === 'ambient' || s === 'liquid') ? s : 'lofi')(store.get('slpl-mstyle')),
  // lo-fi is free; ambient (no drums, long pads) and liquid drum & bass (172 BPM two-step) are VIP
  STYLES: {
    lofi: { BPM: 74, swing: .2, drums: 'boom', keys: 1, pad: false, sub: false, per: 1, bell: [.18, .34] },
    ambient: { BPM: 62, swing: 0, drums: null, keys: .7, pad: true, sub: true, per: 2, bell: [.14, .26] },
    liquid: { BPM: 172, swing: .04, drums: 'dnb', keys: .55, pad: true, sub: true, per: 2, bell: [.08, .16] },
  },
  cfg() { return this.STYLES[this.style] || this.STYLES.lofi; },
  setStyle(st) {
    if (!this.STYLES[st]) return;
    this.style = st; store.set('slpl-mstyle', st);
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.nodes) this.nodes.delay.delayTime.value = 60 / this.cfg().BPM * .75;
    this.step = 0; if (this.on && Sfx.ctx) this.start();
  },
  // four-bar progressions as MIDI notes: [bass, ...chord voicing]
  PROGS: [
    [[38, 53, 57, 60, 64], [43, 53, 59, 64, 69], [36, 52, 55, 59, 62], [45, 55, 59, 60, 64]], // Dm9  G13  Cmaj9  Am9
    [[41, 52, 57, 60, 64], [40, 50, 55, 59, 62], [38, 53, 57, 60, 65], [43, 53, 59, 62, 64]], // Fmaj7  Em7  Dm7  G13sus
  ],
  PENTA: [67, 69, 72, 74, 76, 79, 81, 84],
  hz: n => 440 * Math.pow(2, (n - 69) / 12),
  build() {
    const ctx = Sfx.ctx, N = {};
    N.out = ctx.createGain(); N.out.gain.value = 0;
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 5200; N.out.connect(warm); warm.connect(ctx.destination);
    N.keys = ctx.createGain(); N.keys.gain.value = .5; const kf = ctx.createBiquadFilter(); kf.type = 'lowpass'; kf.frequency.value = 1700; N.keys.connect(kf); kf.connect(N.out);
    const trem = ctx.createOscillator(), tg = ctx.createGain(); trem.frequency.value = 4.2; tg.gain.value = .12; trem.connect(tg); tg.connect(N.keys.gain); trem.start();
    N.wow = ctx.createGain(); N.wow.gain.value = 7; const wo = ctx.createOscillator(); wo.frequency.value = .3; wo.connect(N.wow); wo.start(); // tape wobble, in cents
    N.bass = ctx.createGain(); N.bass.gain.value = .55; const bf = ctx.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 420; N.bass.connect(bf); bf.connect(N.out);
    N.drums = ctx.createGain(); N.drums.gain.value = .5; N.drums.connect(N.out);
    N.bell = ctx.createGain(); N.bell.gain.value = .3; N.bell.connect(N.out);
    const dl = ctx.createDelay(1), fb = ctx.createGain(), wet = ctx.createGain(); N.delay = dl; dl.delayTime.value = 60 / this.cfg().BPM * .75;
    N.pad = ctx.createGain(); N.pad.gain.value = .6; const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 950; N.pad.connect(pf); pf.connect(N.out); fb.gain.value = .32; wet.gain.value = .35;
    N.bell.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(N.out);
    const cb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), cd = cb.getChannelData(0); // vinyl: soft hiss and the odd crackle
    for (let i = 0; i < cd.length; i++) cd[i] = (Math.random() * 2 - 1) * .05 + (Math.random() < .0005 ? (Math.random() * 2 - 1) * .9 : 0);
    const vs = ctx.createBufferSource(); vs.buffer = cb; vs.loop = true; const vf = ctx.createBiquadFilter(); vf.type = 'highpass'; vf.frequency.value = 1200; const vg = ctx.createGain(); vg.gain.value = .06;
    vs.connect(vf); vf.connect(vg); vg.connect(N.out); vs.start();
    this.nodes = N;
  },
  start() {
    if (!Sfx.ctx || !this.on) return;
    if (!this.nodes) this.build();
    this.nodes.out.gain.setTargetAtTime(this.vol, Sfx.ctx.currentTime, .8);
    if (this.timer) return;
    this.next = Sfx.ctx.currentTime + .15;
    this.timer = setInterval(() => this.tick(), 50);
  },
  stop() {
    if (!this.nodes) return;
    this.nodes.out.gain.setTargetAtTime(0, Sfx.ctx.currentTime, .3);
    clearInterval(this.timer); this.timer = null;
  },
  tick() {
    const ctx = Sfx.ctx; if (!ctx || ctx.state !== 'running') return;
    const e8 = 60 / this.cfg().BPM / 2;
    if (this.next < ctx.currentTime - .5) this.next = ctx.currentTime + .05; // after a stall, pick up the beat again
    while (this.next < ctx.currentTime + .3) { this.play(this.step, this.next, e8); this.next += e8; this.step++; }
  },
  play(step, t, e8) {
    const S = this.cfg(), i = step % 8, bar = Math.floor(step / 8), sec = Math.floor(bar / 8), cb = Math.floor(bar / S.per);
    const prog = this.PROGS[(Math.floor(cb / 4) % 4 === 2) ? 1 : (sec % 3 === 2 ? 1 : 0)], ch = prog[cb % 4], first = bar % S.per === 0;
    const at = t + (i % 2 ? e8 * S.swing : 0) + (Math.random() - .5) * .008; // swung offbeats, a little human timing
    const drums = S.drums && bar >= 4 * S.per && !(sec % 4 === 3 && bar % 8 < 4); // intro and an occasional breakdown without drums
    if (i === 0 && first) {
      const len = e8 * 8 * S.per;
      if (S.keys) this.chord(ch.slice(1), at, len - e8 * .4, S.keys);
      if (S.pad) this.pad(ch.slice(1), at, len);
      this.bassNote(ch[0], at, S.sub ? len - e8 : e8 * 3);
    }
    if (S.drums === 'boom') {
      if (i === 3 && Math.random() < .55) this.chord(ch.slice(1), at, e8 * 2.2, .55); // comping re-strike
      if (i === 5) this.bassNote(ch[0] + (Math.random() < .3 ? 7 : 0), at, e8 * 1.5);
    }
    if (drums) {
      if (i === 0 || i === 5 || (i === 3 && Math.random() < .4)) this.kick(at);
      if (i === 2 || i === 6) this.snare(at);
      if (Math.random() > .08) this.hat(at, [1, .45, .75, .4, .95, .45, .75, .55][i]);
      if (S.drums === 'dnb' && Math.random() < .45) this.hat(at + e8 / 2, .35); // rolling sixteenths
    }
    if (bar >= 2 && Math.random() < (bar % 4 >= 2 ? S.bell[1] : S.bell[0])) { // sparse melody, a random walk over the pentatonic scale
      const k = this.PENTA.indexOf(this.mel), nk = clamp((k < 0 ? 4 : k) + Math.floor(Math.random() * 5) - 2, 0, this.PENTA.length - 1);
      this.mel = this.PENTA[nk]; this.bellNote(this.mel, at);
    }
  },
  pad(notes, t, dur) { // slow-swelling detuned saws for the VIP styles
    const ctx = Sfx.ctx, g = ctx.createGain(); g.connect(this.nodes.pad);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.045, t + Math.min(1.4, dur * .35)); g.gain.setTargetAtTime(0, t + dur - .3, .5);
    for (const n of notes.slice(0, 3)) for (const d of [-8, 8]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this.hz(n); o.detune.value = d; o.connect(g); o.start(t); o.stop(t + dur + 2.5); }
  },
  chord(notes, t, dur, vel = 1) {
    notes.forEach((n, k) => { // a lazy strum
      const st = t + k * .018, ctx = Sfx.ctx, g = ctx.createGain(), o = ctx.createOscillator(), o2 = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = this.hz(n); o2.type = 'triangle'; o2.frequency.value = this.hz(n) * 2; o2.detune.value = 4;
      this.nodes.wow.connect(o.detune); this.nodes.wow.connect(o2.detune);
      const g2 = ctx.createGain(); g2.gain.value = .18; o2.connect(g2); g2.connect(g); o.connect(g); g.connect(this.nodes.keys);
      const pk = .07 * vel; g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(pk, st + .012); g.gain.exponentialRampToValueAtTime(pk * .35, st + 1.1);
      g.gain.setTargetAtTime(0, st + dur, .25); o.start(st); o2.start(st); o.stop(st + dur + 1.5); o2.stop(st + dur + 1.5);
      o.onended = () => { try { this.nodes.wow.disconnect(o.detune); this.nodes.wow.disconnect(o2.detune); } catch (e) {} };
    });
  },
  bassNote(n, t, dur) {
    const ctx = Sfx.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = this.hz(n);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5, t + .02); g.gain.setTargetAtTime(.3, t + .05, .3); g.gain.setTargetAtTime(0, t + dur, .08);
    o.connect(g); g.connect(this.nodes.bass); o.start(t); o.stop(t + dur + .6);
  },
  kick(t) {
    const ctx = Sfx.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + .12);
    g.gain.setValueAtTime(.85, t); g.gain.exponentialRampToValueAtTime(.001, t + .38); o.connect(g); g.connect(this.nodes.drums); o.start(t); o.stop(t + .4);
  },
  noise(t, type, f, q, peak, dec) {
    const ctx = Sfx.ctx, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = Sfx.buf; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(.001, t + dec); s.connect(fl); fl.connect(g); g.connect(this.nodes.drums); s.start(t, Math.random() * 1.5); s.stop(t + dec + .02);
  },
  snare(t) {
    this.noise(t, 'bandpass', 1900, .7, .32, .2);
    const ctx = Sfx.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 185; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .1); o.connect(g); g.connect(this.nodes.drums); o.start(t); o.stop(t + .12);
  },
  hat(t, v) { this.noise(t, 'highpass', 7200, .5, .1 * v, .045); },
  bellNote(n, t) {
    const ctx = Sfx.ctx, g = ctx.createGain();
    for (const [m, a] of [[1, 1], [3, .12]]) { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = this.hz(n) * m; og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + 1.6); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .006); g.gain.exponentialRampToValueAtTime(.001, t + 1.5); g.connect(this.nodes.bell);
  },
};
function setMusic(on) {
  Music.on = on; store.set('slpl-music', on ? '1' : '0');
  if (on) { Sfx.init(); if (Sfx.ctx && Sfx.ctx.state === 'suspended') Sfx.ctx.resume(); Music.start(); } else Music.stop();
  $('musicBtn').textContent = 'Music: ' + (on ? 'on' : 'off');
  document.querySelectorAll('[data-music]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.music === '1') === on ? 'true' : 'false'));
  syncSettingsUI();
}
// browsers only allow audio after the player does something, so the music starts on the first click or key press
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.overlay button, .hud-btns button, #replayBar button')) Sfx.ui(); });
const startAudioOnGesture = () => {
  Sfx.init(); if (!Sfx.ctx) return;
  const go = () => { if (Music.on) Music.start(); };
  if (Sfx.ctx.state === 'suspended') Sfx.ctx.resume().then(go); else go();
  window.removeEventListener('pointerdown', startAudioOnGesture); window.removeEventListener('keydown', startAudioOnGesture);
};
window.addEventListener('pointerdown', startAudioOnGesture); window.addEventListener('keydown', startAudioOnGesture);

