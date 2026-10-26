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

/* Rider: built facing -z; a snowboarder's figure is turned side-on over the board.
   Legs and arms are two-bone chains so knees and elbows actually bend. */
let _skiGeo = null;
function skiGeo() {
  // shaped ski: sidecut (wide tip/tail, narrow waist), upturned tip and tail
  if (_skiGeo) return _skiGeo;
  const L = 1.72, N = 28, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = (u - .5) * L, a = Math.abs(u - .5) * 2;
    const hw = (.034 + .012 * a * a) * (a > .9 ? 1 - (a - .9) * 3.5 : 1);
    const y = a > .78 ? Math.pow((a - .78) / .22, 2) * (u < .5 ? .11 : .07) : 0, t = .013 + .008 * (1 - a);
    pos.push(-hw, y, z, hw, y, z, hw, y + t, z, -hw, y + t, z);
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = a + 4, d = b + 4; idx.push(a, c, b, b, c, d);
  }
  idx.push(0, 1, 2, 0, 2, 3); const e = N * 4; idx.push(e, e + 2, e + 1, e, e + 3, e + 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return _skiGeo = keepRes(g);
}
function makeRider(gearType, kit) {
  const ski = gearType === 'ski';
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .88, ...o });
  const hoodieM = M(kit.hoodie), pantsM = M(kit.pants), hatM = M(kit.hat), gearM = M(kit.gear, { roughness: .4 }), mittM = M(kit.mitt),
    dark = M(0x15181e, { roughness: .6 }), goggle = M(0xffb52e, { metalness: .75, roughness: .12 }), skin = M(0xd6a27c, { roughness: .7 }), poleM = M(0xd8dde4, { metalness: .6, roughness: .3 });
  const root = new THREE.Group(), lean = new THREE.Group(), trick = new THREE.Group(), body = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(lean); lean.add(trick); trick.position.y = .95; trick.add(body); body.position.y = -.95;
  const add = (p, g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  const limb = (r1, r2, len) => { const g = new THREE.CylinderGeometry(r1, r2, len, 9); g.translate(0, -len / 2, 0); return g; };

  // gear
  const deck = new THREE.Group(); body.add(deck);
  const skis = [];
  if (!ski) {
    add(deck, new THREE.BoxGeometry(.29, .035, 1.38), gearM, 0, .03, 0);
    for (const s of [-1, 1]) { const tip = add(deck, new THREE.BoxGeometry(.28, .035, .2), gearM, 0, .06, s * .77); tip.rotation.x = s * .45; }
    for (const s of [-1, 1]) { add(deck, new THREE.BoxGeometry(.25, .05, .22), dark, 0, .07, s * .27); add(deck, new THREE.BoxGeometry(.22, .16, .05), dark, 0, .14, s * .27 + .1); }
  } else {
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.x = s * .13; deck.add(g); skis.push(g);
      add(g, skiGeo(), gearM, 0, .018, 0);
      add(g, new THREE.BoxGeometry(.066, .004, 1.3), dark, 0, .039, .02);                       // topsheet stripe
      add(g, new THREE.BoxGeometry(.074, .03, .12), dark, 0, .05, -.15);                        // toe piece
      add(g, new THREE.BoxGeometry(.074, .04, .14), dark, 0, .055, .2);                         // heel piece
      add(g, new THREE.BoxGeometry(.06, .012, .38), poleM, 0, .038, .02);                       // binding plate
      for (const b of [-1, 1]) { const br = add(g, new THREE.BoxGeometry(.008, .05, .012), poleM, b * .042, .02, .24); br.rotation.x = .5; } // brakes
    }
  }

  // figure: one smooth skinned body (shaped jacket, baggy pants) over the same joint rig the poses drive;
  // helmet, goggles, gaiter, mitts and boots ride rigidly on their joints
  const fig = new THREE.Group(); body.add(fig); if (!ski) fig.rotation.y = -Math.PI / 2;
  const footX = ski ? .13 : .27, hipX = ski ? .12 : .17, SEG = .45;
  const legs = [], arms = [];
  const shade = (c, k) => new THREE.Color(c).multiplyScalar(k);
  const bootM = M(ski ? kit.gear : 0x2a2d33, { roughness: ski ? .32 : .78 }), soleM = M(0x111317, { roughness: .95 }), trimM = M(shade(kit.hoodie, .62), { roughness: .9 });
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * hipX, .9, 0); fig.add(hip);
    const knee = new THREE.Group(); knee.position.y = -SEG; hip.add(knee);
    const boot = new THREE.Group(); boot.position.set(0, -SEG + .02, -.03); knee.add(boot); // stays flat on the gear
    add(boot, new THREE.SphereGeometry(1, 18, 12), bootM, 0, 0, -.035).scale.set(ski ? .075 : .086, .07, ski ? .165 : .158);
    add(boot, new THREE.BoxGeometry(ski ? .13 : .16, .028, ski ? .33 : .31), soleM, 0, -.06, -.03);
    add(knee, limb(ski ? .078 : .092, ski ? .082 : .096, .22), bootM, 0, -SEG + .24, 0); // shaft or hard-shell cuff, follows the shin
    if (ski) for (let k = 0; k < 4; k++) add(knee, new THREE.BoxGeometry(.03, .014, .05), poleM, s * .074, -SEG + .06 + k * .055, -.025);
    else add(knee, new THREE.BoxGeometry(.05, .16, .02), M(kit.gear, { roughness: .6 }), 0, -SEG + .13, -.092); // laces
    legs.push({ hip, knee, boot, s });
  }
  const upper = new THREE.Group(); upper.position.y = .9; fig.add(upper);
  add(upper, new THREE.SphereGeometry(1, 20, 14), M(kit.pants, { roughness: .92 }), 0, -.08, .01).scale.set(.18, .12, .14); // seat of the pants
  // jacket details: zip, chest pocket, pocket flaps, hood rolled down behind the neck
  add(upper, new THREE.BoxGeometry(.012, .6, .008), M(0x15181e, { roughness: .5 }), 0, .3, -.157);
  add(upper, new THREE.BoxGeometry(.09, .012, .01), M(0x15181e, { roughness: .5 }), .1, .43, -.156);
  for (const sx of [-1, 1]) add(upper, new THREE.BoxGeometry(.12, .03, .014), trimM, sx * .115, .1, -.156);
  const hood = add(upper, new THREE.TorusGeometry(.13, .058, 10, 22, Math.PI * 1.2), hoodieM, 0, .66, .035);
  hood.rotation.set(Math.PI / 2, 0, -(Math.PI * .6 - Math.PI / 2)); hood.scale.set(.95, .9, .75);
  const head = new THREE.Group(); head.position.y = .82; upper.add(head);
  const helmet = add(head, new THREE.SphereGeometry(.152, 30, 18, 0, Math.PI * 2, 0, Math.PI * .6), hatM, 0, .02, .006); helmet.scale.set(1, .98, 1.13);
  for (const sx of [-1, 1]) add(head, new THREE.SphereGeometry(.07, 14, 10), hatM, sx * .132, -.035, .01).scale.set(.38, .85, .75); // ear pads
  for (let k = -1; k <= 1; k++) add(head, new THREE.BoxGeometry(.012, .008, .11), dark, k * .045, .168, .01); // vents
  const ring = (r, h, start, len, mat) => { const g = new THREE.CylinderGeometry(r, r, h, 32, 1, true, start, len); const m = new THREE.Mesh(g, mat); m.scale.z = 1.13; return m; };
  const strap = ring(.16, .042, 0, Math.PI * 2, M(kit.gear, { roughness: .6, side: THREE.DoubleSide })); strap.position.y = .008; head.add(strap);
  const frame = ring(.168, .078, Math.PI - 1.1, 2.2, M(0x15181e, { roughness: .45, side: THREE.DoubleSide })); frame.position.set(0, .006, 0); head.add(frame);
  const lens = ring(.171, .062, Math.PI - 1.0, 2.0, goggle); lens.position.set(0, .006, 0); head.add(lens);
  const gaiter = add(head, new THREE.CylinderGeometry(.118, .126, .15, 24), M(kit.pants, { roughness: 1 }), 0, -.1, -.004); gaiter.scale.z = 1.12;
  add(head, new THREE.SphereGeometry(.05, 12, 10), M(kit.pants, { roughness: 1 }), 0, -.062, -.128).scale.set(.75, .7, .6); // nose under the gaiter
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * .29, .56, 0); upper.add(sh);
    const el = new THREE.Group(); el.position.y = -.3; sh.add(el);
    add(el, limb(.064, .06, .085), mittM, 0, -.235, 0); // gauntlet cuff over the sleeve
    add(el, new THREE.SphereGeometry(1, 16, 12), mittM, 0, -.345, -.004).scale.set(.05, .07, .042);
    const thumb = add(el, new THREE.SphereGeometry(1, 10, 8), mittM, 0, -.315, -.04); thumb.scale.set(.021, .036, .021); thumb.rotation.x = -.5;
    let pole = null;
    if (ski) { pole = add(el, limb(.011, .007, 1.15), poleM, 0, -.32, 0); pole.rotation.x = -.35; add(pole, limb(.022, .019, .17), dark, 0, .05, 0); add(pole, new THREE.TorusGeometry(.035, .006, 4, 10), dark, 0, .02, .02); add(pole, new THREE.CylinderGeometry(.045, .03, .014, 8), dark, 0, -1.02, 0); add(pole, new THREE.ConeGeometry(.008, .05, 6), poleM, 0, -1.17, 0).rotation.x = Math.PI; }
    arms.push({ sh, el, s, q: new THREE.Quaternion(), pole });
  }
  // bones sit on the rig's joints; the body is skinned to them in this rest pose (legs and arms straight down)
  const bones = [fig, upper, legs[0].hip, legs[0].knee, legs[1].hip, legs[1].knee, arms[0].sh, arms[0].el, arms[1].sh, arms[1].el].map(g => { const bn = new THREE.Bone(); g.add(bn); return bn; });
  root.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(bones);
  const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const skinGeo = parts => {
    const pos = [], si = [], sw = [], idx = [];
    for (const { rings, seg, at, wf, fold = 0, sq = 1 } of parts) {
      const base = pos.length / 3;
      for (const [y, rx, rz] of rings) for (let k = 0; k < seg; k++) {
        const th = k / seg * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th);
        const f = 1 + fold * Math.sin(th * 5 + y * 23) * Math.sin(y * 31 + th * 2); // cloth creases
        pos.push(at[0] + Math.sign(sn) * Math.pow(Math.abs(sn), sq) * rx * f, at[1] + y, at[2] + Math.sign(cs) * Math.pow(Math.abs(cs), sq) * rz * f);
        const w = wf(y); for (let q = 0; q < 4; q++) { si.push(w[q] ? w[q][0] : 0); sw.push(w[q] ? w[q][1] : 0); }
      }
      for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < seg; k++) {
        const p0 = base + j * seg + k, p1 = base + j * seg + (k + 1) % seg; idx.push(p0, p0 + seg, p1, p1, p0 + seg, p1 + seg);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const blend = (b0, b1, t) => t <= 0 ? [[b0, 1]] : t >= 1 ? [[b1, 1]] : [[b0, 1 - t], [b1, t]];
  const T = (y, rx, rz = rx) => [y, rx, rz];
  const hem = ski ? .235 : .28; // the jacket hangs wide enough to cover the tops of the legs
  const jacket = [{ at: [0, .9, 0], seg: 30, sq: .78, fold: .012, wf: () => [[1, 1]], rings: [ // torso: boxy shoulders, roomy fit, hem below the waist
    T(.71, .075, .075), T(.68, .1, .095), T(.64, .17, .12), T(.6, .245, .142), T(.53, .252, .152), T(.43, .238, .155), T(.3, .225, .152), T(.16, .215, .15), T(.03, hem * .9, .154), T(-.08, hem, .168), T(-.17, hem * 1.02, .17), T(-.2, hem * .98, .164)] }];
  const pants = [];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, sh = 6 + i * 2, el = sh + 1, hp = 2 + i * 2, kn = hp + 1, lr = ski ? .84 : 1;
    jacket.push({ at: [s * .29, 1.46, 0], seg: 18, fold: .03, rings: [T(.055, .062), T(.03, .094), T(-.05, .1), T(-.16, .093), T(-.25, .087), T(-.3, .085), T(-.35, .085), T(-.45, .089), T(-.53, .095), T(-.57, .092)],
      wf: y => y > 0 ? [[sh, 1 - .45 * sm(0, .055, y)], [1, .45 * sm(0, .055, y)]] : blend(sh, el, sm(-.22, -.37, y)) });
    pants.push({ at: [s * hipX, .9, 0], seg: 20, fold: .045, rings: [T(.1, .11 * lr), T(.04, .135 * lr), T(-.05, .144 * lr), T(-.18, .136 * lr), T(-.32, .127 * lr), T(-.42, .12 * lr), T(-.48, .12 * lr), T(-.58, .126 * lr), T(-.7, .134 * lr), T(-.8, .143 * lr), T(-.86, .148 * lr), T(-.895, .142 * lr)],
      wf: y => y > 0 ? [[hp, 1 - .5 * sm(0, .12, y)], [1, .5 * sm(0, .12, y)]] : blend(hp, kn, sm(-.37, -.53, y)) });
  }
  const skinM = (c, r) => M(c, { roughness: r, skinning: true });
  for (const [parts, mat] of [[jacket, skinM(kit.hoodie, .8)], [pants, skinM(kit.pants, .93)]]) {
    const m = new THREE.SkinnedMesh(skinGeo(parts), mat); fig.add(m); m.updateMatrixWorld(true); m.bind(skel); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  }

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
  return {
    root, lean, trick, upper,
    /* c: crouch 0..1; grab: name or null; ctx: { air, carve, spin, lift } */
    pose(c, grab, dt, ctx = {}) {
      t += dt;
      const gt = grab && GT[grab];
      if (gt) c = 1;
      const hipY = lerp(upper.position.y, .93 - .36 * c - (ctx.lift ? .05 : 0), damp(14, dt));
      upper.position.y = hipY;
      const reach = clamp((hipY - .1) / (2 * SEG), 0, 1), a = Math.acos(reach);
      for (const L of legs) { L.hip.position.y = hipY; L.hip.rotation.x = a + (ctx.lift ? .9 : 0); L.knee.rotation.x = -2 * a - (ctx.lift ? 1.2 : 0); L.hip.rotation.z = L.s * (footX - hipX) * -1.2; L.boot.rotation.x = a; }
      // torso: loose forward hinge, shoulders open toward the nose on a board, a little bounce
      const sway = Math.sin(t * 2.1) * .03;
      upper.rotation.x = lerp(upper.rotation.x, -(.12 + .38 * c) - (gt ? .25 : 0) - (ctx.press === 'nose' ? .45 : ctx.press === 'tail' ? -.28 : 0) - (ctx.absorb || 0) * .3 - (ctx.load || 0) * .15 - (ctx.gtuck ? (ski ? .45 : .2) : 0), damp(10, dt));
      upper.rotation.y = lerp(upper.rotation.y, (ski ? 0 : .38) + clamp((ctx.spin || 0) * .04, -.4, .4) - (ctx.windup || 0) * .95, damp(8, dt));
      upper.rotation.z = lerp(upper.rotation.z, sway + (ctx.carve || 0) * (ski ? .1 : .18) + (ctx.idle ? Math.sin(t * .7) * .05 : 0) - (ctx.rail ? (ctx.bal || 0) * .22 : 0), damp(6, dt));
      head.rotation.y = lerp(head.rotation.y, (ski ? 0 : .95) + clamp((ctx.spin || 0) * .06, -.6, .6) + (ctx.windup || 0) * .8 // spotting the landing
        + (ctx.idle ? Math.sin(t * .45) * .55 : 0) + (ski ? -(ctx.carve || 0) * .22 : 0), damp(ctx.idle ? 3 : 10, dt)); // looking around when stopped, into the turn on skis
      head.rotation.x = lerp(head.rotation.x, .15 * c, damp(8, dt));
      // tweak the gear on grabs
      const tw = gt ? TWEAK[grab] : [0, 0, 0];
      const tgt = ski ? skis : [deck];
      tgt.forEach((g, i) => { g.rotation.x = lerp(g.rotation.x, tw[0], damp(10, dt)); g.rotation.y = lerp(g.rotation.y, tw[1] * (i ? -1 : 1), damp(10, dt)); g.rotation.z = lerp(g.rotation.z, tw[2], damp(10, dt)); });
      if (gt) root.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        const A = arms[i];
        let bend = .55, stretch = 1;
        const gk = gt && (gt[0] === i ? 1 : gt[0] === 2 ? 1 + i * 3 : 0);
        if (gk) {
          A.sh.getWorldPosition(v1);
          fig.localToWorld(v2.set(gt[gk], gt[gk + 1], gt[gk + 2]));
          v2.sub(v1); const len = v2.length();
          upper.getWorldQuaternion(qb); v2.applyQuaternion(qb.invert()).normalize();
          A.q.setFromUnitVectors(DOWN, v2); bend = 0; stretch = clamp(len / .6, .7, 1.6);
        } else if (ctx.lift) {
          e.set(.9, 0, A.s * .25); A.q.setFromEuler(e); bend = .9;
        } else if (ctx.bail) {
          const bt = ctx.spin || 0;
          if (bt < .7) { e.set(Math.sin(bt * 15 + i * 2) * 1.3, Math.cos(bt * 11 + i) * .5, A.s * (1.3 + Math.sin(bt * 13 + i) * .6)); bend = .4 + Math.abs(Math.sin(bt * 9 + i)) * .8; } // flailing
          else if (bt < 1.7) { e.set(-.2, 0, A.s * (1.25 + Math.sin(bt * 2) * .1)); bend = .2; } // sprawled out
          else { e.set(1.2, 0, A.s * .45); bend = 1.1; } // hands down to push up
          A.q.setFromEuler(e);
        } else if (ctx.sketch > 0) {
          // sketchy landing: arms windmill to catch it
          const ph = t * 16 + i * Math.PI; e.set(Math.sin(ph) * 1.5, 0, A.s * (1.15 + Math.cos(ph) * .35)); A.q.setFromEuler(e); bend = .3;
        } else if (ctx.tuck) {
          // pulled in tight to rotate fast
          e.set(.95, 0, A.s * .18); A.q.setFromEuler(e); bend = 1.35;
        } else if (ctx.open) {
          // opened up and spotting the landing
          e.set(.15 + (i ? .3 : 0), 0, A.s * 1.3); A.q.setFromEuler(e); bend = .18;
        } else if (ctx.air) {
          // arms loose and wide in the air, one higher than the other; just after a pop they swing up and through
          const pop = ctx.popT != null && ctx.popT < .28 ? 1 - ctx.popT / .28 : 0;
          e.set(.25 + (i ? .3 : -.1) + pop * .9, 0, A.s * (1.0 + (i ? .35 : 0) - pop * .45)); A.q.setFromEuler(e); bend = .35 - pop * .15;
        } else if (ctx.rail) {
          // arms out for balance; the side you're tipping toward reaches out further
          e.set(.15 + Math.sin(t * 6 + i * 2) * .06, 0, A.s * (1.25 + (ctx.bal || 0) * A.s * .55)); A.q.setFromEuler(e); bend = .22;
        } else if (ctx.load > .05) {
          // loading a pop: arms wind back, ready to swing through
          e.set(-.75 * ctx.load, (ctx.windup || 0) * .9, A.s * (.3 + .15 * ctx.load)); A.q.setFromEuler(e); bend = .55;
        } else if (ctx.gtuck) {
          // racing tuck: hands together in front on skis, arms in tight on a board
          if (ski) { e.set(1.15, 0, -A.s * .12); bend = 1.25; } else { e.set(.55, 0, A.s * .12); bend = 1.1; }
          A.q.setFromEuler(e);
        } else if (ski && ctx.plant && ctx.plant.side === A.s) {
          // pole plant on the inside of each new turn
          const pp = ctx.plant.t / .45; e.set(.85 - pp * .9, 0, A.s * .28); A.q.setFromEuler(e); bend = .25;
        } else {
          // relaxed hands, swinging with the carve; the inside hand drops toward the snow on a hard turn
          const drag = Math.max(0, (ctx.carve || 0) * -A.s * (ski ? 0 : 1));
          e.set(.25 + Math.sin(t * 2.1 + i) * .05 + (ski ? .25 : 0) + (ctx.absorb || 0) * .5, (ctx.windup || 0) * .9, A.s * (.32 + drag * .6 + Math.abs(ctx.windup || 0) * .4)); A.q.setFromEuler(e); bend = (ski ? .7 : .45 + drag * .3) + (ctx.absorb || 0) * .3;
        }
        A.sh.quaternion.slerp(A.q, damp(14, dt));
        A.sh.scale.y = lerp(A.sh.scale.y, stretch, damp(14, dt));
        A.el.rotation.x = lerp(A.el.rotation.x, bend, damp(14, dt));
        if (A.pole) A.pole.rotation.x = lerp(A.pole.rotation.x, ctx.gtuck ? 2.8 : -.35, damp(10, dt)); // poles tuck back under the arms
      }
    }
  };
}
let rider = makeRider(gear, KITS[kitKey]);
scene.add(rider.root); linearize(rider.root);
function rebuildRider() {
  const old = rider.root;
  rider = makeRider(gear, KITS[kitKey]);
  rider.root.position.copy(old.position); rider.root.rotation.copy(old.rotation);
  scene.remove(old); disposeObject(old);
  scene.add(rider.root); linearize(rider.root);
}

