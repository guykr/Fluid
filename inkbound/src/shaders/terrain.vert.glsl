#version 300 es
layout(location=0) in vec2 aPos; // 0..1 quad
uniform vec2 uScale;
uniform vec2 uOffset;
uniform vec2 uArena;
out vec2 vWorld;
void main(){
  vec2 w = aPos * uArena;
  vWorld = w;
  gl_Position = vec4(w * uScale + uOffset, 0.0, 1.0);
}
