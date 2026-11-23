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

vec3 paint(vec2 c){
  vec2 uv = c / uGrid;
  vec2 t = 1.4 / uGrid;
  vec4 s = texture(uColor, uv) * 2.0;
  s += texture(uColor, uv + vec2( t.x,  t.y));
  s += texture(uColor, uv + vec2(-t.x,  t.y));
  s += texture(uColor, uv + vec2( t.x, -t.y));
  s += texture(uColor, uv + vec2(-t.x, -t.y));
  return s.rgb / max(s.a, 1e-3);
}

void main(){
  float rg;
  vec2 disp = rippleDisp(vWorld, rg);
  vec2 c = (vWorld - disp * 0.7) / uCell;

  // slow organic wobble of the whole surface
  vec2 w = vec2(noise(c * 0.17 + vec2(uTime * 0.33, 0.0)), noise(c * 0.17 + vec2(7.3, -uTime * 0.29))) - 0.5;
  vec2 cw = c + w * 1.35;

  vec3 F = fld(cw);
  if (F.r < 0.02 && F.g < 0.02) { o = vec4(0.0); return; }

  const float e = 0.55;
  vec3 Fx = fld(cw + vec2(e, 0.0));
  vec3 Fy = fld(cw + vec2(0.0, e));
  vec2 gS = vec2(Fx.r - F.r, Fy.r - F.r) / e;
  vec2 gW = vec2(Fx.g - F.g, Fy.g - F.g) / e;
  vec3 base = paint(cw);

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

  vec4 outc = vec4(col * mS, mS);
  float halo = smoothstep(0.04, 0.5, F.r) * (1.0 - mS);
  outc.rgb += base * halo * 0.28;

  // --- wet ink: bright, emissive and restless
  float thr = 0.42 + 0.06 * sin(uTime * 10.0 + c.x * 0.55 + c.y * 0.45);
  float aaW = max(fwidth(F.g) * 0.75, 1e-3);
  float mW = smoothstep(thr - aaW, thr + aaW, F.g);
  vec3 nw = normalize(vec3(-gW * 3.2, 1.0));
  float spw = pow(max(dot(reflect(-L, nw), vec3(0.0, 0.0, 1.0)), 0.0), 16.0);
  float shimmer = 0.85 + 0.3 * noise(c * 0.6 + uTime * 4.0);
  vec3 wc = base * 1.55 * shimmer + vec3(spw) * 1.3 + 0.12;
  // hardened ink: a moving band of gold across the ribbon
  float band = 0.5 + 0.5 * sin(c.x * 0.35 + c.y * 0.35 - uTime * 9.0);
  wc = mix(wc, vec3(1.25, 1.0, 0.45) * (0.8 + 0.5 * band) + vec3(spw), uHard * 0.55);
  outc.rgb = mix(outc.rgb, wc, mW);
  outc.a = max(outc.a, mW);
  float wHalo = smoothstep(0.0, thr, F.g) * (1.0 - mW);
  outc.rgb += base * wHalo * 0.9;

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
void main(){
  int kind = int(iA.w + 0.5);
  vec2 dir = iC.xy;
  float dl = length(dir);
  dir = dl > 1e-5 ? dir / dl : vec2(1.0, 0.0);
  float st = iC.z;
  vec2 scl;
  float pad = 1.0;
  if (kind == 3 || kind == 5) { scl = vec2(1.0 + st, 1.0); pad = 1.25; }
  else if (kind == 1 || kind == 2) { float s = 1.0 + st; scl = vec2(s, 1.0 / s); pad = kind == 1 ? 1.35 : 1.0; }
  else { scl = vec2(1.0); }
  vec2 local = aCorner * pad;
  vec2 p = local * scl * iA.z;
  vec2 world = iA.xy + dir * p.x + vec2(-dir.y, dir.x) * p.y;
  gl_Position = vec4(world * uScale + uOffset, 0.0, 1.0);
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
out vec4 o;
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
    vec3 c = rgb * (0.25 + 0.7 * dif) + vec3(spe) * 0.9 + rgb * rim * 0.9;
    c += vec3(0.9, 0.95, 1.0) * vParam.x * 1.4; // hit flash
    // inner ring detail
    c += rgb * 0.6 * smoothstep(0.08, 0.0, abs(d - 0.55)) * (0.4 + vParam.x);
    // drop shadow outside the disc
    float sh = (1.0 - smoothstep(0.9, 1.3, length(vLocal - vec2(0.12, 0.18)))) * (1.0 - m) * 0.45;
    o = vec4(c * m, m + sh * (1.0 - m));
    o.rgb *= 1.0; // premultiplied
    return;
  } else if (vKind == 2) {
    // wisp: wobbling luminous core with a halo
    float ang = atan(vLocal.y, vLocal.x);
    float t = uTime * vParam.y + vParam.x;
    float rr = 0.42 + 0.022 * sin(3.0 * ang + t * 3.1) + 0.012 * sin(5.0 * ang - t * 4.3) + 0.014 * sin(2.0 * ang + t * 1.7);
    float aa = fwidth(d) * 1.2;
    float core = 1.0 - smoothstep(rr - aa, rr + aa, d);
    float inner = exp(-d * d * 22.0);
    float halo = exp(-d * d * 5.5) * 0.55;
    // swirling interior: two counter-rotating bands
    float sw = sin(ang * 2.0 + d * 14.0 - t * 2.6) * 0.5 + 0.5;
    float sw2 = sin(-ang * 3.0 + d * 10.0 + t * 1.9) * 0.5 + 0.5;
    vec3 deep = vColor.rgb * 0.8;
    float rn = clamp(d / rr, 0.0, 1.0);
    vec3 c = mix(mix(vColor.rgb, vec3(1.0), 0.35), deep, smoothstep(0.05, 0.9, rn));
    c = mix(c, vec3(1.0), inner * 0.35 + sw * sw2 * 0.15 * (1.0 - rn));
    float rim = smoothstep(rr - 0.07, rr - aa, d) * core;
    c += mix(vColor.rgb, vec3(1.0), 0.45) * rim * 0.9;
    c *= 0.95 + 0.12 * sin(t * 2.0);
    c += vec3(1.0, 0.45, 0.45) * vParam.z * 1.5;
    vec3 col = c * core + rgb * halo * (1.0 - core) * (1.0 + vParam.z * 2.0);
    float alpha = core;
    o = vec4(col * vColor.a, alpha * vColor.a);
    return;
  } else if (vKind == 3 || vKind == 5) {
    // capsule: ink droplet (3) or launcher barrel (5)
    vec2 q = vLocal * vec2(1.0 + vStretch, 1.0) / 1.0;
    float s = vStretch;
    vec2 pa = vec2(clamp(q.x, -s, s), 0.0);
    float sd = length(q - pa) - 1.0;
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    float yy = clamp(q.y, -1.0, 1.0);
    if (vKind == 3) {
      vec2 hl = q - vec2(-0.25, -0.35);
      float spec = exp(-dot(hl, hl) * 6.0);
      vec3 c = rgb * 1.7 + vec3(spec) * 1.2;
      float glow = exp(-max(sd, 0.0) * 2.5) * (1.0 - m) * 0.6;
      o = vec4(c * m + rgb * glow, m);
    } else {
      float shade = 0.55 + 0.45 * (1.0 - yy * yy) - 0.25 * max(yy, 0.0);
      float stripe = smoothstep(0.25, 0.0, abs(yy + 0.45)) * 0.5;
      vec3 c = rgb * shade + vec3(stripe);
      o = vec4(c * m, m);
    }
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
out vec4 o;
vec3 aces(vec3 x){
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  vec3 b = texture(uBloom, vUv).rgb * 0.75 + texture(uBloom2, vUv).rgb * 0.6;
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
