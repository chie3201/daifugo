import * as THREE from 'three';

/* ================= 基本 ================= */
const $ = s => document.querySelector(s);
function ls(k, v) { try { if (v === undefined) { const x = localStorage.getItem(k); return x ? JSON.parse(x) : null } localStorage.setItem(k, JSON.stringify(v)) } catch (e) { return null } }
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 1800) }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) };

// なめらかなノイズ（地形・岩の形に使う）
const PERM = new Uint8Array(512); { const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[p[i], p[j]] = [p[j], p[i]] } for (let i = 0; i < 512; i++)PERM[i] = p[i & 255] }
const grad = (h, x, y) => { const g = h & 7; const u = g < 4 ? x : y, v = g < 4 ? y : x; return ((g & 1) ? -u : u) + ((g & 2) ? -2 * v : 2 * v) };
function noise(x, y) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255; x -= Math.floor(x); y -= Math.floor(y);
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10);
  const a = PERM[X] + Y, b = PERM[X + 1] + Y;
  return lerp(lerp(grad(PERM[a], x, y), grad(PERM[b], x - 1, y), u), lerp(grad(PERM[a + 1], x, y - 1), grad(PERM[b + 1], x - 1, y - 1), u), v) * .25
}
const fbm = (x, y, o = 5) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * noise(x * f, y * f); f *= 2; a *= .5 } return s };

/* ================= 画面 ================= */
const cv = $('#cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, .1, 1400);
const FOG_NEAR = 60, FOG_FAR = 330;
scene.fog = new THREE.Fog(0xe8906a, FOG_NEAR, FOG_FAR);

const hemi = new THREE.HemisphereLight(0xffb080, 0x304050, .7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffc890, 1.8); scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight(0xffffff, .7); fill.position.set(.3, .6, 1); scene.add(fill);
const amb = new THREE.AmbientLight(0xffffff, .25); scene.add(amb);

/* ===== 時間帯（すすむと 夕やけ→夜→朝→昼 とかわる） ===== */
const PH = [
  { n: '夕やけ', top: '#24305e', hor: '#ff9a5a', sun: '#ffd8a0', el: .06, az: .25, deep: '#18304a', fog: '#e8906a', lc: '#ffc890', li: 1.7, hs: '#ffb080', hg: '#2a3a50', star: 0, glow: 1 },
  { n: '夜', top: '#03061a', hor: '#1d2c58', sun: '#dfe8ff', el: .32, az: -.3, deep: '#030814', fog: '#16224a', lc: '#9ab0e0', li: .55, hs: '#4060a0', hg: '#0a1020', star: 1, glow: .35 },
  { n: '朝', top: '#4a78c0', hor: '#ffd2b4', sun: '#fff2d8', el: .12, az: -.2, deep: '#24557a', fog: '#e2cfc4', lc: '#fff0e0', li: 1.5, hs: '#ffe0c8', hg: '#4a5a50', star: 0, glow: .8 },
  { n: '昼', top: '#2a68d6', hor: '#c4e2ff', sun: '#ffffff', el: .55, az: .15, deep: '#16567f', fog: '#bcdaf2', lc: '#ffffff', li: 1.9, hs: '#d8ecff', hg: '#4a6040', star: 0, glow: .5 }];
const PHLEN = 1400; // 何mごとに時間帯がかわるか
const C = s => new THREE.Color(s);
const PHC = PH.map(p => ({ ...p, top: C(p.top), hor: C(p.hor), sun: C(p.sun), deep: C(p.deep), fog: C(p.fog), lc: C(p.lc), hs: C(p.hs), hg: C(p.hg) }));
const cur = { top: new THREE.Color(), hor: new THREE.Color(), sun: new THREE.Color(), deep: new THREE.Color(), fog: new THREE.Color(), lc: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), el: 0, az: 0, li: 1, star: 0, glow: 1 };
const sunDir = new THREE.Vector3();

