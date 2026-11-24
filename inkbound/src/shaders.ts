// GLSL ES 3.0 shader sources.

const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){ v += a*noise(p); p = p*2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return v;
}
`;

const RIPPLES = /* glsl */ `
uniform vec4 uRipples[8]; // x, y, t0, amplitude
vec2 rippleDisp(vec2 p, out float glow){
  vec2 disp = vec2(0.0); glow = 0.0;
  for (int i = 0; i < 8; i++){
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 1.8) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 1e-3;
    float front = age * 560.0;
    float w = exp(-pow((dist - front) / 34.0, 2.0)) * exp(-age * 2.4) * r.w;
    disp += d / dist * w * 9.0;
    glow += w;
  }
  return disp;
}
`;

// Fullscreen triangle that also reports the world position of each pixel.
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
uniform vec2 uScale;
uniform vec2 uOffset;
out vec2 vWorld;
out vec2 vUv;
void main(){
  vUv = aPos * 0.5 + 0.5;
  vWorld = (aPos - uOffset) / uScale;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

export const BACKGROUND_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
uniform float uTime;
uniform vec2 uArena;
uniform float uBayH;
uniform vec3 uWisps[10];
uniform float uPx; // world units per pixel
uniform float uLight; // 1 = paper theme: output is ink density, not light
out vec4 o;
${NOISE}
${RIPPLES}
void main(){
  vec2 p = vWorld;
  float rg;
  vec2 disp = rippleDisp(p, rg);
  vec2 q = p - disp;

  // void outside the board
  vec3 col = vec3(0.018, 0.02, 0.04);
  float n0 = fbm(p * 0.0025 + vec2(uTime * 0.008, 0.0));
  col += vec3(0.02, 0.012, 0.04) * n0;

  float inArena = step(0.0, p.x) * step(p.x, uArena.x) * step(0.0, p.y) * step(p.y, uArena.y);
  if (inArena > 0.5){
    float gy = p.y / uArena.y;
    vec3 base = mix(vec3(0.045, 0.05, 0.11), vec3(0.07, 0.05, 0.13), gy);
    float neb = fbm(q * 0.0045 + vec2(uTime * 0.012, -uTime * 0.016));
    float neb2 = fbm(q * 0.011 - vec2(uTime * 0.02, 0.0));
    base += vec3(0.05, 0.025, 0.09) * smoothstep(0.35, 0.85, neb);
    base += vec3(0.0, 0.03, 0.05) * smoothstep(0.45, 0.9, neb2);

    float wl = 0.0;
    for (int i = 0; i < 10; i++){
      vec3 w = uWisps[i];
      if (w.z <= 0.0) continue;
      vec2 d = p - w.xy;
      wl += exp(-dot(d, d) / (2.0 * 75.0 * 75.0)) * w.z;
    }

    // dot lattice that glows near wisps and shivers with ripples
    vec2 cp = q / 20.0;
    vec2 f = fract(cp) - 0.5;
    float dd = length(f) * 20.0;
    float dotA = 1.0 - smoothstep(0.9, 0.9 + max(1.2, uPx * 1.5), dd);
    base += dotA * (0.035 + 0.45 * wl + 0.5 * rg) * vec3(0.55, 0.65, 1.0);
    base += wl * vec3(0.025, 0.04, 0.08);
    base += rg * vec3(0.04, 0.05, 0.1);
    col = base;
  } else if (p.y > uArena.y && p.y < uArena.y + uBayH && p.x > 0.0 && p.x < uArena.x){
    float k = (p.y - uArena.y) / uBayH;
    col = mix(vec3(0.05, 0.052, 0.09), vec3(0.025, 0.026, 0.05), k);
    col += vec3(0.04, 0.045, 0.08) * (1.0 - smoothstep(0.0, 0.08, k));
  }
  if (uLight > 0.5) {
    // paper: almost no ink. A faint grey surround frames the sheet, the bay
    // is a slightly toned strip, and the dot lattice is a light pencil grid
    // that darkens near wisps.
    vec3 grey = vec3(0.55, 0.55, 0.6);
    if (inArena > 0.5) {
      col = col * 0.14 + grey * 0.012;
    } else if (p.y > uArena.y && p.y < uArena.y + uBayH && p.x > 0.0 && p.x < uArena.x) {
      col = grey * 0.05;
    } else {
      col = grey * (0.1 + 0.04 * n0);
    }
  }
  o = vec4(col, 1.0);
}`;

