// Rider model.
'use strict';
/* ============================================================
   Rider
   ============================================================ */
const KITS = {
  tussock: { name: 'Tussock', hoodie: 0xd9a441, pants: 0x4b5a3c, hat: 0x2b2b2b, gear: 0xe8e0cf, mitt: 0x3a2a1e },
  wakatipu: { name: 'Wakatipu', hoodie: 0x2f7f8f, pants: 0xe8dcc4, hat: 0xff6b2c, gear: 0x1b1d22, mitt: 0x1b1d22 },
  nightshift: { name: 'Nightshift', hoodie: 0x17191f, pants: 0x2a2f3a, hat: 0xb6ff3b, gear: 0xb6ff3b, mitt: 0xb6ff3b },
  hotlap: { name: 'Hot Lap', hoodie: 0xff4d6d, pants: 0x1f2a44, hat: 0xf2f2f2, gear: 0x31e0ff, mitt: 0xf2f2f2 },
  goldrush: { name: 'Gold Rush', hoodie: 0xffcf3d, pants: 0x15171c, hat: 0xffcf3d, gear: 0x15171c, mitt: 0x15171c, unlock: 'gold' },
  goldenhour: { name: 'Golden Hour', hoodie: 0xff8a4a, pants: 0x3b2f5c, hat: 0xffc9a0, gear: 0xff8a4a, mitt: 0x3b2f5c, unlock: 'sunset' },
  summit: { name: 'Summit', hoodie: 0xf2f4f7, pants: 0x8a96a8, hat: 0xd63a3a, gear: 0xd63a3a, mitt: 0x15171c, unlock: 'summits' },
  parkrat: { name: 'Park Rat', hoodie: 0x7a3fd6, pants: 0x101418, hat: 0x5be38f, gear: 0x5be38f, mitt: 0x5be38f, unlock: 'parks_cardrona' },
  cleansheet: { name: 'Clean Sheet', hoodie: 0x1fb6ff, pants: 0xf2f4f7, hat: 0x0d1826, gear: 0xf2f4f7, mitt: 0x0d1826, unlock: 'clean' },
};
const GRABS = { board: ['Indy', 'Melon', 'Mute', 'Tail', 'Nose', 'Method', 'Stalefish', 'Japan'], ski: ['Safety', 'Japan', 'Mute', 'Tail', 'Nose', 'Critical', 'Blunt', 'Truck Driver'] };
const GRAB_BONUS = { Method: 120, Japan: 100, Stalefish: 80, Nose: 40, Critical: 100, Blunt: 80, 'Truck Driver': 120 }; // harder grabs pay more
let gear = store.get('slpl-gear') === 'ski' ? 'ski' : 'board';
// VIP kits, and a custom kit whose colours you pick
Object.assign(KITS, {
  aurora: { name: 'Aurora', hoodie: 0x2fd39a, pants: 0x3b2a6b, hat: 0x7a4dff, gear: 0x101418, mitt: 0x2fd39a, vip: true },
  glacier: { name: 'Glacier', hoodie: 0xeef6fb, pants: 0x9cc9e8, hat: 0x2f6fd6, gear: 0x9cc9e8, mitt: 0x1b2a3a, vip: true },
  blackgold: { name: 'Black & Gold', hoodie: 0x15171c, pants: 0x15171c, hat: 0xffcf5a, gear: 0xffcf5a, mitt: 0xffcf5a, vip: true },
  custom: { name: 'Custom', hoodie: 0xd9a441, pants: 0x4b5a3c, hat: 0x2b2b2b, gear: 0xe8e0cf, mitt: 0x3a2a1e, vip: true },
});
{ const c = store.json('slpl-custom-kit', {}); for (const k of ['hoodie', 'pants', 'hat', 'gear', 'mitt']) if (Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= 0xffffff) KITS.custom[k] = c[k]; }
let kitKey = (k => KITS[k] && (!KITS[k].vip || vip) ? k : 'tussock')(store.get('slpl-kit'));

/* Rider styles: body fit and kit variant. The choice persists in 'slpl-rstyle'; anything unknown (an old save, a peer or
   ghost from an older build) falls back to the baggy park fit. */
const RIDER_STYLES = {
  park: { name: 'Baggy Park', fit: 1, legs: 1, hem: 1, tex: 'park' },
  racer: { name: 'Slim Racer', fit: .86, legs: .8, hem: .84, tex: 'racer' },
  suit: { name: 'One-Piece', fit: .88, legs: .82, hem: .78, tex: 'suit', suit: true },
  pack: { name: 'Backpack', fit: 1.02, legs: .96, hem: .98, tex: 'park', pack: true },
};
const riderStyleKey = s => typeof s === 'string' && Object.hasOwn(RIDER_STYLES, s) ? s : 'park';
let riderStyle = riderStyleKey(store.get('slpl-rstyle'));

/* ---- shared rider resources ----
   Textures and geometry that don't depend on the kit's colours are built once and flagged with keepRes(), so every
   rider (you, the ghost, up to 15 peers) shares them and disposeObject() leaves them alone. Colour comes from the
   material: the textures are near-white (weave, seams, zips) and get tinted by the kit. Roughness, emissive (reflective
   trim, logos) and normal maps come from the same drawing. */
