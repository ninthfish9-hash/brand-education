// Живые персонажи Brand Education: один общий WebGL-рендер, простая физика и реакции.
{
const C = window.BE_CHARS, TEX = window.BE_TEX;
const RM = matchMedia('(prefers-reduced-motion: reduce)');
let still = RM.matches; RM.addEventListener('change', () => still = RM.matches);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const PAD = { x: .2, t: .16, b: .06 }; // запас вокруг фигуры, чтобы мех и листья не обрезались

/* ---------- рендер ---------- */
const glc = document.createElement('canvas');
const gl = glc.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
const VS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v=vec2(a.x*.5+.5,.5-a.y*.5); gl_Position=vec4(a,0.,1.); }`;
const NOISE = `
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
vec2 flow(vec2 p,float t){return vec2(n(p+vec2(t,0.))-.5,n(p+vec2(7.3,-t*.8))-.5);}`;
const FS = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform sampler2D tex,gog; uniform vec4 eye[2],face; uniform vec3 pad; uniform vec2 piv,gaze,m,mv,legs;
uniform float asp,base,t,wind,lean,leaf,blink,br,gy,hasG,furLo,shk,lod; uniform int kind;
${NOISE}
vec4 tx(sampler2D s,vec2 p){vec2 k=step(vec2(0.),p)*step(p,vec2(1.));return textureLod(s,p,lod)*k.x*k.y;}
vec2 eyes(vec2 p){
  for(int i=0;i<2;i++){
    vec2 e=(p-eye[i].xy)/eye[i].zw; float d=length(e);
    p-=gaze*eye[i].zw*.3*smoothstep(1.2,.3,d);
    e=(p-eye[i].xy)/eye[i].zw; float q=abs(e.y),k=1.-blink*.93;
    float s=q<k?q/k:1.+(q-k)*.6/(1.6-k); s=q>1.6?q:s;
    p.y=eye[i].y+sign(e.y)*mix(q,s,smoothstep(1.55,1.,abs(e.x)))*eye[i].w;
  } return p; }
void main(){
  vec2 p=vec2(v.x*(1.+2.*pad.x)-pad.x, v.y*(1.+pad.y+pad.z)-pad.y);
  float up=base-p.y;
  p.y=base-up/(1.+br); p.x=.5+(p.x-.5)/(1.-br*.5);
  up=max(base-p.y,0.); p.x-=lean*up*up/asp;
  vec2 q=vec2(p.x*asp,p.y);
  if(kind==0){ float w=smoothstep(piv.y+.045,piv.y-.03,p.y); float a=-leaf*w; vec2 c=vec2(piv.x*asp,piv.y),r=q-c;
    q=c+mat2(cos(a),sin(a),-sin(a),cos(a))*r; }
  vec2 f=(vec2(q.x/asp,q.y)-face.xy)/face.zw; float fw=smoothstep(.75,1.35,length(f));
  float ed=1.-textureLod(tex,clamp(vec2(q.x/asp,q.y),0.,1.),5.).a;
  float fur=fw*(1.-smoothstep(furLo-.04,furLo+.04,q.y));
  vec2 w=flow(q*7.,t*.9)*.014+flow(q*22.,t*1.7)*.005; w*=wind*(.35+1.7*ed)*(1.+shk*1.5); w.x+=sin(t*34.-q.y*9.)*shk*.022*(.4+ed*1.6);
  vec2 dm=q-m; w+=mv*exp(-dot(dm,dm)/.022)*.9;
  q-=w*fur; p=vec2(q.x/asp,q.y);
  vec4 col;
  if(kind==1&&p.y>piv.y-.01){
    float d=max(p.y-piv.y,0.); vec2 a=p,b=p;
    a.x-=legs.x*d*1.5/asp; b.x-=legs.y*d*1.5/asp; a.y+=abs(legs.x)*d*.25; b.y+=abs(legs.y)*d*.25;
    vec4 L=tx(tex,a)*step(a.x,mix(.31,.268,smoothstep(0.,.06,d))),R=tx(tex,b)*step(.268,b.x); col=R+L*(1.-R.a);
  } else col=tx(tex,eyes(p));
  if(hasG>.5){ vec2 g=p-vec2(0.,gy); vec4 G=tx(gog,g); col=G+col*(1.-G.a); }
  o=col;
}`;
const FF = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D tex; uniform vec2 sc,of,m,mv; uniform float t,wind;
${NOISE}
void main(){ vec2 p=v*sc+of; float a=smoothstep(.1,.16,p.y);
  float sky=smoothstep(.42,.62,p.y); // ниже горизонта качаются цветы
  vec2 q=vec2(p.x*.94,p.y);
  float body=smoothstep(.27,.17,abs(p.x-.52)); float amp=mix(sky*.011,.008,body*a);
  vec2 g=vec2(sin(p.y*5.+t*1.1+n(q*3.)*6.)*.45,0.);
  vec2 w=(flow(q*vec2(5.,4.)+vec2(t*.25,0.),t*.55)*vec2(1.4,.5)+g*sky*.5)*amp*wind;
  vec2 d=q-vec2(m.x*.94,m.y); w+=mv*exp(-dot(d,d)/.02)*max(sky,body*a);
  o=texture(tex,p-w); }`;
let prog, fprog;
const mk = (fs) => {
  const p = gl.createProgram();
  for (const [ty, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(ty); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh);
  }
  gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
  const u = {}; const N = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < N; i++) { const k = gl.getActiveUniform(p, i).name; u[k.replace('[0]', '')] = gl.getUniformLocation(p, k); }
  return { p, u };
};
if (gl) {
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  prog = mk(FS); fprog = mk(FF);
}
const img = {}, tex = {};
const load = (k) => new Promise((res) => {
  const i = new Image(); i.onload = () => {
    img[k] = i;
    if (gl) {
      const t = tex[k] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } res();
  }; i.onerror = res; i.src = TEX[k];
});
const size = (w, h) => { if (glc.width < w) glc.width = w; if (glc.height < h) glc.height = h; gl.viewport(0, glc.height - h, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, glc.height - h, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
const bind = (i, t, l) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(l, i); };

/* ---------- указатель ---------- */
const ptr = { x: innerWidth * .5, y: innerHeight * .4, on: false, seen: 0 };
addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; ptr.seen = performance.now(); }, { passive: true });

/* ---------- персонаж ---------- */
const NAMES = { moss: 'Мох', sprout: 'Росток', gog: 'Штурман', mint: 'Мята' };
class Actor {
  constructor(stage, name, o) {
    Object.assign(this, { stage, name, c: C[name], x: 0, y: -900, vx: 0, vy: 0, rot: 0, vr: 0, sq: 0, vs: 0, lean: 0, vl: 0, leaf: 0, vf: 0, gz: [0, 0], blink: 0, nb: 1 + Math.random() * 3, bt: -1, gy: 0, gt: 0, vg: 0, sw: 0, vsw: 0, m: [9, 9], mv: [0, 0], air: true, drag: null, seed: Math.random() * 50, look: null, homeT: 0, pre: 0, ghost: false, shk: 0, pet: 0, kl: 0, vkl: 0, act: 4 + Math.random() * 6, wide: 0, wait: o.wait || 0 }, o);
    this.el = document.createElement('div'); this.el.className = 'actor'; this.el.style.zIndex = o.z || 1;
    this.sh = document.createElement('i'); this.sh.className = 'shadow';
    this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d');
    this.hit = document.createElement('button'); this.hit.type = 'button'; this.hit.setAttribute('aria-label', o.label || 'Потрогать персонажа: ' + NAMES[name]);
    this.el.append(this.sh, this.cv, this.hit); stage.el.append(this.el);
    if (this.c.kind) this.sh.hidden = true;
    this.hit.addEventListener('pointerdown', (e) => this.down(e));
    this.hit.addEventListener('pointermove', (e) => this.move(e));
    for (const k of ['pointerup', 'pointercancel']) this.hit.addEventListener(k, (e) => this.up(e));
    this.hit.addEventListener('click', (e) => { if (e.detail === 0) this.poke(); });
  }
  fit(h) { // h — высота фигуры в px
    this.h = h; this.w = h * this.c.w / this.c.h; const W = this.w * (1 + 2 * PAD.x), H = h * (1 + PAD.t + PAD.b), d = Math.min(devicePixelRatio || 1, 2);
    const k = Math.min(d, this.c.h * 1.15 / h); this.cv.width = Math.round(W * k); this.cv.height = Math.round(H * k);
    const top = -h * (this.c.base + PAD.t), left = -this.w * (.5 + PAD.x);
    Object.assign(this.cv.style, { width: W + 'px', height: H + 'px', left: left + 'px', top: top + 'px', transformOrigin: `${-left}px ${-top}px` });
    Object.assign(this.hit.style, { width: this.w * .78 + 'px', height: h * (this.c.kind ? .98 : .84) + 'px', left: -this.w * .39 + 'px', top: -h * (this.c.base - (this.c.kind ? .01 : .15)) + 'px' });
    const sw = this.w * { moss: .5, gog: .34, sprout: .46, mint: .5 }[this.name], sx = this.w * { moss: -.06, gog: -.12, sprout: .03, mint: 0 }[this.name]; Object.assign(this.sh.style, { width: sw + 'px', height: this.w * .06 + 'px', left: sx - sw / 2 + 'px', top: -this.w * .035 + 'px' });
  }
  rel(e) { const r = this.stage.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  down(e) { if (e.button) return; const [x, y] = this.rel(e); this.drag = { ox: x - this.x, oy: y - this.y, x, y, sx: x, sy: y, mv: 0, id: e.pointerId }; this.hit.setPointerCapture(e.pointerId); this.el.classList.add('held'); this.stage.top(this); }
  move(e) { const d = this.drag; if (!d) return; [d.x, d.y] = this.rel(e); d.mv = Math.max(d.mv, Math.hypot(d.x - d.sx, d.y - d.sy)); }
  up() { const d = this.drag; if (!d) return; this.drag = null; this.el.classList.remove('held'); this.vx = clamp(this.vx, -2200, 2200); this.vy = clamp(this.vy, -2200, 1800); if (d.mv < 7) this.poke(); else this.air = true; this.homeT = 1.3;
    if (this.perch && d.mv >= 7) { const T = .62 + Math.abs(this.home * this.stage.w - this.x) / 2600; this.vx = (this.home * this.stage.w - this.x) / T; this.vy = (this.stage.floor(0) - this.y) / T - .5 * 3100 * T; this.ghost = this.y > this.stage.floor(0) - 4; this.land = true; } }
  poke() { // главный трюк каждого героя
    if (this.name === 'gog') { this.gt = this.gt ? 0 : .253; this.vf += 7; this.hop(620); }
    else if (this.c.kind) { this.vsw += 6.5; this.vkl += 7; this.hop(430); }
    else if (this.name === 'moss') { this.shk = 1; this.vf += 10; }
    else { this.vf += 9; this.hop(860); }
    this.bt = 0; this.onpoke && this.onpoke(this);
  }
  hop(v, vx = 0) { // присел, оттолкнулся, полетел
    if (this.air || this.pre > 0 || still) return; this.pre = .11; this.jv = [v * clamp(this.h / 420, .55, 1.25), vx]; this.vs += 4.2; }
  pop() { const S = this.stage; this.ghost = true; this.air = true; this.y = S.floor(this.x) + this.h * 1.12; this.vy = -Math.sqrt(2 * 3100 * this.h * 1.42); this.vr = 2.4; }
  step(dt, now) {
    if (this.wait > 0) { this.wait -= dt; return; }
    if (this.pre > 0) { this.pre -= dt; if (this.pre <= 0 && !this.drag) { this.vs -= 9; this.vy = -this.jv[0]; this.vx += this.jv[1]; this.air = true; } }
    const S = this.stage, ox = this.vx;
    if (this.drag && this.drag.mv >= 7) {
      const tx = this.drag.x - this.drag.ox, ty = this.drag.y - this.drag.oy;
      const px = this.x, py = this.y; const k = 1 - Math.exp(-dt * 22);
      this.x = lerp(this.x, tx, k); this.y = lerp(this.y, ty, k);
      this.vx = lerp(this.vx, (this.x - px) / dt, .35); this.vy = lerp(this.vy, (this.y - py) / dt, .35);
      this.air = true; this.vr += clamp(this.vx, -1800, 1800) * .012 * dt * 4;
    } else {
      const px = this.x;
      if (this.air) this.vy += 3100 * dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
      const half = this.w * (S.w < 700 ? .46 : .34);
      if (this.x < half) { this.x = half; this.vx = Math.abs(this.vx) * .55; if (this.vx > 90) this.vr += 2; }
      if (this.x > S.w - half) { this.x = S.w - half; this.vx = -Math.abs(this.vx) * .55; if (this.vx < -90) this.vr -= 2; }
      let fl = S.floor(this.x);
      if (!this.ghost && this.y > fl + 26 && S.floor(px) > fl + 26) { this.x = px; this.vx *= -.5; fl = S.floor(px); } // ступенька
      if (this.ghost && this.vy >= 0) this.ghost = false;
      if (this.y >= fl && !this.ghost) {
        if (this.air) { const v = this.vy; this.y = fl; if (this.land) { this.land = false; this.x = this.home * S.w; this.vx = 0; } this.vs += clamp(v * .0042, 0, 7); this.vf += (Math.random() - .5) * v * .006; this.vsw += v * .004; this.vkl -= v * .003; S.hitFloor && S.hitFloor(this.x, v, this.w);
          if (v > 620) { this.vy = -v * .3; this.vx *= .6; } else { this.vy = 0; this.air = false; } }
        else this.y = fl;
      } else if (!this.air && this.y > fl - 46) this.y = fl; else this.air = true;
      if (!this.air) { this.vx *= Math.exp(-dt * 7);
        if (this.home != null && !still) { this.homeT -= dt; const d = this.home * S.w - this.x; if (Math.abs(d) > 30 && this.homeT < 0) { this.hop(560, clamp(d * 2.4, -520, 520)); this.homeT = .25; } } }
    }
    const spr = (x, v, k, c) => { v += (-k * x - c * v) * dt; return [x + v * dt, v]; };
    [this.rot, this.vr] = spr(this.rot, this.vr, 70, 7); this.rot = clamp(this.rot, -.7, .7);
    [this.sq, this.vs] = spr(this.sq, this.vs, 260, 13); this.sq = clamp(this.sq, -.22, .3);
    const r = this.el.getBoundingClientRect(), idle = still ? 0 : 1, T = now / 1000 + this.seed;
    // взгляд
    let gx, gyy; const fx = r.left + (this.c.face[0] - .5) * this.w, fy = r.top + (this.c.face[1] - this.c.base) * this.h;
    if (this.look) { gx = this.look[0] - fx; gyy = this.look[1] - fy; }
    else if (ptr.on && now - ptr.seen < 6000) { gx = ptr.x - fx; gyy = ptr.y - fy; }
    else if (this.pal && this.pal.wait <= 0) { const q = this.pal; gx = q.x - this.x; gyy = (q.y - q.h * (q.c.base - q.c.face[1])) - (this.y - this.h * (this.c.base - this.c.face[1])); }
    else { gx = Math.sin(T * .5) * 300 * idle; gyy = Math.sin(T * .31) * 160 * idle; }
    const L = Math.hypot(gx, gyy) || 1, g = Math.min(1, L / 260); const kg = 1 - Math.exp(-dt * 9);
    this.gz[0] = lerp(this.gz[0], gx / L * g, kg); this.gz[1] = lerp(this.gz[1], gyy / L * g, kg);
    const acc = (this.vx - ox) / Math.max(dt, .001);
    this.vl += ((this.gz[0] * .05 * (this.c.kind ? .6 : 1) + Math.sin(T * 1.1) * .012 * idle - this.lean) * 60 - this.vl * 8 - clamp(acc, -9000, 9000) * .0006) * dt; this.lean = clamp(this.lean + this.vl * dt, -.3, .3);
    this.vf += ((Math.sin(T * 1.7) * .05 * idle - this.leaf) * 90 - this.vf * 4 - clamp(acc, -9000, 9000) * .004 - this.vr * 3 - clamp(this.vy, -900, 900) * .004 * (this.air ? 1 : 0)) * dt; this.leaf = clamp(this.leaf + this.vf * dt, -.5, .5);
    this.vsw += ((-this.sw) * 26 - this.vsw * 1.5 - clamp(acc, -9000, 9000) * .002) * dt; this.sw = clamp(this.sw + this.vsw * dt, -.7, .7);
    this.vg += ((this.gt - this.gy) * 210 - this.vg * 15) * dt; this.gy += this.vg * dt;
    this.vkl += (-this.kl * 30 - this.vkl * 1.7) * dt; this.kl = clamp(this.kl + this.vkl * dt, -.6, .6);
    this.shk *= Math.exp(-dt * 2.1); if (this.shk < .01) this.shk = 0;
    // сами себе занятие: переглядываются, встряхиваются, подпрыгивают
    this.act -= dt * idle; if (this.act < 0 && !this.drag) { this.act = 5 + Math.random() * 7; const o = S.actors.filter((q) => q !== this && !q.el.hidden); this.pal = o.length && Math.random() < .7 ? o[Math.random() * o.length | 0] : null;
      const r1 = Math.random(); if (this.c.kind) this.vkl += 4.5; else if (r1 < .45) this.hop(380); else if (r1 < .8) this.shk = .55; else this.vf += 6; }
    // моргание
    this.nb -= dt * idle; if (this.nb < 0) { this.bt = 0; this.nb = 1.6 + Math.random() * 4; }
    if (this.bt >= 0) { this.bt += dt / .2; this.blink = Math.sin(Math.min(1, this.bt) * Math.PI); if (this.bt > 1) { this.bt = -1; this.blink = 0; } }
    // держат в руках: глаза шире; гладят: жмурится
    this.wide = lerp(this.wide, this.drag && this.drag.mv >= 7 ? 1 : 0, 1 - Math.exp(-dt * 12));
    // рука в меху
    const asp = this.c.w / this.c.h, mx = ((ptr.x - r.left) / this.w + .5) * asp, my = (ptr.y - r.top) / this.h + this.c.base;
    if (this.m[0] < 8 && ptr.on) { const kx = clamp((mx - this.m[0]) * .5, -.09, .09), ky = clamp((my - this.m[1]) * .5, -.09, .09); this.mv[0] = lerp(this.mv[0], kx, .28); this.mv[1] = lerp(this.mv[1], ky, .28); }
    const on = mx > 0 && mx < asp && my > .1 && my < this.c.base && ptr.on; if (on && this.m[0] < 8) this.pet += Math.min(.05, Math.hypot(mx - this.m[0], my - this.m[1]) * .22);
    this.pet = clamp(this.pet * Math.exp(-dt * 1.1), 0, 1.3);
    this.m = [mx, my]; this.T = T; this.idle = idle;
    const fast = this.air && !this.drag ? clamp(Math.abs(this.vy) / 11000, 0, .13) : 0, st = -this.sq + fast;
    this.el.style.transform = `translate3d(${this.x}px,${this.y}px,0)`;
    this.cv.style.transform = `rotate(${this.rot + Math.sin(T * 36) * this.shk * .045}rad) scale(${1 - st * .6},${1 + st})`;
    const alt = clamp((S.floor(this.x) - this.y) / 300, 0, 1); this.sh.style.transform = `translateY(${S.floor(this.x) - this.y}px) scale(${1 - alt * .5})`; this.sh.style.opacity = this.ghost ? 0 : .3 * (1 - alt);
  }
  draw() {
    const { cv, cx, c } = this; if (!img[this.name] || this.wait > 0) return;
    if (!gl) { cx.clearRect(0, 0, cv.width, cv.height); const k = [PAD.x / (1 + 2 * PAD.x) * cv.width, PAD.t / (1 + PAD.t + PAD.b) * cv.height, cv.width / (1 + 2 * PAD.x), cv.height / (1 + PAD.t + PAD.b)]; cx.drawImage(img[this.name], ...k); if (c.gog) { k[1] += this.gy * k[3]; cx.drawImage(img.goggles, ...k); } return; }
    const u = prog.u, w = cv.width, h = cv.height; size(w, h); gl.useProgram(prog.p);
    bind(1, tex.goggles || tex[this.name], u.gog); bind(0, tex[this.name], u.tex);
    gl.uniform4fv(u.eye, c.eyes.flat()); gl.uniform4fv(u.face, c.face); gl.uniform3f(u.pad, PAD.x, PAD.t, PAD.b); gl.uniform2fv(u.piv, c.piv);
    gl.uniform2f(u.gaze, this.gz[0], this.gz[1]); gl.uniform2f(u.m, this.m[0], this.m[1]); gl.uniform2f(u.mv, this.mv[0], this.mv[1]);
    const s1 = Math.sin(this.T * 1.35) * .07 * this.idle, s2 = Math.sin(this.T * 1.35 + 1.5) * .07 * this.idle; gl.uniform2f(u.legs, this.sw * .8 + this.kl * .8 + s1, this.sw * .55 - this.kl * .8 + s2); gl.uniform1f(u.shk, this.shk);
    gl.uniform1f(u.lod, Math.max(0, Math.log2(c.h / (h / (1 + PAD.t + PAD.b))))); gl.uniform1f(u.asp, c.w / c.h); gl.uniform1f(u.base, c.base); gl.uniform1f(u.t, this.T); gl.uniform1f(u.wind, this.idle); gl.uniform1f(u.lean, this.lean); gl.uniform1f(u.leaf, this.leaf);
    const joy = this.name === 'gog' ? 0 : clamp((this.pet - .35) * 1.9, 0, .86); gl.uniform1f(u.blink, Math.max(this.blink, joy) - this.wide * .22); gl.uniform1f(u.br, Math.sin(this.T * 1.9) * .007 * this.idle); gl.uniform1f(u.gy, this.gy); gl.uniform1f(u.hasG, this.name === 'gog' ? 1 : 0); gl.uniform1f(u.furLo, this.name === 'gog' ? .62 : 1.2); gl.uniform1i(u.kind, c.kind);
    gl.drawArrays(gl.TRIANGLES, 0, 3); cx.clearRect(0, 0, w, h); cx.drawImage(glc, 0, 0, w, h, 0, 0, w, h);
  }
}

/* ---------- сцена ---------- */
const stages = [], vis = new IntersectionObserver((es) => es.forEach((e) => { const s = e.target.stage; s.on = e.isIntersecting; s.ratio = e.intersectionRatio; s.go(); }), { threshold: [0, .12, .3] });
let ready = false;
class Stage {
  constructor(el, o) { this.el = el; el.stage = this; Object.assign(this, o); this.actors = []; stages.push(this); vis.observe(el); new ResizeObserver(() => this.layout()).observe(el); }
  go() { if (this.on && !this.started && ready && this.ratio >= (this.min || 0)) this.start(); }
  add(n, o) { const a = new Actor(this, n, o); this.actors.push(a); return a; }
  layout() {
    const r = this.el.getBoundingClientRect(); if (!r.width) return; const was = this.w; this.w = r.width; this.h = r.height; this.steps = this.measure(r);
    for (const a of this.actors) { const o = a.size(this); a.el.hidden = !o; if (!o) continue; a.fit(o); if (!this.started || !was) a.x = a.at * this.w; else a.x *= this.w / was; if (this.started && !a.air) a.y = this.floor(a.x); }
    this.onlayout && this.onlayout();
  }
  floor(x) { let y = this.h; for (const s of this.steps) if (x >= s[0] && x <= s[1]) y = Math.min(y, s[2]); return y; }
  start() { this.layout(); this.started = true; this.onstart && this.onstart(); for (const a of this.actors) { a.x = a.at * this.w; if (still) { a.y = this.floor(a.x); a.air = false; a.wait = 0; } else if (this.rise) a.pop(); else { a.y = -a.h * .2 - Math.random() * 80; a.vy = 300; a.vr = (Math.random() - .5) * 5; } } }
  top(a) { this.z = (this.z || 10) + 1; a.el.style.zIndex = this.z; }
  step(dt, now) {
    const A = this.actors.filter((a) => !a.el.hidden);
    for (const a of A) a.step(dt, now);
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) { const a = A[i], b = A[j], d = b.x - a.x, m = (a.w + b.w) * (this.w < 700 ? .17 : .3); if (Math.abs(d) < m && Math.abs(a.y - b.y) < a.h * .5 && !a.drag && !b.drag && a.wait <= 0 && b.wait <= 0) { const f = Math.min(m - Math.abs(d), 60) * 60 * dt * (d < 0 ? -1 : 1); a.vx -= f; b.vx += f; } }
  }
}
const $ = (s, r = document) => r.querySelector(s), rel = (e, r) => { const b = e.getBoundingClientRect(); return [b.left - r.left, b.right - r.left, b.top - r.top]; };

/* герой: стоят на буквах логотипа */
// буквы на пружинах: проседают под тяжестью, подбрасывают тех, кто на них стоит
class Keys {
  constructor(svg) { this.svg = svg; this.k = [...svg.querySelectorAll('path')].map((el, i) => { const b = el.getBBox(); return { el, i, x0: b.x, x1: b.x + b.width, y: 0, v: 0 }; }); this.vb = svg.viewBox.baseVal;
    svg.addEventListener('pointerdown', (e) => { const i = this.k.findIndex((q) => q.el === e.target); if (i >= 0) this.kick(i, -760); });
    svg.addEventListener('pointerover', (e) => { const i = this.k.findIndex((q) => q.el === e.target); if (i >= 0 && e.pointerType === 'mouse') this.k[i].v += 130; }); }
  set(r) { const b = this.svg.getBoundingClientRect(); this.s = b.width / this.vb.width; this.x = b.left - r.left; this.top = b.top - r.top; }
  at(x) { const u = (x - this.x) / this.s + this.vb.x; let n = 0, m = 1e9; this.k.forEach((q, i) => { const d = Math.max(q.x0 - u, u - q.x1, 0) + Math.abs((q.x0 + q.x1) / 2 - u) * .01; if (d < m) { m = d; n = i; } }); return n; }
  hit(x, v, w) { const r = w * .3, c = this.at(x), lo = this.at(x - r), hi = this.at(x + r); for (let i = lo; i <= hi; i++) this.k[i].v += v * (i === c ? .5 : .32); }
  kick(i, v) { [[0, 1], [-1, .35], [1, .35]].forEach(([d, f]) => { const q = this.k[i + d]; if (q) q.v += v * f; }); this.onkick && this.onkick(this.k[i], v); }
  step(dt) { for (const q of this.k) { q.v += (-q.y * 330 - q.v * 13) * dt; q.y = clamp(q.y + q.v * dt, -46, 40); const t = Math.abs(q.y) < .05 ? '' : `translate(0 ${(q.y / this.s).toFixed(2)})`; if (t !== q.t) { q.t = t; t ? q.el.setAttribute('transform', t) : q.el.removeAttribute('transform'); } } }
}
const k1 = new Keys($('#w1')), k2 = new Keys($('#w2'));
const hero = new Stage($('#hero .stage'), { measure: (r) => { k1.set(r); k2.set(r); hero.edge = k1.x + k1.vb.width * k1.s + 4; return []; } });
hero.floor = (x) => { const k = x <= hero.edge ? k1 : k2; return k.top + 2 + k.k[k.at(x)].y; };
hero.hitFloor = (x, v, w) => (x <= hero.edge ? k1 : k2).hit(x, v, w);
hero.tick = (dt) => { k1.step(dt); k2.step(dt); };
for (const k of [k1, k2]) k.onkick = (q, v) => { for (const a of hero.actors) { const on = a.x <= hero.edge ? k1 : k2; if (on === k && !a.air && k.k[k.at(a.x)] === q) { a.air = true; a.vy = v * 1.25; a.vr += (Math.random() - .5) * 4; } } };
hero.onstart = () => { if (!still) [k1, k2].forEach((k, r) => k.k.forEach((q, i) => setTimeout(() => q.v -= 420, 60 * i + r * 130))); };
const hs = (k) => (s) => clamp(Math.min(innerHeight * .47, s.w * (s.w < 700 ? .6 : .31)), 150, 620) * k;
// рост ограничен свободным местом: листья не заходят на меню, голова Мяты — на описание
const room = (k) => (s) => Math.min(hs(k)(s), s.w < 761 ? 1e4 : k1.top - 72);
const roomMint = (k) => (s) => { if (s.w < 761) return hs(k)(s); const b = $('#hero .lead').getBoundingClientRect().bottom - s.el.getBoundingClientRect().top; return Math.min(hs(k)(s), (k2.top - b - 10) / C.mint.base); };
hero.add('moss', { at: innerWidth < 700 ? .27 : .17, size: room(.98), z: 3, wait: .55 }); hero.add('gog', { at: innerWidth < 700 ? .56 : .44, size: room(1.02), z: 4, wait: .85 });
hero.add('mint', { at: innerWidth < 700 ? .79 : .83, size: roomMint(1.16), z: 2, wait: .7 }); hero.add('sprout', { at: .67, size: (s) => s.w < 700 ? 0 : hs(.62)(s), z: 5, wait: 1.25 });

/* росток прыгает за скроллом, за ним вырастают цветы, а фраза наливается цветом */
const about = $('#about'), walkEl = $('#about .stage'), run = $('#about .run');
const walk = new Stage(walkEl, { rise: true, min: .12, measure: () => [[-1e4, 1e4, walkEl.clientHeight - 6]] });
const wa = walk.add('sprout', { at: .08, size: (s) => clamp(s.h * .78, 150, 330), z: 5 });
const PET = $('#petal').innerHTML, FL = [['--pink', .62], ['--green', .4], ['--blue', .74], ['--pink', .46], ['--lav', .66], ['--green', .5], ['--pink', .8], ['--blue', .44], ['--green', .68]];
const flowers = FL.map(([c, h], i) => { const e = document.createElement('i'); e.className = 'fl'; e.style.cssText = `left:${7 + i * 10.6}%;height:${h * 100}%;color:var(${c});--d:${-i * .7}s`; e.innerHTML = PET; run.prepend(e); return e; });
// слова для анимации: неразрывные пробелы остаются внутри одного куска
const words = (el) => { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), T = []; while (walk.nextNode()) T.push(walk.currentNode);
  return T.flatMap((n) => { const made = []; n.replaceWith(...n.data.split(/([ \n\t]+)/).map((w) => { if (!w.trim()) return w; const s = document.createElement('span'); s.textContent = w; made.push(s); return s; })); return made; }); };
const hw = words($('#about h2'));
walk.tick = () => { const r = walkEl.getBoundingClientRect(), p = clamp(1 - (r.top + r.height * .55) / innerHeight, 0, 1); wa.home = .08 + clamp(p * 1.25, 0, 1) * .84;
  flowers.forEach((f, i) => f.classList.toggle('on', still || wa.x > walk.w * (.07 + i * .106) + 8)); };

/* направления */
const cards = [...document.querySelectorAll('.card')];
cards.forEach((el, i) => {
  const wide = () => innerWidth >= 900, seat = $('.seat', el);
  const s = new Stage($('.stage', el), { rise: i !== 1, min: .3, onstart: () => el.classList.add('in'), measure: (r) => { if (seat) return [[-1e4, 1e4, wide() ? r.height * .68 : innerWidth * .77]]; return [[-1e4, 1e4, wide() ? r.height - 22 : rel($('.txt', el), r)[2] - 6]]; } });
  const n = ['moss', 'mint', 'gog'][i], at = () => wide() ? .75 : .5;
  const a = s.add(n, { at: at(), home: at(), size: (st) => wide() ? Math.min(st.h * (i === 1 ? .76 : .88), st.w * (i === 1 ? .5 : .5)) : innerWidth * (i === 1 ? .78 : .74) });
  addEventListener('resize', () => { a.home = a.at = at(); });
  if (seat) { a.perch = true; s.tick = () => seat.classList.toggle('empty', Math.abs(a.x - a.home * s.w) > a.w * .2 || a.y < s.floor(0) - a.h * .12); s.onlayout = () => { const w = a.w * .84, h = a.w * .17, x = a.home * s.w + a.w * .1, y = s.steps[0][2]; Object.assign(seat.style, { width: w + 'px', height: h + 'px', transform: `translate(${x - w / 2}px,${y - h * .62}px)` }); seat.style.setProperty('--h', a.h * .34 + 'px'); }; }
  el.querySelectorAll('li').forEach((li) => { li.addEventListener('pointerenter', () => { const r = li.getBoundingClientRect(); a.look = [r.left + r.width * .5, r.top + r.height / 2]; if (a.c.kind) a.vsw -= 2.2; else { a.vf += 4; a.hop(300); } }); li.addEventListener('pointerleave', () => a.look = null); });
  const btn = $('.do', el); btn.addEventListener('click', () => { a.look = null; a.poke(); });
  if (n === 'gog') a.onpoke = () => btn.textContent = a.gt ? 'Поднять гогглы' : 'Опустить гогглы';
});

/* скролл: карточка уходит назад, когда на неё наезжает следующая */
const onScroll = () => {
  const r = about.getBoundingClientRect(), p = clamp((innerHeight * .82 - r.top) / (innerHeight * .62), 0, 1);
  hw.forEach((s, i) => s.classList.toggle('lit', still || p * (hw.length + .5) > i + .4));
  if (innerWidth >= 900 && innerHeight >= 700 && !still) cards.forEach((c, i) => { const nx = cards[i + 1]; if (!nx) return; const q = clamp(1 - (nx.getBoundingClientRect().top - 14) / innerHeight, 0, 1); c.style.scale = 1 - q * .09; c.style.rotate = (i % 2 ? 1 : -1) * q * 2.2 + 'deg'; });
  else cards.forEach((c) => { c.style.scale = c.style.rotate = ''; });
}; addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); onScroll();
const seen = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }), { threshold: .25 }); document.querySelectorAll('#values li').forEach((l) => seen.observe(l));

/* подвал: персонажи на знаке BE */
const foot = new Stage($('#foot .stage'), { min: .3, measure: (r) => { const a = rel($('#be'), r); return [[-1e4, 1e4, a[2] + 2]]; } });
const fs = (k) => (s) => clamp(s.w * (s.w < 700 ? .5 : .25), 150, 430) * k;
foot.add('mint', { at: .2, size: fs(1.15), z: 2, wait: .2 }); foot.add('moss', { at: .52, size: fs(1), z: 3, wait: .05 }); foot.add('gog', { at: .82, size: fs(1), z: 4, wait: .4 });

/* поле на ветру */
const fcv = $('#field canvas'), fcx = fcv.getContext('2d'); let fon = false, fm = [9, 9], fv = [0, 0];
new IntersectionObserver((e) => fon = e[0].isIntersecting).observe(fcv);
const PT = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), s: .5 + Math.random(), r: Math.random() * 6, v: .6 + Math.random() * .8, c: ['#ff9fd0', '#ff8ecc', '#f7b6d8', '#e9649f'][Math.random() * 4 | 0], ax: 0, ay: 0 })); let pmx = 0, pmy = 0;
const petals = (w, h, d, now, mx, my) => { if (still) return; const vx = clamp(mx - pmx, -60, 60), vy = clamp(my - pmy, -60, 60); pmx = mx; pmy = my;
  for (const p of PT) { const t = now / 1000, px = p.x * w, py = p.y * h, q = Math.exp(-((px - mx) ** 2 + (py - my) ** 2) / (2 * (110 * d) ** 2)); p.ax = p.ax * .95 + vx * q * .09; p.ay = p.ay * .95 + vy * q * .09;
    p.x += (.0011 * p.v) + p.ax / w; p.y += (.0005 * p.v + Math.sin(t * p.v + p.r) * .0007) + p.ay / h; p.r += .012 * p.v; if (p.x > 1.05) { p.x = -.05; p.y = Math.random() * .8; } if (p.x < -.06) p.x = 1.04; if (p.y > 1.05) p.y = -.05; if (p.y < -.06) p.y = 1.04;
    const S = p.s * clamp(w / d * .012, 7, 15) * d; fcx.save(); fcx.translate(p.x * w, p.y * h); fcx.rotate(p.r); fcx.scale(1, .35 + .65 * Math.abs(Math.sin(t * 1.3 * p.v + p.s * 9))); fcx.globalAlpha = .92; fcx.fillStyle = p.c; fcx.beginPath(); fcx.moveTo(-S, 0); fcx.bezierCurveTo(-S * .5, -S * .75, S * .6, -S * .7, S, -S * .12); fcx.lineTo(S * .82, 0); fcx.lineTo(S, S * .14); fcx.bezierCurveTo(S * .6, S * .7, -S * .5, S * .75, -S, 0); fcx.fill(); fcx.restore(); } };
const drawField = (now) => {
  if (!gl || !tex.field) return; const r = fcv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 1.5), w = Math.round(r.width * d), h = Math.round(r.height * d); if (!w) return;
  if (fcv.width !== w || fcv.height !== h) { fcv.width = w; fcv.height = h; }
  const ia = img.field.naturalWidth / img.field.naturalHeight, ca = w / h; const sx = ca > ia ? 1 : ca / ia, sy = ca > ia ? ia / ca : 1, oy = 0, ox = (1 - sx) * .5;
  const mx = (ptr.x - r.left) / r.width * sx + ox, my = (ptr.y - r.top) / r.height * sy + oy;
  if (fm[0] < 8) { fv[0] = lerp(fv[0], clamp((mx - fm[0]) * .6, -.05, .05), .2); fv[1] = lerp(fv[1], clamp((my - fm[1]) * .6, -.05, .05), .2); } fm = [mx, my];
  const z = still ? 1 : .86 + .14 * clamp(1 - Math.abs(r.top) / innerHeight, 0, 1);
  size(w, h); gl.useProgram(fprog.p); const u = fprog.u; bind(0, tex.field, u.tex); gl.uniform2f(u.sc, sx * z, sy * z); gl.uniform2f(u.of, ox + sx * (1 - z) / 2, oy + sy * (1 - z) * .25); gl.uniform2f(u.m, mx, my); gl.uniform2f(u.mv, fv[0], fv[1]); gl.uniform1f(u.t, now / 1000); gl.uniform1f(u.wind, still ? 0 : 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3); fcx.drawImage(glc, 0, 0, w, h, 0, 0, w, h); petals(w, h, d, now, (ptr.x - r.left) * d, (ptr.y - r.top) * d); fcv.classList.add('on');
};

/* ---------- цикл ---------- */
let last = performance.now();
const loop = (now) => {
  requestAnimationFrame(loop); let dt = Math.min(.05, (now - last) / 1000); last = now; if (!dt) return;
  for (const s of stages) if (s.on && s.started) { s.tick && s.tick(dt); const n = dt > .02 ? 2 : 1; for (let i = 0; i < n; i++) s.step(dt / n, now); for (const a of s.actors) if (!a.el.hidden) a.draw(); }
  if (fon) drawField(now);
};
Promise.all([...['moss', 'gog', 'mint', 'sprout', 'goggles'].map(load), document.fonts.ready]).then(() => {
  ready = true; for (const s of stages) { s.layout(); s.go(); } requestAnimationFrame(loop); load('field'); document.documentElement.classList.add('live');
});
window.__be = { stages, hero };

/* ---------- кому сюда ---------- */
const PET2 = $('#petal').innerHTML, SEG = window.BE_SEG, tabs = [...document.querySelectorAll('#who [role=tab]')];
let cur = -1; const pics = [...document.querySelectorAll('#who .pics img')];
const pick = (i, focus) => {
  if (i === cur) return; const first = cur < 0; cur = i;
  tabs.forEach((t, j) => { t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1; }); if (focus) tabs[i].focus();
  const s = SEG[i], q = $('#q'); $('#panel').setAttribute('aria-labelledby', tabs[i].id); q.textContent = s.q; const qw = words(q); $('#age').textContent = s.a;
  $('#val').replaceChildren(...s.v.map((x) => { const l = document.createElement('li'); l.innerHTML = PET2; l.append(x); return l; }));
  pics.forEach((m, j) => { m.classList.toggle('prev', m.classList.contains('cur') && i !== j); m.classList.toggle('cur', i === j); });
  if (first || still) return;
  pics[i].animate([{ clipPath: 'circle(0% at 50% 100%)', transform: 'scale(1.25)' }, { clipPath: 'circle(125% at 50% 100%)', transform: 'none' }], { duration: 850, easing: 'cubic-bezier(.3,.9,.25,1)' });
  qw.forEach((w, k) => { w.animate([{ transform: 'translateY(.7em) rotate(7deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, delay: k * 45, easing: 'cubic-bezier(.2,1.5,.4,1)', fill: 'backwards' }); });
  $('#val').querySelectorAll('li').forEach((l, k) => l.animate([{ transform: 'translateX(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: 220 + k * 60, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
};
tabs.forEach((t, i) => { t.addEventListener('click', () => pick(i)); t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); pick((i + d + tabs.length) % tabs.length, true); } }); });
pick(0);
}