/* ===== 空 ===== */
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() }, glow: { value: 1 } },
  vertexShader: `varying vec3 vD;void main(){vD=normalize(position);vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}`,
  fragmentShader: `uniform vec3 top,hor,sunC,sunD;uniform float glow;varying vec3 vD;
  void main(){float h=vD.y;vec3 c=mix(hor,top,pow(clamp(h,0.,1.),.55));c=mix(c,hor*.85,clamp(-h*4.,0.,1.));
  float s=max(dot(vD,sunD),0.);c+=sunC*(pow(s,8.)*.35*glow+pow(s,60.)*.6*glow)+sunC*smoothstep(.9993,.9997,s)*1.6;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMat); sky.frustumCulled = false; scene.add(sky);
// 星
const stars = (() => { const n = 900, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, y = Math.random() * .95 + .05, r = Math.sqrt(1 - y * y); pos.set([Math.cos(a) * r * 950, y * 950, Math.sin(a) * r * 950], i * 3) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p); return p })();

/* ===== 水面 ===== */
const waterMat = new THREE.ShaderMaterial({
  uniforms: { t: { value: 0 }, off: { value: 0 }, deep: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, top: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() }, fogC: { value: new THREE.Color() }, fogN: { value: FOG_NEAR }, fogF: { value: FOG_FAR }, glow: { value: 1 } },
  vertexShader: `varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `uniform float t,off,fogN,fogF,glow;uniform vec3 deep,hor,top,sunC,sunD,fogC;varying vec3 vW;
  float hgt(vec2 p){return sin(p.x*.35+t*1.3)*.5+sin(p.y*.22+p.x*.1+t*1.1)*.6+sin((p.x+p.y)*.9+t*2.3)*.18+sin((p.x-p.y)*1.7-t*2.9)*.09;}
  void main(){vec2 p=vec2(vW.x,vW.z-off);float e=.15;float h=hgt(p);vec3 n=normalize(vec3(-(hgt(p+vec2(e,0.))-h)/e*.18,1.,-(hgt(p+vec2(0.,e))-h)/e*.18));
  vec3 v=normalize(cameraPosition-vW);float fr=pow(1.-max(dot(n,v),0.),3.);vec3 r=reflect(-v,n);
  vec3 skyc=mix(hor,top,pow(clamp(r.y,0.,1.),.55));vec3 c=mix(deep,skyc,clamp(.15+fr*.85,0.,1.));
  float sp=pow(max(dot(r,sunD),0.),180.)*2.5+pow(max(dot(r,sunD),0.),18.)*.25;c+=sunC*sp*glow;
  float d=length(vW-cameraPosition);c=mix(c,fogC,smoothstep(fogN,fogF,d));gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(1400, 900, 1, 1), waterMat); water.rotation.x = -Math.PI / 2; water.position.z = -400; scene.add(water);

/* ===== 両側の山（ずっと続く） ===== */
const RIVER = 15, CH = 120, NCH = 4, SEGX = 34, SEGZ = 26, MW = 230;
const mtnMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const treeGeo = new THREE.ConeGeometry(1.4, 5.5, 6); treeGeo.translate(0, 2.75, 0);
const treeMat = new THREE.MeshLambertMaterial({ color: 0x2f5a34 });
const COL = { sand: C('#c9b48a'), grass: C('#4f7a3a'), grass2: C('#6b8f45'), rock: C('#7a6e62'), rock2: C('#5c544c'), snow: C('#f2f4f8') };
function mtnH(x, z) {
  const ax = Math.abs(x), k = smooth(RIVER + 2, RIVER + 45, ax);
  const big = fbm(x * .011 + 50, z * .011, 5) * .5 + .5;
  return -1.2 + k * (8 + big * big * 95 + fbm(x * .05, z * .05, 3) * 6) + (1 - k) * fbm(x * .1, z * .1, 2) * 1.5
}
const chunks = [];
for (let side = -1; side <= 1; side += 2)for (let i = 0; i < NCH; i++) {
  const g = new THREE.PlaneGeometry(MW, CH, SEGX, SEGZ); g.rotateX(-Math.PI / 2);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  const m = new THREE.Mesh(g, mtnMat); m.userData = { side, base: g.attributes.position.array.slice() }; scene.add(m);
  const tr = new THREE.InstancedMesh(treeGeo, treeMat, 70); tr.frustumCulled = false; scene.add(tr); m.userData.trees = tr;
  chunks.push(m)
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
function buildChunk(m, gz) { // gz: このかたまりの、世界での奥行き位置
  const { side, base } = m.userData, pos = m.geometry.attributes.position, col = m.geometry.attributes.color;
  const ox = side * (RIVER - 4 + MW / 2);
  for (let i = 0; i < pos.count; i++) {
    const lx = base[i * 3], lz = base[i * 3 + 2], x = ox + lx, z = gz + lz, h = mtnH(x, z);
    pos.setY(i, h);
    const sl = Math.abs(mtnH(x + 1.5, z) - h) + Math.abs(mtnH(x, z + 1.5) - h), nz = fbm(x * .08, z * .08, 2);
    if (h < 1.4) _c.copy(COL.sand).lerp(COL.grass, smooth(.4, 1.4, h));
    else if (h > 62 + nz * 14) _c.copy(COL.rock).lerp(COL.snow, smooth(62, 72, h + nz * 14));
    else if (sl > 2.6 + nz) _c.copy(COL.rock2).lerp(COL.rock, nz + .5);
    else _c.copy(COL.grass).lerp(COL.grass2, nz + .5).lerp(COL.rock, smooth(35, 62, h) * .7);
    col.setXYZ(i, _c.r, _c.g, _c.b)
  }
  pos.needsUpdate = true; col.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
  m.position.set(ox, 0, 0); m.userData.gz = gz;
  // 木
  const tr = m.userData.trees; let n = 0;
  for (let k = 0; k < 200 && n < 70; k++) {
    const x = ox + rnd(-MW / 2, MW / 2), z = gz + rnd(-CH / 2, CH / 2), h = mtnH(x, z);
    if (h < 2 || h > 50 || Math.abs(x) < RIVER + 3) continue; const sl = Math.abs(mtnH(x + 1.5, z) - h) + Math.abs(mtnH(x, z + 1.5) - h); if (sl > 2.4) continue;
    const s = rnd(.7, 1.5); _m.compose(_p.set(x - ox, h - .3, z - gz), _q.identity(), _s.set(s, s * rnd(.8, 1.3), s)); tr.setMatrixAt(n++, _m)
  }
  tr.count = n; tr.instanceMatrix.needsUpdate = true
}

/* ===== 障害物 ===== */
function rockGeo(r, h, seed) {
  const g = new THREE.CylinderGeometry(r * .78, r, h, 11, 10); g.translate(0, h / 2 - 3, 0);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), d = 1 + fbm(Math.cos(a) * 1.3 + seed, y * .25 + seed, 3) * .55 + fbm(a * 3 + seed, y * .9, 2) * .12;
    p.setX(i, x * d); p.setZ(i, z * d);
    const band = Math.sin(y * 1.6 + fbm(a + seed, y * .2) * 4) * .5 + .5, top = smooth(h - 4.6, h - 3.2, y);
    _c.set('#8a7a68').lerp(C('#6a5a4c'), band).lerp(C('#a89478'), fbm(x * .7, y * .7) + .3).lerp(C('#5f8a3e'), top);
    if (y < -1.6) _c.lerp(C('#3a3430'), .5);
    col.set([_c.r, _c.g, _c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g
}
function boulderGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    _p.fromBufferAttribute(p, i); const d = 1 + fbm(_p.x * 1.2 + seed, _p.y * 1.2 + _p.z, 3) * .5; _p.multiplyScalar(d); p.setXYZ(i, _p.x, _p.y, _p.z);
    _c.set('#7d7468').lerp(C('#a09582'), fbm(_p.x * 2, _p.z * 2) + .4).lerp(C('#5f8a3e'), smooth(.55, .95, _p.y) * .8); col.set([_c.r, _c.g, _c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g
}
function bridgeGeo() {
  const g = new THREE.BoxGeometry(46, 2, 2.6, 46, 2, 2), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setY(i, y + Math.sin(x * .9) * .08 + fbm(x * .5, z) * .25);
    _c.set('#6e6052').lerp(C('#4e463e'), fbm(x * .6, y * 2 + z) + .5); if (y > .9) _c.lerp(C('#5f8a3e'), .65); if (Math.abs((x % 3 + 3) % 3 - 1.5) < .08) _c.multiplyScalar(.7);
    col.set([_c.r, _c.g, _c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g
}
const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const PILLARS = [0, 1, 2, 3].map(i => rockGeo(1, 24, i * 17.3)), BOULDERS = [0, 1, 2].map(i => boulderGeo(i * 9.1)), BRIDGE = bridgeGeo();
// ひかりのたま
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(.25, 'rgba(255,235,150,.85)'); g.addColorStop(1, 'rgba(255,200,80,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t })();
const orbCore = new THREE.SphereGeometry(.32, 12, 8), orbCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8, fog: false });
const orbGlowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });

const OBS = []; // {type,mesh,x,y,z,r,...}
function addObs(o) { scene.add(o.mesh); OBS.push(o); return o }
function pillar(x, z, r) { const m = new THREE.Mesh(PILLARS[Math.random() * 4 | 0], rockMat); m.scale.set(r, rnd(.85, 1.1), r); m.rotation.y = rnd(0, 6.3); m.position.set(x, 0, z); return addObs({ type: 'p', mesh: m, x, z, r: r * 1.05 }) }
function boulder(x, y, z, r) { const m = new THREE.Mesh(BOULDERS[Math.random() * 3 | 0], rockMat); m.scale.setScalar(r); m.rotation.set(rnd(0, 6), rnd(0, 6), 0); m.position.set(x, y, z); return addObs({ type: 'b', mesh: m, x, y, z, r: r * 1.05, spin: rnd(-.6, .6) }) }
function bridge(y, z) { const m = new THREE.Mesh(BRIDGE, rockMat); m.position.set(0, y, z); return addObs({ type: 'w', mesh: m, y0: y - 1, y1: y + 1, z, hz: 1.3 }) }
function orb(x, y, z) { const g = new THREE.Group(); g.add(new THREE.Mesh(orbCore, orbCoreMat)); const s = new THREE.Sprite(orbGlowMat); s.scale.setScalar(2.4); g.add(s); g.position.set(x, y, z); return addObs({ type: 'o', mesh: g, x, y, z, r: 1 }) }

/* ===== じぶん（紙ひこうき） ===== */
const plane = (() => {
  const g = new THREE.BufferGeometry(), v = [
    0, 0, -1.3, -1.05, .05, .7, 0, 0, .7,   // 左のつばさ
    0, 0, -1.3, 0, 0, .7, 1.05, .05, .7,    // 右のつばさ
    0, 0, -1.3, 0, 0, .7, 0, -.32, .7,      // 下のひれ
    0, 0, -1.3, 0, -.32, .7, 0, 0, .7];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xfbfbf6, roughness: .55, metalness: 0, side: THREE.DoubleSide, flatShading: true }));
  const grp = new THREE.Group(); grp.add(m); grp.scale.setScalar(1.15);
  const stripe = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-.98, .06, .62, -.72, .045, .62, -.9, .055, .4, .98, .06, .62, .9, .055, .4, .72, .045, .62], 3)), new THREE.MeshBasicMaterial({ color: 0xff7a5a, side: THREE.DoubleSide }));
  grp.add(stripe); scene.add(grp); return grp
})();
// 飛行機雲
const TRN = 22, trailPos = new Float32Array(TRN * 4 * 3), trailCol = new Float32Array(TRN * 4 * 4);
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3)); trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 4));
{ const idx = []; for (const o of [0, TRN * 2]) for (let i = 0; i < TRN - 1; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } trailGeo.setIndex(idx) }
const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); trail.frustumCulled = false; scene.add(trail);
const trailPts = [];
// しぶき・かけら
const PN = 160, pPos = new Float32Array(PN * 3).fill(-99), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN);
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
const parts = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0xffffff, size: .22, transparent: true, opacity: .9, depthWrite: false })); parts.frustumCulled = false; scene.add(parts);
let pNext = 0; function burst(x, y, z, n, sp, col) { parts.material.color.set(col); for (let i = 0; i < n; i++) { const k = pNext++ % PN; pPos.set([x, y, z], k * 3); pVel.set([rnd(-sp, sp), rnd(0, sp * 1.2), rnd(-sp, sp)], k * 3); pLife[k] = rnd(.6, 1.2) } }

/* ================= ゲーム ================= */
const XMAX = 10.5, YMIN = .9, YMAX = 7.2, PR = .42;
let st = 'home', dist = 0, speed = 24, orbs = 0, nextRow = 0, px = 0, py = 3, tx = 0, ty = 3, vx = 0, vy = 0, crashT = 0, phaseI = -1, tm = 0, paused = false, flash = 0;
let wz = 0; // 世界がどれだけ流れたか
function reset() {
  for (const o of OBS) scene.remove(o.mesh); OBS.length = 0;
  dist = 0; speed = 24; orbs = 0; nextRow = 60; px = 0; py = 3; tx = 0; ty = 3; vx = vy = 0; crashT = 0; phaseI = -1; flash = 0; trailPts.length = 0;
  plane.rotation.set(0, 0, 0); plane.visible = true; pLife.fill(0);
}
// 列（障害物のならび）をつくる
function spawnRow(z) {
  const d = dist, lvl = clamp(d / 3000, 0, 1), r = Math.random();
  const W = XMAX + 1;
  if (d > 250 && r < .1 + lvl * .06) { // 石の橋：上か下を通る
    const y = Math.random() < .5 ? rnd(2.6, 3.3) : rnd(4.6, 5.4); bridge(y, z);
    // 橋の柱
    pillar(-W - 3.6, z, 2.2); pillar(W + 3.6, z, 2.2);
  } else if (d > 500 && r < .3 + lvl * .12) { // 岩のかべ・すきまをぬける
    const gap = lerp(6.5, 4.4, lvl), gx = rnd(-W + gap / 2 + 1, W - gap / 2 - 1);
    for (let x = -W; x <= W; x += 3.1) { if (Math.abs(x - gx) < gap / 2 + 1) continue; pillar(x + rnd(-.4, .4), z + rnd(-1.5, 1.5), rnd(1.3, 1.8)) }
  } else if (d > 150 && r < .55) { // うかぶ岩
    const n = 2 + (lvl * 4 | 0) + (Math.random() * 2 | 0); for (let i = 0; i < n; i++)boulder(rnd(-W, W), rnd(YMIN + .5, YMAX), z + rnd(-6, 6), rnd(.9, 1.7))
  } else { // 岩の柱
    const n = 1 + (Math.random() * (1.5 + lvl * 3) | 0); for (let i = 0; i < n; i++)pillar(rnd(-W, W), z + rnd(-8, 8), rnd(1.2, 2.3))
  }
  if (Math.random() < .55) { // ひかりのたま
    const ox = rnd(-8, 8), oy = rnd(1.6, 6.2), n = 3 + (Math.random() * 3 | 0), zz = z - 18; for (let i = 0; i < n; i++)orb(ox + Math.sin(i * .8) * 1.2, oy, zz - i * 4)
  }
}
function setPhase(k) {
  const i = Math.floor(k) % PH.length, j = (i + 1) % PH.length, f = smooth(.72, 1, k - Math.floor(k)), A = PHC[i], B = PHC[j];
  for (const key of ['top', 'hor', 'sun', 'deep', 'fog', 'lc', 'hs', 'hg']) cur[key].copy(A[key]).lerp(B[key], f);
  for (const key of ['el', 'az', 'li', 'star', 'glow']) cur[key] = lerp(A[key], B[key], f);
  sunDir.set(Math.sin(cur.az), Math.sin(cur.el), -Math.cos(cur.az)).normalize();
  skyMat.uniforms.top.value.copy(cur.top); skyMat.uniforms.hor.value.copy(cur.hor); skyMat.uniforms.sunC.value.copy(cur.sun); skyMat.uniforms.sunD.value.copy(sunDir); skyMat.uniforms.glow.value = cur.glow;
  const W = waterMat.uniforms; W.deep.value.copy(cur.deep); W.hor.value.copy(cur.hor); W.top.value.copy(cur.top); W.sunC.value.copy(cur.sun); W.sunD.value.copy(sunDir); W.fogC.value.copy(cur.fog); W.glow.value = cur.glow;
  scene.fog.color.copy(cur.fog); renderer.setClearColor(cur.fog);
  sun.color.copy(cur.lc); sun.intensity = cur.li; sun.position.copy(sunDir).multiplyScalar(100); hemi.color.copy(cur.hs); hemi.groundColor.copy(cur.hg); hemi.intensity = .45 + cur.li * .2; fill.color.copy(cur.hs).lerp(cur.lc, .5); fill.intensity = .35 + cur.li * .35; amb.color.copy(cur.hs); amb.intensity = .15 + cur.li * .1;
  stars.material.opacity = cur.star; treeMat.color.set('#2f5a34').multiplyScalar(.6 + cur.li * .25);
  if (st === 'play' && i !== phaseI) { if (phaseI >= 0) toast(`${['🌇','🌙','🌅','☀️'][i]} ${PH[i].n}になった`); phaseI = i }
}

// そうさ：スマホは指をすべらせる・パソコンはマウスのいち
const inp = { on: false, id: 0, lx: 0, ly: 0, mouse: false, mx: 0, my: 0 }, keys = {};
cv.addEventListener('pointerdown', e => { e.preventDefault(); if (e.pointerType === 'mouse') { inp.mouse = true; inp.mx = e.clientX; inp.my = e.clientY; return } inp.on = true; inp.id = e.pointerId; inp.lx = e.clientX; inp.ly = e.clientY; try { cv.setPointerCapture(e.pointerId) } catch (x) { } });
cv.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { inp.mouse = true; inp.mx = e.clientX; inp.my = e.clientY; return }
  if (!inp.on || e.pointerId !== inp.id) return; const k = 26 / Math.min(innerWidth, 500);
  tx = clamp(tx + (e.clientX - inp.lx) * k, -XMAX, XMAX); ty = clamp(ty - (e.clientY - inp.ly) * k, YMIN, YMAX); inp.lx = e.clientX; inp.ly = e.clientY
});
const endT = e => { if (e.pointerId === inp.id) inp.on = false }; cv.addEventListener('pointerup', endT); cv.addEventListener('pointercancel', endT);
cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') inp.mouse = false });
addEventListener('keydown', e => { keys[e.key] = 1; if (/^Arrow/.test(e.key)) e.preventDefault(); if (e.key === 'Escape') pause() }); addEventListener('keyup', e => keys[e.key] = 0);

function crash() {
  if (st !== 'play') return; st = 'crash'; crashT = 0; flash = 1; burst(px, py, 0, 70, 6, '#ffffff'); if (navigator.vibrate) try { navigator.vibrate(120) } catch (e) { }
  setTimeout(gameOver, 1300)
}
function update(dt) {
  tm += dt; waterMat.uniforms.t.value = tm;
  if (st === 'play') {
    if (inp.mouse) { tx = clamp((inp.mx / innerWidth - .5) * 2 * XMAX * 1.15, -XMAX, XMAX); ty = clamp(lerp(YMAX, YMIN, (inp.my / innerHeight - .15) / .7), YMIN, YMAX) }
    const kx = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0), ky = (keys.ArrowUp || keys.w ? 1 : 0) - (keys.ArrowDown || keys.s ? 1 : 0);
    if (kx || ky) { tx = clamp(tx + kx * 14 * dt, -XMAX, XMAX); ty = clamp(ty + ky * 9 * dt, YMIN, YMAX) }
    speed = Math.min(60, 22 + dist * .007); dist += speed * dt;
  } else if (st === 'crash') { crashT += dt; speed *= Math.pow(.15, dt) } else speed = 14;
  const mv = speed * dt; wz += mv;
  // じぶんの動き
  if (st !== 'crash') {
    const nvx = (tx - px) * 7, nvy = (ty - py) * 7; vx = lerp(vx, nvx, Math.min(1, dt * 10)); vy = lerp(vy, nvy, Math.min(1, dt * 10));
    px = clamp(px + vx * dt, -XMAX, XMAX); py = clamp(py + vy * dt, YMIN, YMAX); if (st === 'home') { px = Math.sin(tm * .5) * 3; py = 3.2 + Math.sin(tm * .8) * .6; vx = Math.cos(tm * .5) * 1.5 }
    plane.position.set(px, py + Math.sin(tm * 3) * .05, 0); plane.rotation.set(clamp(vy * .05, -.5, .5), 0, clamp(-vx * .055, -.8, .8));
  } else { plane.rotation.x += dt * 4; plane.rotation.z += dt * 7; plane.position.y = Math.max(-1, plane.position.y - dt * 6) }
  // 世界を流す
  for (const o of OBS) { o.z += mv; o.mesh.position.z = o.z; if (o.type === 'b') { o.mesh.rotation.y += o.spin * dt } if (o.type === 'o') { o.mesh.children[0].position.y = Math.sin(tm * 3 + o.x) * .15 } }
  for (let i = OBS.length - 1; i >= 0; i--) { const o = OBS[i]; if (o.z > 14 || o.dead) { scene.remove(o.mesh); OBS.splice(i, 1) } }
  for (const m of chunks) m.userData.z += mv;
  layoutChunks();
  if (st === 'play') {
    nextRow -= mv; while (nextRow <= 0) { const gap = Math.max(speed * .7, lerp(46, 24, clamp(dist / 4000, 0, 1))); spawnRow(-300 - nextRow); nextRow += gap }
    // あたりはんてい
    for (const o of OBS) {
      if (o.type === 'p') { if (Math.abs(o.z) < o.r + PR && Math.hypot(o.x - px, o.z) < o.r + PR) { crash(); break } }
      else if (o.type === 'b') { if (Math.abs(o.z) < o.r + PR && Math.hypot(o.x - px, o.y - py, o.z) < o.r + PR) { crash(); break } }
      else if (o.type === 'w') { if (Math.abs(o.z) < o.hz + PR && py + PR * .8 > o.y0 && py - PR * .8 < o.y1) { crash(); break } }
      else if (o.type === 'o' && !o.dead) { if (Math.abs(o.z) < 1.4 && Math.hypot(o.x - px, o.y - py) < 1.5) { o.dead = 1; orbs++; burst(o.x, o.y, o.z, 10, 2.5, '#fff2a0'); $('#orbT').textContent = orbs } }
    }
    $('#distT').textContent = Math.floor(dist) + ' m';
  }
  setPhase(dist / PHLEN);
  // 飛行機雲
  trailPts.unshift([px, py, 0, vx]); if (trailPts.length > TRN) trailPts.pop();
  const ca = Math.cos(plane.rotation.z), sa = Math.sin(plane.rotation.z);
  for (let s2 = 0; s2 < 2; s2++) { const sx = s2 ? 1.02 : -1.02, o = s2 * TRN * 2;
    for (let i = 0; i < TRN; i++) {
      const p = trailPts[Math.min(i, trailPts.length - 1)] || [px, py, 0], zz = .7 + i * .075, w = .01 + i * .0015, x = p[0] + sx * ca, y = p[1] + sx * sa + .05;
      trailPos.set([x - w, y, zz, x + w, y, zz], (o + i * 2) * 3); const a = st === 'crash' ? 0 : (1 - i / TRN) * .55;
      trailCol.set([1, 1, 1, a, 1, 1, 1, a], (o + i * 2) * 4)
    } }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.color.needsUpdate = true;
  // つぶ
  for (let k = 0; k < PN; k++) { if (pLife[k] > 0) { pLife[k] -= dt; pVel[k * 3 + 1] -= 9 * dt; pPos[k * 3] += pVel[k * 3] * dt; pPos[k * 3 + 1] += pVel[k * 3 + 1] * dt; pPos[k * 3 + 2] += pVel[k * 3 + 2] * dt + mv; if (pLife[k] <= 0) pPos[k * 3 + 1] = -99 } }
  pGeo.attributes.position.needsUpdate = true;
  // カメラ（うしろから）
  const cx = px * .62, cy = py * .78 + 2.5;
  camera.position.x = lerp(camera.position.x, cx, Math.min(1, dt * 6)); camera.position.y = lerp(camera.position.y, cy, Math.min(1, dt * 6)); camera.position.z = 6.2;
  camera.lookAt(px * .85, py * .85 + .2, -14); camera.rotation.z += clamp(-vx * .012, -.12, .12);
  camera.fov = lerp(camera.fov, 62 + (speed - 24) * .25, dt * 2); camera.updateProjectionMatrix();
  sky.position.copy(camera.position); stars.position.copy(camera.position); water.position.x = camera.position.x;
  waterMat.uniforms.off.value = -wz;
  flash = Math.max(0, flash - dt * 2.5); $('#flash').style.opacity = flash
}
function layoutChunks() {
  for (const m of chunks) {
    if (m.userData.z > CH) { let minZ = Infinity; for (const o of chunks) if (o.userData.side === m.userData.side) minZ = Math.min(minZ, o.userData.z); m.userData.z = minZ - CH; buildChunk(m, m.userData.z - wz) }
    m.position.z = m.userData.z; m.userData.trees.position.set(m.position.x, 0, m.userData.z)
  }
}
{ const cnt = { '-1': 0, '1': 0 }; for (const m of chunks) { m.userData.z = -(cnt[m.userData.side]++) * CH; buildChunk(m, m.userData.z) } }
/* ===== 画面サイズ ===== */
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix() }
addEventListener('resize', resize); resize();

/* ===== ループ ===== */
let last = 0;
function loop(ts) { const dt = Math.min(.05, (ts - (last || ts)) / 1000); last = ts; if (!paused) update(dt); renderer.render(scene, camera); requestAnimationFrame(loop) }
setPhase(0); layoutChunks(); requestAnimationFrame(loop);

/* ===== 画面の切りかえ・ランキング ===== */
let hist = ls('kz-hist') || [];
const rkHTML = hl => hist.length ? hist.map((h, i) => `<li${h.at === hl ? ' class="me"' : ''}><span class="no">${i + 1}</span><b>${h.d} m</b><span class="sb">✨${h.o}</span></li>`).join('') : '<li><span class="sb" style="margin:0">まだ記録がありません</span></li>';
function homeUI() { $('#rkHome').innerHTML = rkHTML() }
function start() { reset(); st = 'play'; ['#home', '#ov', '#pov'].forEach(s => $(s).classList.remove('on')); $('#hud').classList.add('on'); $('#orbT').textContent = 0; $('#distT').textContent = '0 m'; last = 0; toast('指でなぞって、よけよう！') }
function gameOver() {
  st = 'over'; const d = Math.floor(dist), rec = { d, o: orbs, at: Date.now() }; hist.push(rec); hist.sort((a, b) => b.d - a.d || b.o - a.o); hist = hist.slice(0, 3); ls('kz-hist', hist);
  $('#ovD').textContent = d + ' m'; $('#ovO').textContent = '✨ ひかりのたま ' + orbs + 'こ'; $('#ovB').textContent = hist[0].at === rec.at ? '🎉 1位の記録！' : ''; $('#rkOv').innerHTML = rkHTML(rec.at);
  $('#hud').classList.remove('on'); $('#ov').classList.add('on')
}
function goHome() { reset(); st = 'home'; ['#ov', '#pov'].forEach(s => $(s).classList.remove('on')); $('#hud').classList.remove('on'); $('#home').classList.add('on'); homeUI() }
function pause() { if (st !== 'play' || paused) return; paused = true; inp.on = false; $('#pov').classList.add('on') }
$('#playBtn').addEventListener('click', start); $('#againBtn').addEventListener('click', start); $('#homeBtn').addEventListener('click', goHome);
$('#pauseBtn').addEventListener('click', pause); $('#resumeBtn').addEventListener('click', () => { paused = false; last = 0; $('#pov').classList.remove('on') });
$('#quitBtn').addEventListener('click', () => { paused = false; goHome() });
$('#helpBtn').addEventListener('click', () => $('#hlp').classList.add('on')); $('#helpX').addEventListener('click', () => $('#hlp').classList.remove('on'));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() });
document.addEventListener('gesturestart', e => e.preventDefault());
homeUI();
window.__kz = { get st() { return st }, get dist() { return dist }, set dist(v) { dist = v }, get OBS() { return OBS }, get px() { return px }, get py() { return py }, set tx(v) { tx = v }, set ty(v) { ty = v }, start, crash, update, renderer };
