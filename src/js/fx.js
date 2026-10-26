// Graphics FX: post-processing, sky and snow shader.
'use strict';
/* ============================================================
   Graphics FX (Medium and up): HDR post-processing (bloom, colour grade, SMAA), a sun-driven sky with
   aerial-perspective fog and lit clouds, snow surface shading, sky reflections and wind sway.
   Low renders exactly as before: none of this is built or compiled there.
   ============================================================ */
const FX = () => Q().fx || 0;
const _fxV2 = new THREE.Vector2(), _fxM4 = new THREE.Matrix4();

// fxTone is three's ACES curve (as the materials or the grade pass apply it); fxUntone is its inverse. The sky,
// fog and clouds blend the authored sRGB palettes in display space, then hand scene-linear light to tone mapping,
// so they look as designed and HDR extras (the sun disc) still reach the bloom.
const lin = c => new THREE.Color(c).convertSRGBToLinear();
const glMat3 = m => 'mat3(' + m.elements.map(v => +v.toFixed(6)).join(', ') + ')';
const TONE_GLSL = `
vec3 fxTone(vec3 c) {
	c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * (c * ${(renderer.toneMappingExposure / .6).toFixed(6)});
	c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
	return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0.0, 1.0);
}
vec3 fxUntone(vec3 y) {
	y = clamp(${glMat3(new THREE.Matrix3().set(1.60475, -.53108, -.07367, -.10208, 1.10813, -.00605, -.00327, -.07276, 1.07602).invert())} * clamp(y, 0.0, 1.0), 0.0, 0.99);
	vec3 A = y * .983729 - 1.0, B = y * .432951 - .0245786, C = y * .238081 + .000090537;
	return max(${glMat3(new THREE.Matrix3().set(.59719, .35458, .04823, .07600, .90834, .01566, .02840, .13383, .83777).invert())} * ((-B - sqrt(B * B - 4.0 * A * C)) / (2.0 * A)) * ${(.6 / renderer.toneMappingExposure).toFixed(6)}, 0.0);
}
`;

// Aerial perspective. The FOG_EXP2 shader branch (unused until now) becomes valley height fog, blue-grey
// distance haze and a sun-side glow, applied just before tone mapping. Low keeps linear THREE.Fog, whose
// shader code is unchanged. The extra uniforms are shared objects, so every material sees them.
const AERIAL = { fogP: { value: { x: 0, y: 1, z: 0, w: 0 } }, fogH: { value: { x: 0, y: 0, z: 0, w: 0 } }, fogS: { value: { x: 0, y: 1, z: 0, w: 0 } }, fogSC: { value: { x: 0, y: 0, z: 0 } } };
for (const k in THREE.ShaderLib) { const u = THREE.ShaderLib[k].uniforms; if (u && u.fogDensity) Object.assign(u, AERIAL); }
{
  const SC = THREE.ShaderChunk;
  SC.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float fogDepth;\n\t#ifdef FOG_EXP2\n\t\tvarying vec3 vFogRel;\n\t#endif\n#endif';
  SC.fog_vertex = '#ifdef USE_FOG\n\tfogDepth = - mvPosition.z;\n\t#ifdef FOG_EXP2\n\t\tvFogRel = vec3( dot( viewMatrix[ 0 ].xyz, mvPosition.xyz ), dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ), dot( viewMatrix[ 2 ].xyz, mvPosition.xyz ) );\n\t#endif\n#endif';
  SC.fog_pars_fragment = SC.fog_pars_fragment.replace('uniform float fogDensity;', 'uniform float fogDensity;\n\t\tuniform vec4 fogP, fogH, fogS;\n\t\tuniform vec3 fogSC;\n\t\tvarying vec3 vFogRel;\n' + TONE_GLSL);
  SC.fog_fragment = '#ifdef USE_FOG\n\t#ifndef FOG_EXP2\n\t\tfloat fogFactor = smoothstep( fogNear, fogFar, fogDepth );\n\t\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n\t#endif\n#endif';
  SC.tonemapping_fragment = `#if defined( USE_FOG ) && defined( FOG_EXP2 )
	{
		// fogP: near, far, height falloff, base height · fogH: haze colour, haze rate · fogS: sun dir, glow amount
		float fDist = length( vFogRel );
		float fBase = smoothstep( fogP.x, fogP.y, fDist );
		float fK = fogP.z * vFogRel.y, fTr = abs( fK ) > 1e-3 ? ( 1.0 - exp( - fK ) ) / fK : 1.0;
		float fHeight = 1.0 - exp( - fogDensity * exp( - fogP.z * clamp( cameraPosition.y - fogP.w, - 300.0, 6000.0 ) ) * fDist * fTr );
		float fHaze = 1.0 - exp( - fDist * fogH.w ), fFog = max( fBase, fHeight );
		if ( max( fHaze, fFog ) > 0.01 ) { // nearby ground skips the round trip; the change there is under 1%
			vec3 fD = mix( fxTone( gl_FragColor.rgb ), fogH.rgb, fHaze );
			fD = mix( fD, fogColor + fogSC * pow( max( dot( vFogRel / max( fDist, 1e-3 ), fogS.xyz ), 0.0 ), 8.0 ) * fogS.w, fFog );
			gl_FragColor.rgb = fxUntone( fD );
		}
	}
#endif
` + SC.tonemapping_fragment;
}
function aerialFog() {
  const fog = new THREE.FogExp2(0, 0), night = !!R.night, clear = skyClear(), P = AERIAL;
  fog.color.copy(lin(R.fog[0]));
  // distant ranges go blue-grey: the fog colour pulled toward the zenith
  const haze = lin(new THREE.Color(R.fog[0]).lerp(new THREE.Color(R.sky[0]), night ? .15 : .3)).multiplyScalar(night ? 1 : .94);
  Object.assign(P.fogP.value, { x: R.fog[1], y: R.fog[2], z: 1 / (R.big ? 260 : 200), w: R.big ? TOPO.minH : valleyY + 40 });
  fog.density = clear ? 1 / (R.big ? 2600 : 2200) : 1 / 1400;
  Object.assign(P.fogH.value, { x: haze.r, y: haze.g, z: haze.b, w: clear ? 1 / (R.big ? 9000 : 8500) : 1 / 3000 });
  const sd = new THREE.Vector3(...R.sunDir).normalize(), glow = lin(R.sky[2]).sub(fog.color).multiplyScalar(.6);
  Object.assign(P.fogS.value, { x: sd.x, y: sd.y, z: sd.z, w: night || !clear ? 0 : 1 });
  Object.assign(P.fogSC.value, { x: Math.max(0, glow.r), y: Math.max(0, glow.g), z: Math.max(0, glow.b) });
  return fog;
}

