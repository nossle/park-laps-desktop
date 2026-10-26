// Ski fields and park layouts.
'use strict';
/* ============================================================
   Ski fields & park layouts
   ============================================================ */
const KS = {
  S:  { H: 1.0, Lr: 4,  T: 3,  Ll: 11, w: 6 },
  M:  { H: 1.7, Lr: 6,  T: 6,  Ll: 16, w: 8 },
  L:  { H: 2.4, Lr: 8,  T: 9,  Ll: 26, w: 10 },
  XL: { H: 3.2, Lr: 10, T: 13, Ll: 30, w: 12 },
};
const Kk = (z, x, s) => ({ t: 'kick', z, x, size: s, ...KS[s], lipDrop: .2, ramp: 'para', taper: 1.4, style: 'park' });
const Nk = (z, x) => ({ t: 'kick', z, x, size: 'N', H: 1.6, Lr: 6, T: 0, Ll: 13, w: 14, lipDrop: .15, ramp: 'para', taper: 3, style: 'natural' });
const Dr = (z, x, h, w) => ({ t: 'kick', z, x, size: 'D', H: h, Lr: 22, T: 5, Ll: .6, w, lipDrop: 0, ramp: 'smooth', taper: 1.6, style: 'cliff' });
const Rl = (z, x, kind, len) => ({ t: 'rail', z, x, kind, len });
const Ro = (z, len, amp, wave) => ({ t: 'roll', z, len, amp, wave });
const Hip = (z, x, s, a) => ({ ...Kk(z, x, s), a, hip: true }); // a kicker angled off the fall line
const Spine = (z, x, H = 2.1, Lr = 6) => ({ ...Kk(z, x, 'M'), shape: 'spine', size: 'SPINE', H, Lr, T: 0, Ll: 0, lipDrop: 0, w: 10, len: 2 * Lr });
const StepUp = (z, x) => ({ ...Kk(z, x, 'M'), shape: 'stepup', size: 'STEP UP', H: 1.6, Lr: 6, G: 4, H2: 2.4, T: 6, Ll: 14, lipDrop: 0, w: 9, len: 6 + 4 + 3 + 6 + 14 });
const Pipe = (z, len, flatW, r) => ({ t: 'kick', style: 'pipe', name: 'Halfpipe', sx: 0, sz: z, a: 0, flatW, r, w: flatW + 2 * r, taper: 1.2, H: r, len });

