#version 300 es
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
  else if (kind == 12) { scl = vec2(1.0); pad = 1.25; } // room for soft liquid pool wobble & shadow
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
}
