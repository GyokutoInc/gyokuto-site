import * as THREE from 'three';

/* Each <section data-step> describes what the brain does while it is on screen:
   data-pose  r | l | c | up | dive | far     where the brain sits / how close the camera is
   data-shape brain | cube | sheet             what the 300k points assemble into
   data-fx    calm | scan | storm | focus      what the synapses do
   A section that holds [data-items] lights one brain region per item as you scroll through it. */

const canvas = document.getElementById('gl');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const isMobile = () => innerWidth <= 900;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const b64 = x => Uint8Array.from(atob(x), c => c.charCodeAt(0)).buffer;

/* ------------------------------------------------------------ page reading */
const POSE = { // gx, gy, camZ, scale
  r: [0.48, 0, 2.9, 1], l: [-0.5, 0, 2.9, 1], c: [0, 0, 3.1, 1], up: [0, 0.42, 3.9, 0.9],
  dive: [0, 0, 0.42, 1], far: [0.55, 0.05, 4.4, 1], hero: [0.5, -0.02, 3.2, 1.08], cl: [-0.38, 0, 3.7, 1], lf: [-0.55, 0, 3.8, 1], rf: [0.5, 0, 4.1, 1]
};
const RATE = { calm: 14, scan: 10, storm: 70, focus: 26 };
let steps = [];
function measure() {
  steps = [...document.querySelectorAll('[data-step]')].map((el, si) => {
    const ds = el.dataset, items = el.querySelector('[data-items]');
    return {
      el, si, top: el.offsetTop, h: el.offsetHeight,
      pose: POSE[ds.pose || 'c'], cube: ds.shape === 'cube' ? 1 : 0, sheet: ds.shape === 'sheet' ? 1 : 0,
      scan: ds.fx === 'scan' ? 1 : 0, rate: RATE[ds.fx || 'calm'], dive: ds.pose === 'dive' ? 1 : 0,
      items: items ? [...items.children] : null, move: ds.move || '',
      split: ds.move === 'split' ? 1 : 0, slices: ds.move === 'slices' ? 1 : 0, orbit: ds.move === 'orbit' ? 1 : 0, pulse: ds.move === 'pulse' ? 1 : 0, twist: ds.move === 'twist' ? 1 : 0, swell: ds.move === 'swell' ? 1 : 0, wave: ds.move === 'wave' ? 1 : 0, roll: ds.move === 'roll' ? 1 : 0, prog: el.querySelector('[data-progress]')
    };
  });
}
function stepAt(y) {
  const c = y + innerHeight / 2;
  for (let i = 0; i < steps.length; i++) { const s = steps[i]; if (c < s.top + s.h) return i + clamp((c - s.top) / s.h, 0, 1) - 0.5; }
  return steps.length - 0.5;
}
function interp(P, f) { // smooth value between neighbouring sections
  if (!steps.length) return 0;
  const L = steps.length - 1, i = clamp(Math.floor(P), 0, L), j = clamp(Math.floor(P) + 1, 0, L), t = P < 0 ? 0 : smooth(P - Math.floor(P));
  const a = f(steps[i]), b = f(steps[j]);
  return Array.isArray(a) ? a.map((v, k) => lerp(v, b[k], t)) : lerp(a, b, t);
}

/* ------------------------------------------------------------ renderer */
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.75 : 2));
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);
const group = new THREE.Group(); scene.add(group);

const ptr = { x: 0, y: 0, sx: 0, sy: 0, ndc: new THREE.Vector2(9, 9) };
addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; ptr.ndc.set(ptr.x, -ptr.y); }, { passive: true });
const clicks = [];
addEventListener('pointerdown', e => { if (e.target.closest('a,button,input,textarea,select,label,summary')) return; clicks.push(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight * 2 - 1))); });