// Post-processing: three r128's example passes, pinned and integrity-checked. If they can't load (offline)
// the game renders without post-processing; the rest of the FX still work.
const POST_CDN = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
const POST_FILES = [
  ['shaders/CopyShader.js', 'nhO9toQuMo5osCuA0l+YFpSqscZWxDu251Bnho2gD3kSPv1neEwHg0LyEmrA+mPj'],
  ['shaders/LuminosityHighPassShader.js', 'mY+ii969jnDCI2HjRHftH2NZVkIO5ZGUkcnGCg3oVJ3kVstWQXwerYWBg+nbUG4R'],
  ['shaders/SMAAShader.js', 'vHkkWQgQnyPaSUzTZK5CfFOw99MDC3Jf9wShH2GXq0+cUDTu7CO1GgHdr69J3LvZ'],
  ['postprocessing/EffectComposer.js', 'GkidzTYmQg24v13sa3xhBBbvOLbVLO1QxfyKLdOWweQqNqS/iWwUst2T1fER2Xrg'],
  ['postprocessing/RenderPass.js', '2EpLreWSFuZsk4hcSplXLhlHd/wzvDNF907bTGIXSXM0SlhJNzy4YK0DhBFvkFEs'],
  ['postprocessing/ShaderPass.js', 'I3lsvPeDJYFrEAzn/TA0yhc/SCYKwpyfyq8lKzHYKohu43H9f7xc/Q9ZWgSVUDl3'],
  ['postprocessing/UnrealBloomPass.js', 'aVQ2QnWkoxhOefDB0YZB64OPVzujvccydpcC7UqMDJUK0ChwA382zOHmrWHGDRRa'],
  ['postprocessing/SMAAPass.js', 'qbGBwR896gXuHlhzqGWaFLQ+/SIUdOaA1bBiVHWuC+R5EmCUadx0lvKLbXcjCCt3'],
];
let postLib = 'idle', post = null, toneHDR = false; // postLib: idle → loading → ready | failed
const hdrOK = renderer.capabilities.isWebGL2 ? !!renderer.extensions.get('EXT_color_buffer_float') : !!(renderer.extensions.get('OES_texture_half_float') && renderer.extensions.get('EXT_color_buffer_half_float'));
function loadPostLib() {
  if (postLib !== 'idle') return;
  postLib = 'loading'; let left = POST_FILES.length;
  for (const [f, sri] of POST_FILES) {
    const s = document.createElement('script');
    s.src = POST_CDN + f; s.integrity = 'sha384-' + sri; s.crossOrigin = 'anonymous'; s.async = false; // run in list order
    s.onload = () => { if (--left || postLib !== 'loading') return; postLib = THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass && THREE.SMAAPass ? 'ready' : 'failed'; setupPost(); };
    s.onerror = () => { postLib = 'failed'; };
    document.head.appendChild(s);
  }
}
// grade pass: exposure, white balance, split tone, then three's ACES curve and sRGB encoding (which the
// materials skip while the composer is on), saturation, contrast, vignette and a little dither against banding
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uExp: { value: 1.05 }, uBal: { value: new THREE.Vector3(1, 1, 1) }, uShadow: { value: new THREE.Vector3(1, 1, 1) }, uHigh: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uCon: { value: 1 }, uVig: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uExp, uSat, uCon, uVig; uniform vec3 uBal, uShadow, uHigh; varying vec2 vUv;
    vec3 gradeACES(vec3 c) {
      const mat3 inM = mat3(vec3(.59719, .07600, .02840), vec3(.35458, .90834, .13383), vec3(.04823, .01566, .83777));
      const mat3 outM = mat3(vec3(1.60475, -.10208, -.00327), vec3(-.53108, 1.10813, -.07276), vec3(-.07367, -.00605, 1.07602));
      c = inM * (c / .6);
      vec3 a = c * (c + .0245786) - .000090537, b = c * (.983729 * c + .4329510) + .238081;
      return clamp(outM * (a / b), 0., 1.);
    }
    void main() {
      vec3 c = gradeACES(max(texture2D(tDiffuse, vUv).rgb, 0.) * uExp * uBal);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c *= mix(uShadow, uHigh, smoothstep(.02, .6, l));
      c = max(mix(vec3(l), c, uSat), 0.);
      c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
      c = (c - .5) * uCon + .5;
      vec2 v = vUv - .5; c *= 1. - uVig * smoothstep(.1, .5, dot(v, v));
      c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
      gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
    }`
};
// colour grade per resort and light: exposure, white balance, shadow and highlight tints, saturation, contrast, vignette
const GRADES = {
  base: { exp: 1, bal: [1, 1, 1], sh: [1, 1, 1], hi: [1, 1, 1], sat: 1, con: 1, vig: .16 },
  cardrona: { bal: [1, 1, 1.01], sh: [.96, 1, 1.07], hi: [1.02, 1.01, .98], sat: 1.07, con: 1.04 },
  treble: { bal: [1.03, 1, .96], sh: [.94, .97, 1.1], hi: [1.05, 1, .93], sat: 1.08, con: 1.05, vig: .2 },
  remarks: { bal: [1.02, .99, 1], sh: [.95, .96, 1.08], hi: [1.04, .99, .98], sat: 1.06, con: 1.04 },
  coronet: { exp: 1.04, sh: [.9, .98, 1.14], hi: [1.06, 1, .9], sat: 1.05, con: 1.08, vig: .28 },
  sunset: { bal: [1.04, .99, .95], sh: [.97, .92, 1.1], hi: [1.07, .99, .9], sat: 1.1, con: 1.06, vig: .24 },
  snow: { bal: [1, 1, 1], sh: [.97, 1, 1.05], hi: [1, 1, 1.01], sat: .88, con: .95, vig: .12 },
  flat: { bal: [1, 1, 1], sh: [.98, 1, 1.03], hi: [1, 1, 1], sat: .86, con: .93, vig: .1 },
  powder: { hi: [1.02, 1.02, 1.04], sat: 1.12, con: 1.06, vig: .14 },
  slush: { bal: [1.04, 1, .95], hi: [1.05, 1.01, .94], sat: 1.02, con: .97, vig: .14 },
  storm: { sh: [.96, 1, 1.06], sat: .78, con: .9, vig: .2 },
};
function applyGrade() {
  if (!post) return;
  const g = { ...GRADES.base, ...GRADES[R.mtn ? R.mtn.look : R.key] }, u = post.grade.uniforms;
  if (timeOfDay === 'sunset') Object.assign(g, GRADES.sunset);
  if (timeOfDay === 'night') Object.assign(g, GRADES.coronet);
  if (weather !== 'clear') Object.assign(g, GRADES[weather] || {});
  u.uExp.value = renderer.toneMappingExposure * g.exp; u.uBal.value.set(...g.bal); u.uShadow.value.set(...g.sh); u.uHigh.value.set(...g.hi);
  u.uSat.value = g.sat; u.uCon.value = g.con; u.uVig.value = g.vig;
  // subtle bloom: the sun, glinting snow and floodlights, not the whole bright slope
  post.bloom.strength = R.night ? .36 : .28; post.bloom.radius = R.night ? .4 : .55; post.bloom.threshold = R.night ? 1.4 : 2.6;
}
function makePost() {
  const { x: w, y: h } = renderer.getDrawingBufferSize(_fxV2);
  // Only the scene buffer (renderTarget2, which the scene and bloom render into) is HDR; the graded image is 8-bit.
  // Its stencil buffer gets it a 24-bit depth buffer like the canvas: r128's plain render target depth is 16-bit,
  // and the freeroam terrain z-fights with the surround mesh a few metres below it.
  const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false };
  const composer = new THREE.EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, opts));
  composer.renderTarget2.dispose();
  composer.renderTarget2 = composer.readBuffer = new THREE.WebGLRenderTarget(w, h, { ...opts, type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true });
  composer.addPass(new THREE.RenderPass(scene, camera));
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(w, h), .28, .55, 2.6);
  for (const t of [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) t.texture.type = THREE.HalfFloatType;
  bloom.highPassUniforms.smoothWidth.value = 1.5;
  const setB = bloom.setSize.bind(bloom), k = Q().bloomRes || .5;
  bloom.setSize = (bw, bh) => setB(Math.max(4, Math.round(bw * k)), Math.max(4, Math.round(bh * k)));
  composer.addPass(bloom);
  const grade = new THREE.ShaderPass(GradeShader); composer.addPass(grade);
  const smaa = new THREE.SMAAPass(w, h); composer.addPass(smaa);
  return { q: qualityKey, composer, bloom, grade, smaa };
}
function disposePost() {
  if (!post) return;
  const seen = new Set();
  const free = v => { // render targets, textures and materials hanging off a pass (one level into arrays)
    if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v);
    if (v.isWebGLRenderTarget || v.isTexture || v.isMaterial) v.dispose();
    else if (Array.isArray(v)) v.forEach(free);
  };
  const c = post.composer;
  [c.renderTarget1, c.renderTarget2, c.readBuffer, c.writeBuffer].forEach(free);
  for (const p of [...c.passes, c.copyPass]) {
    if (!p) continue;
    if (p.dispose) p.dispose();
    for (const k of Object.keys(p)) free(p[k]);
    if (p.fsQuad && p.fsQuad.material) free(p.fsQuad.material);
  }
  post = null;
}
function sizePost() { const { x, y } = renderer.getDrawingBufferSize(_fxV2); post.composer.setSize(x, y); }
// with the composer on, materials render scene-linear HDR and the grade pass tone maps; r128 doesn't
// recompile materials when the tone mapping changes, so flag them
function setToneMode(hdr) {
  if (hdr === toneHDR) return;
  toneHDR = hdr; renderer.toneMapping = hdr ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  const touch = m => { if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; };
  scene.traverse(o => touch(o.material));
  // spray and trail materials live in particles.js, which can still be loading when the post scripts' onload fires
  [snowMatLow, snowMatFx, typeof sprayMat !== 'undefined' && sprayMat, typeof trailMat !== 'undefined' && trailMat].forEach(touch);
}
function setupPost() {
  const want = FX() && postLib === 'ready' && hdrOK;
  if (post && (!want || post.q !== qualityKey)) disposePost();
  if (want && !post) { try { post = makePost(); } catch (e) { console.warn('Post-processing unavailable', e); post = null; postLib = 'failed'; } }
  setToneMode(!!post);
  if (post) { sizePost(); applyGrade(); }
}
function renderScene(now, dt) {
  if (FX()) {
    WIND.wTime.value = now / 1000;
    camera.updateMatrixWorld(); _fxM4.copy(camera.matrixWorld).invert();
    CLOUD_U.cSunV.value.set(...R.sunDir).transformDirection(_fxM4);
  }
  if (!post) { renderer.render(scene, camera); return; }
  const c = post.composer; c.writeBuffer = c.renderTarget1; c.readBuffer = c.renderTarget2; // keep the HDR buffer as the scene's
  c.render(dt);
}

// Sky: the resort's palette as a gradient, lit by its sun: Rayleigh-style brightening toward the sun and the
// horizon, a warm horizon band when the sun is low, a Mie halo and an HDR disc for the bloom to catch.
let pmrem = null, envRT = null, envTex = null;
const SKY_FS = `uniform vec3 zen, hor, glow, sunCol, haze, ground, town, sunDir;
  uniform float night, env, overcast;
  varying vec3 vDir;
  ${TONE_GLSL}
  void main() {
    vec3 d = normalize(vDir), s = normalize(sunDir);
    float mu = dot(d, s), h = d.y, clear = 1.0 - overcast, day = 1.0 - night;
    // the resort's gradient, blended in sRGB like the original sky, brighter toward the sun and the horizon
    float t = clamp(h * 1.5 + 0.06, 0.0, 1.0);
    vec3 c = mix(hor, zen, pow(t, 0.55));
    c *= 1.0 + clear * day * (0.1 * mu + 0.05 * (1.0 - t));
    // a warm band along the horizon on the sun's side, strongest when the sun is low
    vec2 dh = normalize(d.xz + vec2(1e-4)), sh = normalize(s.xz + vec2(1e-4));
    float az = 0.5 + 0.5 * dot(dh, sh), low = 1.0 - smoothstep(0.05, 0.75, s.y);
    c = mix(c, glow, clear * day * exp(-max(h, 0.0) * 7.0) * az * az * az * (0.15 + 0.55 * low));
    c += town * exp(-abs(h) * 22.0) * pow(max(-d.z, 0.0), 3.0);
    // below the horizon: the far haze; the reflection bake sees snowfields instead
    c = mix(c, haze, 1.0 - smoothstep(-0.12, 0.02, h));
    c = mix(c, ground, env * (1.0 - smoothstep(-0.25, -0.02, h)));
    c = fxUntone(mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)));
    // Mie halo round the sun and an HDR disc for the bloom (dimmed for the reflection bake)
    float g = 0.76, hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
    c += sunCol * hg * mix(0.012, 0.003, night) * (0.2 + 0.8 * clear);
    float r0 = mix(0.99994, 0.9993, night), disc = smoothstep(r0, r0 + mix(0.00003, 0.0003, night), mu);
    c += sunCol * disc * mix(60.0, 3.0, night) * clear * (1.0 - env * 0.97);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <encodings_fragment>
  }`;
function addSkyFx() {
  const night = R.night ? 1 : 0;
  const u = {
    zen: { value: new THREE.Color(R.sky[0]) }, hor: { value: new THREE.Color(R.sky[1]) }, glow: { value: new THREE.Color(R.sky[2]) }, // sRGB
    sunCol: { value: lin(R.sunCol).multiplyScalar(R.sunInt) },
    haze: { value: new THREE.Color(R.fog[0]) }, ground: { value: new THREE.Color(night ? 0x2a3550 : 0xdce4ee) },
    town: { value: new THREE.Color(night && R.key === 'coronet' ? 0x4a2a10 : 0) },
    sunDir: { value: new THREE.Vector3(...R.sunDir).normalize() }, night: { value: night }, env: { value: 0 }, overcast: { value: skyClear() ? 0 : 1 },
  };
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u, vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: SKY_FS });
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), mat);
  skyMesh.renderOrder = -1; worldGroup.add(skyMesh);
  if (night) {
    const N = 1600, p = new Float32Array(N * 3), r = rng(4);
    for (let i = 0; i < N; i++) { const a = r() * TAU, y = .05 + r() * .95, rr = Math.sqrt(1 - y * y); p[i * 3] = Math.cos(a) * rr * 8500; p[i * 3 + 1] = y * 8500; p[i * 3 + 2] = Math.sin(a) * rr * 8500; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .85 }));
    stars.material.userData.hdr = 1.8; skyMesh.add(stars);
  }
  // reflections: a prefiltered environment map of this sky over a snowfield
  if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
  const em = mat.clone(), es = new THREE.Scene(), eg = new THREE.SphereGeometry(50, 32, 16);
  em.uniforms.env.value = 1; es.add(new THREE.Mesh(eg, em));
  const rt = pmrem.fromScene(es, 0, .1, 100);
  eg.dispose(); em.dispose(); if (envRT) envRT.dispose();
  envRT = rt; envTex = rt.texture;
  // cloud colours: sunlit tops warm toward the sun's glow, shaded undersides from the sky
  CLOUD_U.cLit.value.copy(lin(new THREE.Color(0xffffff).lerp(new THREE.Color(R.sky[2]), timeOfDay === 'sunset' ? .7 : .3)).multiplyScalar(.95));
  CLOUD_U.cShade.value.copy(lin(new THREE.Color(R.sky[1]).lerp(new THREE.Color(R.sky[0]), .45)).multiplyScalar(.7));
}
// env reflections for metal, glossy and rider materials (jackets get a soft sky fill); rough scenery is left alone
function applyEnv(root, all) {
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || !m.isMeshStandardMaterial || (m.vertexColors && m !== snowMatFx)) continue;
      const glossy = m.metalness > .05 || m.roughness < .6, on = !!(FX() && envTex && (m === snowMatFx || all || glossy));
      if (m.envMap !== (on ? envTex : null)) { m.envMap = on ? envTex : null; m.needsUpdate = true; }
      if (on) m.envMapIntensity = glossy || m === snowMatFx ? 1 : .45;
    }
  });
}

// Clouds: the same sprites, lit from the sun side with a silver lining when the sun sits behind them
const CLOUD_U = { cSunV: { value: new THREE.Vector3(0, 1, 0) }, cLit: { value: new THREE.Color(1, 1, 1) }, cShade: { value: new THREE.Color(.6, .65, .75) } };
function cloudFxMat(opacity) {
  const m = new THREE.SpriteMaterial({ map: cloudTexture(), transparent: true, opacity, fog: false, depthWrite: false });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, CLOUD_U);
    sh.fragmentShader = 'uniform vec3 cSunV, cLit, cShade;\n' + TONE_GLSL + sh.fragmentShader.replace('outgoingLight = diffuseColor.rgb;', `#ifdef USE_MAP
      vec2 cE = vec2(.014, .028);
      float cGx = texture2D(map, vUv + vec2(cE.x, 0.)).a - texture2D(map, vUv - vec2(cE.x, 0.)).a;
      float cGy = texture2D(map, vUv + vec2(0., cE.y)).a - texture2D(map, vUv - vec2(0., cE.y)).a;
      float cD = texelColor.a;
      vec3 cN = normalize(vec3(-cGx * 3., -cGy * 1.5, .35 + cD));
      float cL = clamp(.45 + .6 * dot(cN, cSunV), 0., 1.);
      outgoingLight = fxUntone(mix(cShade, cLit, cL * (1. - .3 * cD)) + cLit * pow(1. - cD, 3.) * max(-cSunV.z, 0.) * .5);
    #else
      outgoingLight = diffuseColor.rgb;
    #endif`);
  };
  return m;
}

