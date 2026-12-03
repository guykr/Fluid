#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
in vec4 vParam;
flat in int vKind;
in float vAdd;
in float vStretch;
uniform float uTime;
uniform float uLight; // paper theme: brightness is ink density
uniform float uReducedMotion;
in vec2 vPos;
uniform vec4 uInner; // the arena's inner wall surfaces: x0, y0, x1, y1
uniform vec4 uDrop; // launcher drop: slosh, slide speed (-1..1), size in world units, unused
uniform vec4 uDropPrev; // the ink it held before (rgb) and how far the new ink has risen (0..1)
uniform vec4 uDropNext; // the next ink in the queue (rgb) and how much of it tints the base
out vec4 o;
// #include noise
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
      float spe = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);
      float rim = pow(1.0 - z, 3.0);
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
    // swirling interior: two counter-rotating bands
    float sw = sin(ang * 2.0 + d * 14.0 - t * 2.6) * 0.5 + 0.5;
    float sw2 = sin(-ang * 3.0 + d * 10.0 + t * 1.9) * 0.5 + 0.5;
    float rim = smoothstep(rr - 0.07, rr - aa, d) * core;
    vec3 c;
    float halo;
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
      // dark: gold face with a bright rim; paper: a rich ochre-gold face with a dark rim
      c = uLight > 0.5 ? mix(vec3(1.0, 0.78, 0.1) * 0.52, vec3(0.9), rim) : mix(rgb * 0.55, rgb * 1.5, rim);
      c += (uLight > 0.5 ? vec3(0.0) : vec3(1.0, 0.95, 0.8) * 0.35) * smoothstep(0.35, 0.0, length(vLocal - vec2(-0.2, -0.3)));
    }
    o = vec4(c * m * vColor.a, m * vColor.a);
    return;
  } else if (vKind == 12) {
    // liquid ink chip (bay LOADED / NEXT): soft living liquid dome cohesive with the launcher drop
    float ang = atan(vLocal.y, vLocal.x);
    float wobAmp = mix(1.0, 0.2, uReducedMotion);
    float ph = vParam.x;
    float rr = 0.95 + wobAmp * (0.024 * sin(3.0 * ang + uTime * 1.7 + ph) + 0.014 * sin(5.0 * ang - uTime * 2.3 - ph));
    float sd = d - rr;
    float aa = fwidth(sd) * 1.2;
    float m = 1.0 - smoothstep(-aa, aa, sd);
    float depth = clamp(-sd / 0.45, 0.0, 1.0);
    float rim = smoothstep(-0.18, 0.0, sd);
    vec2 hp = vLocal - vec2(-0.26, -0.3);
    float hl = exp(-dot(hp, hp) * 16.0);
    vec2 hp2 = vLocal - vec2(0.28, 0.32);
    float sheen = exp(-dot(hp2, hp2) * 18.0) * 0.25;
    float shine = max(hl, sheen);
    vec3 c;
    if (uLight > 0.5) {
      c = rgb * 0.95 * (0.85 + 0.15 * depth) * (1.0 + 0.38 * rim);
      c *= 1.0 - 0.16 * smoothstep(0.06, 0.0, abs(sd + 0.18));
      c *= 1.0 - 0.82 * shine;
    } else {
      c = rgb * (0.55 + 0.55 * depth) * (1.0 - 0.32 * rim) + vec3(0.95, 0.97, 1.0) * shine * 0.72;
    }
    float sh = (1.0 - smoothstep(0.0, 0.26, sd)) * (1.0 - m) * 0.4;
    o = shadowed(c, m, sh);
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
    // it touches, so at a corner it wraps round onto both walls; perturb dIn
    // with the same low-frequency noise as the territory border + ~1.5px overlap
    // so the base merges organically into the wobbling frame.
    float size = max(uDrop.z, 1.0);
    vec2 bc = vPos / 5.0;
    vec2 bw = vec2(noise(bc * 0.17 + vec2(tt * 0.33, 0.0)), noise(bc * 0.17 + vec2(7.3, -tt * 0.29))) - 0.5;
    vec2 wp = vPos + bw * (5.0 * 0.85 * mix(1.0, 0.25, uReducedMotion));
    float dIn = (min(min(wp.x - uInner.x, uInner.z - wp.x), min(wp.y - uInner.y, uInner.w - wp.y)) + 1.5) / size;
    float film = 0.2 + 0.05 * sin(q.x * 6.0 + tt * 1.7) + 0.04 * sin(q.x * 13.0 - tt * 2.3);
    float puddle = max(dIn - film, length((q - vec2(c0.x * 0.6, 0.0)) * vec2(0.75, 1.0)) - 1.05 - 0.25 * sp);
    sd = sminK(sd, puddle, 0.22);
    sd = max(sd, -dIn); // fuses organically into the wobbling inner frame edge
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
    float core = smoothstep(0.3, 0.1, abs(q.y)) * step(abs(q.x), vStretch);
    float nodes = 1.0 - smoothstep(0.42, 0.55, length(vec2(abs(q.x) - vStretch, q.y)));
    float hub = smoothstep(0.1, 0.0, abs(length(q) - 0.62));
    vec3 c;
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
    } else {
      c = vec3(0.2, 0.2, 0.32) * (0.35 + 0.75 * sqrt(max(0.0, 1.0 - yy * yy)));
      c += vec3(0.9, 0.9, 1.0) * exp(-pow((yy + 0.45) / 0.18, 2.0)) * 0.5;
      float pulse = 0.75 + 0.25 * sin(q.x * 3.0 - uTime * 6.0);
      c = mix(c, rgb * (1.1 + 0.4 * pulse), core * 0.85);
      c = mix(c, rgb * 1.7 + 0.2, nodes);
      c = mix(c, vec3(0.85, 0.85, 1.0), hub * 0.7);
      c += vec3(0.9, 0.85, 1.0) * vParam.x * 1.2;
    }
    float sh = (1.0 - smoothstep(0.0, 0.45, length(q + vec2(0.0, -0.25) - pa) - 1.0)) * (1.0 - m) * 0.4;
    o = shadowed(c, m, sh);
    return;
  } else if (vKind == 10) {
    // gravity well: a solid core ringed by a spiralling accretion disc.
    // vParam = (flash, core radius as a fraction of size)
    float rc = vParam.y;
    float ang = atan(vLocal.y, vLocal.x);
    float aa = fwidth(d) * 1.2;
    float coreM = 1.0 - smoothstep(rc - aa, rc + aa, d);
    float arms = sin(ang * 3.0 + log(max(d, 0.02)) * 9.0 - uTime * 2.6) * 0.5 + 0.5;
    arms = pow(arms, 3.0);
    float disc = smoothstep(1.0, 0.35, d) * smoothstep(rc * 0.9, rc * 1.6, d);
    float hot = exp(-pow((d - rc * 1.25) / (rc * 0.45), 2.0));
    float horizon = smoothstep(0.038, 0.0, abs(d - rc));
    if (uLight > 0.5) {
      // Paper theme: deep ink-black core with a crisp paper-white inner horizon ring.
      vec3 c = rgb * disc * (0.14 + 0.72 * arms) + rgb * hot * (0.7 + vParam.x * 1.0);
      vec3 deepCore = vec3(0.95, 0.92, 1.0) * 1.4;
      c = mix(c, deepCore, coreM);
      c = mix(c, vec3(0.0), horizon);
      o = vec4(c, max(coreM, horizon));
    } else {
      vec3 c = rgb * disc * (0.12 + 0.75 * arms) + mix(rgb, vec3(1.0, 0.85, 1.0), 0.5) * hot * (1.1 + vParam.x * 1.5);
      c += vec3(1.0, 0.9, 1.0) * horizon * (0.8 + vParam.x);
      c = mix(c, vec3(0.0), coreM * (1.0 - horizon));
      o = vec4(c, coreM);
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
}