const _RR = {};
const rres = (k, make) => _RR[k] || (_RR[k] = keepRes(make()));
const rSeed = s => () => ((s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296);
const rGray = v => { const n = Math.round(clamp(v, 0, 1) * 255); return `rgb(${n},${n},${n})`; };
function rCtex(c, o = {}) {
  const t = new THREE.CanvasTexture(c);
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (o.srgb) t.encoding = THREE.sRGBEncoding;
  t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return keepRes(t);
}
// one drawing routine paints the colour map (c), roughness map (r) and emissive map (e); a null channel is left alone
function rPainter(g, mode) {
  const P = (c, r, e) => mode === 'c' ? c : mode === 'r' ? (r == null ? null : rGray(r)) : (e == null ? null : rGray(e));
  const fill = (c, r, e) => { const s = P(c, r, e); if (s == null) return false; g.fillStyle = s; return true; };
  const stroke = (lw, c, r, e) => { const s = P(c, r, e); if (s == null) return false; g.strokeStyle = s; g.lineWidth = lw; return true; };
  return {
    g,
    rect(x, y, w, h, c, r, e) { if (fill(c, r, e)) g.fillRect(x, y, w, h); },
    line(x1, y1, x2, y2, lw, c, r, e) { if (stroke(lw, c, r, e)) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); } },
    box(x, y, w, h, lw, c, r, e) { if (stroke(lw, c, r, e)) g.strokeRect(x, y, w, h); },
    circ(x, y, rad, c, r, e) { if (fill(c, r, e)) { g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); } },
    poly(pts, c, r, e) { if (fill(c, r, e)) { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); } },
    text(s, x, y, size, c, r, e) { if (fill(c, r, e)) { g.font = `900 ${size}px "Big Shoulders Display", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); } },
    dash(on) { g.setLineDash(on ? [3, 3] : []); },
  };
}
// normal map from the colour map's luminance (seams and welts read as grooves) plus a fine weave
function rNormal(src, strength) {
  const w = src.width, h = src.height, sd = src.getContext('2d').getImageData(0, 0, w, h).data, ht = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ht[y * w + x] = sd[(y * w + x) * 4] / 255 * 2 + .05 * Math.sin(x * 2.1) * Math.sin(y * 2.1);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const hx = ht[y * w + Math.min(w - 1, x + 1)] - ht[y * w + Math.max(0, x - 1)], hy = ht[Math.min(h - 1, y + 1) * w + x] - ht[Math.max(0, y - 1) * w + x];
    let nx = -hx * strength, ny = hy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * w + x) * 4; img.data[k] = (nx * .5 + .5) * 255; img.data[k + 1] = (ny * .5 + .5) * 255; img.data[k + 2] = (nz * .5 + .5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return rCtex(c);
}
// atlas: near-white woven base, then draw(p) lays out the seams, zips, patches and trim; roughness/emissive at half size
function rAtlas(w, h, draw, o = {}) {
  const mk = (mode, k) => {
    const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const g = c.getContext('2d');
    if (mode === 'c') {
      const img = g.createImageData(c.width, c.height), d = img.data, rnd = rSeed(7);
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const v = (o.plain ? 244 : 236 + (((x >> 1) + (y >> 1)) & 1 ? 5 : 0)) + (o.plain ? 0 : rnd() * 6 - 4), i = (y * c.width + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      g.putImageData(img, 0, 0);
    } else { g.fillStyle = mode === 'r' ? rGray(o.rough == null ? .88 : o.rough) : '#000'; g.fillRect(0, 0, c.width, c.height); }
    g.scale(k, k); draw(rPainter(g, mode), mode); return c;
  };
  const cc = mk('c', 1), T = { map: rCtex(cc, { srgb: true, repeat: o.repeat }), rough: rCtex(mk('r', .5)), em: rCtex(mk('e', .5), { srgb: true }) };
  if (o.bump) T.nrm = rNormal(cc, o.bump);
  return T;
}

/* jacket atlas 512x512: torso wraps u 0..0.7 of the width (front centre at u .5, back at the seam), sleeves the rest */
const J_TW = 358, J_SX = 360, J_SW = 152;
const jTY = y => (1 - (y + .22) / 1.02) * 512, jSY = y => (1 - (y + .57) / .625) * 512, jSU = u => J_SX + u * J_SW;
function drawJacket(p, v) {
  const seam = '#c6c6c2', cx = J_TW / 2, dark = '#25272b';
  p.g.save(); p.g.beginPath(); p.g.rect(0, 0, J_TW, 512); p.g.clip(); // torso art stays out of the sleeve columns
  p.rect(0, 0, J_TW, jTY(.57), null, .5); p.rect(0, 0, J_TW, jTY(.66), null, .72); // shell yoke and collar are smoother than the body cloth
  p.line(0, jTY(.57), J_TW, jTY(.57), 2.5, seam, null, .16); // yoke / shoulder seam, piped
  for (const u of [.25, .75]) { p.line(J_TW * u, jTY(.56), J_TW * u, jTY(-.17), 2, seam); p.line(J_TW * u, jTY(.56), J_TW * u + (u < .5 ? -22 : 22), jTY(.62), 2, seam); } // side seams, armscye
  for (let x = 6; x < J_TW; x += 7) p.line(x, 0, x, jTY(.66), 1, '#dededa'); // collar rib
  p.line(0, jTY(.66), J_TW, jTY(.66), 2, seam);
  if (v !== 'suit') { // storm flap either side of the zip
    p.line(cx - 12, jTY(.7), cx - 12, jTY(-.15), 1.5, '#d0d0cc'); p.line(cx + 12, jTY(.7), cx + 12, jTY(-.15), 1.5, '#d0d0cc');
  }
  p.line(cx, 0, cx, jTY(-.2), 3.5, dark, .3); p.dash(true); p.line(cx, 0, cx, jTY(-.2), 1.5, '#7a7d84', .2, .2); p.dash(false); // zip, with teeth
  p.rect(cx - 4, jTY(.7), 8, 20, '#18191d', .3); // zip pull
  if (v === 'park') {
    p.line(cx + 22, jTY(.47), cx + 66, jTY(.425), 3, dark, .3); p.dash(true); p.line(cx + 22, jTY(.47), cx + 66, jTY(.425), 1.2, '#7a7d84'); p.dash(false); // chest pocket
    for (const sg of [-1, 1]) { // hand pockets
      p.line(cx + sg * 38, jTY(.2), cx + sg * 62, jTY(-.01), 3.5, dark, .3);
      p.line(cx + sg * 66, jTY(.2), cx + sg * 66, jTY(-.03), 1.5, seam); p.rect(cx + sg * 55 - 3, jTY(.03), 6, 12, '#2c2f34', .3);
    }
    p.rect(0, jTY(-.115), J_TW, 512, '#dcdcd8', .96); p.line(0, jTY(-.115), J_TW, jTY(-.115), 2, '#b3b3af'); p.line(0, jTY(-.15), J_TW, jTY(-.15), 1.5, '#c0c0bc'); // hem with drawcord channel
    p.line(0, jTY(-.09), J_TW, jTY(-.09), 4, '#a8a8a6', .5, .5); // reflective hem strip
    for (const sg of [-1, 1]) { p.line(cx + sg * 14, jTY(-.15), cx + sg * 12, jTY(-.2), 2.2, dark); p.rect(cx + sg * 12 - 3, jTY(-.2) - 1, 6, 9, '#18191d', .4); } // cord ends and toggles
  } else if (v === 'racer') {
    p.rect(0, jTY(.5), J_TW, jTY(.36) - jTY(.5), '#9a9a98', .5); p.line(0, jTY(.5), J_TW, jTY(.5), 3, '#d8d8d8', .4, .55); p.line(0, jTY(.36), J_TW, jTY(.36), 3, '#d8d8d8', .4, .55); // chest band
    p.rect(0, jTY(-.14), J_TW, 512, '#cfcfcb', .85); p.line(0, jTY(-.14), J_TW, jTY(-.14), 2, '#a8a8a4', null, .3); // elasticated hem
    p.line(cx + 24, jTY(.28), cx + 48, jTY(.1), 3, dark, .3);
  } else { // suit: side panels and a belt
    for (const u of [.25, .75]) p.rect(J_TW * u - 26, jTY(.58), 52, jTY(-.2) - jTY(.58), '#8c8c8a', .55);
    for (const u of [.25, .75]) for (const d of [-26, 26]) p.line(J_TW * u + d, jTY(.58), J_TW * u + d, jTY(-.17), 2, '#e0e0e0', null, .5);
    p.rect(0, jTY(-.02), J_TW, jTY(-.08) - jTY(-.02), '#3a3c42', .45); p.rect(cx - 9, jTY(-.025), 18, jTY(-.075) - jTY(-.025), '#cfcfcf', .3, .35);
  }
  if (v !== 'suit') { // chest patch with a mountain glyph and wordmark
    p.rect(cx - 66, jTY(.545), 58, 30, '#1f2126', .7, 0); p.box(cx - 64, jTY(.545) + 2, 54, 26, 1.5, '#fff', .5, .5);
    p.poly([[cx - 58, jTY(.545) + 24], [cx - 50, jTY(.545) + 10], [cx - 44, jTY(.545) + 18], [cx - 40, jTY(.545) + 12], [cx - 32, jTY(.545) + 24]], '#fff', .4, .9);
    p.text('SLPL', cx - 24, jTY(.545) + 17, 14, '#fff', .4, .9);
  } else p.text('SLPL', cx - 40, jTY(.5), 18, '#222', .4, .8);
  for (const bx of [0, J_TW]) { // back print wraps the seam
    p.text('PARK LAPS', bx, jTY(.42), 24, '#2b2e33', .4, .5); p.text('SOUTHERN LAKES', bx, jTY(.35), 11, '#2b2e33', .4, .45);
    p.line(bx - 60, jTY(.3), bx + 60, jTY(.3), 3, '#aaaaa8', .45, .5);
  }
  p.g.restore();
  // sleeves
  p.rect(J_SX, 0, J_SW, jSY(-.3), null, .62);
  p.line(J_SX, jSY(0), J_SX + J_SW, jSY(0), 2.5, seam, null, .16); // shoulder seam
  for (const u of [.25, .75]) p.line(jSU(u), jSY(.03), jSU(u), jSY(-.5), 2, seam);
  for (const u of [0, .5]) { p.line(jSU(u + .1), jSY(-.25), jSU(u + .25), jSY(-.285), 2, seam); p.line(jSU(u + .25), jSY(-.285), jSU(u + .4), jSY(-.25), 2, seam); } // elbow darts
  p.rect(J_SX, jSY(-.5), J_SW, 512, '#d3d3cf', .96); p.line(J_SX, jSY(-.5), J_SX + J_SW, jSY(-.5), 2, '#b0b0ac'); // cuff
  p.line(J_SX, jSY(-.46), J_SX + J_SW, jSY(-.46), 4, '#a8a8a6', .5, .55); // reflective cuff band
  p.rect(jSU(.5) - 9, jSY(-.5), 18, 20, '#c0c0bc', .97); // velcro tab
  if (v === 'racer') p.rect(jSU(.25) - 14, jSY(.02), 28, jSY(-.46) - jSY(.02), '#8d8d8b', .55);
  else { p.rect(jSU(.25) - 14, jSY(-.1), 28, 20, '#26282d', .6); p.text('NZ', jSU(.25), jSY(-.1) + 10, 13, '#fff', .5, .85); } // sleeve flag patch
}
const rJacketTex = v => rres('jacket' + v, () => rAtlas(512, 512, p => drawJacket(p, v), { bump: 1.1, rough: .9 }));

/* pants atlas 256x512: front at u .5, outer thigh at u .25, inner at .75 (the left leg's ring starts half a turn round) */
const pY = y => (1 - (y + .9) / 1.02) * 512;
function drawPants(p, v) {
  const seam = '#c0c0bc', dark = '#25272b';
  p.rect(0, 0, 256, 512, null, .93);
  for (const u of [.25, .75]) p.line(256 * u, pY(.1), 256 * u, 512, 2, seam);
  p.line(128, pY(-.2), 128, pY(-.8), 1.5, '#d6d6d2'); p.line(1, 0, 1, 512, 2, seam); p.line(255, 0, 255, 512, 2, seam);
  p.rect(0, pY(.12), 256, pY(.05) - pY(.12), '#d0d0cc', .9); // waistband
  if (v === 'park') {
    const cx = 64, y0 = pY(-.13); // cargo pocket on the outer thigh: bellows body, flap, snap
    p.rect(cx - 24, y0, 48, 78, '#e4e4e0', .94); p.box(cx - 24, y0, 48, 78, 2, '#a6a6a2'); p.dash(true); p.line(cx - 20, y0 + 6, cx - 20, y0 + 74, 1.5, '#b8b8b4'); p.line(cx + 20, y0 + 6, cx + 20, y0 + 74, 1.5, '#b8b8b4'); p.dash(false);
    p.rect(cx - 26, y0 - 4, 52, 28, '#d2d2ce', .9); p.line(cx - 26, y0 + 24, cx + 26, y0 + 24, 2, '#9c9c98'); p.circ(cx, y0 + 18, 3.4, '#4a4a4a', .3, .35);
    p.line(cx, pY(-.4), cx, pY(-.62), 3, dark, .3); p.dash(true); p.line(cx, pY(-.4), cx, pY(-.62), 1.2, '#7a7d84'); p.dash(false); p.rect(cx - 3, pY(-.4) - 8, 6, 12, '#18191d', .3); // vent zip
    p.rect(128 - 40, pY(-.36), 80, 100, '#d6d6d2', .72); p.box(128 - 40, pY(-.36), 80, 100, 1.5, '#aaaaa6'); // reinforced knee panel
    p.line(88, pY(-.45), 128, pY(-.48), 2, '#a2a29e'); p.line(128, pY(-.48), 168, pY(-.45), 2, '#a2a29e'); p.line(88, pY(-.5), 128, pY(-.53), 2, '#a2a29e'); p.line(128, pY(-.53), 168, pY(-.5), 2, '#a2a29e');
    for (const bx of [0, 256]) p.rect(bx - 20, pY(-.02), 40, 80, '#d8d8d4', .72); // seat patch wraps the seam
    p.rect(192 - 26, pY(-.68), 52, pY(-.84) - pY(-.68), '#b6b6b2', .6); // inner kick patch
  } else {
    const w = v === 'suit' ? 22 : 18; // racing stripe down the outside
    p.rect(64 - w, pY(.1), w * 2, 512, v === 'suit' ? '#8c8c8a' : '#8f8f8b', .55);
    p.line(64 - w, pY(.1), 64 - w, 512, 2, '#e4e4e4', null, .5); p.line(64 + w, pY(.1), 64 + w, 512, 2, '#e4e4e4', null, .5);
    p.rect(128 - 34, pY(-.38), 68, 80, '#d6d6d2', .72); p.line(94, pY(-.45), 128, pY(-.48), 2, '#a2a29e'); p.line(128, pY(-.48), 162, pY(-.45), 2, '#a2a29e');
  }
  p.rect(0, pY(-.84), 256, 512, '#c8c8c4', .95); p.line(0, pY(-.84), 256, pY(-.84), 2, '#a8a8a4'); // hem / gaiter flare
  p.line(0, pY(-.865), 256, pY(-.865), 4, '#a2a2a0', .5, .5);
}
const rPantsTex = v => rres('pants' + v, () => rAtlas(256, 512, p => drawPants(p, v), { bump: 1.1, rough: .93 }));

// board topsheet 256x1024 (across x along); the wood-grain base reads through the tint, the graphic carries its own glow so it shows on dark kits
function drawBoardTop(p) {
  const g = p.g;
  p.rect(0, 0, 256, 1024, '#f4f4f4', .3); p.box(8, 8, 240, 1008, 5, '#6a6c72', .3, .3);
  for (let i = 0; i < 6; i++) p.rect(10, 120 + i * 22, 236, 9 - i, '#9ea0a6', .25, .3 + i * .05);
  p.poly([[8, 1008], [60, 760], [100, 860], [150, 700], [210, 860], [248, 780], [248, 1008]], '#5b5e66', .25, .12);
  p.poly([[150, 700], [172, 748], [128, 748]], '#fff', .2, .6);
  p.circ(128, 330, 70, '#bfc2c8', .25, .35); p.circ(128, 330, 52, '#f4f4f4', .25, .1);
  g.save(); g.translate(128, 560); g.rotate(-Math.PI / 2); p.text('PARK LAPS', 0, 0, 104, '#2d3036', .25, .75); p.text('SOUTHERN LAKES', 0, 70, 30, '#2d3036', .25, .6); g.restore();
  for (const y of [300, 560, 820]) { p.circ(70, y, 5, '#888', .3, .1); p.circ(186, y, 5, '#888', .3, .1); }
}
// ski topsheet 64x1024, sharing the board's atlas (one texture set serves both gear types)
function drawSkiTop(p) {
  const g = p.g;
  p.rect(0, 0, 64, 1024, '#f4f4f4', .3); p.rect(0, 0, 4, 1024, '#4a4c52', .4); p.rect(60, 0, 4, 1024, '#4a4c52', .4);
  for (let i = 0; i < 8; i++) { const y = 120 + i * 34; p.poly([[6, y + 22], [32, y], [58, y + 22], [58, y + 32], [32, y + 10], [6, y + 32]], i % 2 ? '#a2a4aa' : '#4a4c52', .3, i % 2 ? .35 : .6); }
  g.save(); g.translate(32, 640); g.rotate(-Math.PI / 2); p.text('PARK LAPS', 0, 0, 46, '#2d3036', .25, .75); g.restore();
  p.rect(6, 900, 52, 6, '#4a4c52', .3, .5); p.rect(6, 912, 52, 3, '#4a4c52', .3, .4);
}
const rGearTex = () => rres('gearTex', () => rAtlas(512, 1024, p => { drawBoardTop(p); p.g.save(); p.g.translate(256, 0); drawSkiTop(p); p.g.restore(); }, { plain: true, rough: .3 }));
// goggle lens: grey mirror gradient, tinted by the material; goggle strap with the brand repeating; gaiter pattern; mitt grip
const rLensTex = () => rres('lensTex', () => {
  const c = document.createElement('canvas'); c.width = 8; c.height = 64; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(.45, '#c8d0d8'); gr.addColorStop(.55, '#7d8791'); gr.addColorStop(1, '#2c3238'); g.fillStyle = gr; g.fillRect(0, 0, 8, 64);
  return rCtex(c, { srgb: true });
});
const rStrapTex = () => rres('strapTex', () => rAtlas(256, 24, p => { for (let i = 0; i < 3; i++) { p.text('PARK LAPS', 43 + i * 85, 12, 17, '#16181c', .4, .3); p.poly([[85 * i + 85, 6], [85 * i + 90, 18], [85 * i + 80, 18]], '#16181c', .4, .3); } p.line(0, 2, 256, 2, 2, '#d0d0d0'); p.line(0, 22, 256, 22, 2, '#d0d0d0'); }, { plain: true, rough: .6 }).map);
const rGaiterTex = () => rres('gaiterTex', () => rAtlas(128, 64, p => { for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) p.poly([[i * 16 + (r % 2) * 8, r * 16 + 14], [i * 16 + 8 + (r % 2) * 8, r * 16 + 2], [i * 16 + 16 + (r % 2) * 8, r * 16 + 14]], '#6c6c6c', .96, 0); }, { plain: true, rough: .96, repeat: true }).map);
const rMittTex = () => rres('mittTex', () => rAtlas(128, 128, p => { // palm grip in the u .3-.7 band (faces in at u .5), seam down the back
  p.rect(36, 24, 56, 90, '#7a7a7a', .98); for (let i = -4; i < 14; i++) { p.line(36, 24 + i * 9, 92, 24 + i * 9 + 56, 2, '#3a3a3a', 1); p.line(36, 24 + i * 9 + 56, 92, 24 + i * 9, 2, '#3a3a3a', 1); }
  p.line(0, 0, 0, 128, 3, '#b8b8b8'); p.line(127, 0, 127, 128, 3, '#b8b8b8'); p.line(0, 20, 128, 20, 3, '#d0d0d0', .5, .3);
}, { plain: true, rough: .9 }).map);
const rRipTex = () => rres('ripTex', () => rAtlas(64, 64, p => { for (let i = 0; i <= 64; i += 4) { p.line(i, 0, i, 64, 1, i % 16 ? '#e6e6e6' : '#cfcfcf'); p.line(0, i, 64, i, 1, i % 16 ? '#e6e6e6' : '#cfcfcf'); } }, { plain: true, rough: .8 }).map);

/* shared geometry: unit primitives (scaled by the meshes), cached limbs, the shaped board and ski */
const rSph = (w, h) => rres(`sph${w}x${h}`, () => new THREE.SphereGeometry(1, w, h));
const rCyl = n => rres('cyl' + n, () => new THREE.CylinderGeometry(1, 1, 1, n));
const rBox = () => rres('box', () => new THREE.BoxGeometry(1, 1, 1));
const rLimb = (r1, r2, len, seg = 9) => rres(`limb${r1},${r2},${len},${seg}`, () => { const g = new THREE.CylinderGeometry(r1, r2, len, seg); g.translate(0, -len / 2, 0); return g; });
let _skiGeo = null;
function skiGeo() {
  // shaped ski: sidecut (wide tip/tail, narrow waist), upturned tip and tail; uv: u across the width, v along the length
  if (_skiGeo) return _skiGeo;
  const L = 1.72, N = 28, pos = [], idx = [], uv = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = (u - .5) * L, a = Math.abs(u - .5) * 2;
    const hw = (.034 + .012 * a * a) * (a > .9 ? 1 - (a - .9) * 3.5 : 1);
    const y = a > .78 ? Math.pow((a - .78) / .22, 2) * (u < .5 ? .11 : .07) : 0, t = .013 + .008 * (1 - a);
    pos.push(-hw, y, z, hw, y, z, hw, y + t, z, -hw, y + t, z); uv.push(.5, u, .625, u, .625, u, .5, u);
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = a + 4, d = b + 4; idx.push(a, c, b, b, c, d);
  }
  idx.push(0, 1, 2, 0, 2, 3); const e = N * 4; idx.push(e, e + 2, e + 1, e, e + 3, e + 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return _skiGeo = keepRes(g);
}
// snowboard: rounded nose and tail, sidecut, camber under the feet and rocker-rise at the tips; the topsheet and the base/sidewalls are separate meshes
function boardGeos() {
  return rres('boardGeos', () => {
    const L = 1.72, N = 48, T = .034, cols = (hw, yb, z, v) => ({ hw, yb, z, v });
    const rings = [];
    for (let i = 0; i <= N; i++) {
      const s = Math.sin(Math.PI * (i / N - .5)), z = s * L / 2, a = Math.abs(z) / (L / 2), rr = .13, ze = Math.abs(z) - (L / 2 - rr);
      let hw = .132 + .017 * a * a; if (ze > 0) hw *= Math.sqrt(Math.max(0, 1 - (ze / rr) * (ze / rr)));
      const rise = Math.abs(z) > .55 ? Math.pow((Math.abs(z) - .55) / (L / 2 - .55), 2) * (z < 0 ? .135 : .1) : 0;
      rings.push(cols(hw, .012 + .01 * Math.max(0, 1 - Math.pow(z / .5, 2)) + rise, z, i / N));
    }
    const mk = (pos, uv, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return keepRes(g); };
    const tp = [], tu = [], ti = [], bp = [], bu = [], bi = [];
    rings.forEach((r, i) => {
      const yt = r.yb + T; tp.push(-r.hw, yt, r.z, 0, yt + .003, r.z, r.hw, yt, r.z); tu.push(0, r.v, .25, r.v, .5, r.v);
      bp.push(-r.hw, yt, r.z, -r.hw, r.yb, r.z, r.hw, yt, r.z, r.hw, r.yb, r.z, -r.hw, r.yb, r.z, r.hw, r.yb, r.z); for (let k = 0; k < 6; k++) bu.push(.01, .5);
      if (i < N) {
        const a = i * 3, c = a + 3; ti.push(a, c, a + 1, a + 1, c, c + 1, a + 1, c + 1, a + 2, a + 2, c + 1, c + 2);
        const b = i * 6, d = b + 6; bi.push(b, b + 1, d, d, b + 1, d + 1,  b + 2, d + 2, b + 3, d + 2, d + 3, b + 3,  b + 4, b + 5, d + 4, b + 5, d + 5, d + 4);
      }
    });
    return { top: mk(tp, tu, ti), base: mk(bp, bu, bi) };
  });
}

// Merge a joint's small rigid parts that share a material into one mesh (fewer draw calls per rider). The merged geometry does not
// depend on the kit's colours, so it is built once per gear/style/joint/material and shared by every rider.
const _zAxis = new THREE.Vector3(0, 0, 1), _mv = new THREE.Vector3(), _mn = new THREE.Matrix3();
function rFlatten(parent, tag) {
  const groups = new Map();
  for (const o of parent.children.slice()) {
    if (!o.isMesh || o.isSkinnedMesh || o.children.length || o.userData.solo || Array.isArray(o.material)) continue;
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(o);
  }
  for (const [m, list] of groups) {
    if (list.length < 2) continue;
    const key = `mg|${tag}|${m.userData.n}`;
    let g = _RR[key];
    if (!g) {
      const pos = [], nor = [], uv = [], idx = [];
      for (const o of list) {
        o.updateMatrix(); _mn.getNormalMatrix(o.matrix);
        const s = o.geometry, pa = s.attributes.position, na = s.attributes.normal, ua = s.attributes.uv, base = pos.length / 3;
        for (let i = 0; i < pa.count; i++) {
          _mv.fromBufferAttribute(pa, i).applyMatrix4(o.matrix); pos.push(_mv.x, _mv.y, _mv.z);
          _mv.fromBufferAttribute(na, i).applyMatrix3(_mn).normalize(); nor.push(_mv.x, _mv.y, _mv.z);
          uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
        }
        if (s.index) for (let i = 0; i < s.index.count; i++) idx.push(base + s.index.getX(i)); else for (let i = 0; i < pa.count; i++) idx.push(base + i);
      }
      g = _RR[key] = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); keepRes(g);
    }
    for (const o of list) parent.remove(o);
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = list.some(o => o.castShadow); parent.add(mesh);
  }
}

function makeRider(gearType, kit, styleKey) {
  const ski = gearType === 'ski', sk = riderStyleKey(styleKey), ST = RIDER_STYLES[sk], SK = (ski ? 's' : 'b') + sk;
  const M = (n, c, o = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: .88, ...o }); m.userData.n = n; return m; };
  const fab = (n, c, T, o = {}) => M(n, c, { roughness: 1, map: T.map, roughnessMap: T.rough, emissive: 0xffffff, emissiveMap: T.em, emissiveIntensity: .55, normalMap: T.nrm, normalScale: new THREE.Vector2(.6, .6), ...o });
  const shade = (c, k) => new THREE.Color(c).multiplyScalar(k);
  const suitC = ST.suit ? kit.hoodie : kit.pants;
  const buckleM = M('buckle', 0xc8ced6, { metalness: .8, roughness: .3 });
  const hoodieM = M('hood', kit.hoodie), hatM = M('hat', kit.hat, { roughness: .35 }), gearM = M('gear', kit.gear, { roughness: .4 }),
    dark = M('dark', 0x15181e, { roughness: .6 }), poleM = M('pole', 0xd8dde4, { metalness: .6, roughness: .3 }), accent = M('accent', kit.hat, { roughness: .6 }),
    lens = M('lens', [0xffb347, 0x5fc2ff, 0xff6fa8, 0x9dffd0][(kit.hat * 31 + kit.gear) % 4], { map: rLensTex(), metalness: .85, roughness: .1 });
  const root = new THREE.Group(), lean = new THREE.Group(), trick = new THREE.Group(), body = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(lean); lean.add(trick); trick.position.y = .95; trick.add(body); body.position.y = -.95;
  const add = (p, g, m, x = 0, y = 0, z = 0, cs = true) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cs; p.add(o); return o; };
  const bx = (p, w, h, d, m, x = 0, y = 0, z = 0, cs = false) => { const o = add(p, rBox(), m, x, y, z, cs); o.scale.set(w, h, d); return o; };
  const sp = (p, w, h, d, m, x = 0, y = 0, z = 0, lo = false, cs = false) => { const o = add(p, lo ? rSph(10, 7) : rSph(14, 10), m, x, y, z, cs); o.scale.set(w, h, d); return o; };
  const cy = (p, r, h, m, x = 0, y = 0, z = 0, n = 12) => { const o = add(p, rCyl(n), m, x, y, z, false); o.scale.set(r, h, r); return o; };
  const limb = rLimb;
  const named = (g, n) => { g.name = n; return g; };

  // gear
  const deck = named(new THREE.Group(), 'deck'); body.add(deck);
  const skis = [];
  if (!ski) {
    const BG = boardGeos(), BT = rGearTex();
    add(deck, BG.top, M('boardTop', kit.gear, { roughness: 1, map: BT.map, roughnessMap: BT.rough, emissive: 0xffffff, emissiveMap: BT.em, emissiveIntensity: .6 }), 0, 0, 0).userData.solo = true;
    add(deck, BG.base, M('boardBase', shade(kit.gear, .35), { roughness: .5 }), 0, 0, 0).userData.solo = true;
    const strapM = M('strap', shade(kit.hat, .9), { roughness: .55 }), plate = M('plate', 0x1c1f25, { roughness: .45 });
    const hb = rres('highback', () => new THREE.CylinderGeometry(.1, .1, .19, 14, 1, true, -Math.PI / 2 - .95, 1.9));
    const hbM = M('highback', 0x1c1f25, { roughness: .45, side: THREE.DoubleSide });
    const strapG = rres('strapG', () => { const g = new THREE.TorusGeometry(.088, .011, 5, 14, Math.PI); g.rotateY(Math.PI / 2); g.scale(2.4, .92, 1); return g; });
    for (const s of [-1, 1]) {
      const z = s * .27;
      add(deck, rCyl(22), plate, 0, .062, z, false).scale.set(.128, .02, .1);                              // baseplate
      const h = add(deck, hb, hbM, -.04, .165, z, false); h.rotation.z = .2; h.scale.z = 1.25;             // curved highback
      bx(deck, .014, .06, .1, strapM, -.143, .2, z).rotation.z = .2;                                       // highback stripe
      add(deck, strapG, strapM, -.035, .082, z, false);                                                    // ankle strap
      add(deck, strapG, strapM, .1, .072, z, false);                                                       // toe strap
      bx(deck, .03, .02, .028, buckleM, -.035, .176, z + s * .07); bx(deck, .03, .02, .028, buckleM, .1, .16, z + s * .07); // ratchets
    }
  } else {
    const KT = rGearTex(), skiM = M('ski', kit.gear, { roughness: 1, map: KT.map, roughnessMap: KT.rough, emissive: 0xffffff, emissiveMap: KT.em, emissiveIntensity: .6 }), pl = M('plate', 0x1c1f25, { roughness: .45 });
    for (const s of [-1, 1]) {
      const g = named(new THREE.Group(), 'ski' + s); g.position.x = s * .13; deck.add(g); skis.push(g);
      add(g, skiGeo(), skiM, 0, .018, 0).userData.solo = true;
      bx(g, .074, .03, .12, pl, 0, .05, -.15);                                                            // toe piece
      sp(g, .034, .02, .05, pl, 0, .072, -.15, true);                                                     // toe wings
      bx(g, .074, .04, .14, pl, 0, .055, .2); bx(g, .03, .014, .1, poleM, 0, .08, .2);                    // heel piece and lever
      bx(g, .06, .012, .38, poleM, 0, .038, .02);                                                         // binding plate
      for (const b of [-1, 1]) { const br = bx(g, .008, .05, .012, poleM, b * .042, .02, .24); br.rotation.x = .5; } // brakes
    }
  }

  // figure: one smooth skinned body (shaped jacket, baggy pants) over the same joint rig the poses drive;
  // helmet, goggles, gaiter, mitts and boots ride rigidly on their joints
  const fig = new THREE.Group(); body.add(fig); if (!ski) fig.rotation.y = -Math.PI / 2;
  const footX = ski ? .13 : .27, hipX = ski ? .12 : .17, SEG = .45;
  const legs = [], arms = [];
  const bootM = M('boot', ski ? kit.gear : 0x2a2d33, { roughness: ski ? .32 : .78 }), soleM = M('sole', 0x111317, { roughness: .95 }), midM = M('midsole', 0xd7d9dc, { roughness: .6 }),
    rubM = M('rubber', 0x1b1d21, { roughness: .9 }), lacesM = M('laces', ski ? kit.hat : kit.gear, { roughness: .6 }), trimM = M('trim', shade(kit.hoodie, .62), { roughness: .9 });
  for (const s of [-1, 1]) {
    const hip = named(new THREE.Group(), 'hip' + s); hip.position.set(s * hipX, .9, 0); fig.add(hip);
    const knee = named(new THREE.Group(), 'knee' + s); knee.position.y = -SEG; hip.add(knee);
    const boot = named(new THREE.Group(), 'boot' + s); boot.position.set(0, -SEG + .02, -.03); knee.add(boot); // stays flat on the gear
    sp(boot, ski ? .075 : .086, .07, ski ? .165 : .158, bootM, 0, 0, -.035, false, true);
    sp(boot, ski ? .07 : .08, .042, ski ? .07 : .07, ski ? bootM : rubM, 0, -.03, ski ? -.15 : -.145, true);   // toe cap
    sp(boot, ski ? .065 : .074, .05, .06, ski ? bootM : rubM, 0, -.02, ski ? .085 : .075, true);               // heel counter
    bx(boot, ski ? .13 : .162, .026, ski ? .33 : .318, soleM, 0, -.062, -.03, true);                      // sole
    if (!ski) {
      bx(boot, .166, .012, .322, midM, 0, -.044, -.03);                                                   // midsole stripe
      for (const z of [-.14, -.03, .08]) bx(boot, .15, .008, .034, soleM, 0, -.079, z);                  // lugs
    } else {
      bx(boot, .1, .02, .05, soleM, 0, -.054, -.2); bx(boot, .1, .02, .05, soleM, 0, -.054, .13);           // toe and heel lugs
    }
    add(knee, limb(ski ? .078 : .092, ski ? .082 : .096, .22), bootM, 0, -SEG + .24, 0, true); // shaft or hard-shell cuff, follows the shin
    cy(knee, ski ? .088 : .1, .014, ski ? bootM : rubM, 0, -SEG + .35, 0, 14);                             // cuff rim
    if (ski) {
      for (let k = 0; k < 4; k++) bx(knee, .03, .014, .05, poleM, s * .074, -SEG + .06 + k * .055, -.025);
      cy(knee, .086, .03, accent, 0, -SEG + .3, 0, 14);                                                    // power strap
      bx(knee, .02, .036, .02, poleM, 0, -SEG + .3, -.086);
    } else {
      bx(knee, .05, .16, .02, lacesM, 0, -SEG + .13, -.092);                                              // lace cover
      for (let k = 0; k < 4; k++) bx(knee, .06, .008, .016, rubM, 0, -SEG + .07 + k * .035, -.094);        // lace bars
      cy(knee, .02, .012, poleM, s * .094, -SEG + .17, -.01, 10).rotation.z = Math.PI / 2;                 // dial
    }
    legs.push({ hip, knee, boot, s });
    rFlatten(boot, SK + 'boot' + s); rFlatten(knee, SK + 'knee' + s);
  }
  const upper = named(new THREE.Group(), 'upper'); upper.position.y = .9; fig.add(upper);
  sp(upper, .18, .12, .14, M('seat', suitC, { roughness: .92 }), 0, -.08, .01, true);                     // seat of the pants
  const hood = add(upper, new THREE.TorusGeometry(.13, .058, 8, 18, Math.PI * 1.2), hoodieM, 0, .66, .035);
  hood.rotation.set(Math.PI / 2, 0, -(Math.PI * .6 - Math.PI / 2)); hood.scale.set(.95, .9, .75);
  if (ST.pack) { // backpack: lid, main body, front pocket, side pockets, straps over the shoulders
    const rip = rRipTex(), packM = M('pack', shade(kit.hoodie, .72), { roughness: .9, map: rip }), lidM = M('packLid', shade(kit.hat, 1), { roughness: .8, map: rip });
    bx(upper, .3, .4, .13, packM, 0, .37, .215, true); bx(upper, .31, .12, .14, lidM, 0, .59, .215, true); bx(upper, .24, .2, .05, packM, 0, .27, .29);
    for (const sx of [-1, 1]) { cy(upper, .035, .2, packM, sx * .17, .33, .22, 8); bx(upper, .22, .03, .012, dark, 0, .5, .286); }
    for (const sx of [-1, 1]) {
      const sg = rres('packStrap' + sx, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[.1, .6, .2], [.11, .68, .1], [.115, .69, -.03], [.115, .63, -.145], [.115, .45, -.168], [.12, .3, -.16], [.19, .27, -.05], [.17, .3, .12]].map(([x, y, z]) => new THREE.Vector3(x * sx, y, z))), 22, .017, 5));
      add(upper, sg, dark, 0, 0, 0).userData.solo = true;
      bx(upper, .026, .02, .014, buckleM, sx * .12, .34, -.17);
    }
  }
  const head = named(new THREE.Group(), 'head'); head.position.y = .82; upper.add(head);
  const helmet = add(head, rres('helmetShell', () => new THREE.SphereGeometry(.152, 24, 15, 0, Math.PI * 2, 0, Math.PI * .6)), hatM, 0, .02, .006); helmet.scale.set(1, .98, 1.13); helmet.userData.solo = true;
  const rim = add(head, rres('helmetRim', () => new THREE.TorusGeometry(.1446, .008, 3, 24)), dark, 0, .02 + Math.cos(Math.PI * .6) * .152 * .98, .006, false); rim.rotation.x = Math.PI / 2; rim.scale.set(1, 1.13, 1);
  for (const sx of [-1, 1]) sp(head, .026, .06, .052, hatM, sx * .132, -.035, .01, true);                    // ear pads
  // vents: slots set into the shell along its curve
  for (const [ph, al] of [[.3, 0], [.62, .38], [.62, -.38], [.62, 0], [1.0, .95], [1.0, -.95], [.85, 2.6], [.85, -2.6]]) {
    const n = new THREE.Vector3(Math.sin(ph) * Math.sin(al), Math.cos(ph), -Math.sin(ph) * Math.cos(al));
    const v = bx(head, .016, .055, .003, dark, n.x * .1523, .02 + n.y * .1523 * .98, .006 + n.z * .1523 * 1.13);
    v.quaternion.setFromUnitVectors(_zAxis, new THREE.Vector3(n.x, n.y * .98, n.z * 1.13).normalize());
  }
  const brim = add(head, rres('brim', () => new THREE.CylinderGeometry(.158, .184, .03, 22, 1, true, Math.PI - 1.15, 2.3)), M('brim', kit.hat, { roughness: .35, side: THREE.DoubleSide }), 0, .075, .0, false); brim.scale.z = 1.13;
  sp(head, .016, .016, .02, dark, 0, .0, .18 * 1.0, true); bx(head, .05, .012, .014, dark, 0, -.01, .172);   // rear dial
  const ring = (r, h, start, len, mat) => { const g = rres(`ring${r},${h},${start},${len}`, () => new THREE.CylinderGeometry(r, r, h, 28, 1, true, start, len)); const m = new THREE.Mesh(g, mat); m.scale.z = 1.13; return m; };
  const strapR = ring(.16, .042, 0, Math.PI * 2, M('gstrap', kit.gear, { roughness: .6, side: THREE.DoubleSide, map: rStrapTex() })); strapR.position.y = .008; head.add(strapR);
  const fm = M('frame', 0x15181e, { roughness: .45, side: THREE.DoubleSide });
  const frame = ring(.168, .078, Math.PI - 1.1, 2.2, fm); frame.position.set(0, .006, 0); head.add(frame);
  for (const y of [-.034, .046]) { const lip = ring(.172, .012, Math.PI - 1.15, 2.3, fm); lip.position.set(0, y, 0); head.add(lip); } // foam rims
  const lensR = ring(.171, .062, Math.PI - 1.0, 2.0, lens); lensR.position.set(0, .006, 0); lensR.material.side = THREE.DoubleSide; head.add(lensR);
  bx(head, .03, .04, .02, fm, 0, -.012, -.188);                                                             // nose bridge
  // chin strap and cup
  const strapB = M('chin', 0x1b1d22, { roughness: .8 });
  for (const sx of [-1, 1]) { const a = new THREE.Vector3(sx * .134, -.01, .0), b = new THREE.Vector3(sx * .07, -.158, -.09), st = bx(head, .012, .012, a.distanceTo(b), strapB, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); st.quaternion.setFromUnitVectors(_zAxis, b.clone().sub(a).normalize()); }
  sp(head, .05, .02, .036, strapB, 0, -.162, -.105, true); bx(head, .014, .014, .014, buckleM, .07, -.12, -.075);
  const gaitM = M('gaiter', kit.pants, { roughness: 1, map: rGaiterTex() });
  const gaiter = add(head, rres('gaiter', () => { const g = new THREE.CylinderGeometry(.115, .122, .14, 24, 1, true); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 3, u.getY(i)); return g; }), gaitM, 0, -.088, -.004, false); gaiter.scale.z = 1.12; gaiter.material.side = THREE.DoubleSide;
  sp(head, .0375, .035, .03, M('gaiterNose', kit.pants, { roughness: 1 }), 0, -.062, -.128, true);
  rFlatten(head, SK + 'head');
  for (const s of [-1, 1]) {
    const sh = named(new THREE.Group(), 'sh' + s); sh.position.set(s * .29, .56, 0); upper.add(sh);
    const el = named(new THREE.Group(), 'el' + s); el.position.y = -.3; sh.add(el);
    const mittM = M('mitt', kit.mitt, { map: rMittTex(), roughness: .9 }), mcuff = M('mcuff', shade(kit.mitt, .8), { roughness: .8 });
    add(el, limb(.07, .058, .1, 12), mcuff, 0, -.23, 0, false);                                            // gauntlet cuff over the sleeve
    add(el, limb(.062, .062, .014, 12), dark, 0, -.31, 0, false);                                         // wrist strap
    const palm = sp(el, .05, .05, .04, mittM, 0, -.335, -.004, true, true); palm.rotation.y = s > 0 ? Math.PI : 0;
    const fing = sp(el, .047, .052, .037, mittM, 0, -.383, -.006, true, true); fing.rotation.y = palm.rotation.y;
    const thumb = sp(el, .021, .036, .021, mittM, -s * .03, -.33, -.04, true); thumb.rotation.x = -.5;
    let pole = null;
    if (ski) {
      const grip = rres('grip', () => new THREE.LatheGeometry([[0, 0], [.021, 0], [.027, -.01], [.022, -.025], [.024, -.05], [.021, -.08], [.024, -.11], [.021, -.14], [.017, -.165], [.0, -.17]].map(([r, y]) => new THREE.Vector2(r, y)), 9));
      pole = add(el, limb(.011, .007, 1.15), poleM, 0, -.32, 0); pole.rotation.x = -.35;
      add(pole, grip, M('grip', 0x26292f, { roughness: .95 }), 0, .06, 0, false);
      add(pole, new THREE.TorusGeometry(.036, .006, 4, 10), dark, 0, .0, .02, false);                      // strap loop
      add(pole, new THREE.CylinderGeometry(.045, .03, .014, 8), dark, 0, -1.02, 0, false);
      add(pole, new THREE.ConeGeometry(.008, .05, 6), poleM, 0, -1.17, 0, false).rotation.x = Math.PI;
    }
    rFlatten(el, SK + 'el' + s);
    arms.push({ sh, el, s, q: new THREE.Quaternion(), pole });
  }
  // bones sit on the rig's joints; the body is skinned to them in this rest pose (legs and arms straight down)
  const bones = [fig, upper, legs[0].hip, legs[0].knee, legs[1].hip, legs[1].knee, arms[0].sh, arms[0].el, arms[1].sh, arms[1].el].map(g => { const bn = new THREE.Bone(); g.add(bn); return bn; });
  root.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(bones);
  const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  // rings are [y, rx, rz, z offset]; a part's uv wraps the ring from angle th0 (u 0..1), mapped onto the atlas columns `ur` and rows `yr`
  const skinGeo = parts => {
    const pos = [], uvs = [], si = [], sw = [], idx = [];
    for (const { rings, seg, at, wf, fold = 0, sq = 1, th0 = 0, ur, yr } of parts) {
      const base = pos.length / 3, cols = seg + 1;
      for (const [y, rx, rz, oz = 0] of rings) for (let k = 0; k <= seg; k++) {
        const th = th0 + k / seg * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th);
        const f = 1 + fold * Math.sin(th * 5 + y * 23) * Math.sin(y * 31 + th * 2); // cloth creases
        pos.push(at[0] + Math.sign(sn) * Math.pow(Math.abs(sn), sq) * rx * f, at[1] + y, at[2] + oz + Math.sign(cs) * Math.pow(Math.abs(cs), sq) * rz * f);
        uvs.push(ur[0] + (ur[1] - ur[0]) * k / seg, (y - yr[0]) / (yr[1] - yr[0]));
        const w = wf(y); for (let q = 0; q < 4; q++) { si.push(w[q] ? w[q][0] : 0); sw.push(w[q] ? w[q][1] : 0); }
      }
      for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < seg; k++) {
        const p0 = base + j * cols + k, p1 = p0 + 1; idx.push(p0, p0 + cols, p1, p1, p0 + cols, p1 + cols);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal; let off = 0; // the duplicated seam vertices share one normal
    for (const { rings, seg } of parts) { const cols = seg + 1; for (let r = 0; r < rings.length; r++) { const a = off + r * cols, b = a + seg; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); } off += rings.length * cols; }
    return keepRes(g);
  };
  const blend = (b0, b1, t) => t <= 0 ? [[b0, 1]] : t >= 1 ? [[b1, 1]] : [[b0, 1 - t], [b1, t]];
  const T = (y, rx, rz = rx, oz = 0) => [y, rx, rz, oz];
  const fit = ST.fit, fz = 1 + (fit - 1) * .6, hem = (ski ? .235 : .28) * ST.hem, sl = .5 + fit * .5, lr = (ski ? .84 : 1) * ST.legs;
  const Tj = (y, rx, rz) => T(y, rx * fit, rz * fz);
  const jacket = [{ at: [0, .9, 0], seg: 32, sq: .78, fold: .01, th0: 0, ur: [0, J_TW / 512], yr: [-.22, .8], wf: () => [[1, 1]], rings: [ // torso: collar, boxy shoulders that taper to the waist, a gathered hem
    Tj(.715, .122, .112), Tj(.7, .128, .118), Tj(.67, .14, .124), Tj(.64, .19, .13), Tj(.6, .245, .142), Tj(.53, .252, .152), Tj(.43, .238, .155), Tj(.3, .222, .152), Tj(.16, .212, .15),
    Tj(.03, hem * .9, .154), Tj(-.08, hem, .168), Tj(-.17, hem * 1.0, .17), Tj(-.2, hem * .94, .164), Tj(-.215, hem * .9, .158)] }];
  const pants = [];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, sh = 6 + i * 2, el = sh + 1, hp = 2 + i * 2, kn = hp + 1;
    jacket.push({ at: [s * .29, 1.46, 0], seg: 18, fold: .03, th0: i ? 0 : Math.PI, ur: [J_SX / 512, 1], yr: [-.57, .055], rings: [T(.055, .062), T(.03, .094 * sl), T(-.05, .103 * sl), T(-.16, .097 * sl), T(-.25, .092 * sl), T(-.3, .09 * sl), T(-.36, .09 * sl), T(-.45, .094 * sl), T(-.5, .1), T(-.54, .102), T(-.565, .095), T(-.575, .088)],
      wf: y => y > 0 ? [[sh, 1 - .45 * sm(0, .055, y)], [1, .45 * sm(0, .055, y)]] : blend(sh, el, sm(-.2, -.4, y)) });
    pants.push({ at: [s * hipX, .9, 0], seg: 20, fold: .04, th0: i ? 0 : Math.PI, ur: [0, 1], yr: [-.9, .12], rings: [T(.1, .11 * lr), T(.04, .135 * lr), T(-.05, .144 * lr), T(-.18, .136 * lr), T(-.3, .128 * lr), T(-.4, .125 * lr, .127 * lr, -.004),
      T(-.45, .13 * lr, .14 * lr, -.014), T(-.5, .126 * lr, .13 * lr, -.008), T(-.6, .125 * lr), T(-.72, .13 * lr), T(-.8, .138 * lr), T(-.85, .158 * lr), T(-.885, .166 * lr), T(-.9, .158 * lr)],
      wf: y => y > 0 ? [[hp, 1 - .5 * sm(0, .12, y)], [1, .5 * sm(0, .12, y)]] : blend(hp, kn, sm(-.33, -.57, y)) });
  }
  const gk = SK; // geometry depends only on gear and style, so riders share it
  const jacketM = fab('jacket', kit.hoodie, rJacketTex(ST.tex), { skinning: true }), pantsM = fab('pants', suitC, rPantsTex(ST.tex), { skinning: true });
  for (const [parts, mat, nm] of [[jacket, jacketM, 'jacketGeo'], [pants, pantsM, 'pantsGeo']]) {
    const m = new THREE.SkinnedMesh(rres(nm + gk, () => skinGeo(parts)), mat); fig.add(m); m.updateMatrixWorld(true); m.bind(skel); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  }
  rFlatten(upper, SK + 'upper'); rFlatten(deck, SK + 'deck'); skis.forEach(g => rFlatten(g, SK + g.name));

  // grab targets in figure space: [arm index (0 left, 1 right, 2 both), x, y, z, then the right hand's x, y, z for two-handed grabs]
  const GT = ski
    ? { Safety: [1, .2, .12, .02], Japan: [0, -.16, .16, .35], Mute: [1, -.12, .12, -.45], Tail: [1, .13, .14, .62],
        Nose: [0, -.13, .16, -.62], Critical: [1, .08, .18, -.55], Blunt: [0, -.2, .16, .55], 'Truck Driver': [2, -.13, .2, -.52, .13, .2, -.52] }
    : { Indy: [1, .08, .12, -.17], Melon: [0, -.08, .12, .17], Mute: [0, -.1, .12, -.17], Tail: [1, .74, .12, 0],
        Nose: [0, -.74, .12, 0], Method: [0, -.04, .22, .17], Stalefish: [1, .22, .12, .17], Japan: [0, -.2, .18, -.17] };
  const TWEAK = ski
    ? { Safety: [0, 0, .35], Japan: [.55, 0, 0], Mute: [0, .3, 0], Tail: [-.45, 0, 0], Nose: [.45, 0, 0], Critical: [.3, .35, 0], Blunt: [-.35, -.3, 0], 'Truck Driver': [.6, 0, 0] }
    : { Indy: [0, 0, .3], Melon: [0, 0, -.32], Mute: [.12, 0, .25], Tail: [-.35, 0, 0], Nose: [0, 0, -.35], Method: [-.6, 0, -.25], Stalefish: [-.25, 0, .3], Japan: [.5, 0, .3] };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), DOWN = new THREE.Vector3(0, -1, 0), e = new THREE.Euler();
  let t = 0;
  // pose-only state: landing absorb spring, wobble spring, smoothed blends; nothing here is allocated per frame
  const S = { ab: { x: 0, v: 0 }, wb: { x: 0, v: 0 }, pAir: false, lastVy: -5, landT: 9, landImp: 0, landSk: 0, wsign: 1, tk: 0, gw: 0, dk: 0, idl: 0, ps: 0, push: 0, pwS: 0, balS: 0, sitT: 0, flipS: 0 };
  const spr = (o, tg, k, c, dt) => { o.v += (k * (tg - o.x) - c * o.v) * dt; o.x += o.v * dt; return o.x; };
  const gz = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }; // smoothstep, either direction
  return {
    root, lean, trick, upper, head, legs, arms, deck,
    /* c: crouch 0..1; grab: name or null; ctx: { air, carve, spin, lift, speed, vy, ttl, flip, sw, perp, pipe, pw, bal, press, ... } (every field optional, so old replays still pose) */
    pose(c, grab, dt, ctx = {}) {
      dt = Math.min(dt, .05); t += dt;
      const gt = grab && GT[grab];
      const air = !!ctx.air, bail = !!ctx.bail, rail = !!ctx.rail, lift = !!ctx.lift, ground = !air && !bail && !rail && !lift;
      const speed = ctx.speed || 0, spd = clamp(speed / 24, 0, 1), carve = clamp(ctx.carve || 0, -1.3, 1.3), ac = Math.min(1, Math.abs(carve)), sgn = ctx.sw ? -1 : 1;
      const tl = ctx.ttl != null ? ctx.ttl : 9, load = ctx.load || 0, windup = ctx.windup || 0, bal = ctx.bal || 0, pw = ctx.pw || 0, flip = ctx.flip || 0;
      const pr = ctx.press === 'nose' ? 1 : ctx.press === 'tail' ? -1 : 0;

      /* ---- landing: touchdown loads a spring; depth follows how hard you came down ---- */
      if (air) { if (ctx.vy != null) S.lastVy = ctx.vy; S.pAir = true; S.landT = 9; }
      else if (S.pAir) {
        S.pAir = false;
        if (!bail && !lift) {
          const imp = clamp(-S.lastVy / 14, 0, 1) * (rail ? .6 : 1);
          S.landT = 0; S.landImp = imp; S.landSk = ctx.sketch > 0 ? 1 : 0; S.wsign = -S.wsign;
          S.ab.v += 4 + 16 * imp + (S.landSk ? 4 : 0);
          S.wb.v += S.wsign * (S.landSk ? 5 + 9 * imp : .6 + 2 * imp);
        }
      }
      S.landT += dt;
      const ab = spr(S.ab, 0, 120, 11, dt), wob = spr(S.wb, 0, 70, S.landSk ? 2.6 : 5, dt), landW = S.landT < 1 ? 1 - gz(.45, 1, S.landT) : 0;
      S.pwS = lerp(S.pwS, pw, damp(10, dt)); S.balS = lerp(S.balS, bal, damp(12, dt));
      S.idl = lerp(S.idl, ground && ctx.idle ? 1 : ground && speed < 2.2 && !ctx.gtuck ? .55 : 0, damp(1.6, dt));
      S.flipS = lerp(S.flipS, air || bail ? flip : 0, damp(9, dt));

      /* ---- crouch: wind-up, pop extension, stomp, landing absorb, carve depth, pipe pump, speed tuck ---- */
      let cc = gt ? .8 : c;
      const pop = air && ctx.popT != null && ctx.popT < .32 ? 1 - ctx.popT / .32 : 0;
      cc += ab * .42 + load * .22 + (ground ? ac * (.08 + .14 * spd) : 0);
      cc -= pop * .55;
      if (air && !ctx.tuck && !gt && tl < .34) cc -= (1 - tl / .34) * .32;             // stomp: legs reach for the snow
      if (ground && ctx.pipe) cc += (Math.abs(S.pwS) - .5) * .32;                        // compress through the transition, extend up the wall
      if (ctx.gtuck) cc = Math.max(cc, .64 + .3 * spd);                                  // lower, tighter at speed
      if (S.idl > .01) cc += Math.sin(t * 1.7) * .014 * S.idl;                           // breathing
      if (rail) cc += Math.sin(t * 5.3) * .02 * (.3 + Math.abs(S.balS));
      cc = clamp(cc, -.25, 1);
      // tucked knees-to-chest on flips and corks (a lighter tuck for flat spins)
      const tkT = air && ctx.tuck && !gt ? (S.flipS > 1.8 ? 1 : .45) * (tl < .3 ? clamp(tl / .3, 0, 1) : 1) : 0;
      S.tk = lerp(S.tk, tkT, damp(12, dt));
      // grabs: the board is brought up to the hand while the legs fold, then pushed out on a tweak
      S.gw = lerp(S.gw, gt ? 1 : 0, damp(gt ? 14 : 9, dt));
      S.dk = lerp(S.dk, S.gw * (ski ? .2 : .24), damp(16, dt));
      const dk = S.dk;

      const hipY = lerp(upper.position.y, .93 - .36 * cc - (lift ? .02 : 0), damp(16, dt));
      upper.position.y = hipY;
      // angulation: roll to the inside (right is positive); hips drop inside, outside leg stays long
      const rollR = ground && ski ? carve * (.07 + .05 * spd) : 0, pOff = ground && !ski ? pr * .05 : 0;
      let sitSw = 0;
      for (const L of legs) {
        const hy = hipY - L.s * rollR * 1.4 - L.s * pOff;
        const reach = clamp((hy - .1 - dk) / (2 * SEG), .25, 1), a = Math.acos(reach);
        L.hip.position.y = hy;
        L.hip.rotation.x = a + S.tk * .95;
        L.knee.rotation.x = -2 * a - S.tk * 1.25 - (ski && ground ? Math.max(0, rollR * L.s) * 3 : 0);
        L.hip.rotation.z = L.s * (footX - hipX) * 1.2; // splay the legs out so the boots sit in the bindings (±footX)
        L.boot.rotation.x = a + S.tk * .3;
      }
      if (lift) {
        // seated on the chair: thighs forward, shins hanging with a lazy swing
        S.sitT += dt;
        for (const L of legs) {
          const sw = Math.sin(t * 1.25 + L.s * 1.7) * .13 + Math.sin(t * .6) * .05, hx = 1.4;
          L.hip.position.y = hipY; L.hip.rotation.x = hx; L.knee.rotation.x = -hx - .15 + sw; L.boot.rotation.x = -(hx - hx - .15 + sw) - .45; L.hip.rotation.z = L.s * (footX - hipX) * .6;
          sitSw += sw * .5;
        }
      }
      // the gear hangs from the boots: it rises with a tuck or a grab and dangles on the chair
      let fy = 0, fz = 0, ft = 0;
      for (const L of legs) {
        const h1 = L.hip.rotation.x, h2 = h1 + L.knee.rotation.x;
        fy += (L.hip.position.y - SEG * Math.cos(h1) - SEG * Math.cos(h2) - .1) * .5; fz -= (SEG * Math.sin(h1) + SEG * Math.sin(h2)) * .5; ft += (h2 + L.boot.rotation.x) * .5;
      }
      deck.position.y = lerp(deck.position.y, fy, damp(lift ? 8 : 22, dt));
      deck.position.z = lerp(deck.position.z, ski ? fz : 0, damp(12, dt));
      deck.position.x = lerp(deck.position.x, ski ? 0 : -fz, damp(12, dt));

      /* ---- torso: forward hinge, roll counter to the lean, pitch for presses, wobble ---- */
      let hinge = .12 + .38 * cc + (gt ? .2 : 0) + ab * .32 + load * .1 + (ctx.gtuck ? (ski ? .45 + .25 * spd : .2 + .15 * spd) : 0);
      let rollTorso = 0, pitchF = 0, twist = 0;
      if (ground) {
        rollTorso = -carve * (ski ? .1 : .3) * (.4 + ac);                                  // upper body stays counter-balanced against the board's lean
        pitchF = pr * .6;
        twist = ski ? -carve * .1 : 0;
      }
      if (ski && pr) { hinge += pr * .38; pitchF = 0; }
      if (lift) { hinge = -.06 + Math.sin(t * .5) * .02; }
      if (rail) rollTorso = -S.balS * (ski ? .22 : .3);
      if (S.idl > .01 && ground) rollTorso += Math.sin(t * .7) * .05 * S.idl + Math.sin(t * .31 + 1) * .03 * S.idl;      // weight shifting
      if (ground && ctx.pipe) rollTorso += S.pwS * .16;
      const landRoll = wob * (S.landSk ? .5 : .35);
      // torso yaw: spins lead with the shoulders; wind-up coils against the spin and unwinds in the air
      const spinLead = clamp((ctx.spin || 0) * (air ? .075 : .04), -.75, .75);
      let tyaw = (ski ? 0 : .38 * sgn) + (air ? spinLead : spinLead * .5) - windup * .95 + twist;
      if (air && !gt && tl < .5) tyaw = lerp(tyaw, ski ? 0 : .38 * sgn, gz(.5, .1, tl));   // unwinds to face the landing
      if (rail && ctx.perp) tyaw += ski ? .5 : -.55 * sgn;                              // board slides: shoulders counter-rotated to the board
      if (lift) tyaw = ski ? 0 : .45;
      // style arch on a tweaked grab
      const arch = gt ? S.gw * (TWEAK[grab] ? Math.abs(TWEAK[grab][0]) + Math.abs(TWEAK[grab][2]) : 0) : 0;
      let ux = -hinge, uz = 0;
      if (ski) uz = -rollTorso - landRoll;
      else { ux += -sgn * rollTorso * 1 - sgn * landRoll; uz = sgn * pitchF; }
      if (gt) ux += arch * .25;
      const bst = bail ? (ctx.spin || 0) : 0, gu = bail && bst > 1.7 ? clamp((bst - 1.7) / .7, 0, 1) : 0;
      if (bail) {
        const w = clamp(S.flipS / 6, 0, 1);
        if (bst < .7) { ux = -(.3 + w * .5); tyaw = Math.sin(bst * 7) * .5 * w; }
        else if (bst < 1.7) { ux = .05 + Math.sin(t * 2.2) * .03; tyaw = 0; }                      // sprawled, heaving
        else { ux = -(1.15 * (1 - gu) + .2 * gu); tyaw = (ski ? 0 : .38 * sgn) * gu; uz = Math.sin(gu * 9) * (1 - gu) * .08; }  // pushing up, then standing
        if (bst < 1.7) uz = Math.sin(bst * 9) * .2 * w;
      }
      upper.rotation.x = lerp(upper.rotation.x, ux, damp(bail ? 7 : 11, dt));
      upper.rotation.y = lerp(upper.rotation.y, tyaw, damp(air ? 12 : 8, dt));
      upper.rotation.z = lerp(upper.rotation.z, uz + Math.sin(t * 2.1) * .03 * (ground && !ctx.idle ? 1 : 0), damp(8, dt));

      /* ---- head: leads spins, spots the landing, looks into the turn and around when stopped ---- */
      const hb = ski ? 0 : .95 * sgn;
      let hy = hb;
      if (ground) hy += (ski ? -carve * .22 : -carve * .18 * sgn) + windup * .8; // heelside sits down a little, toeside rises a little
      if (air) {
        hy += clamp((ctx.spin || 0) * .1, -.8, .8);
        if (tl < .6 && !gt) hy = lerp(hy, hb, gz(.6, .15, tl));                                  // spot the landing
      }
      if (rail) hy += (ctx.perp ? .55 * sgn : 0) + S.balS * .25;
      if (bail) hy = hb + (bst < 1.7 ? Math.sin(bst * 6) * .5 * clamp(S.flipS / 4, 0, 1) : 0);
      // slow idle glances
      if (S.idl > .01) hy += (Math.sin(t * .37) * .5 + Math.sin(t * .93 + 1) * .3 + Math.sin(t * 1.9) * .08) * S.idl;
      if (lift) hy = hb * .6 + clamp(ctx.look || 0, -2, 2) * .55 + Math.sin(t * .31) * .35 + Math.sin(t * .83) * .12;
      head.rotation.y = lerp(head.rotation.y, hy, damp(S.idl > .3 && !lift ? 3 : lift ? 4 : 10, dt));
      const hx = .15 * cc + hinge * .5 + (lift ? .06 : 0) + (ctx.gtuck ? .3 : 0) - (bail && bst < 1.7 ? .4 : 0) + (air && tl < .6 ? .1 : 0);
      head.rotation.x = lerp(head.rotation.x, hx, damp(8, dt));
      head.rotation.z = lerp(head.rotation.z, ground ? -carve * .08 * (ski ? 1 : -sgn) + wob * .3 : rail ? S.balS * .1 : 0, damp(8, dt));

      /* ---- gear tweak and grab ---- */
      const tw = gt ? TWEAK[grab] : [0, 0, 0];
      const tgt = ski ? skis : [deck];
      tgt.forEach((g, i) => { g.rotation.x = lerp(g.rotation.x, tw[0] * (1 + .25 * arch), damp(10, dt)); g.rotation.y = lerp(g.rotation.y, tw[1] * (i ? -1 : 1), damp(10, dt)); g.rotation.z = lerp(g.rotation.z, tw[2] * (1 + .25 * arch) + (ski ? 0 : ft), damp(10, dt)); });
      if (ski) deck.rotation.x = lerp(deck.rotation.x, ft, damp(10, dt));
      root.updateMatrixWorld(true);
      const plantW = ski && ctx.plant ? ctx.plant : null;
      // very slow on skis: a pole push every second or so
      const pushing = ski && ground && !gt && speed > .15 && speed < 3 && !ctx.idle;
      S.push = pushing ? S.push + dt * 1.5 : 0;
      const pph = S.push % 1;
      for (let i = 0; i < 2; i++) {
        const A = arms[i];
        let bend = .55, stretch = 1, poleRot = -.35;
        const gk = gt && (gt[0] === i ? 1 : gt[0] === 2 ? 1 + i * 3 : 0);
        const swing = Math.sin(t * 2.1 + i) * .05;
        if (gk) {
          A.sh.getWorldPosition(v1);
          fig.localToWorld(v2.set(gt[gk], gt[gk + 1] + dk, gt[gk + 2]));
          v2.sub(v1); const len = v2.length();
          upper.getWorldQuaternion(qb); v2.applyQuaternion(qb.invert()).normalize();
          A.q.setFromUnitVectors(DOWN, v2); bend = len > .62 ? 0 : clamp((.62 - len) * 2, 0, .8); stretch = clamp(len / .6, .7, 1.6);
        } else if (gt) {
          // the free arm balances out wide, counter to the grab
          e.set(.1 + Math.sin(t * 3 + i) * .05, 0, A.s * (1.35 + arch * .25)); A.q.setFromEuler(e); bend = .18;
        } else if (lift) {
          // one hand resting on the thigh, the other on the bar; a little fidget
          if (i) { e.set(.55 + Math.sin(t * .5) * .05, 0, A.s * .15); bend = 1.1; } else { e.set(.5 + Math.sin(t * .9) * .08, 0, A.s * .22); bend = .95 + Math.sin(t * .7) * .1; }
          A.q.setFromEuler(e);
        } else if (bail) {
          const w = clamp(S.flipS / 6, 0, 1);
          if (bst < .7) {
            // arms trail the tumble: thrown back against the rotation, flailing less as it slows
            e.set(-.9 * w + Math.sin(bst * 15 + i * 2) * (.4 + .9 * w), Math.cos(bst * 11 + i) * .5, A.s * (1.05 + w * .35 + Math.sin(bst * 13 + i) * .5 * w)); bend = .35 + Math.abs(Math.sin(bst * 9 + i)) * .6 * w;
          } else if (bst < 1.7) { e.set(-.2, 0, A.s * (1.25 + Math.sin(bst * 2) * .1 + Math.sin(t * 2.2) * .03)); bend = .2; }
          else { e.set(1.3 * (1 - gu * .85), 0, A.s * (.45 + gu * .1)); bend = 1.1 - gu * .6; }   // hands to the snow, press up, arms drop
          A.q.setFromEuler(e);
        } else if (ground && S.landT < .9 && !ctx.gtuck && landW > .02) {
          // landing: arms drop with the compression, then recover. Sketchy ones flail or drag a hand
          const amp = S.landSk ? Math.exp(-S.landT * 2.6) : 0, ph = t * 16 + i * Math.PI, drag = S.landSk && i === (S.wsign > 0 ? 1 : 0) && S.landT < .6 ? 1 - gz(.3, .6, S.landT) : 0;
          e.set(.25 + ab * .5 + Math.sin(ph) * 1.35 * amp, 0, A.s * (.55 + ab * .25 + .6 * amp + Math.cos(ph) * .3 * amp + drag * .3));
          A.q.setFromEuler(e); bend = .4 + ab * .25 - drag * .3 - amp * .1;
        } else if (ctx.pipe && air) {
          // reaching over the coping
          e.set(2.3 + (i ? .15 : 0), 0, A.s * (.55 + i * .15)); A.q.setFromEuler(e); bend = .2;
        } else if (air && ctx.tuck && S.tk > .3) {
          // pulled in tight around the tucked knees
          e.set(.95, 0, A.s * .18); A.q.setFromEuler(e); bend = 1.35;
        } else if (air && tl < .5 && !ctx.tuck) {
          // opening out to spot the landing and brace
          e.set(.25 + (i ? .2 : 0) + ab * .3, 0, A.s * (1.25 - gz(.3, 0, tl) * .35)); A.q.setFromEuler(e); bend = .22 + (1 - gz(.5, .1, tl)) * .1;
        } else if (ctx.open) {
          e.set(.15 + (i ? .3 : 0), 0, A.s * 1.3); A.q.setFromEuler(e); bend = .18;
        } else if (air) {
          // arms loose and wide in the air; at the pop they swing up and through, a spin pulls them across
          const pp = ctx.popT != null && ctx.popT < .28 ? 1 - ctx.popT / .28 : 0, sl = clamp((ctx.spin || 0) * .08, -.5, .5) * (i ? 1 : -1);
          e.set(.25 + (i ? .3 : -.1) + pp * .9, sl * .5, A.s * (1.0 + (i ? .35 : 0) - pp * .45) + sl * .3); A.q.setFromEuler(e); bend = .35 - pp * .15;
        } else if (rail) {
          // arms out for balance; the side you're tipping toward reaches out, the other counters
          const b = S.balS * A.s;
          e.set(.15 + Math.sin(t * 6 + i * 2) * .06 + (ctx.perp ? (i ? .45 : -.25) : 0), 0, A.s * 1.2 + b * .65 + Math.sin(t * 9 + i) * .05 * Math.abs(S.balS)); A.q.setFromEuler(e); bend = .22 - b * .1;
        } else if (load > .05) {
          // loading a pop: arms wind back, ready to swing through
          e.set(-.75 * load, windup * .9, A.s * (.3 + .15 * load)); A.q.setFromEuler(e); bend = .55;
        } else if (ctx.gtuck) {
          // racing tuck: hands together in front on skis, arms in tight on a board
          if (ski) { e.set(1.15 + .15 * spd, 0, -A.s * .12); bend = 1.25; poleRot = 2.8; } else { e.set(.55, 0, A.s * .12); bend = 1.1; }
          A.q.setFromEuler(e);
        } else if (plantW && plantW.side === A.s) {
          // pole plant timed to the turn change: reach forward, tip touches down, then push through
          const pp = plantW.t / .45; e.set(.85 - pp * .95, 0, A.s * .28); A.q.setFromEuler(e); bend = .25 + pp * .2; poleRot = -.55 + pp * .4;
        } else if (pushing) {
          // double-pole push: reach, plant, drive the hands past the hips
          const reachP = pph < .35 ? gz(0, .35, pph) : 1 - gz(.35, .7, pph), drive = pph < .35 ? 0 : gz(.35, .7, pph) * (1 - gz(.7, 1, pph));
          e.set(.9 * reachP - .85 * drive + .1, 0, A.s * .3); A.q.setFromEuler(e); bend = .3 + .5 * (1 - reachP) * (1 - drive); poleRot = -.35 - .6 * reachP;
        } else {
          // relaxed hands, swinging with the carve; the inside hand drops toward the snow on a hard turn
          const drag = Math.max(0, carve * -A.s * (ski ? 0 : 1)), inn = Math.max(0, carve * A.s);
          e.set(.25 + swing + (ski ? .25 : 0) + ab * .5 + (ctx.pipe ? -S.pwS * .3 : 0), windup * .9, A.s * (.32 + drag * .6 + Math.abs(windup) * .4 + (ctx.pipe ? Math.abs(S.pwS) * .35 : 0) + ac * (ski ? .1 : .18) * (1 - inn * .5))); A.q.setFromEuler(e); bend = (ski ? .7 : .45 + drag * .3) + ab * .3;
        }
        A.sh.quaternion.slerp(A.q, damp(lift ? 8 : 14, dt));
        A.sh.scale.y = lerp(A.sh.scale.y, stretch, damp(14, dt));
        A.el.rotation.x = lerp(A.el.rotation.x, bend, damp(14, dt));
        if (A.pole) A.pole.rotation.x = lerp(A.pole.rotation.x, poleRot, damp(10, dt)); // poles tuck back under the arms in a tuck, plant on the turns
      }
    }
  };
}
let rider = makeRider(gear, KITS[kitKey], riderStyle);
scene.add(rider.root); linearize(rider.root);
function rebuildRider() {
  const old = rider.root;
  rider = makeRider(gear, KITS[kitKey], riderStyle);
  rider.root.position.copy(old.position); rider.root.rotation.copy(old.rotation);
  scene.remove(old); disposeObject(old);
  scene.add(rider.root); linearize(rider.root);
}