// Snow: wind ripples, grain and groomer corduroy as world-space detail normals that fade with distance;
// glints from ice facets; sky-blue shadows; glossy dyed lines; schist on the steep freeroam faces.
// vertex attribute aSnow: groomed (0..1), hollow (0..1), baked shadow/AO factor.
function tnoise(x, y, per, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const at = (i, j) => hash2(((i % per) + per) % per, ((j % per) + per) % per, seed);
  const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function dataTex(S, fill) {
  const d = new Uint8Array(S * S * 4); fill(d);
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  return t;
}
function slopesInto(h, S, out, o) {
  const sx = new Float32Array(S * S), sy = new Float32Array(S * S); let m = 1e-6;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    sx[k] = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]; sy[k] = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
    m = Math.max(m, Math.abs(sx[k]), Math.abs(sy[k]));
  }
  for (let k = 0; k < S * S; k++) { out[k * 4 + o] = 127.5 + 127 * sx[k] / m; out[k * 4 + o + 1] = 127.5 + 127 * sy[k] / m; }
}
function snowDetailTex() { // rg: wind-ripple slopes, ba: grain slopes
  const S = 256, hr = new Float32Array(S * S), hg = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, k = y * S + x;
    // ripples across a diagonal wind, wandering and fading in patches: gentle windward face, steep lee
    const ph = u * 9 + v * 4 + .6 * (tnoise(u * 4, v * 4, 4, 11) + .5 * tnoise(u * 8, v * 8, 8, 12)), s = ph - Math.floor(ph);
    hr[k] = (s < .78 ? s / .78 : (1 - s) / .22) * (.35 + .65 * tnoise(u * 3, v * 3, 3, 13)) + .2 * tnoise(u * 16, v * 16, 16, 14);
    hg[k] = .55 * tnoise(u * 24, v * 24, 24, 15) + .3 * tnoise(u * 64, v * 64, 64, 16) + .15 * tnoise(u * 128, v * 128, 128, 17);
  }
  return dataTex(S, d => { slopesInto(hr, S, d, 0); slopesInto(hg, S, d, 2); });
}
function rockTex() { // r: schist albedo (wavy quartz and mica bands), g: micro height for snow to sit in
  const S = 256;
  return dataTex(S, d => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, k = (y * S + x) * 4;
      const warp = 1.4 * tnoise(u * 3, v * 3, 3, 21) + .5 * tnoise(u * 8, v * 8, 8, 22), band = .5 + .5 * Math.sin((v * 11 + warp) * TAU);
      const lump = tnoise(u * 6, v * 6, 6, 24);
      d[k] = 255 * clamp(.12 + .45 * band * band + .25 * tnoise(u * 48, v * 48, 48, 23) + .25 * lump, 0, 1);
      d[k + 1] = 255 * clamp(.5 * lump + .3 * band + .2 * tnoise(u * 16, v * 16, 16, 25), 0, 1);
      d[k + 2] = 0; d[k + 3] = 255;
    }
  });
}
const SNOW_U = {
  sDetail: { value: null }, sRock: { value: null },
  sFade: { value: new THREE.Vector4(18, 160, 10, 45) }, // detail fade near/far, glint fade near/far (m)
  sTint: { value: new THREE.Color(1, 1, 1) }, // sky-lit (shadow) tint
  sCord: { value: new THREE.Vector3(1, .14, .13) }, // corduroy on, ridge spacing (m), slope
  sRockAmt: { value: 0 }, sRockA: { value: new THREE.Color() }, sRockB: { value: new THREE.Color() }, sGlint: { value: 9 },
  sPiste: { value: null }, sPisteOn: { value: 0 }, sPisteBox: { value: new THREE.Vector4() }, // freeroam piste map: x0, zTop, 1/cell, -; grid size in sPisteN
  sPisteN: { value: new THREE.Vector2(1, 1) },
};
const SNOW_GLSL = {
  pars: `uniform sampler2D sDetail, sRock, sPiste;
uniform vec4 sFade, sPisteBox;
uniform vec2 sPisteN;
uniform float sPisteOn;
vec4 snowPiste = vec4(0.0);
uniform vec3 sTint, sCord, sRockA, sRockB;
uniform float sRockAmt, sGlint;
varying vec3 vSnowW, vSnowN, vSnow;
vec3 snowGlints = vec3(0.0);
float snowGlintK = 0.0;
float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`,
  light: `void snowLight(IncidentLight dl, GeometricContext g) {
  if (snowGlintK <= 0.0) return;
  // ice crystals: a few tiny world-space cells hold a facet tilted off the surface that flashes when it mirrors the light
  vec2 cell = floor(vSnowW.xz * 26.0);
  float h = snowHash(cell);
  if (h < 0.88) return;
  vec3 tilt = vec3(snowHash(cell + 7.1), snowHash(cell + 19.3), snowHash(cell + 41.7)) - 0.5;
  vec3 fn = normalize(g.normal + (viewMatrix * vec4(tilt, 0.0)).xyz * 1.6);
  snowGlints += dl.color * pow(max(dot(fn, normalize(dl.direction + g.viewDir)), 0.0), 900.0) * snowGlintK * (h - 0.88) * 8.0;
}
`,
  albedo: `
	float snowDist = length(vSnowW - cameraPosition);
	vec3 snowNw = normalize(vSnowN);
	vec2 pisteG = vec2(vSnowW.x - sPisteBox.x, sPisteBox.y - vSnowW.z) * sPisteBox.z;
	if (sPisteOn > 0.0) {
		snowPiste = texture2D(sPiste, (pisteG + 0.5) / sPisteN);
		snowPiste.a = texture2D(sPiste, (floor(pisteG) + 0.5) / sPisteN).a; // direction: nearest texel, never blended across 0/180 degrees
		diffuseColor.rgb *= 1.0 + 0.025 * snowPiste.r - 0.03 * snowPiste.b * (1.0 - snowPiste.r); // groomers read a touch brighter and smoother
	}
	float snowRockM = 0.0;
	if (sRockAmt > 0.0) {
		// schist on steep faces, triplanar so it never stretches, with snow left in the hollows; baked shade kept
		vec3 bw = pow(abs(snowNw), vec3(4.0)); bw /= bw.x + bw.y + bw.z;
		vec4 rk = texture2D(sRock, vSnowW.zy * 0.23) * bw.x + texture2D(sRock, vSnowW.xz * 0.23) * bw.y + texture2D(sRock, vSnowW.xy * 0.23) * bw.z;
		float ny = clamp(snowNw.y, 0.05, 1.0), tanS = sqrt(1.0 - ny * ny) / ny;
		float patches = texture2D(sRock, vSnowW.xz * 0.011).g; // ~90 m variation, so exposures come and go along a face
		snowRockM = smoothstep(0.95, 1.35, tanS + (patches - 0.5) * 0.6 + (rk.g - 0.5) * 0.3 - vSnow.y * 0.9) * (1.0 - smoothstep(0.15, 0.5, vSnow.x)) * sRockAmt;
		diffuseColor.rgb = mix(diffuseColor.rgb, mix(sRockA, sRockB, rk.r) * vSnow.z, snowRockM);
	}
	float snowDye = clamp((max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b))) * 3.0 - 1.0, 0.0, 1.0);
	snowGlintK = sGlint * (1.0 - snowRockM) * (1.0 - snowDye) * smoothstep(0.5, 0.72, dot(diffuseColor.rgb, vec3(0.3333))) * (1.0 - smoothstep(sFade.z, sFade.w, snowDist));
`,
  normal: `
	{
		vec2 sp = vSnowW.xz, sl = vec2(0.0);
		vec4 sa = texture2D(sDetail, sp * 0.12), sb = texture2D(sDetail, mat2(0.8, 0.6, -0.6, 0.8) * sp * 0.53);
		sl += (sa.rg * 2.0 - 1.0) * 0.17 * (1.0 - smoothstep(0.3, 0.8, vSnow.x)) * (1.0 - smoothstep(sFade.x, sFade.y, snowDist));
		sl += (sb.ba * 2.0 - 1.0) * 0.12 * (1.0 - smoothstep(sFade.x * 0.3, sFade.y * 0.3, snowDist));
		float cu = vSnowW.x / sCord.y, cAA = 1.0 - smoothstep(0.15, 0.45, fwidth(cu));
		if (sPisteOn > 0.0) {
			float pg = snowPiste.r, near = 1.0 - smoothstep(sFade.x, sFade.y, snowDist);
			// corduroy down each groomer: ridges along the run, laid in 4.3 m snowcat passes
			float ang = snowPiste.a * 3.14159, pw = dot(vSnowW.xz, vec2(-sin(ang), cos(ang))), cw = pw / sCord.y, cwAA = 1.0 - smoothstep(0.12, 0.38, fwidth(cw));
			float pass = fract(pw / 4.3);
			sl += vec2(-sin(ang), cos(ang)) * cos(cw * 6.2832) * 0.13 * cwAA * smoothstep(0.82, 1.0, pg) * smoothstep(0.0, 0.05, pass) * (1.0 - smoothstep(0.95, 1.0, pass));
			// skied-in chop beside the runs
			vec4 sc = texture2D(sDetail, sp * 0.29 + 0.37);
			sl += (sc.ba * 2.0 - 1.0) * 0.26 * snowPiste.b * (1.0 - pg) * near;
			// moguls: the same bump field the rider rides over
			if (snowPiste.g > 0.004) {
				float k = 1.45, px = vSnowW.x + 1.3 * sin(vSnowW.z * 0.13), pz = vSnowW.z + 1.3 * sin(vSnowW.x * 0.11);
				float s1 = sin(k * px), s2 = sin(k * (0.5 * px + 0.866 * pz)), s3 = sin(k * (0.5 * px - 0.866 * pz));
				float dpx = -k * (s1 + 0.5 * s2 + 0.5 * s3), dpz = -k * 0.866 * (s2 - s3);
				vec2 mg = vec2(dpx + dpz * 0.143 * cos(vSnowW.x * 0.11), dpx * 0.169 * cos(vSnowW.z * 0.13) + dpz) * (0.75 / 4.5);
				float mf = snowPiste.g * (1.0 - smoothstep(140.0, 320.0, snowDist));
				sl += mg * mf;
				float f = cos(k * px) + cos(k * (0.5 * px + 0.866 * pz)) + cos(k * (0.5 * px - 0.866 * pz));
				diffuseColor.rgb *= 1.0 - 0.06 * mf * (1.0 - (f + 1.5) / 4.5); // troughs hold a little shade
			}
		}
		if (sCord.x > 0.0) {
			// corduroy: groomer ridges down the fall line in 4.3 m passes, faded before they alias
			float pass = fract(vSnowW.x / 4.3);
			sl.x += cos(cu * 6.2832) * sCord.z * cAA * smoothstep(0.85, 1.0, vSnow.x) * smoothstep(0.0, 0.05, pass) * (1.0 - smoothstep(0.95, 1.0, pass));
		}
		sl *= (1.0 - snowRockM) * smoothstep(0.4, 0.7, snowNw.y); // the ground-plane detail would stretch on steep faces
		vec3 tw = normalize(vec3(1.0, 0.0, 0.0) - snowNw * snowNw.x), bt = normalize(vec3(0.0, 0.0, 1.0) - snowNw * snowNw.z);
		normal = normalize((viewMatrix * vec4(normalize(snowNw - tw * sl.x - bt * sl.y), 0.0)).xyz);
	}
`,
  env: `
	#ifdef USE_ENVMAP
		iblIrradiance = vec3(0.0); // the hemisphere light already carries the sky's fill; keep only reflections
		radiance *= 0.6 + 0.8 * snowDye;
	#endif
`,
};
function snowFxMaterial() {
  if (snowMatFx) return snowMatFx;
  SNOW_U.sDetail.value = keepRes(snowDetailTex()); SNOW_U.sRock.value = keepRes(rockTex());
  const m = snowMatFx = keepRes(new THREE.MeshStandardMaterial({ map: snowMatLow.map, vertexColors: true, roughness: .8, metalness: 0 }));
  m.extensions = { derivatives: true };
  const RE = 'RE_Direct( directLight, geometry, material, reflectedLight );';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, SNOW_U);
    sh.vertexShader = 'attribute vec3 aSnow;\nvarying vec3 vSnowW, vSnowN, vSnow;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n\tvSnowW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n\tvSnowN = normalize( mat3( modelMatrix ) * objectNormal );\n\tvSnow = aSnow;');
    sh.fragmentShader = SNOW_GLSL.pars + sh.fragmentShader
      .replace('void main() {', SNOW_GLSL.light + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>' + SNOW_GLSL.albedo)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + SNOW_GLSL.normal)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n\tmaterial.specularRoughness = mix( material.specularRoughness, 0.28, snowDye );')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.split(RE).join(RE + '\n\t\tsnowLight( directLight, geometry );'))
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>' + SNOW_GLSL.env)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= sTint;\n\treflectedLight.directSpecular += snowGlints;');
  };
  return m;
}

