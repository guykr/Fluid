#version 300 es
precision highp float;
in vec2 vWorld;
uniform float uTime;
uniform vec2 uArena;
uniform float uBayH;
uniform vec3 uWisps[10];
uniform int uWispCount;
uniform vec3 uWells[4]; // x, y, strength
uniform int uWellCount;
uniform float uPx; // world units per pixel
uniform float uLight; // 1 = paper theme: output is ink density, not light
out vec4 o;
// #include common
void main(){
  vec2 p = vWorld;
  float rg;
  vec2 disp = rippleDisp(p, rg);

  // Gravity wells gently warp the background dot lattice inward within WELL_RANGE (230).
  vec2 wellPull = vec2(0.0);
  if (uWellCount > 0) {
    float wScale = mix(1.0, 0.35, uReducedMotion);
    for (int i = 0; i < 4; i++) {
      if (i >= uWellCount) break;
      vec3 wp = uWells[i];
      if (wp.z <= 0.0) continue;
      vec2 dv = p - wp.xy;
      float dist = length(dv);
      if (dist < 230.0 && dist > 1.0) {
        float falloff = 1.0 - smoothstep(14.0, 230.0, dist);
        wellPull += (dv / dist) * (falloff * falloff * 18.0 * wp.z * wScale);
      }
    }
  }
  vec2 q = p - disp + wellPull;

  float inArena = step(0.0, p.x) * step(p.x, uArena.x) * step(0.0, p.y) * step(p.y, uArena.y);
  bool inBay = p.y > uArena.y && p.y < uArena.y + uBayH && p.x > 0.0 && p.x < uArena.x;
  float motionScale = mix(1.0, 0.25, uReducedMotion);

  if (uLight > 0.5) {
    // Paper theme: skip dark-mode fbm nebulae; draw subtle pencil dot lattice + soft surround.
    vec3 grey = vec3(0.55, 0.55, 0.6);
    vec3 col;
    if (inArena > 0.5) {
      float wl = 0.0;
      if (uWispCount > 0) {
        for (int i = 0; i < 10; i++) {
          if (i >= uWispCount) break;
          vec3 w = uWisps[i];
          if (w.z <= 0.0) continue;
          vec2 d = p - w.xy;
          wl += exp(-dot(d, d) / (2.0 * 75.0 * 75.0)) * w.z;
        }
      }
      vec2 cp = q / 20.0;
      vec2 f = fract(cp) - 0.5;
      float dd = length(f) * 20.0;
      float dotA = 1.0 - smoothstep(0.9, 0.9 + max(1.2, uPx * 1.5), dd);
      col = grey * (0.02 + dotA * (0.006 + 0.075 * wl + 0.08 * rg) + wl * 0.012 + rg * 0.016);
    } else if (inBay) {
      col = grey * 0.05;
    } else {
      float n0 = noise(p * 0.003 + vec2(uTime * 0.006 * motionScale, 0.0));
      col = grey * (0.1 + 0.04 * n0);
    }
    o = vec4(col, 1.0);
    return;
  }

  vec3 col;
  if (inArena > 0.5){
    float gy = p.y / uArena.y;
    vec3 base = mix(vec3(0.045, 0.05, 0.11), vec3(0.07, 0.05, 0.13), gy);
    float neb = fbm(q * 0.0045 + vec2(uTime * 0.012, -uTime * 0.016) * motionScale);
    float neb2 = fbm(q * 0.011 - vec2(uTime * 0.02, 0.0) * motionScale);
    base += vec3(0.05, 0.025, 0.09) * smoothstep(0.35, 0.85, neb);
    base += vec3(0.0, 0.03, 0.05) * smoothstep(0.45, 0.9, neb2);

    float wl = 0.0;
    if (uWispCount > 0) {
      for (int i = 0; i < 10; i++){
        if (i >= uWispCount) break;
        vec3 w = uWisps[i];
        if (w.z <= 0.0) continue;
        vec2 d = p - w.xy;
        wl += exp(-dot(d, d) / (2.0 * 75.0 * 75.0)) * w.z;
      }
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
  } else if (inBay){
    float k = (p.y - uArena.y) / uBayH;
    col = mix(vec3(0.05, 0.052, 0.09), vec3(0.025, 0.026, 0.05), k);
    col += vec3(0.04, 0.045, 0.08) * (1.0 - smoothstep(0.0, 0.08, k));
  } else {
    // void outside the board
    col = vec3(0.018, 0.02, 0.04);
    float n0 = fbm(p * 0.0025 + vec2(uTime * 0.008 * motionScale, 0.0));
    col += vec3(0.02, 0.012, 0.04) * n0;
  }
  o = vec4(col, 1.0);
}
