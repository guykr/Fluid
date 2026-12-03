#version 300 es
layout(location=0) in vec2 aPos;
uniform vec2 uScale;
uniform vec2 uOffset;
out vec2 vWorld;
out vec2 vUv;
void main(){
  vUv = aPos * 0.5 + 0.5;
  vWorld = (aPos - uOffset) / uScale;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