// Wind: tussock and tree crowns sway from the root, each on its own phase, with slow gusts (shadows match)
const WIND = { wTime: { value: 0 }, wDir: { value: new THREE.Vector3(1, 0, 1) } }; // wDir: x, z direction and strength
const SWAY_GLSL = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
	{
		vec3 ip = instanceMatrix[ 3 ].xyz;
		float tip = max( position.y, 0.0 ), ph = wTime * wK.x + dot( ip.xz, vec2( 0.31, 0.23 ) );
		float gust = 0.55 + 0.45 * sin( wTime * 0.41 + ip.x * 0.021 + ip.z * 0.017 );
		mvPosition.xz += wDir.xy * ( sin( ph ) * 0.6 + sin( ph * 2.3 + 1.7 ) * 0.25 + 0.45 ) * gust * wK.y * wDir.z * length( instanceMatrix[ 1 ].xyz ) * tip * tip;
	}
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;
function sway(mesh, freq, amp) {
  const k = { value: new THREE.Vector2(freq, amp) };
  const inject = sh => { Object.assign(sh.uniforms, WIND); sh.uniforms.wK = k; sh.vertexShader = 'uniform float wTime;\nuniform vec3 wDir;\nuniform vec2 wK;\n' + sh.vertexShader.replace('#include <project_vertex>', SWAY_GLSL); };
  mesh.material.onBeforeCompile = inject;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mesh.customDepthMaterial.onBeforeCompile = inject;
}
// per-world FX settings: shadow tint, detail distances, corduroy (parks) or schist (freeroam), glints, wind
function setFxLook() {
  const fx = FX(), night = !!R.night, clear = skyClear();
  SNOW_U.sTint.value.setRGB(...(night ? [.84, .93, 1.18] : !clear ? [.96, .99, 1.04] : timeOfDay === 'sunset' ? [.92, .9, 1.12] : [.89, .96, 1.11]));
  SNOW_U.sFade.value.set(18, [0, 110, 160, 230][fx], 10, [0, 30, 45, 60][fx]);
  SNOW_U.sCord.value.x = R.big ? 0 : 1;
  const ptx = R.big ? pisteTexture() : null;
  SNOW_U.sPisteOn.value = ptx ? 1 : 0; SNOW_U.sPiste.value = ptx;
  if (ptx) { const F = pisteMask.fine; SNOW_U.sPisteBox.value.set(F.x0, F.z0, 1 / F.cell, 0); SNOW_U.sPisteN.value.set(F.nx, F.nz); }
  SNOW_U.sRockAmt.value = R.big ? 1 : 0;
  const rock = new THREE.Color(R.bd.rock).convertSRGBToLinear();
  SNOW_U.sRockA.value.copy(rock).multiplyScalar(.55); SNOW_U.sRockB.value.copy(rock).multiplyScalar(1.7);
  SNOW_U.sGlint.value = weather === 'flat' || weather === 'storm' ? 0 : weather === 'slush' ? 3 : night ? 5 : weather === 'powder' ? 12 : 9;
  const wd = rng(R.key.length * 7 + R.code.charCodeAt(0))() * TAU;
  WIND.wDir.value.set(Math.cos(wd), Math.sin(wd), weather === 'storm' ? 2.8 : weather === 'snow' ? 1.6 : night ? .7 : weather === 'flat' ? .8 : 1);
}
if (FX()) loadPostLib();

