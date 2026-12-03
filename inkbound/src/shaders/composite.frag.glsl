#version 300 es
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
  if (uLight > 0.5) {
    // Paper theme: read the light-on-black scene as ink soaking into paper.
    // Brightness = how much ink (saturating), normalised hue * depth = the ink.
    // Zero bloom fetches in Light mode.
    float a = max(max(c.r, c.g), c.b);
    vec3 hue = c / max(a, 1e-4);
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
    // gentle warm cream/white flash on level clear (never adds dark ink density)
    col = mix(col, vec3(1.0, 0.99, 0.96), clamp(uFlash * 0.65, 0.0, 1.0));
    o = vec4(col, 1.0);
    return;
  }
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
}
