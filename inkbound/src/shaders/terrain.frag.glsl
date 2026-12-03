#version 300 es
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
// #include common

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
  ivec2 gc = clamp(g, ivec2(0), hi);
  vec4 own = texelFetch(uColor, gc, 0);
  if (own.a < 0.5 / 255.0) return paint(c); // the soft fringe beside open paper
  if (own.a > 254.5 / 255.0) return own.rgb; // the frame never takes a stain
  // 1-tap seam fast path: bit 0 of uField.a is 1 iff a newer neighbour lies in the seam/drip window.
  float fA = texelFetch(uField, gc, 0).a;
  int bits = int(fA * 255.0 + 0.5);
  if ((bits & 1) == 0) return own.rgb;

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
      // upper 7 bits of uField.a hold drip progress (0..127) over DRIP_SECONDS
      float age = floor((texelFetch(uField, q, 0).a * 255.0 + 0.5) * 0.5) / 127.0;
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
        rim = a * (1.0 - smoothstep(0.0, 0.45, (reach - length(max(abs(dd) - 0.5, 0.0)))));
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

  // slow organic wobble of the surface, stronger on freshly poured ink and calmed under reduced motion
  float dripAge = texture(uField, c / uGrid).a;
  float settle = 1.0 - 0.55 * dripAge;
  float wobScale = mix(1.35, 0.25, uReducedMotion) * settle;
  vec2 w = vec2(noise(c * 0.17 + vec2(uTime * 0.33, 0.0)), noise(c * 0.17 + vec2(7.3, -uTime * 0.29))) - 0.5;
  vec2 cw = c + w * wobScale;

  vec3 F = fld(cw);
  // (bouncy walls draw a strip a little past the border, so keep going there)
  float edgeD = min(min(vWorld.x, uArena.x - vWorld.x), min(vWorld.y, uArena.y - vWorld.y));
  if (F.r < 0.02 && F.g < 0.02 && !(uBouncy > 0.5 && edgeD < 20.0)) { o = vec4(0.0); return; }

  vec2 gS = vec2(0.0);
  vec2 gW = vec2(0.0);
  if (uLight <= 0.5 || F.g > 0.01) {
    const float e = 0.55;
    vec3 Fx = fld(cw + vec2(e, 0.0));
    vec3 Fy = fld(cw + vec2(0.0, e));
    gS = vec2(Fx.r - F.r, Fy.r - F.r) / e;
    gW = vec2(Fx.g - F.g, Fy.g - F.g) / e;
  }
  float stainRim;
  vec3 base = inkAt(cw, stainRim);

  vec3 L = normalize(vec3(-0.45, -0.6, 0.66));

  // --- solid territory
  float aaS = max(fwidth(F.r) * 0.75, 1e-3);
  float mS = smoothstep(0.5 - aaS, 0.5 + aaS, F.r);
  float edge = smoothstep(0.5, 0.78, F.r);
  vec3 col;
  if (uLight <= 0.5) {
    // dark: a glossy, slightly domed gel with subtle marbling and veins
    vec3 n = normalize(vec3(-gS * 2.4, 1.0));
    float dif = max(dot(n, L), 0.0);
    float spe = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 26.0);
    float marb = fbm(c * 0.085 + vec2(uTime * 0.025, uTime * 0.018));
    float vein = smoothstep(0.02, 0.0, abs(fbm(c * 0.05 - uTime * 0.01) - 0.5)) * 0.12;
    col = base * (0.48 + 0.62 * dif) * (0.86 + 0.28 * marb) + base * vein;
    col += vec3(spe) * 0.55;
    col *= mix(0.62, 1.0, edge);
    col += (base * 0.9 + 0.3) * F.b; // fresh-fill flash
    col += base * rg * 0.5;
  } else {
    // paper: a flat ink wash with granulation and pooled pigment at seams (skips dif/spe/4-octave vein fbm)
    float mottle = noise(c * 0.14 + vec2(uTime * 0.02, uTime * 0.015));
    float gran = 0.9 + 0.2 * noise(c * 1.3) + 0.08 * (mottle - 0.5);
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
  if (F.g > 0.01) {
    float thr = 0.42 + 0.06 * sin(uTime * 10.0 + c.x * 0.55 + c.y * 0.45);
    float aaW = max(fwidth(F.g) * 0.75, 1e-3);
    float mW = smoothstep(thr - aaW, thr + aaW, F.g);
    vec3 nw = normalize(vec3(-gW * 3.2, 1.0));
    float spw = pow(max(dot(reflect(-L, nw), vec3(0.0, 0.0, 1.0)), 0.0), 16.0);
    float shimmer = 0.85 + 0.3 * noise(c * 0.6 + uTime * 4.0);
    float band = 0.5 + 0.5 * sin(c.x * 0.35 + c.y * 0.35 - uTime * 9.0);
    vec3 wc;
    if (uLight > 0.5) {
      // paper: wet ink is denser, glossy-dark ink with paper-white liquid glints
      wc = mix(base * 1.35 * (0.95 + 0.1 * shimmer), vec3(1.0, 0.8, 0.3) * (0.8 + 0.5 * band), uHard * 0.45);
      float glint = clamp(spw * 2.2, 0.0, 1.0);
      float sheen = smoothstep(0.62, 0.95, noise(c * 0.45 + vec2(uTime * 2.4, -uTime * 1.7)));
      float ridge = smoothstep(0.78, 0.97, F.g) * (0.75 + 0.25 * sheen);
      wc *= 1.0 - 0.8 * max(max(glint, sheen * 0.5), ridge * 0.85);
    } else {
      wc = base * 1.15 * shimmer + vec3(spw) * 0.7 + 0.06;
      wc = mix(wc, vec3(1.0, 0.8, 0.36) * (0.8 + 0.5 * band) + vec3(spw) * 0.5, uHard * 0.55);
    }
    outc.rgb = mix(outc.rgb, wc, mW);
    outc.a = max(outc.a, mW);
    float wHalo = uLight > 0.5 ? smoothstep(0.25, thr, F.g) * (1.0 - mW) * 0.3 : smoothstep(0.0, thr, F.g) * (1.0 - mW) * 0.5;
    outc.rgb += base * wHalo;

    // delicate glistening meniscus highlight along the wet-to-dry curing transition
    if (F.r > 0.1 && F.g > 0.1) {
      float cureFront = smoothstep(0.1, 0.45, min(F.r, F.g));
      float meniscus = cureFront * (0.75 + 0.25 * sin(uTime * 8.0 + (c.x + c.y) * 0.9));
      if (uLight > 0.5) {
        outc.rgb = mix(outc.rgb, outc.rgb * 0.42, meniscus * 0.75);
      } else {
        outc.rgb += mix(base, vec3(1.0, 0.98, 0.95), 0.65) * meniscus * 0.6;
      }
    }
  }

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

  // --- level transition wipe (a hole that grows/shrinks with a rim)
  if (uWipe.z > 0.5){
    float dw = length(vWorld - uWipe.xy) - uWipe.z;
    float wn = noise(vWorld * 0.03 + uTime) * 18.0;
    dw += wn;
    float keep = smoothstep(-3.0, 3.0, dw);
    outc *= keep;
    if (uLight > 0.5) {
      // paper: fade cleanly to bare paper (0 density) with a delicate thin graphite edge line
      float rimLine = exp(-dw * dw / 14.0) * 0.42;
      outc.rgb += vec3(0.55, 0.55, 0.6) * rimLine;
      outc.a = max(outc.a, rimLine);
    } else {
      outc.rgb += vec3(1.0, 0.9, 1.0) * exp(-dw * dw / 90.0) * 0.9;
    }
  }
  o = outc;
}
