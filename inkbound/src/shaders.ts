// GLSL ES 3.0 shader sources assembled from modular .glsl files.
import commonSrc from './shaders/common.glsl?raw';
import fullscreenVs from './shaders/fullscreen.vert.glsl?raw';
import backgroundFs from './shaders/background.frag.glsl?raw';
import terrainVs from './shaders/terrain.vert.glsl?raw';
import terrainFs from './shaders/terrain.frag.glsl?raw';
import spriteVs from './shaders/sprite.vert.glsl?raw';
import spriteFs from './shaders/sprite.frag.glsl?raw';
import brightFs from './shaders/bright.frag.glsl?raw';
import blurFs from './shaders/blur.frag.glsl?raw';
import compositeFs from './shaders/composite.frag.glsl?raw';

const [noiseSrc = ''] = commonSrc.split('// @ripples');

function assemble(src: string): string {
  return src.replace('// #include common', commonSrc).replace('// #include noise', noiseSrc).trimStart();
}

export const FULLSCREEN_VS = assemble(fullscreenVs);
export const BACKGROUND_FS = assemble(backgroundFs);
export const TERRAIN_VS = assemble(terrainVs);
export const TERRAIN_FS = assemble(terrainFs);
export const SPRITE_VS = assemble(spriteVs);
export const SPRITE_FS = assemble(spriteFs);
export const BRIGHT_FS = assemble(brightFs);
export const BLUR_FS = assemble(blurFs);
export const COMPOSITE_FS = assemble(compositeFs);