const d = await fetch('models/brain/brain.json').then(r => r.json());
const q = new Int16Array(b64(d.pos)), qn = new Int8Array(b64(d.nrm)), qc = new Int8Array(b64(d.curv));
const n = coarse ? 120000 : d.n;
const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), cur = new Float32Array(n), rnd = new Float32Array(n), tCube = new Float32Array(n * 3), tSheet = new Float32Array(n * 3);
for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = q[i * 3 + k] / 32767; nrm[i * 3 + k] = qn[i * 3 + k] / 127; } cur[i] = qc[i] / 127; rnd[i] = Math.random(); }
{ // cube lattice: every point slides onto the nearest grid line of a 6×6×6 wire lattice
  const G = 6, E = 1.15, snap = v => Math.round(clamp((v + 1) / 2, 0, 1) * (G - 1)) / (G - 1) * E - E / 2;
  for (let i = 0; i < n; i++) {
    const ax = i % 3, o = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    for (let k = 0; k < 3; k++) tCube[i * 3 + k] = k === ax ? clamp(o[k], -1, 1) * E / 2 : snap(o[k] * 1.15);
  }
}
{ // flat sheet of cells (a spreadsheet): rows × cols, gaps between cells
  const cols = Math.ceil(Math.sqrt(n * 1.6)), rows = Math.ceil(n / cols), W = 1.3, H = W * rows / cols;
  const idx = [...Array(n).keys()].sort((a, b) => pos[b * 3 + 1] - pos[a * 3 + 1]);
  for (let r = 0; r < rows; r++) idx.slice(r * cols, (r + 1) * cols).sort((a, b) => pos[a * 3 + 2] - pos[b * 3 + 2]).forEach((pi, c) => {
    const cw = Math.floor(c / (cols / 6)), rh = Math.floor(r / (rows / 14)); // 6 columns × 14 rows of cells
    tSheet[pi * 3] = (c / cols - 0.5) * W + cw * 0.03 - 0.075; tSheet[pi * 3 + 1] = (0.5 - r / rows) * H - rh * 0.014 + 0.09; tSheet[pi * 3 + 2] = 0;
  });
}
const g = new THREE.BufferGeometry();
g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aN', new THREE.BufferAttribute(nrm, 3));
g.setAttribute('aC', new THREE.BufferAttribute(cur, 1)); g.setAttribute('aR', new THREE.BufferAttribute(rnd, 1));
g.setAttribute('aT', new THREE.BufferAttribute(tCube, 3)); g.setAttribute('aS', new THREE.BufferAttribute(tSheet, 3));
const U = {
  uTime: { value: 0 }, uCube: { value: 0 }, uSheet: { value: 0 }, uIntro: { value: 0 }, uPR: { value: renderer.getPixelRatio() },
  uMouse: { value: new THREE.Vector3(9, 9, 9) }, uFocus: { value: new THREE.Vector3(9, 9, 9) }, uFocusAmt: { value: 0 },
  uScan: { value: -2 }, uScanAmt: { value: 0 }, uStorm: { value: 0 }, uTw: { value: 0 }, uRipOn: { value: 0 }, uSplit: { value: 0 }, uSlices: { value: 0 }, uSliceOn: { value: -1 }, uWave: { value: 0 }, uTwist: { value: 0 }, uSwell: { value: 0 }, uBig: { value: 0 }, uMode: { value: 0 },
  uRip: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(9, 9, 9, -99)) }
};
const pm = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 aN; attribute float aC; attribute float aR; attribute vec3 aT; attribute vec3 aS;
    uniform float uTime, uCube, uSheet, uIntro, uPR, uFocusAmt, uScan, uScanAmt, uStorm, uTw, uRipOn, uSplit, uSlices, uSliceOn, uWave, uTwist, uSwell, uBig, uMode; uniform vec3 uMouse, uFocus; uniform vec4 uRip[6];
    varying vec3 vCol; varying float vA;
    void main(){
      float mc = smoothstep(aR*.5, aR*.5+.5, uCube), ms = smoothstep(aR*.5, aR*.5+.5, uSheet);
      // big moves that keep the brain's shape: hemispheres part, or the brain opens into 4 layers
      vec3 b = position;
      { float ang = uTwist * (position.y * 3.2 + sin(uTime * .6) * .4); float cs = cos(ang), sn = sin(ang); b.xz = mat2(cs, -sn, sn, cs) * b.xz; }
      b += (position * (.55 + aR * .9) + aN * aR * .25) * uSwell;
      b.y += sin(position.x * 5. - uTime * 2.4) * .06 * uBig; b.z += sin(position.y * 6. - uTime * 1.9 + aR) * .05 * uBig;
      b.x += sign(b.x) * uSplit * (.34 + abs(b.z) * .12);
      b.z += sign(b.x) * uSplit * b.x * .15;
      float layer = clamp(floor((position.y + .78) / .39), 0., 3.);
      b.y += (layer - 1.5) * uSlices * .5;
      b.x += (layer - 1.5) * uSlices * .06;
      float lit = (1. - min(abs(layer - uSliceOn), 1.)) * uSlices;
      vec3 p = mix(mix(b, aT, mc), aS, ms);
      float m = max(mc, ms);
      float sc = 0., ih = 0.;
      if (uMode < .5) { sc = 1. - smoothstep(aR*.6, aR*.6+.4, uIntro); p += normalize(position+.001) * sc * (1.5 + aR*3.); }
      else if (uMode < 1.5) { // birth: one point of light, then the brain bursts out of it
        float e = smoothstep(.26 + aR*.2, .26 + aR*.2 + .38, uIntro);
        p *= e + sin(e * 3.14159) * .32;
        ih = (1. - e) * (.5 + .5 * sin(uTime * 9.)) * .8 + sin(e * 3.14159) * 1.1;
        sc = (1. - e) * .988;
      } else if (uMode < 2.5) { // scan: a plane rises through the brain and builds it slice by slice
        float lv = mix(-1.05, 1.08, smoothstep(.02, .9, uIntro)); float dd = position.y - lv;
        sc = step(0., dd); float band = exp(-dd * dd * 420.) * (1. - smoothstep(.9, 1., uIntro));
        ih = band * 2.8; p += aN * band * .06 + vec3(0., -1., 0.) * band * .02;
      } else if (uMode < 3.5) { // dust: a slow vortex of particles condenses into the brain
        float e = smoothstep(aR * .3, aR * .3 + .62, uIntro);
        vec3 r = (vec3(fract(aR*13.7), fract(aR*71.3), fract(aR*37.1)) - .5) * vec3(7., 4.2, 5.);
        vec3 q = mix(r, p, e); float a = (1. - e) * (3.5 + aR * 3.); float cs = cos(a), sn = sin(a);
        q.xz = mat2(cs, -sn, sn, cs) * q.xz; p = q; ih = (1. - e) * .25 + sin(e * 3.14159) * .5;
      }
      float md = distance(position, uMouse); float near = exp(-md*md*30.) * (1.-m);
      float fd = distance(position, uFocus); float foc = exp(-fd*fd*14.) * uFocusAmt * (1.-m);
      float sd = position.z - uScan; float scan = exp(-sd*sd*900.) * uScanAmt * (1.-m);
      float behind = step(position.z, uScan) * uScanAmt * (1.-m);
      // twinkle: each neuron flashes briefly once in a while (faster in a lit region / storm)
      float ph = fract(aR * 91.7 + uTime * (.12 + fract(aR*13.1) * .3) * (1. + uStorm * 2.5 + foc * 4.));
      float tw = smoothstep(.988, 1., ph) * uTw * (1.-m) * (1. - uFocusAmt * .5) * (1. + foc * 2.);
      // ripples: rings of light spreading across the cortex from where something fired
      float rip = 0.;
      for (int i = 0; i < 6; i++) { float age = uTime - uRip[i].w; float dd = distance(position, uRip[i].xyz); float x = dd - age * .5;
        rip += (exp(-x * x * 120.) + .25 * smoothstep(0., -.25, x) * step(x, 0.)) * exp(-age * .75) * step(0., age); }
      rip *= uRipOn * (1.-m);
      p += aN * (near * .06 + scan * .035 + foc * .11 + rip * .025);
      p += aN * sin(position.y * 7. - uTime * 2.2 + position.z * 3.) * .014 * uWave * (1.-m);
      p += aN * sin(uTime*1.7 + aR*30.) * .004 * (1.+uStorm*3.);
      vec3 nv = normalize(normalMatrix * aN);
      float facing = mix(.25 + .75 * max(dot(nv, vec3(0.,0.,1.)), 0.), 1., m);
      vec3 deep = vec3(.22,.08,.6), mid = vec3(.48,.32,1.), hot = vec3(.85,.8,1.);
      vec3 col = mix(deep, mid, smoothstep(-.5,.7,aC)) * facing;
      col *= 1. - uFocusAmt * .55 * (1.-foc);           // the rest dims while one region is lit
      col = mix(col, vec3(.7,.6,1.), behind * .35);      // already-scanned half reads brighter
      col += hot * (near + foc * 1.3 + scan * 2.2 + tw * 2.2 + rip * 2.4);
      col *= 1. + uStorm * .5;
      col += hot * ih;
      col *= 1. - uSlices * .45 + lit * .9;
      vCol = col; vA = (1.-sc) * (.9 + .4*m);
      vec4 mv = modelViewMatrix * vec4(p,1.);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = min((1.5 + near*2. + scan*2. + ms*.6 + tw*2.5 + rip*1.2) * uPR * (3.2 / max(-mv.z, .15)), 5. * uPR);
      vA *= smoothstep(.05, .5, -mv.z);
    }`,
  fragmentShader: `varying vec3 vCol; varying float vA;
    void main(){ float d = length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor = vec4(vCol * smoothstep(.5,0.,d) * vA, 1.); }`
});
group.add(new THREE.Points(g, pm));

/* synapse graph: coarse cortex vertices + edges */
const nodesQ = new Int16Array(b64(d.nodes)), edges = new Uint16Array(b64(d.edges));
const NN = nodesQ.length / 3, NE = edges.length / 2;
const nodePos = new Float32Array(NN * 3); for (let i = 0; i < NN * 3; i++) nodePos[i] = nodesQ[i] / 32767 * 1.01;
const adj = Array.from({ length: NN }, () => []);
for (let e = 0; e < NE; e++) { adj[edges[e * 2]].push(e); adj[edges[e * 2 + 1]].push(e); }
const lp = new Float32Array(NE * 6), glow = new Float32Array(NE * 2);
for (let e = 0; e < NE; e++) { const a = edges[e * 2], b = edges[e * 2 + 1]; for (let k = 0; k < 3; k++) { lp[e * 6 + k] = nodePos[a * 3 + k]; lp[e * 6 + 3 + k] = nodePos[b * 3 + k]; } }
const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
const glowAttr = new THREE.BufferAttribute(glow, 1); glowAttr.setUsage(THREE.DynamicDrawUsage); lg.setAttribute('aG', glowAttr);
const shapeOff = `(1.-smoothstep(0.,.35,max(max(uCube,uSheet),max(uSplit,uSlices))))`;
const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float aG; uniform float uCube, uSheet, uIntro, uStorm, uSplit, uSlices; varying float vG; void main(){ vG = (aG + uStorm*.08) * ${shapeOff} * smoothstep(.5,1.,uIntro); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying float vG; void main(){ gl_FragColor = vec4(vec3(.55,.45,1.)*(.05 + vG*1.4), 1.); }` }));
group.add(lines);
const flash = new Float32Array(NN);
const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(nodePos, 3));
const flashAttr = new THREE.BufferAttribute(flash, 1); flashAttr.setUsage(THREE.DynamicDrawUsage); ng.setAttribute('aF', flashAttr);
const nodes = new THREE.Points(ng, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float aF; uniform float uPR, uCube, uSheet, uSplit, uSlices; varying float vF; void main(){ vF = aF*${shapeOff}; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (2. + aF*14.) * uPR * (3.2 / max(-mv.z,.15)); }`,
  fragmentShader: `varying float vF; void main(){ float d = length(gl_PointCoord-.5); if(d>.5) discard; float a = pow(1.-d*2., 2.); gl_FragColor = vec4(vec3(.8,.75,1.)*a*vF, 1.); }` }));
group.add(nodes);
const MAXS = coarse ? 100 : 240;
const sp = new Float32Array(MAXS * 3), sa = new Float32Array(MAXS);
const sgeo = new THREE.BufferGeometry(); const spAttr = new THREE.BufferAttribute(sp, 3), saAttr = new THREE.BufferAttribute(sa, 1);
spAttr.setUsage(THREE.DynamicDrawUsage); saAttr.setUsage(THREE.DynamicDrawUsage); sgeo.setAttribute('position', spAttr); sgeo.setAttribute('aA', saAttr);
const sparks = new THREE.Points(sgeo, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float aA; uniform float uPR, uCube, uSheet, uSplit, uSlices; varying float vA; void main(){ vA=aA*${shapeOff}; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize = 10. * uPR * aA * (3.2 / max(-mv.z,.15)); }`,
  fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-.5); if(d>.5) discard; float core = smoothstep(.18,0.,d), halo = pow(1.-d*2.,3.); gl_FragColor = vec4((vec3(1.)*core + vec3(.6,.45,1.)*halo)*vA, 1.); }` }));
group.add(sparks);

const sig = [];
// signal style: ripple (default) | twinkle | spark | line
const STYLES = ['ripple', 'twinkle', 'spark', 'line'];
let style = 'ripple';
if (!STYLES.includes(style)) style = 'ripple';
let ripSlot = 0, ripT = 0;
const ripple = v => { const r = U.uRip.value[ripSlot++ % 6]; r.set(v.x, v.y, v.z, U.uTime.value); };
const nodeVec = i => new THREE.Vector3(nodePos[i * 3], nodePos[i * 3 + 1], nodePos[i * 3 + 2]);
function setStyle(s) {
  style = s; sessionStorage.setItem('sig', s);
  lines.visible = s === 'line'; nodes.visible = sparks.visible = s === 'line' || s === 'spark';
  U.uTw.value = s === 'twinkle' ? 1 : 0; U.uRipOn.value = s === 'ripple' ? 1 : 0;
  document.querySelectorAll('[data-sig]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sig === s)));
}
document.querySelectorAll('[data-sig]').forEach(b => b.addEventListener('click', () => setStyle(b.dataset.sig)));
setStyle(style);
const fireFrom = (node, count = 1) => {
  for (let c = 0; c < count && sig.length < MAXS; c++) { const list = adj[node]; if (!list.length) return; sig.push({ e: list[(Math.random() * list.length) | 0], from: node, t: 0, speed: 1.6 + Math.random() * 1.6, hops: 6 + (Math.random() * 10 | 0) }); flash[node] = 1; }
};
const nodeNear = v => { let best = 0, bd = 1e9; for (let i = 0; i < NN; i += 2) { const dx = nodePos[i * 3] - v.x, dy = nodePos[i * 3 + 1] - v.y, dz = nodePos[i * 3 + 2] - v.z, dd = dx * dx + dy * dy + dz * dz; if (dd < bd) { bd = dd; best = i; } } return best; };
// regions: k well-spread points on the outer (right, x>0) cortex, ordered front → back
const regionCache = {};
function regions(k) {
  if (regionCache[k]) return regionCache[k];
  const cand = []; for (let i = 0; i < NN; i += 7) if (nodePos[i * 3] > 0.45) cand.push(i);
  const pick = [cand.reduce((a, b) => nodePos[a * 3 + 2] < nodePos[b * 3 + 2] ? a : b)];
  while (pick.length < k) { let best = cand[0], bd = -1; for (const c of cand) { let m = 1e9; for (const p of pick) { const dx = nodePos[c * 3] - nodePos[p * 3], dy = nodePos[c * 3 + 1] - nodePos[p * 3 + 1], dz = nodePos[c * 3 + 2] - nodePos[p * 3 + 2]; m = Math.min(m, dx * dx + dy * dy + dz * dz); } if (m > bd) { bd = m; best = c; } } pick.push(best); }
  pick.sort((a, b) => nodePos[a * 3 + 2] - nodePos[b * 3 + 2]);
  return regionCache[k] = pick.map(r => {
    const c = new THREE.Vector3(nodePos[r * 3], nodePos[r * 3 + 1], nodePos[r * 3 + 2]), list = [];
    for (let i = 0; i < NN; i++) { const dx = nodePos[i * 3] - c.x, dy = nodePos[i * 3 + 1] - c.y, dz = nodePos[i * 3 + 2] - c.z; if (dx * dx + dy * dy + dz * dz < 0.05) list.push(i); }
    return { c, list, yaw: Math.atan2(-c.x, c.z) };
  });
}

/* ------------------------------------------------------------ frame */
const ray = new THREE.Raycaster(), sph = new THREE.Sphere(new THREE.Vector3(), 0.95), hit = new THREE.Vector3(), inv = new THREE.Matrix4();
const IM = { birth: [1, 3.6], scan: [2, 3.2], dust: [3, 4.4], focus: [4, 3.2], name: [0, 2.4] }[window.__INTRO] || [0, 2.4];
U.uMode.value = IM[0] === 4 ? 0 : IM[0];
let introDone = false;
let acc = 0, beat = 0, P = 0, Ps = -0.5, last = performance.now(), t0 = last / 1000, focusRegion = null;
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); measure(); }
addEventListener('resize', resize); resize();
new ResizeObserver(measure).observe(document.body);

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = now / 1000;
  if (document.hidden) return;
  const m = isMobile();
  ptr.sx = damp(ptr.sx, coarse ? 0 : ptr.x, 3, dt); ptr.sy = damp(ptr.sy, coarse ? 0 : ptr.y, 3, dt);
  P = stepAt(scrollY); Ps = damp(Ps, P, 6, dt);
  const cur = steps[clamp(Math.round(Ps), 0, steps.length - 1)];
  const local = clamp(P - Math.round(P) + 0.5, 0, 1); // 0..1 through the current section

  U.uTime.value = t; U.uIntro.value = reduce ? 1 : (IM[0] === 4 ? 1 : clamp((t - t0) / IM[1], 0, 1));
  const ik = reduce ? 1 : clamp((t - t0) / IM[1], 0, 1);
  if (!introDone && ik > (IM[0] === 2 ? .8 : .7)) { introDone = true; document.documentElement.classList.remove('intro-hold'); }
  U.uCube.value = damp(U.uCube.value, interp(Ps, s => s.cube), 4, dt);
  U.uSheet.value = damp(U.uSheet.value, interp(Ps, s => s.sheet), 4, dt);
  U.uSplit.value = damp(U.uSplit.value, interp(Ps, s => s.split), 3, dt);
  U.uSlices.value = damp(U.uSlices.value, interp(Ps, s => s.slices), 3, dt);
  U.uWave.value = damp(U.uWave.value, cur?.move === 'pulse' || Ps < 0.5 ? 1 : 0.35, 2, dt);
  U.uTwist.value = damp(U.uTwist.value, interp(Ps, s => s.twist), 2.5, dt);
  U.uSwell.value = damp(U.uSwell.value, interp(Ps, s => s.swell), 2.2, dt);
  U.uBig.value = damp(U.uBig.value, interp(Ps, s => s.wave), 2.5, dt);
  const roll = interp(Ps, s => s.roll);
  const orbit = interp(Ps, s => s.orbit), pulse = interp(Ps, s => s.pulse);
  const shaped = Math.max(U.uCube.value, U.uSheet.value);
  // scan: a bright plane sweeps front → back through the cortex while you read
  const scanOn = cur?.scan ? 1 : 0;
  U.uScanAmt.value = damp(U.uScanAmt.value, scanOn, 4, dt);
  if (scanOn) U.uScan.value = lerp(-1, 1, reduce ? 0.5 : (local * 0.6 + (t * 0.25 % 1) * 0.4));
  U.uStorm.value = damp(U.uStorm.value, cur && cur.rate >= 60 ? 1 : 0, 3, dt);

  // which item (and brain region) is active in a sticky list
  let region = null;
  for (const s of steps) {
    if (s.prog) s.prog.style.setProperty('--p', clamp((scrollY + innerHeight * 0.6 - s.top) / s.h, 0, 1).toFixed(3));
    if (!s.items) continue;
    const k = s.items.length, active = s === cur ? clamp(Math.floor(local * k * 1.0001), 0, k - 1) : -1;
    s.items.forEach((li, i) => li.classList.toggle('on', i === active));
    if (active >= 0) { if (s.move === 'slices') U.uSliceOn.value = active; else region = regions(k)[active]; }
  }
  if (cur?.el.dataset.region) { const [i, k] = cur.el.dataset.region.split('/').map(Number); region = regions(k)[i]; }
  focusRegion = region;
  U.uFocusAmt.value = damp(U.uFocusAmt.value, region ? 1 : 0, 4, dt);
  if (region) U.uFocus.value.lerp(region.c, 1 - Math.exp(-dt * 6));

  // pose
  const pose = m ? [0, 0.34, 3.9, 0.9] : interp(Ps, s => s.pose);
  const dive = interp(Ps, s => s.dive);
  group.position.set(pose[0] * (1 - dive), pose[1], 0);
  const hb = reduce ? 0 : Math.pow(Math.max(0, Math.sin(t * 2.4)), 14) + 0.5 * Math.pow(Math.max(0, Math.sin(t * 2.4 - 0.5)), 14);
  group.scale.setScalar(pose[3] * (1 + pulse * hb * 0.045));
  camera.position.set(ptr.sx * 0.08 * (1 - dive), -ptr.sy * 0.05, pose[2] + (m ? 0.6 * (1 - dive) : 0));
  if (IM[0] === 4 && ik < 1) { // focus: start inside the cortex, out of focus, and pull back
    const e = 1 - Math.pow(1 - ik, 3);
    camera.position.z = lerp(0.28, camera.position.z, e); group.rotation.y += (1 - e) * 0.02;
    canvas.style.filter = `blur(${(1 - e) * 18}px) brightness(${1 + (1 - e) * 1.6})`;
  } else if (canvas.style.filter) canvas.style.filter = '';
  camera.lookAt(0, 0, 0);
  const spin = reduce ? 0 : Math.sin(t * 0.09) * 0.45;      // bounded: a growing angle gets unwound in one go when a section pins the yaw
  const sheet = U.uSheet.value > 0.5, cube = U.uCube.value > 0.5;
  const sl = U.uSlices.value, sp2 = U.uSplit.value, wsl = clamp(sl * 1.6, 0, 1), wsp = clamp(sp2 * 1.6, 0, 1);
  let yaw = sheet ? -0.3 : cube ? 0.65 + spin * 2 : region ? region.yaw + 0.35 : -1.25 + Math.sin(Ps * 0.7) * 1.1 + spin;
  // per-section progress must be continuous across section boundaries (a jump here makes the brain spin to catch up)
  const lc = s => clamp(Ps - s.si + 0.5, 0, 1);
  yaw = lerp(yaw, -1.35, wsl);                                      // layers: three-quarter side view
  yaw = lerp(yaw, Math.PI, wsp);                                    // hemispheres part: seen from the front
  yaw += interp(Ps, s => (s.slices * 0.9 + s.split * 0.8 + s.orbit * 3.4) * (lc(s) - 0.5));
  { const tg = yaw + ptr.sx * 0.2, cu = group.rotation.y, df = Math.atan2(Math.sin(tg - cu), Math.cos(tg - cu)); group.rotation.y = damp(cu, cu + df, region ? 2.5 : 3, dt); } // always the short way round
  group.rotation.x = damp(group.rotation.x, (sheet ? 0.05 : cube ? 0.5 : 0.1) + sl * 0.32 + interp(Ps, s => s.orbit * 0.75 * Math.sin(lc(s) * Math.PI)) + ptr.sy * 0.1, 3, dt);
  group.rotation.z = damp(group.rotation.z, interp(Ps, s => s.orbit * 0.25 * Math.sin(lc(s) * Math.PI * 2) + s.roll * (lc(s) - 0.5) * 2.2), 3, dt);

  group.updateMatrixWorld(); inv.copy(group.matrixWorld).invert(); sph.center.setFromMatrixPosition(group.matrixWorld);
  ray.setFromCamera(ptr.ndc, camera);
  if (!coarse && ray.ray.intersectSphere(sph, hit)) U.uMouse.value.copy(hit.applyMatrix4(inv)); else U.uMouse.value.set(9, 9, 9);
  while (clicks.length) { ray.setFromCamera(clicks.shift(), camera); if (ray.ray.intersectSphere(sph, hit)) { const nn = nodeNear(hit.applyMatrix4(inv)); fireFrom(nn, 16); ripple(nodeVec(nn)); } }

  // firing
  let rate = U.uIntro.value > 0.7 ? interp(Ps, s => s.rate) : 0;
  if (reduce) rate = 4;
  acc += rate * dt * (1 - shaped);
  while (acc >= 1) { acc -= 1; const src = region && Math.random() < 0.85 ? region.list[(Math.random() * region.list.length) | 0] : (Math.random() * NN) | 0; fireFrom(src, 1); }
  if (cur?.rate >= 60 && !reduce) { beat += dt; if (beat > 1.1) { beat = 0; for (let k = 0; k < 18; k++) fireFrom((Math.random() * NN) | 0, 1); } }
  if (style === 'ripple' && rate > 0 && shaped < 0.3) { ripT -= dt; if (ripT <= 0) { ripT = clamp(14 / rate, 0.3, 1.6) * (0.7 + Math.random() * 0.6);
    ripple(nodeVec(region && Math.random() < 0.8 ? region.list[(Math.random() * region.list.length) | 0] : (Math.random() * NN) | 0)); } }
  for (let i = 0; i < glow.length; i++) glow[i] *= Math.exp(-dt * 2.4);
  for (let i = 0; i < NN; i++) flash[i] *= Math.exp(-dt * 4);
  for (let i = sig.length - 1; i >= 0; i--) {
    const s = sig[i]; s.t += dt * s.speed * 3.2;
    glow[s.e * 2] = glow[s.e * 2 + 1] = Math.max(glow[s.e * 2], 0.9);
    if (s.t >= 1) {
      const a = edges[s.e * 2], b = edges[s.e * 2 + 1], to = s.from === a ? b : a;
      flash[to] = 1; s.hops--;
      if (s.hops <= 0 || shaped > 0.3) { sig.splice(i, 1); continue; }
      const next = adj[to].filter(e => e !== s.e); if (!next.length) { sig.splice(i, 1); continue; }
      s.e = next[(Math.random() * next.length) | 0]; s.from = to; s.t = 0;
      if (Math.random() < 0.12 && sig.length < MAXS) sig.push({ e: next[(Math.random() * next.length) | 0], from: to, t: 0, speed: s.speed, hops: s.hops >> 1 });
    }
  }
  for (let i = 0; i < MAXS; i++) {
    const s = sig[i]; if (!s) { sa[i] = 0; continue; }
    const a = edges[s.e * 2], b = edges[s.e * 2 + 1], f = s.from, to = f === a ? b : a;
    for (let k = 0; k < 3; k++) sp[i * 3 + k] = lerp(nodePos[f * 3 + k], nodePos[to * 3 + k], s.t);
    sa[i] = 1 - shaped;
  }
  glowAttr.needsUpdate = flashAttr.needsUpdate = spAttr.needsUpdate = saAttr.needsUpdate = true;
  renderer.render(scene, camera);
}
t0 = window.__INTRO === 'name' ? 1e9 : performance.now() / 1000;
addEventListener('introgo', () => { t0 = performance.now() / 1000; });
if (window.__INTRO === 'go') t0 = performance.now() / 1000;
canvas.classList.add('on'); document.querySelector('.loader')?.classList.add('done');
requestAnimationFrame(frame);

/* ------------------------------------------------------------ page UI */
const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; e.target.classList.add('in');
  e.target.querySelectorAll?.('[data-count]').forEach(el => { const to = +el.dataset.count, t1 = performance.now();
    const tick = now => { const k = clamp((now - t1) / 1400, 0, 1); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString('ja-JP'); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick); }); }), { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach(el => io.observe(el));

// header dropdown
document.querySelectorAll('.dd').forEach(d=>{const b=d.querySelector('.dd-b');b.addEventListener('click',e=>{e.stopPropagation();const o=d.classList.toggle('open');b.setAttribute('aria-expanded',o)});document.addEventListener('click',e=>{if(!d.contains(e.target)){d.classList.remove('open');b.setAttribute('aria-expanded','false')}})});