const RESORTS = {
  cardrona: {
    key: 'cardrona', code: 'C', name: 'Cardrona', region: 'Cardrona Valley · Wānaka',
    tag: 'Big air line with jib lanes either side', time: 'Bluebird midday',
    L: 1110, slope: .2, W: 64, noise: .12, natural: 0, medals: [12000, 35000, 70000],
    sky: [0x2a78d2, 0xcfe5f5, 0xfff1d0], sunDir: [.4, .8, .3], sunInt: 1.05, sunCol: 0xfff4e0,
    hemi: [0xdbeaff, 0x9c8f73, .55], fog: [0xd3e5f2, 700, 8000],
    bd: { style: 'rounded', relief: 220, sideRise: .2, valleyDrop: 480, lake: null, land: 0xa08a5c, rock: 0x6e6658, snowDrop: 320 },
    rocks: 40, jacket: 0xff6a2b, board: 0x1fb6ff,
    features: [
      Ro(-50, 60, .7, 16),
      Kk(-130, -12, 'S'), Kk(-130, 12, 'M'),
      Rl(-200, -16, 'box', 10), Rl(-200, 0, 'rail', 12), Rl(-200, 16, 'down', 10),
      Kk(-260, 0, 'L'),
      Rl(-330, -12, 'rainbow', 10), Rl(-330, 12, 'kink', 14),
      Kk(-380, 0, 'L'),
      Kk(-470, 0, 'XL'),
      Rl(-555, -14, 'box', 14), Rl(-555, 14, 'rail', 12),
      Kk(-610, 0, 'XL'),
      Ro(-680, 50, .8, 15),
      Kk(-760, -11, 'M'), Kk(-760, 11, 'L'),
      Rl(-840, 0, 'kink', 14),
      StepUp(-428, 0), Spine(-857, 0, 1.6, 5),
      Hip(-300, -24, 'M', .35), Hip(-300, 24, 'M', -.35), Hip(-640, 24, 'M', -.35),
      Pipe(-875, 195, 7, 6),
    ]
  },
  treble: {
    key: 'treble', code: 'T', name: 'Treble Cone', region: 'Above Lake Wānaka',
    tag: 'Steep fall line, cliff drops and natural hits', time: 'Golden hour',
    L: 1000, slope: .27, W: 74, noise: .12, natural: .6, medals: [3000, 8000, 16000],
    sky: [0x3d6fb3, 0xf4d5a6, 0xffc27a], sunDir: [-.45, .3, -.75], sunInt: 1.15, sunCol: 0xffe9cf,
    hemi: [0xe4ecff, 0x6c6a74, .55], fog: [0xe9d3b5, 900, 9000],
    bd: { style: 'alps', relief: 260, sideRise: .3, valleyDrop: 950, lake: 0x2a6b97, land: 0x7a6d4e, rock: 0x5d5550, snowDrop: 260 },
    rocks: 170, jacket: 0x2bd27a, board: 0xff4d6d,
    features: [
      Dr(-120, -14, 3, 16), Nk(-125, 16),
      Ro(-200, 80, 1.0, 20),
      Nk(-320, 0),
      Dr(-380, 16, 4.5, 18), Dr(-400, -16, 3, 14),
      Kk(-470, -12, 'M'), Kk(-470, 12, 'L'),
      Rl(-545, -10, 'box', 12), Rl(-545, 10, 'rail', 12),
      Dr(-610, 0, 5, 26),
      Ro(-680, 60, .9, 18),
      Nk(-760, -15), Nk(-760, 15),
      Kk(-840, 0, 'XL'),
      Dr(-920, 0, 3.5, 30),
      Hip(-540, 24, 'M', -.35), Hip(-640, -24, 'M', .35),
    ]
  },
  remarks: {
    key: 'remarks', code: 'R', name: 'The Remarkables', region: 'Queenstown · Lake Wakatipu',
    tag: 'Rail garden under the jagged schist peaks', time: 'Alpenglow morning',
    L: 880, slope: .22, W: 62, noise: .12, natural: 0, medals: [12000, 40000, 85000],
    sky: [0x6b84b8, 0xf1d3d0, 0xffd2c2], sunDir: [.65, .38, -.25], sunInt: .95, sunCol: 0xffe2d6,
    hemi: [0xf0e0ef, 0x4a4a58, .6], fog: [0xe6d2d6, 700, 8000],
    bd: { style: 'jagged', relief: 320, sideRise: .35, valleyDrop: 1100, lake: 0x1f5f80, land: 0x5f5a48, rock: 0x3c3a40, snowDrop: 200 },
    rocks: 150, jacket: 0xb04dff, board: 0xffd23d,
    features: [
      Kk(-90, 0, 'S'),
      Rl(-150, -18, 'box', 10), Rl(-150, -6, 'rail', 10), Rl(-150, 6, 'down', 10), Rl(-150, 18, 'box', 12),
      Rl(-215, -10, 'kink', 14), Rl(-215, 10, 'rainbow', 10),
      Kk(-270, -10, 'M'), Kk(-270, 10, 'M'),
      Rl(-345, -16, 'rail', 14), Rl(-345, 0, 'box', 16), Rl(-345, 16, 'down', 12),
      Ro(-395, 40, .6, 14),
      Rl(-470, -12, 'rainbow', 12), Rl(-470, 12, 'kink', 16),
      Kk(-525, 0, 'L'),
      Rl(-600, -18, 'box', 12), Rl(-600, -6, 'rail', 12), Rl(-600, 6, 'rail', 12), Rl(-600, 18, 'box', 12),
      Rl(-665, -10, 'down', 14), Rl(-665, 10, 'kink', 14),
      Kk(-725, 0, 'L'),
      Rl(-800, 0, 'rainbow', 12),
      Spine(-442, 0), StepUp(-614, 0),
      Hip(-240, -24, 'M', .35), Hip(-240, 24, 'M', -.35),
    ]
  },
  coronet: {
    key: 'coronet', code: 'N', name: 'Coronet Peak', region: 'Queenstown',
    tag: 'Night session under the floodlights', time: 'Night',
    L: 860, slope: .21, W: 60, noise: .12, natural: 0, night: true, medals: [12000, 35000, 70000],
    sky: [0x02060f, 0x14223d, 0x9fb4ff], sunDir: [-.3, .75, .4], sunInt: .32, sunCol: 0x8ea6ff,
    hemi: [0x40507a, 0x0a0d16, .55], fog: [0x0c1628, 250, 3600],
    bd: { style: 'night', relief: 200, sideRise: .25, valleyDrop: 900, lake: 0x0a1b2c, land: 0x1b1d22, rock: 0x24262c, snowDrop: 160 },
    rocks: 60, jacket: 0xffe14d, board: 0x31e0ff,
    features: [
      Ro(-60, 50, .7, 15),
      Kk(-130, -11, 'S'), Kk(-130, 11, 'M'),
      Rl(-200, -14, 'box', 12), Rl(-200, 14, 'rail', 12),
      Kk(-255, 0, 'M'),
      Kk(-320, 0, 'L'),
      Rl(-395, -15, 'kink', 14), Rl(-395, 0, 'box', 10), Rl(-395, 15, 'down', 12),
      Kk(-455, -11, 'M'), Kk(-455, 11, 'L'),
      Ro(-520, 40, .7, 14),
      Kk(-590, 0, 'XL'),
      Rl(-670, -12, 'rainbow', 12), Rl(-670, 12, 'box', 14),
      Kk(-725, 0, 'L'),
      Rl(-800, 0, 'kink', 14),
      Hip(-160, 0, 'M', 0), Hip(-640, -24, 'M', .35), Hip(-640, 24, 'M', -.35),
    ]
  },
};
const ORDER = ['cardrona', 'treble', 'remarks', 'coronet'];

const KIND_NAME = { box: 'Box', rail: 'Rail', down: 'Down Rail', kink: 'Kink Rail', rainbow: 'Rainbow' };