function gridMesh(...a) { const it = gridMeshGen(...a); let r; while (!(r = it.next()).done); return r.value; }
function* gridMeshGen(xs, zs, hf, cf, uvScale, map) {
  const nx = xs.length, nz = zs.length, N = nx * nz;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = uvScale ? new Float32Array(N * 2) : null;
  // FX snow shading reads groomed / hollow / baked-shade per vertex; cf may return a groomed value or all three
  const sn = FX() ? new Float32Array(N * 3) : null;
  const c = new THREE.Color(); let i = 0;
  for (let j = 0; j < nz; j++) {
    if ((j & 15) === 15) yield j / nz;
    for (let k = 0; k < nx; k++, i++) {
      let x = xs[k], z = zs[j];
      if (map) { const q = map(x, z); x = q[0]; z = q[1]; }
      const y = hf(x, z);
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      const s = cf(x, z, y, c, xs[k], zs[j]); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      if (sn) { if (Array.isArray(s)) sn.set(s, i * 3); else { sn[i * 3] = s ?? 1; sn[i * 3 + 2] = 1; } }
      if (uv) { uv[i * 2] = x * uvScale; uv[i * 2 + 1] = z * uvScale; }
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let t = 0;
  for (let j = 0; j < nz - 1; j++) for (let k = 0; k < nx - 1; k++) {
    const a = j * nx + k, b = a + 1, c2 = a + nx, d = c2 + 1;
    idx[t++] = a; idx[t++] = b; idx[t++] = c2; idx[t++] = b; idx[t++] = d; idx[t++] = c2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (sn) g.setAttribute('aSnow', new THREE.BufferAttribute(sn, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}
function range(a, b, step) { const out = []; if (step > 0) { for (let v = a; v < b - 1e-6; v += step) out.push(v); } else { for (let v = a; v > b + 1e-6; v += step) out.push(v); } out.push(b); return out; }

function disposeGroup(g) { disposeObject(g); scene.remove(g); }