export const TERRAIN_VS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos; // 0..1 quad
uniform vec2 uScale;
uniform vec2 uOffset;
uniform vec2 uArena;
out vec2 vWorld;
void main(){
  vec2 w = aPos * uArena;
  vWorld = w;
  gl_Position = vec4(w * uScale + uOffset, 0.0, 1.0);
}`;

export const TERRAIN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
uniform sampler2D uField;
uniform sampler2D uColor;
uniform vec2 uGrid;
uniform float uCell;
uniform float uTime;
uniform vec3 uWipe; // centre xy, radius
uniform float uHard; // 1 while the wet ink is hardened
uniform float uLight; // paper theme: brightness here is ink density
uniform vec2 uArena;
uniform float uBouncy; // 1 on levels with bouncy walls
uniform vec3 uWallHit; // last rebound: xy, seconds since
out vec4 o;
${NOISE}
${RIPPLES}

vec3 fld(vec2 c){
  vec2 uv = c / uGrid;
  vec2 t = 0.85 / uGrid;
  vec3 s = texture(uField, uv).rgb * 0.36;
  s += texture(uField, uv + vec2( t.x,  t.y)).rgb * 0.16;
  s += texture(uField, uv + vec2(-t.x,  t.y)).rgb * 0.16;
  s += texture(uField, uv + vec2( t.x, -t.y)).rgb * 0.16;
  s += texture(uField, uv + vec2(-t.x, -t.y)).rgb * 0.16;
  return s;
}

// Average ink colour around c, counting only cells that have ink. (The colour
// texture's alpha holds each cell's paint layer, not a coverage weight, so it
// can't be used to normalise: a fresh stroke's small layer number would blow
// the colour up far past white.)
vec3 paint(vec2 c){
  ivec2 hi = ivec2(uGrid) - 1;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 o = i == 0 ? vec2(0.0) : vec2(i == 1 || i == 2 ? 1.4 : -1.4, i == 1 || i == 3 ? 1.4 : -1.4);
    float w = i == 0 ? 2.0 : 1.0;
    vec4 s = texelFetch(uColor, clamp(ivec2(floor(c + o)), ivec2(0), hi), 0);
    float has = step(0.5 / 255.0, s.a);
    acc += s.rgb * has * w;
    wsum += has * w;
  }
  return wsum > 0.0 ? acc / wsum : vec3(0.0);
}

/**
 * Ink colour at cell-space point c, painted in stroke order: colour alpha
 * holds each cell's paint layer, and a newer neighbour's ink stains a ragged
 * margin over older ink and runs down over it in a few drips. Picking one
 * colour (instead of blurring neighbours together) keeps seams crisp and free
 * of muddy in-between hues. rim = how close c is to the edge of a newer stain.
 */
vec3 inkAt(vec2 c, out float rim) {
  rim = 0.0;
  ivec2 g = ivec2(floor(c));
  ivec2 hi = ivec2(uGrid) - 1;
  vec4 own = texelFetch(uColor, clamp(g, ivec2(0), hi), 0);
  if (own.a < 0.5 / 255.0) return paint(c); // the soft fringe beside open paper
  if (own.a > 254.5 / 255.0) return own.rgb; // the frame never takes a stain
  float aa = max(fwidth(c.x), fwidth(c.y)) * 0.8;
  float rag = (noise(c * 0.42) - 0.5) + 0.35 * (noise(c * 1.1 + 5.3) - 0.5); // one soft, blobby edge texture
  float wob = noise(c * vec2(1.3, 0.35)) - 0.5;
  float bestL = own.a;
  vec3 top = own.rgb;
  float cov = 0.0;
  for (int dy = -5; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      ivec2 q = g + ivec2(dx, dy);
      if (q.x < 0 || q.y < 0 || q.x > hi.x || q.y > hi.y) continue;
      vec4 nb = texelFetch(uColor, q, 0);
      if (nb.a <= bestL + 0.25 / 255.0 || nb.a > 254.5 / 255.0) continue; // only newer ink spreads over older
      vec2 dd = c - (vec2(q) + 0.5);
      // how long this ink has been creeping, 0..1 over DRIP_SECONDS
      float age = texelFetch(uField, q, 0).a;
      // a ragged margin around the newer cell, about 0.1..1 cells deep, that
      // seeps out over the first couple of seconds
      float h = hash(vec2(q) * 0.731 + 3.17);
      float seep = 1.0 - pow(1.0 - clamp(age * 4.5, 0.0, 1.0), 2.0);
      float reach = (0.5 + 0.12 * (h - 0.5) + 0.75 * rag) * mix(0.35, 1.0, seep);
      float a = 0.0;
      if (dy >= -1) a = 1.0 - smoothstep(reach - aa, reach + aa, length(max(abs(dd) - 0.5, 0.0)));
      // drips: some newer cells above run down over the old ink in thin fingers
      float hd = hash(vec2(q) * 1.913 + 7.7);
      // about one cell in eight drips. Each drip waits a moment, then runs at
      // its own pace: quick at first, slowing to a creep as the ink thins
      float run = clamp((age - 0.04 - 0.1 * hash(vec2(q) * 2.71 + 1.3)) * (0.8 + 0.5 * hd), 0.0, 1.0);
      float len = smoothstep(0.8, 0.97, hd) * 5.0 * (1.0 - pow(1.0 - run, 2.6));
      float below = dd.y - 0.5;
      if (len > 0.0 && below > 0.0) {
        float k = clamp(below / len, 0.0, 1.0);
        float w = mix(0.42, 0.2, k) + 0.2 * smoothstep(0.7, 1.0, k); // tapers, then a bead at the tip
        float side = abs(dd.x + wob * 0.35);
        float drip = (1.0 - smoothstep(w - aa, w + aa, side)) * (1.0 - smoothstep(len - aa, len + aa, below));
        a = max(a, drip);
      }
      if (a > 0.01) {
        bestL = nb.a;
        top = nb.rgb;
        cov = a;
        rim = a * (1.0 - smoothstep(0.0, 0.45, (reach - length(max(abs(dd) - 0.5, 0.0))))) ;
      }
    }
  }
  vec3 m = mix(own.rgb, top, cov);
  // keep the density through the anti-aliased step, so no pale line opens up
  float want = mix(max(own.r, max(own.g, own.b)), max(top.r, max(top.g, top.b)), cov);
  return m * want / max(max(m.r, max(m.g, m.b)), 1e-3);
}

void main(){
  float rg;
  vec2 disp = rippleDisp(vWorld, rg);
  vec2 c = (vWorld - disp * 0.7) / uCell;

  // slow organic wobble of the whole surface
  vec2 w = vec2(noise(c * 0.17 + vec2(uTime * 0.33, 0.0)), noise(c * 0.17 + vec2(7.3, -uTime * 0.29))) - 0.5;
  vec2 cw = c + w * 1.35;

  vec3 F = fld(cw);
  // (bouncy walls draw a strip a little past the border, so keep going there)
  float edgeD = min(min(vWorld.x, uArena.x - vWorld.x), min(vWorld.y, uArena.y - vWorld.y));
  if (F.r < 0.02 && F.g < 0.02 && !(uBouncy > 0.5 && edgeD < 20.0)) { o = vec4(0.0); return; }

  const float e = 0.55;
  vec3 Fx = fld(cw + vec2(e, 0.0));
  vec3 Fy = fld(cw + vec2(0.0, e));
  vec2 gS = vec2(Fx.r - F.r, Fy.r - F.r) / e;
  vec2 gW = vec2(Fx.g - F.g, Fy.g - F.g) / e;
  float stainRim;
  vec3 base = inkAt(cw, stainRim);

  vec3 L = normalize(vec3(-0.45, -0.6, 0.66));

  // --- solid territory: a glossy, slightly domed gel
  float aaS = max(fwidth(F.r) * 0.75, 1e-3);
  float mS = smoothstep(0.5 - aaS, 0.5 + aaS, F.r);
  vec3 n = normalize(vec3(-gS * 2.4, 1.0));
  float dif = max(dot(n, L), 0.0);
  float spe = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 26.0);
  float marb = fbm(c * 0.085 + vec2(uTime * 0.025, uTime * 0.018));
  float vein = smoothstep(0.02, 0.0, abs(fbm(c * 0.05 - uTime * 0.01) - 0.5)) * 0.12;
  vec3 col = base * (0.48 + 0.62 * dif) * (0.86 + 0.28 * marb) + base * vein;
  col += vec3(spe) * 0.55;
  float edge = smoothstep(0.5, 0.78, F.r);
  col *= mix(0.62, 1.0, edge);
  col += (base * 0.9 + 0.3) * F.b; // fresh-fill flash
  col += base * rg * 0.5;

  if (uLight > 0.5) {
    // a flat ink wash: slight granulation, pigment pooling darker at the rim,
    // and a dark wet line at the pouring front that fades as it settles
    float gran = 0.9 + 0.2 * noise(c * 1.3) + 0.08 * (marb - 0.5);
    // dried ink settles a shade lighter than wet ink, so a fresh stroke reads darker and glossier
    col = base * 0.6 * gran * mix(1.6, 1.0, edge);
    col *= 1.0 + 0.45 * stainRim; // pigment pools at the edge of a newer stain
    col += base * F.b * 0.7;
  }
  vec4 outc = vec4(col * mS, mS);
  // dark: a soft glow around territory; paper: only a few px of feathering
  float halo = uLight > 0.5 ? smoothstep(0.3, 0.5, F.r) * (1.0 - mS) * 0.35 : smoothstep(0.04, 0.5, F.r) * (1.0 - mS) * 0.28;
  outc.rgb += base * halo;

  // --- wet ink: bright, emissive and restless
  float thr = 0.42 + 0.06 * sin(uTime * 10.0 + c.x * 0.55 + c.y * 0.45);
  float aaW = max(fwidth(F.g) * 0.75, 1e-3);
  float mW = smoothstep(thr - aaW, thr + aaW, F.g);
  vec3 nw = normalize(vec3(-gW * 3.2, 1.0));
  float spw = pow(max(dot(reflect(-L, nw), vec3(0.0, 0.0, 1.0)), 0.0), 16.0);
  float shimmer = 0.85 + 0.3 * noise(c * 0.6 + uTime * 4.0);
  // a touch softer than it was, so a flying ribbon reads as glowing ink rather than a beam
  vec3 wc = base * 1.15 * shimmer + vec3(spw) * 0.7 + 0.06;
  // hardened ink: a moving band of gold across the ribbon
  float band = 0.5 + 0.5 * sin(c.x * 0.35 + c.y * 0.35 - uTime * 9.0);
  wc = mix(wc, vec3(1.0, 0.8, 0.36) * (0.8 + 0.5 * band) + vec3(spw) * 0.5, uHard * 0.55);
  // paper: wet ink is just denser, glossy-dark ink (no white highlights, which would read as blots)
  if (uLight > 0.5) {
    wc = mix(base * 1.35 * (0.95 + 0.1 * shimmer), vec3(1.0, 0.8, 0.3) * (0.8 + 0.5 * band), uHard * 0.45);
    // still-wet ink is glossy: paper-white glints (less ink density) along
    // the ribbon's crest and a travelling sheen; cured ink dries matte
    float glint = clamp(spw * 2.2, 0.0, 1.0);
    float sheen = smoothstep(0.62, 0.95, noise(c * 0.45 + vec2(uTime * 2.4, -uTime * 1.7)));
    // a continuous reflection streak down the middle of the stroke (where the
    // wet field peaks), broken up a little so it reads as liquid
    float ridge = smoothstep(0.78, 0.97, F.g) * (0.75 + 0.25 * sheen);
    wc *= 1.0 - 0.8 * max(max(glint, sheen * 0.5), ridge * 0.85);
  }
  outc.rgb = mix(outc.rgb, wc, mW);
  outc.a = max(outc.a, mW);
  float wHalo = uLight > 0.5 ? smoothstep(0.25, thr, F.g) * (1.0 - mW) * 0.3 : smoothstep(0.0, thr, F.g) * (1.0 - mW) * 0.5;
  outc.rgb += base * wHalo;

  // --- bouncy walls: a coil spring drawn along the inside of the border,
  // which wobbles where a shot just rebounded. Dark: an energised glowing
  // coil; paper: a bold graphite coil on a terracotta rubber strip.
  if (uBouncy > 0.5) {
    vec2 p = vWorld;
    float dl = p.x, dr = uArena.x - p.x, dtp = p.y, db = uArena.y - p.y;
    float dE = min(min(dl, dr), min(dtp, db));
    if (dE < 20.0) {
      float along = (dE == dl || dE == dr) ? p.y : p.x;
      float hd = length(p - uWallHit.xy);
      float age = uWallHit.z;
      float wob = exp(-hd * hd / 4900.0) * exp(-age * 4.0) * sin(age * 38.0 - hd * 0.12) * 3.5;
      float zig = abs(fract(along / 20.0 + uTime * 0.1) - 0.5) * 2.0;
      float lane = 3.0 + zig * 11.0 + wob;
      // |dE - lane| over the zigzag's slope (11 / 10) gives a roughly even stroke
      float ln = 1.0 - smoothstep(1.0, 2.2, abs(dE - lane) / 1.49);
      float band = 1.0 - smoothstep(16.0, 18.5, dE);
      if (uLight > 0.5) {
        // a rubbery terracotta strip (lighter and pinker than any ink) with a
        // bold graphite coil, readable at a glance on paper
        float lnT = 1.0 - smoothstep(1.4, 2.6, abs(dE - lane) / 1.49);
        float bandT = 1.0 - smoothstep(17.0, 19.0, dE);
        // light enough that the coil (paper's darkest graphite) stands out on it
        outc.rgb = mix(outc.rgb, vec3(1.0, 0.52, 0.38) * 0.24, bandT);
        outc.rgb = mix(outc.rgb, vec3(0.95), lnT);
        outc.a = max(outc.a, bandT);
      } else {
        float pulse = 0.85 + 0.15 * sin(uTime * 3.0) + exp(-age * 3.0) * exp(-hd * hd / 6400.0) * 1.2;
        outc.rgb += vec3(0.45, 0.95, 1.05) * ln * 1.3 * pulse + vec3(0.1, 0.25, 0.3) * band * 0.5;
        outc.a = max(outc.a, ln);
      }
    }
  }

  // --- level transition wipe (a hole that grows/shrinks with a glowing rim)
  if (uWipe.z > 0.5){
    float dw = length(vWorld - uWipe.xy) - uWipe.z;
    float wn = noise(vWorld * 0.03 + uTime) * 18.0;
    dw += wn;
    float keep = smoothstep(-3.0, 3.0, dw);
    outc *= keep;
    outc.rgb += vec3(1.0, 0.9, 1.0) * exp(-dw * dw / 90.0) * 0.9;
  }
  o = outc;
}`;

