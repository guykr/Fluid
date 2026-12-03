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

// @ripples
uniform vec4 uRipples[8]; // x, y, t0, amplitude
uniform int uRippleCount;
uniform float uReducedMotion;
vec2 rippleDisp(vec2 p, out float glow){
  vec2 disp = vec2(0.0);
  glow = 0.0;
  if (uRippleCount <= 0) return disp;
  float motionScale = mix(1.0, 0.25, uReducedMotion);
  for (int i = 0; i < 8; i++){
    if (i >= uRippleCount) break;
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 1.8) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 1e-3;
    float front = age * 560.0;
    float w = exp(-pow((dist - front) / 34.0, 2.0)) * exp(-age * 2.4) * r.w;
    disp += d / dist * w * 9.0 * motionScale;
    glow += w;
  }
  return disp;
}