// Instanced SDF sprites: soft glows, glossy pegs, wisps, droplets, rings.
export const SPRITE_VS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // x, y, size, kind
layout(location=2) in vec4 iB; // rgba
layout(location=3) in vec4 iC; // dir.x, dir.y, stretch, additive
layout(location=4) in vec4 iD; // params
uniform vec2 uScale;
uniform vec2 uOffset;
out vec2 vLocal;
out vec4 vColor;
out vec4 vParam;
flat out int vKind;
out float vAdd;
out float vStretch;
out vec2 vPos; // world position
void main(){
  int kind = int(iA.w + 0.5);
  vec2 dir = iC.xy;
  float dl = length(dir);
  dir = dl > 1e-5 ? dir / dl : vec2(1.0, 0.0);
  float st = iC.z;
  vec2 scl;
  float pad = 1.0;
  if (kind == 3 || kind == 9) { scl = vec2(1.0 + st, 1.0); pad = 1.25; }
  else if (kind == 7) { scl = vec2(1.0); pad = 2.4; } // room for the stretched tip
  else if (kind == 1 || kind == 2) { float s = 1.0 + st; scl = vec2(s, 1.0 / s); pad = kind == 1 ? 1.35 : 1.0; }
  else { scl = vec2(1.0); }
  vec2 local = aCorner * pad;
  vec2 p = local * scl * iA.z;
  vec2 world = iA.xy + dir * p.x + vec2(-dir.y, dir.x) * p.y;
  gl_Position = vec4(world * uScale + uOffset, 0.0, 1.0);
  vPos = world;
  vLocal = local;
  vColor = iB;
  vParam = iD;
  vKind = kind;
  vAdd = iC.w;
  vStretch = st;
}`;

export const SPRITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
in vec4 vParam;
flat in int vKind;
in float vAdd;
in float vStretch;
uniform float uTime;
uniform float uLight; // paper theme: brightness is ink density
in vec2 vPos;
uniform vec4 uInner; // the arena's inner wall surfaces: x0, y0, x1, y1
uniform vec4 uDrop; // launcher drop: slosh, slide speed (-1..1), size in world units, unused
uniform vec4 uDropPrev; // the ink it held before (rgb) and how far the new ink has risen (0..1)
uniform vec4 uDropNext; // the next ink in the queue (rgb) and how much of it tints the base
out vec4 o;
// A sprite with a soft drop shadow outside its shape (sh). In the dark the
// shadow occludes what's under it. On paper there's no shadow at all:
// occluding would lift the ink beneath into a pale halo, and adding graphite
// reads as a dark smudge.
vec4 shadowed(vec3 c, float m, float sh){
  return uLight > 0.5 ? vec4(c * m, m) : vec4(c * m, m + sh * (1.0 - m));
}
float sminK(float a, float b, float k){
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// a capsule whose radius tapers from ra at a to rb at b (a teardrop)
float sdTear(vec2 p, vec2 a, vec2 b, float ra, float rb){
  vec2 ba = b - a;
  float h = max(length(ba), 1e-4);
  vec2 d = ba / h;
  vec2 q = vec2(abs(dot(p - a, vec2(d.y, -d.x))), dot(p - a, d));
  float bb = (ra - rb) / h;
  float a2 = sqrt(max(1.0 - bb * bb, 0.0));
  float k = dot(q, vec2(-bb, a2));
  if (k < 0.0) return length(q) - ra;
  if (k > a2 * h) return length(q - vec2(0.0, h)) - rb;
  return dot(q, vec2(a2, bb)) - ra;
}
void main(){
  vec3 rgb = vColor.rgb;
  float a = 0.0;
  vec3 L = normalize(vec3(-0.45, -0.6, 0.66));
  float d = length(vLocal);

  if (vKind == 0) {
    // soft glow
    a = exp(-d * d * 3.2) * (1.0 - smoothstep(0.75, 1.0, d));
  } else if (vKind == 1) {
    // glossy bumper / peg
    float aa = fwidth(d) * 1.2;
    float m = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
    float z = sqrt(max(0.0, 1.0 - d * d));
    vec3 n = normalize(vec3(vLocal, z * 1.2));
    float dif = max(dot(n, L), 0.0);
    float spe = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);
    float rim = pow(1.0 - z, 3.0);
    vec3 c;
    if (uLight > 0.5) {
      // On paper brightness prints as graphite, so detail is drawn as more or
      // less ink: a pencil-shaded sphere with hatching on its shadow side, a
      // bare-paper highlight, a pale turned groove and a firm outline. Values
      // stay in the range where ink density still changes visibly.
      float shade = 1.0 - dif;
      float hatch = smoothstep(0.42, 0.58, fract((vLocal.x - vLocal.y) * 4.2)) * smoothstep(0.3, 0.8, shade);
      float ink = 0.5 + 0.55 * shade + 0.38 * hatch;
      ink += smoothstep(0.8, 0.97, d) * 0.9; // outline
      ink *= 1.0 - 0.7 * smoothstep(0.075, 0.0, abs(d - 0.55)) * (1.0 - vParam.x); // groove
      vec2 hp = vLocal - vec2(-0.32, -0.36);
      ink *= 1.0 - 0.88 * exp(-dot(hp, hp) * 16.0); // highlight: the paper shows through
      c = rgb * 1.5 * ink;
      c += rgb * vParam.x * 1.2; // a struck peg darkens for a moment
    } else {
      c = rgb * (0.25 + 0.7 * dif) + vec3(spe) * 0.9 + rgb * rim * 0.9;
      c += vec3(0.9, 0.95, 1.0) * vParam.x * 1.4; // hit flash
      // inner ring detail
      c += rgb * 0.6 * smoothstep(0.08, 0.0, abs(d - 0.55)) * (0.4 + vParam.x);
    }
    // drop shadow outside the disc
    float sh = (1.0 - smoothstep(0.9, 1.3, length(vLocal - vec2(0.12, 0.18)))) * (1.0 - m) * 0.45;
    o = shadowed(c, m, sh);
    o.rgb *= 1.0; // premultiplied
    return;
  } else if (vKind == 2) {
    // wisp: wobbling luminous core with a halo
    float ang = atan(vLocal.y, vLocal.x);
    float t = uTime * vParam.y + vParam.x;
    float rr = 0.42 + 0.022 * sin(3.0 * ang + t * 3.1) + 0.012 * sin(5.0 * ang - t * 4.3) + 0.014 * sin(2.0 * ang + t * 1.7);
    float style = vParam.w;
    // hunter: six sharp spikes
    if (style > 0.5 && style < 1.5) rr += 0.075 * pow(0.5 + 0.5 * sin(6.0 * ang + t * 1.3), 6.0);
    // eater: a chomping mouth facing its heading (+x)
    if (style > 1.5) {
      float open = 0.3 + 0.32 * abs(sin(uTime * 6.0 + vParam.x));
      rr *= 1.0 - 0.8 * smoothstep(open, open - 0.18, abs(ang));
    }
    float aa = fwidth(d) * 1.2;
    float core = 1.0 - smoothstep(rr - aa, rr + aa, d);
    float inner = exp(-d * d * 22.0);
    float halo = exp(-d * d * 5.5) * 0.55;
    // swirling interior: two counter-rotating bands
    float sw = sin(ang * 2.0 + d * 14.0 - t * 2.6) * 0.5 + 0.5;
    float sw2 = sin(-ang * 3.0 + d * 10.0 + t * 1.9) * 0.5 + 0.5;
    vec3 deep = vColor.rgb * 0.8;
    float rn = clamp(d / rr, 0.0, 1.0);
    vec3 c = mix(mix(vColor.rgb, vec3(1.0), 0.1), deep, smoothstep(0.05, 0.9, rn));
    c = mix(c, vec3(1.0), inner * 0.12 + sw * sw2 * 0.1 * (1.0 - rn));
    float rim = smoothstep(rr - 0.07, rr - aa, d) * core;
    c += mix(vColor.rgb, vec3(1.0), 0.15) * rim * 0.7;
    // keep the hue readable under bloom: wisps should read as their ink color, not white
    c *= 0.82;
    c *= 0.95 + 0.12 * sin(t * 2.0);
    c += vec3(1.0, 0.45, 0.45) * vParam.z * 1.5;
    if (uLight > 0.5) {
      // an ink drop: dense body, a darker pooled rim, no halo
      float body = 0.85 + 0.12 * (sw * sw2) - 0.15 * inner;
      c = vColor.rgb * body + vColor.rgb * rim * 0.9 + vec3(1.0, 0.45, 0.45) * vParam.z;
      halo = 0.0;
    } else {
      // dark: a solid, softly lit body (dim enough that bloom leaves it
      // crisp and dark eyes show on it) with a thin bright rim, not a cloud
      c = vColor.rgb * (0.5 + 0.12 * (sw * sw2)) + mix(vColor.rgb, vec3(1.0), 0.35) * rim * 1.1;
      c += vec3(1.0, 0.45, 0.45) * vParam.z;
      halo = exp(-pow(max(d - rr, 0.0) / 0.045, 2.0)) * 0.5;
    }
    vec3 col = c * core + rgb * halo * (1.0 - core) * (1.0 + vParam.z * 2.0);
    float alpha = core;
    o = vec4(col * vColor.a, alpha * vColor.a);
    return;
  } else if (vKind == 11) {
    // pickup token: a rounded diamond with a bevelled rim. vParam.x = 1 for a
    // solid fill (icon glyphs), otherwise a two-tone badge.
    vec2 r = vec2(vLocal.x + vLocal.y, vLocal.y - vLocal.x) * 0.70710678;
    float h = 0.66, rad = 0.2;
    vec2 qd = abs(r) - h + rad;
    float sd = length(max(qd, 0.0)) + min(max(qd.x, qd.y), 0.0) - rad;
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    vec3 c = rgb;
    if (vParam.x < 0.5) {
      float rim = smoothstep(-0.2, -0.08, sd);
      // dark: gold face with a bright rim; paper: a pale face with a dark rim
      // paper: a rich ochre-gold face (well clear of sienna ink) with a dark rim
      c = uLight > 0.5 ? mix(vec3(1.0, 0.78, 0.1) * 0.52, vec3(0.9), rim) : mix(rgb * 0.55, rgb * 1.5, rim);
      c += (uLight > 0.5 ? vec3(0.0) : vec3(1.0, 0.95, 0.8) * 0.35) * smoothstep(0.35, 0.0, length(vLocal - vec2(-0.2, -0.3)));
    }
    o = vec4(c * m * vColor.a, m * vColor.a);
    return;
  } else if (vKind == 3) {
    // capsule ink droplet
    vec2 q = vLocal * vec2(1.0 + vStretch, 1.0);
    float s = vStretch;
    vec2 pa = vec2(clamp(q.x, -s, s), 0.0);
    float sd = length(q - pa) - 1.0;
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    vec2 hl = q - vec2(-0.25, -0.35);
    float spec = exp(-dot(hl, hl) * 6.0);
    // dark strokes (wisp brows) take no highlight
    vec3 c = rgb * 1.7 + vec3(spec) * 1.2 * min(1.0, max(rgb.r, max(rgb.g, rgb.b)) * 4.0);
    float glow = uLight > 0.5 ? 0.0 : exp(-max(sd, 0.0) * 2.5) * (1.0 - m) * 0.6;
    if (uLight > 0.5) c = rgb * 1.2;
    o = vec4(c * m + rgb * glow, m);
    return;
  } else if (vKind == 7) {
    const float POOL_H = 0.34; // height of the next-ink pool at the drop's base (local units)
    // launcher: a living drop of ink clinging to the frame. Its body is a
    // wobbly blob that smears along the wall as it slides (trailing a thin
    // tail) and sloshes when it stops; a thin puddle hugs whatever walls are
    // near, so it wraps round corners; and a teardrop tip stretches toward the
    // aim, quivers as it charges, beads a drop and lunges when it fires.
    // Local +y points into the wall. rgb = loaded ink;
    // vParam = (charge, aim.x, aim.y in local space, tip stretch)
    vec2 q = vLocal;
    float tt = uTime;
    float charge = vParam.x;
    vec2 aim = normalize(vParam.yz + vec2(1e-4, 0.0));
    float stretch = vParam.w;
    float slosh = uDrop.x;
    float vel = uDrop.y;
    float sp = abs(vel);
    // the mass lags behind a slide and sloshes past where it stopped
    vec2 c0 = vec2(-vel * 0.3 + slosh, -0.24);
    vec2 qs = q - c0;
    qs *= vec2(1.0 / (1.0 + 0.5 * sp), 1.0 + 0.18 * sp); // smeared flat along the wall at speed
    float ang = atan(qs.y, qs.x);
    float R = 0.62 * (1.0 + 0.03 * sin(tt * 2.3)) + 0.035 * sin(3.0 * ang + tt * 1.9) + 0.02 * sin(5.0 * ang - tt * 2.7);
    float quiver = 0.018 * charge * sin(tt * 23.0 + q.x * 9.0 + q.y * 7.0);
    float sd = length(qs) - R - quiver;
    // a thin tail dragged out behind a slide
    if (sp > 0.03) {
      vec2 tailEnd = vec2(c0.x - sign(vel) * (0.55 + 1.5 * sp), 0.02);
      sd = sminK(sd, sdTear(q, c0 + vec2(0.0, 0.25), tailEnd, 0.34, 0.05), 0.22);
    }
    // the teardrop tip, smoothly melted into the body
    vec2 tipP = c0 + aim * (0.45 + stretch);
    sd = sminK(sd, sdTear(q, c0, tipP, 0.42, mix(0.2, 0.11, clamp(stretch, 0.0, 1.0))), 0.3);
    sd = sminK(sd, length(q - tipP - aim * 0.1) - 0.17 * charge, 0.1); // the next drop beads at the point
    // a thin puddle hugging the frame near the drop: spreads along any wall
    // it touches, so at a corner it wraps round onto both walls
    float size = max(uDrop.z, 1.0);
    vec2 w = vPos;
    float dIn = min(min(w.x - uInner.x, uInner.z - w.x), min(w.y - uInner.y, uInner.w - w.y)) / size;
    float film = 0.2 + 0.05 * sin(q.x * 6.0 + tt * 1.7) + 0.04 * sin(q.x * 13.0 - tt * 2.3);
    float puddle = max(dIn - film, length((q - vec2(c0.x * 0.6, 0.0)) * vec2(0.75, 1.0)) - 1.05 - 0.25 * sp);
    sd = sminK(sd, puddle, 0.22);
    sd = max(sd, -dIn); // never past the frame: flat where it touches
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    bool paper = uLight > 0.5;
    // colour: a new ink rises from the base to the tip after each shot or
    // swap (the old ink above its wavy front), and a hint of the next ink
    // swirls in the film at the base
    float hgt = -q.y + 0.08 * sin(q.x * 5.0 + tt * 2.2);
    float pr = uDropPrev.w;
    // the loaded ink rises from the pool at the base (where it already sat as
    // the "next" ink) up to the tip
    float frontH = mix(POOL_H, 2.9, pr * pr * (3.0 - 2.0 * pr));
    vec3 ink = mix(uDropPrev.rgb, rgb, smoothstep(frontH + 0.14, frontH - 0.14, hgt));
    // the next ink pools at the base: a clear hint of what's coming, with a
    // wavy, slowly swirling surface
    float poolTop = POOL_H + 0.05 * sin(q.x * 7.0 - tt * 1.5) + 0.03 * sin(q.x * 13.0 + tt * 2.1);
    float nextAmt = uDropNext.w * smoothstep(poolTop + 0.06, poolTop - 0.06, hgt);
    nextAmt *= 0.88 + 0.12 * sin(q.x * 9.0 - hgt * 6.0 - tt * 1.2);
    ink = mix(ink, uDropNext.rgb, nextAmt);
    float depth = clamp(-sd / 0.4, 0.0, 1.0); // a liquid dome: deepest in the middle
    float rim = smoothstep(-0.12, 0.0, sd);
    // a wet highlight on the body and a glint running down the tip
    vec2 hp = q - (c0 + vec2(-0.22, -0.24));
    float hl = exp(-dot(hp, hp) * 22.0);
    vec2 tq = q - mix(c0, tipP, 0.55) + vec2(aim.y, -aim.x) * 0.12;
    float glint = exp(-pow(dot(tq, aim) / 0.32, 2.0) - pow(dot(tq, vec2(aim.y, -aim.x)) / 0.05, 2.0)) * clamp(stretch * 1.5, 0.0, 1.0);
    float shine = max(hl, glint * 0.8);
    vec3 c;
    if (paper) {
      // dense ink, pigment pooling at the edge, paper showing through the shine
      c = ink * 0.95 * (0.85 + 0.15 * depth) * (1.0 + 0.4 * rim);
      c *= 1.0 - 0.18 * smoothstep(0.05, 0.0, abs(sd + 0.16)); // meniscus line inside the edge
      c *= 1.0 - 0.8 * shine;
    } else {
      // glowing liquid: brighter in its depth, a darker skin, a white wet shine
      c = ink * (0.55 + 0.55 * depth) * (1.0 - 0.35 * rim) + vec3(0.95, 0.97, 1.0) * shine * 0.7;
      c += ink * 0.25 * charge * (0.5 + 0.5 * sin(tt * 6.0)) * depth;
    }
    float sh = (1.0 - smoothstep(0.0, 0.3, sd)) * (1.0 - m) * 0.35 * step(0.0, dIn);
    o = shadowed(c, m, sh);
    return;
  } else if (vKind == 9) {
    // spinner bar: a glossy capsule with a glowing core and end nodes
    float Lx = 1.0 + vStretch;
    vec2 q = vLocal * vec2(Lx, 1.0);
    vec2 pa = vec2(clamp(q.x, -vStretch, vStretch), 0.0);
    float sd = length(q - pa) - 1.0;
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    float yy = clamp(q.y, -1.0, 1.0);
    vec3 c = vec3(0.2, 0.2, 0.32) * (0.35 + 0.75 * sqrt(max(0.0, 1.0 - yy * yy)));
    c += vec3(0.9, 0.9, 1.0) * exp(-pow((yy + 0.45) / 0.18, 2.0)) * 0.5;
    float core = smoothstep(0.3, 0.1, abs(q.y)) * step(abs(q.x), vStretch);
    float pulse = 0.75 + 0.25 * sin(q.x * 3.0 - uTime * 6.0);
    c = mix(c, rgb * (1.1 + 0.4 * pulse), core * 0.85);
    float nodes = 1.0 - smoothstep(0.42, 0.55, length(vec2(abs(q.x) - vStretch, q.y)));
    c = mix(c, rgb * 1.7 + 0.2, nodes);
    float hub = smoothstep(0.1, 0.0, abs(length(q) - 0.62));
    c = mix(c, vec3(0.85, 0.85, 1.0), hub * 0.7);
    c += vec3(0.9, 0.85, 1.0) * vParam.x * 1.2;
    if (uLight > 0.5) {
      // graphite bar drawn in ink terms: shaded long edges, a bare-paper
      // highlight streak, a pale scored channel, dark riveted ends and hub
      float ink = 0.6 + 0.65 * smoothstep(0.5, 1.0, abs(yy));
      ink *= 1.0 - 0.65 * exp(-pow((yy + 0.45) / 0.18, 2.0));
      ink *= 1.0 - 0.5 * core;
      ink = mix(ink, 1.5, nodes);
      ink *= 1.0 - 0.7 * smoothstep(0.2, 0.05, length(vec2(abs(q.x) - vStretch, q.y)));
      ink *= 1.0 - 0.55 * hub;
      c = rgb * (1.1 * ink + vParam.x * 0.8);
    }
    float sh = (1.0 - smoothstep(0.0, 0.45, length(q + vec2(0.0, -0.25) - pa) - 1.0)) * (1.0 - m) * 0.4;
    o = shadowed(c, m, sh);
    return;
  } else if (vKind == 10) {
    // gravity well: a black core ringed by a spiralling accretion disc.
    // vParam = (flash, core radius as a fraction of size)
    float rc = vParam.y;
    float ang = atan(vLocal.y, vLocal.x);
    float aa = fwidth(d) * 1.2;
    float coreM = 1.0 - smoothstep(rc - aa, rc + aa, d);
    float arms = sin(ang * 3.0 + log(max(d, 0.02)) * 9.0 - uTime * 2.6) * 0.5 + 0.5;
    arms = pow(arms, 3.0);
    float disc = smoothstep(1.0, 0.35, d) * smoothstep(rc * 0.9, rc * 1.6, d);
    float hot = exp(-pow((d - rc * 1.25) / (rc * 0.45), 2.0));
    vec3 c = rgb * disc * (0.12 + 0.75 * arms) + mix(rgb, vec3(1.0, 0.85, 1.0), 0.5) * hot * (1.1 + vParam.x * 1.5);
    float horizon = smoothstep(0.035, 0.0, abs(d - rc));
    c += vec3(1.0, 0.9, 1.0) * horizon * (0.8 + vParam.x);
    c = mix(c, vec3(0.0), coreM * (1.0 - horizon));
    o = vec4(c, coreM);
    return;
  } else if (vKind == 4) {
    // ring
    float th = vParam.x;
    float aa = fwidth(d) * 1.5;
    a = smoothstep(1.0 - th - aa, 1.0 - th + aa, d) * (1.0 - smoothstep(1.0 - aa, 1.0, d));
  } else {
    // solid soft dot
    float aa = fwidth(d) * 1.5;
    a = 1.0 - smoothstep(1.0 - aa * 2.0, 1.0, d);
  }
  a *= vColor.a;
  o = vec4(rgb * a, a * (1.0 - vAdd));
}`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 o;
void main(){
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float w = smoothstep(0.55, 1.4, l);
  o = vec4(c * w, 1.0);
}`;

export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 o;
void main(){
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  c += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  c += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  c += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  o = vec4(c, 1.0);
}`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uBloom2;
uniform float uTime;
uniform float uFlash;
uniform float uFreeze;
uniform float uLight;
uniform vec3 uPaper;
uniform float uInkDepth;
uniform float uInkDensity;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 aces(vec3 x){
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  vec3 b = texture(uBloom, vUv).rgb * 0.75 + texture(uBloom2, vUv).rgb * 0.6;
  if (uLight > 0.5) {
    // Paper theme: read the light-on-black scene as ink soaking into paper.
    // Brightness = how much ink (saturating), normalised hue * depth = the ink.
    // Glows and bloom become soft darker halos, like ink feathering.
    vec3 s = c + vec3(uFlash) * 0.5; // no bloom on paper: it reads as a dark fog
    float a = max(max(s.r, s.g), s.b);
    vec3 hue = s / max(a, 1e-4);
    float amt = 1.0 - exp(-a * uInkDensity);
    vec3 paper = uPaper;
    // paper grain: fine fibres plus a soft mottle
    vec2 fc = gl_FragCoord.xy;
    float fib = vnoise(fc * vec2(0.9, 0.22)) * 0.6 + vnoise(fc * 0.45) * 0.4;
    float mot = vnoise(fc * 0.012);
    paper *= 1.0 - 0.035 * fib - 0.025 * mot;
    vec2 lv = vUv - 0.5;
    paper *= 1.0 - 0.1 * pow(length(lv) * 1.35, 2.6);
    // neutral greys (graphite obstacles) print deeper than coloured inks, so they hold their own on paper
    float sat = 1.0 - min(min(hue.r, hue.g), hue.b);
    float depth = mix(uInkDepth * 0.62, uInkDepth, smoothstep(0.05, 0.3, sat));
    vec3 col = paper * (1.0 - amt * (1.0 - hue * depth));
    col = mix(col, col * vec3(0.9, 0.97, 1.04), uFreeze);
    o = vec4(col, 1.0);
    return;
  }
  c += b;
  c += vec3(uFlash);
  vec2 fv = vUv - 0.5;
  c = mix(c, c * vec3(0.8, 0.95, 1.2) + vec3(0.0, 0.015, 0.04) * smoothstep(0.25, 0.75, length(fv)), uFreeze);
  c = aces(c * 1.05);
  vec2 v = vUv - 0.5;
  c *= 1.0 - 0.38 * pow(length(v) * 1.35, 2.6);
  // subtle film grain to avoid banding in dark gradients
  float g = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (g - 0.5) / 255.0 * 1.5;
  o = vec4(c, 1.0);
}`;
