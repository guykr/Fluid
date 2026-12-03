import {
  ARENA_H,
  BAY_H,
  BORDER,
  CELL,
  GH,
  GW,
  INK_DENSITY,
  INK_DEPTH,
  INK_SHAPES,
  PALETTE,
  PAPER,
  SHOT_RADIUS,
  SPINNER_THICK,
  STEP,
  WELL_CORE,
  WELL_RANGE,
  WORLD_H,
  WORLD_W,
  currentTheme,
  type RGB,
} from './config';
import { ORB_RADIUS, type Game, type WispKind } from './game';
import { clamp } from './math';
import { P_GLOW } from './particles';
import { BACKGROUND_FS, BLUR_FS, BRIGHT_FS, COMPOSITE_FS, FULLSCREEN_VS, SPRITE_FS, SPRITE_VS, TERRAIN_FS, TERRAIN_VS } from './shaders';

const K_GLOW = 0;
const K_BALL = 1;
const K_WISP = 2;
const K_DROP = 3;
const K_RING = 4;
const K_DOT = 6;
const K_TURRET = 7;
const K_BAR = 9;
const K_WELL = 10;
const K_TOKEN = 11; // pickup badge: rounded diamond
const K_CHIP = 12; // bay ink pool chip: soft living liquid dome

// launcher geometry (world units)
const TURRET_R = 27;

const FLOATS = 16;
const PEG_GLOW: Readonly<RGB> = [0.5, 0.6, 1.0];
const GOLD: Readonly<RGB> = [1.0, 0.82, 0.35];
// Inert things share one steel family in the dark (gold belongs to pickup
// tokens, ink hues to wisps); on paper they're graphite.
const BUMPER: Readonly<RGB> = [0.72, 0.76, 0.86];
const SPINNER_CORE: Readonly<RGB> = [0.45, 0.95, 1.0];
const WELL_COLOR: Readonly<RGB> = [0.85, 0.35, 1.0];
const ICE: Readonly<RGB> = [0.7, 0.9, 1.0];
// Wisps wear an ink colour; their kind shows in their shape and the colour of their motes.
const WISP_NEUTRAL: Readonly<RGB> = [0.35, 0.55, 1.0];
/** Power-orb token face: pale gold, a hue no ink colour uses. */
const TOKEN: Readonly<RGB> = [1.0, 0.84, 0.45];

/** On paper, obstacles are graphite so the only hues on the board are inks (colour = rule). */
function graphite(c: Readonly<RGB>): RGB {
  const l = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  return [l * 0.92 + c[0] * 0.08, l * 0.92 + c[1] * 0.08, l * 0.92 + c[2] * 0.08];
}
function paletteAt(idx: number | undefined): RGB {
  return (idx !== undefined ? PALETTE[idx] : undefined) ?? PALETTE[0]!;
}
const BUMPER_L = graphite(BUMPER);
const PEG_GLOW_L = graphite(PEG_GLOW);
const SPINNER_L = graphite(SPINNER_CORE);
const WELL_L = graphite(WELL_COLOR);

// Hoisted per-frame color & loop constants (avoid GC churn in hot render loops)
const PEG_BALL_D = [0.55, 0.6, 0.85] as const;
const PEG_BALL_L = [0.5, 0.5, 0.52] as const;
const DRIFT_BALL_D = [0.62, 0.66, 0.74] as const;
const DRIFT_BALL_L = [0.62, 0.62, 0.64] as const;
const ORBIT_DOT_D = [0.7, 0.74, 0.85] as const;
const ORBIT_DOT_L = [0.7, 0.7, 0.72] as const;
const DUST_D = [0.5, 0.56, 0.75] as const;
const DUST_L = [0.5, 0.48, 0.46] as const;
const SIDES_BOTH = [-1, 1] as const;
const SIDES_ONE = [1] as const;

// Precomputed capsule segments (mx, my, dx, dy, halfLen) for unit triangle & quickdry bolt
interface Seg {
  readonly mx: number;
  readonly my: number;
  readonly dx: number;
  readonly dy: number;
  readonly halfLen: number;
}
function makeSeg(ax: number, ay: number, bx: number, by: number): Seg {
  const vx = bx - ax;
  const vy = by - ay;
  const len = Math.hypot(vx, vy) || 1;
  return { mx: (ax + bx) * 0.5, my: (ay + by) * 0.5, dx: vx / len, dy: vy / len, halfLen: len * 0.5 };
}
const TRI_SEGS: readonly Seg[] = [makeSeg(0, -0.92, -0.86, 0.62), makeSeg(-0.86, 0.62, 0.86, 0.62), makeSeg(0.86, 0.62, 0, -0.92)];
const QUICKDRY_SEGS: readonly Seg[] = [
  makeSeg(0.14, -0.34, -0.18, 0.02),
  makeSeg(-0.18, 0.02, 0.16, 0.02),
  makeSeg(0.16, 0.02, -0.14, 0.36),
];
const BLOT_DOTS: readonly (readonly [number, number, number])[] = [
  [0, 0, 0.17],
  [-0.22, -0.17, 0.095],
  [0.24, -0.11, 0.08],
  [0.17, 0.21, 0.105],
  [-0.2, 0.18, 0.075],
];

const WISP_STYLE: Record<WispKind, number> = { normal: 0, hunter: 1, eater: 2 };
const MAX_SPRITES = 6000;
const HUD_TOP = 72; // css px reserved for the HUD bar

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

interface Prog {
  name: string;
  p: WebGLProgram;
  u: Uniforms;
}

/** The phone's top safe-area inset in CSS px (0 on desktop). */
function safeAreaTop(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;padding-top:env(safe-area-inset-top, 0px)';
  document.body.appendChild(probe);
  const v = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return v;
}

export interface View {
  scale: number; // css px per world unit
  offX: number; // css px
  offY: number;
  cssW: number;
  cssH: number;
  dpr: number;
}

/** Bay layout (world units), shared with the pointer hit-tests in main.ts. */
export const LOADED_X = WORLD_W / 2 - 46;
export const NEXT_X = WORLD_W / 2 + 46; // first NEXT chip; the one after sits NEXT_DX further right
export const NEXT_DX = 38;
/** Half-width of the tap-to-swap strip in the middle of the bay. */
export const SWAP_HALF_W = 150;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  view: View = { scale: 1, offX: 0, offY: 0, cssW: 1, cssH: 1, dpr: 1 };
  /** Multiplier on device pixel ratio; lowered automatically on slow GPUs. */
  quality = 1;

  private bg!: Prog;
  private terrain!: Prog;
  private sprite!: Prog;
  private bright!: Prog;
  private blur!: Prog;
  private composite!: Prog;

  private triVao!: WebGLVertexArrayObject;
  private quadVao!: WebGLVertexArrayObject;
  private spriteVao!: WebGLVertexArrayObject;
  private instBuf!: WebGLBuffer;
  private inst = new Float32Array(MAX_SPRITES * FLOATS);
  private count = 0;

  private fieldTex!: WebGLTexture;
  private colorTex!: WebGLTexture;
  private fieldData = new Uint8Array(GW * GH * 4);
  private colorData = new Uint8Array(GW * GH * 4);
  private forceUpload = true;
  private lost = false;

  private scene!: Target;
  private half!: [Target, Target];
  private quarter!: [Target, Target];
  private hdr = false;
  private warnedUniforms = new Set<string>();

  private tint: RGB = [1, 1, 1];
  private prismCol: RGB = [1, 1, 1];
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private shakeScale = this.reducedMotion ? 0.25 : 1;
  private aimPts: number[] = [];
  private aimMarks: number[] = [];
  private aimOpen: number[] = [];
  /** Aim angle the guide is drawn at: eases after the real one, like a brush catching up. */
  private aimShown = NaN;
  /**
   * Whether the aim guide should show: set by the input layer while a finger
   * is down or the mouse is over the board. aimFade eases it in and out.
   */
  aimGuide = true;
  private aimFade = 0;
  private aimFadeT = 0;
  private aimT = 0;
  /** Where the guide's landing blot sits, and when it last re-formed. */
  private blotX = 0;
  private blotY = 0;
  private blotBorn = -10;
  /** Power orbs the aim guide passes through this frame. */
  private aimOrbs = new Set<object>();
  private rippleData = new Float32Array(32);
  private wispData = new Float32Array(30);
  private wellData = new Float32Array(12);
  private charge = 0; // launcher channel fill, 0..1
  /** 0 = the drop at rest (tip along the wall normal), 1 = aiming (tip along the aim). */
  private aimPose = 0;
  // turret body motion: an underdamped lean that wobbles when it starts or
  // stops sliding, and a stiffer squash that a shot or a jolt pumps
  private motionT = 0;
  private mPrevX = NaN;
  private mPrevY = 0;
  private mPrevV = 0;
  private lean = 0;
  private leanV = 0;
  private squash = 0;
  private squashV = 0;
  private lastFiredAt = NaN;
  /** Smoothed slide speed along the wall (world units/s), for the drop's smear. */
  private dropVel = 0;
  /** Launcher drop uniforms: slosh, slide speed (-1..1), size, unused. */
  private dropU = new Float32Array(4);
  /** The ink the drop held before the latest change (rgb) and how far the new one has risen. */
  private dropPrev = new Float32Array(4);
  /** The next ink (rgb, eased toward the queue) and how strongly it tints the drop's base. */
  private dropNext = new Float32Array([0, 0, 0, 0]);
  private inkIdx = -1;
  private inkT0 = -10;
  /** Dust kicked up at the turret's base: kind 0 = scuff, 1 = shot thump. */
  private puffs: { x: number; y: number; t0: number; dx: number; dy: number; kind: number }[] = [];
  private lastT = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
      desynchronized: true,
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.initResources();
      this.lost = false;
    });

    this.initResources();
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    this.shakeScale = on ? 0.25 : 1;
  }

  // ------------------------------------------------------------ setup helpers

  private initResources() {
    const gl = this.gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.warnedUniforms.clear();

    this.bg = this.program('bg', FULLSCREEN_VS, BACKGROUND_FS);
    this.terrain = this.program('terrain', TERRAIN_VS, TERRAIN_FS);
    this.sprite = this.program('sprite', SPRITE_VS, SPRITE_FS);
    this.bright = this.program('bright', FULLSCREEN_VS, BRIGHT_FS);
    this.blur = this.program('blur', FULLSCREEN_VS, BLUR_FS);
    this.composite = this.program('composite', FULLSCREEN_VS, COMPOSITE_FS);

    // fullscreen triangle
    this.triVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.triVao);
    const tb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // unit quad (0..1) for the terrain
    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // instanced sprites
    this.spriteVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.spriteVao);
    const cb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);

    this.fieldTex = this.dataTexture();
    this.colorTex = this.dataTexture();
    // Clear stale FBO handles before resize allocates fresh targets (important after context restore).
    this.scene = undefined!;
    this.half = undefined!;
    this.quarter = undefined!;
    this.forceUpload = true;

    this.resize();
  }

  private program(name: string, vs: string, fs: string): Prog {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').slice(0, 5).join('\n'));
      }
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
    const u: Uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const key = info.name.replace(/\[0\]$/, '');
      u[key] = gl.getUniformLocation(p, info.name);
    }
    return { name, p, u };
  }

  private loc(prog: Prog, name: string): WebGLUniformLocation | null {
    const l = prog.u[name];
    if (l === undefined) {
      if (import.meta.env.DEV) {
        const key = `${prog.name}:${name}`;
        if (!this.warnedUniforms.has(key)) {
          this.warnedUniforms.add(key);
          console.warn(`[renderer] uniform "${name}" not active in "${prog.name}"`);
        }
      }
      return null;
    }
    return l;
  }

  private dataTexture() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GW, GH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private target(w: number, h: number, old?: Target): Target {
    const gl = this.gl;
    if (old) {
      gl.deleteFramebuffer(old.fb);
      gl.deleteTexture(old.tex);
    }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.hdr) {
      // half float targets not renderable after all: fall back to 8-bit
      this.hdr = false;
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(tex);
      return this.target(w, h);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  resize() {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    // keep the pixel count sane on very large displays
    const maxPixels = 4.2e6;
    if (cssW * cssH * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (cssW * cssH));
    dpr *= this.quality;
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';

    const margin = cssW < 500 ? 8 : 20;
    const top = HUD_TOP + safeAreaTop();
    const availW = cssW - margin * 2;
    const availH = cssH - top - margin;
    const scale = Math.min(availW / WORLD_W, availH / WORLD_H);
    this.view = {
      scale,
      offX: (cssW - WORLD_W * scale) / 2,
      // A narrow (phone) screen is width-limited: tuck the board up under the
      // HUD instead of centring it, so the spare height falls below the bay.
      offY: top + (cssW < 500 ? 0 : (availH - WORLD_H * scale) / 2),
      cssW,
      cssH,
      dpr,
    };

    if (this.lost || this.gl.isContextLost()) return;

    this.scene = this.target(w, h, this.scene);
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2);
    const qh = Math.max(1, h >> 2);
    this.half = [this.target(hw, hh, this.half?.[0]), this.target(hw, hh, this.half?.[1])];
    this.quarter = [this.target(qw, qh, this.quarter?.[0]), this.target(qw, qh, this.quarter?.[1])];
  }

  screenToWorld(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const v = this.view;
    return [(clientX - r.left - v.offX) / v.scale, (clientY - r.top - v.offY) / v.scale];
  }

  worldToScreen(x: number, y: number): [number, number] {
    const v = this.view;
    return [v.offX + x * v.scale, v.offY + y * v.scale];
  }

  /**
   * Render one clean frame (with the aim guide hidden) and synchronously copy
   * the arena rectangle to an offscreen 2D canvas to export a PNG Blob.
   */
  capturePainting(game: Game): Promise<Blob | null> {
    if (this.lost || this.gl.isContextLost()) return Promise.resolve(null);
    const prevGuide = this.aimGuide;
    const prevFade = this.aimFade;
    this.aimGuide = false;
    this.aimFade = 0;
    try {
      this.render(game, 0);
    } finally {
      this.aimGuide = prevGuide;
      this.aimFade = prevFade;
    }
    const v = this.view;
    const sx = Math.max(0, Math.round(v.offX * v.dpr));
    const sy = Math.max(0, Math.round(v.offY * v.dpr));
    const sw = Math.min(this.canvas.width - sx, Math.max(1, Math.round(WORLD_W * v.scale * v.dpr)));
    const sh = Math.min(this.canvas.height - sy, Math.max(1, Math.round(ARENA_H * v.scale * v.dpr)));
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    ctx.drawImage(this.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return new Promise<Blob | null>((resolve) => out.toBlob((blob) => resolve(blob), 'image/png'));
  }

  // ------------------------------------------------------------ sprite batch

  private push(
    x: number,
    y: number,
    size: number,
    kind: number,
    r: number,
    g: number,
    b: number,
    a: number,
    dx = 1,
    dy = 0,
    stretch = 0,
    add = 0,
    p0 = 0,
    p1 = 0,
    p2 = 0,
    p3 = 0,
  ) {
    if (this.count >= MAX_SPRITES) return;
    const o = this.count++ * FLOATS;
    const d = this.inst;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = size;
    d[o + 3] = kind;
    d[o + 4] = r;
    d[o + 5] = g;
    d[o + 6] = b;
    d[o + 7] = a;
    d[o + 8] = dx;
    d[o + 9] = dy;
    d[o + 10] = stretch;
    d[o + 11] = add;
    d[o + 12] = p0;
    d[o + 13] = p1;
    d[o + 14] = p2;
    d[o + 15] = p3;
  }

  private paper = false;
  /** Soft additive glow. On paper a glow would read as a dark fog, so it is dropped. */
  private glow(x: number, y: number, size: number, c: Readonly<RGB>, a: number) {
    if (this.paper) return;
    this.push(x, y, size, K_GLOW, c[0], c[1], c[2], a, 1, 0, 0, 1);
  }

  /** Smooth iridescent rainbow colour for Prism ink rings. */
  private prismRgb(t: number, phase = 0): RGB {
    const out = this.prismCol;
    const a = t * 5.5 + phase;
    out[0] = 0.55 + 0.45 * Math.sin(a);
    out[1] = 0.55 + 0.45 * Math.sin(a + 2.094395);
    out[2] = 0.55 + 0.45 * Math.sin(a + 4.18879);
    return out;
  }

  /** Crisp geometric badge matching INK_SHAPES[colorIdx] for colorblind accessibility. */
  private drawColorBadge(x: number, y: number, r: number, colorIdx: number, alpha = 1, onSurface = true) {
    const shape = INK_SHAPES[colorIdx];
    if (!shape) return;
    if (!onSurface) {
      if (this.paper) {
        const c = paletteAt(colorIdx);
        this.push(x, y, r * 1.5, K_DOT, c[0], c[1], c[2], 0.92 * alpha, 1, 0, 0, 0);
      } else {
        this.push(x, y, r * 1.5, K_DOT, 0.06, 0.07, 0.13, 0.85 * alpha, 1, 0, 0, 0);
      }
    } else if (!this.paper) {
      this.push(x, y, r * 1.35, K_DOT, 0.06, 0.06, 0.12, 0.55 * alpha, 1, 0, 0, 0);
    }
    const gv = this.paper ? 0 : 1.25;
    if (shape === 'circle') {
      this.push(x, y, r * 0.95, K_RING, gv, gv, gv, alpha, 1, 0, 0, 0, 0.34);
    } else if (shape === 'triangle') {
      const th = r * 0.21;
      for (const s of TRI_SEGS) {
        this.push(x + s.mx * r, y + s.my * r, th, K_DROP, gv, gv, gv, alpha, s.dx, s.dy, (s.halfLen * r) / th, 0);
      }
    } else if (shape === 'square') {
      this.push(x, y, r * 1.12, K_TOKEN, gv, gv, gv, alpha, Math.SQRT1_2, Math.SQRT1_2, 0, 0, 1);
    } else if (shape === 'diamond') {
      this.push(x, y, r * 1.22, K_TOKEN, gv, gv, gv, alpha, 1, 0, 0, 0, 1);
    } else if (shape === 'cross') {
      const th = r * 0.24;
      this.push(x, y, th, K_DROP, gv, gv, gv, alpha, 1, 0, 2.6, 0);
      this.push(x, y, th, K_DROP, gv, gv, gv, alpha, 0, 1, 2.6, 0);
    }
  }

  private drawSprites(sx: number, sy: number, ox: number, oy: number, t: number) {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.sprite.p);
    gl.uniform2f(this.loc(this.sprite, 'uScale'), sx, sy);
    gl.uniform2f(this.loc(this.sprite, 'uOffset'), ox, oy);
    gl.uniform1f(this.loc(this.sprite, 'uTime'), t);
    gl.uniform1f(this.loc(this.sprite, 'uLight'), currentTheme() === 'light' ? 1 : 0);
    gl.uniform1f(this.loc(this.sprite, 'uReducedMotion'), this.reducedMotion ? 1 : 0);
    const inset = BORDER * CELL;
    gl.uniform4f(this.loc(this.sprite, 'uInner'), inset, inset, WORLD_W - inset, ARENA_H - inset);
    gl.uniform4fv(this.loc(this.sprite, 'uDrop'), this.dropU);
    gl.uniform4fv(this.loc(this.sprite, 'uDropPrev'), this.dropPrev);
    gl.uniform4fv(this.loc(this.sprite, 'uDropNext'), this.dropNext);
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.count * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
  }

  /**
   * Stains left where splash droplets landed: a faint blot with a slightly
   * darker dried rim and a couple of specks flung ahead. Kept quiet on purpose,
   * and they fade further over half a minute.
   */
  private buildStains(game: Game, t: number) {
    const paper = currentTheme() === 'light';
    for (const s of game.stains) {
      const age = t - s.t;
      if (age < 0) continue;
      const k = clamp(age / 0.12, 0, 1);
      const grow = 1 - (1 - k) * (1 - k);
      const a = (paper ? 0.26 : 0.16) * (1 - 0.45 * clamp(age / 30, 0, 1));
      const c = paletteAt(s.color);
      const r = s.r * grow;
      this.push(s.x, s.y, r, K_DOT, c[0], c[1], c[2], a, 1, 0, 0, 0);
      this.push(s.x, s.y, r, K_RING, c[0], c[1], c[2], a * 0.8, 1, 0, 0, 0, 0.25);
      for (let j = 0; j < 2; j++) {
        const h = (s.seed * (7.13 + j * 3.37)) % 1;
        const along = s.r * (1.5 + j * 1.1 + h * 0.8);
        const side = (h - 0.5) * s.r * 0.9;
        const x = s.x + s.dx * along - s.dy * side;
        const y = s.y + s.dy * along + s.dx * side;
        this.push(x, y, s.r * (0.3 - j * 0.08) * grow, K_DOT, c[0], c[1], c[2], a, 1, 0, 0, 0);
      }
    }
  }

  // ------------------------------------------------------------ turret motion

  /**
   * Feel the launcher's slide and shots as body motion. Acceleration along the
   * wall leans the dome against the move (it lags when starting, tips forward
   * and wobbles to rest when stopping); every jolt and shot squashes it into
   * the wall. Visual only: the barrel keeps the true aim.
   */
  private turretMotion(L: Game['launcher'], lx: number, ly: number, t: number) {
    const dt = clamp(t - this.motionT, 0, 0.05);
    this.motionT = t;
    const tx = -L.ny;
    const ty = L.nx;
    if (Number.isNaN(this.lastFiredAt)) this.lastFiredAt = L.firedAt;
    if (dt <= 0) return;
    let v = 0;
    if (Number.isFinite(this.mPrevX)) {
      const mx = lx - this.mPrevX;
      const my = ly - this.mPrevY;
      if (mx * mx + my * my < 80 * 80) v = (mx * tx + my * ty) / dt; // a teleport is not a move
    }
    this.mPrevX = lx;
    this.mPrevY = ly;
    const dv = v - this.mPrevV;
    this.mPrevV = v;
    this.dropVel += (v - this.dropVel) * (1 - Math.exp(-dt * 12));
    const kick = Math.tanh(dv / 350);
    if (Math.abs(kick) > 0.02) {
      this.leanV -= 2.7 * kick;
      this.squashV -= 2.2 * Math.abs(kick);
      const last = this.puffs[this.puffs.length - 1]?.t0 ?? -1;
      if (Math.abs(kick) > 0.18 && t - last > 0.15) {
        const s = -Math.sign(dv); // dust flies against the change: behind on a start, ahead on a stop
        this.puffs.push({ x: lx, y: ly, t0: t, dx: s * tx, dy: s * ty, kind: 0 });
      }
    }
    if (L.firedAt !== this.lastFiredAt) {
      this.lastFiredAt = L.firedAt;
      this.squashV -= 10;
      this.puffs.push({ x: lx, y: ly, t0: t, dx: tx, dy: ty, kind: 1 });
    }
    // semi-implicit springs: stable at the 0.05 s frames the debug stepper uses
    const k1 = 170;
    this.leanV += (-k1 * this.lean - 2 * 0.3 * Math.sqrt(k1) * this.leanV) * dt;
    this.lean = clamp(this.lean + this.leanV * dt, -0.35, 0.35);
    const k2 = 420;
    this.squashV += (-k2 * this.squash - 2 * 0.35 * Math.sqrt(k2) * this.squashV) * dt;
    this.squash = clamp(this.squash + this.squashV * dt, -0.6, 0.6);
  }

  /** Dust puffs from slides and the ring of a shot's thump, drawn at the wall. */
  private drawPuffs(L: Game['launcher'], cur: Readonly<RGB>, t: number) {
    const dust = this.paper ? DUST_L : DUST_D;
    const nx = L.nx;
    const ny = L.ny;
    let keep = 0;
    for (const p of this.puffs) {
      const age = t - p.t0;
      if (age < 0 || age > 0.5) continue;
      this.puffs[keep++] = p;
      const e = age / 0.5;
      const out = 1 - Math.pow(1 - e, 3);
      const fade = (1 - e) * (1 - e);
      const bx = p.x - nx * 10; // the base sits a little into the wall
      const by = p.y - ny * 10;
      if (p.kind === 1) {
        this.push(bx + nx * 4, by + ny * 4, 14 + 26 * out, K_RING, cur[0] * 1.3, cur[1] * 1.3, cur[2] * 1.3, 0.6 * fade, 1, 0, 0, 1, 0.12);
      }
      const sides = p.kind === 1 ? SIDES_BOTH : SIDES_ONE;
      for (const sd of sides) {
        for (let i = 0; i < 3; i++) {
          const along = (TURRET_R * 0.7 + 26 * out * (0.6 + i * 0.35)) * sd;
          const up = (3 + 10 * out * (0.5 + i * 0.4)) * (i === 1 ? 1.4 : 1);
          const x = bx + p.dx * along + nx * up;
          const y = by + p.dy * along + ny * up;
          this.push(x, y, (4.5 - i * 0.8) * (1 - 0.5 * e) + 1.5 * out, K_DOT, dust[0], dust[1], dust[2], 0.55 * fade, 1, 0, 0, 1);
        }
      }
    }
    this.puffs.length = keep;
  }

  // ------------------------------------------------------------ aim guide

  /**
   * Predict the shot along an eased copy of the aim angle, so the guide trails
   * the pointer like a brush catching up instead of snapping to every jitter.
   * The lag is ~40 ms (90% caught up in ~90 ms), so the guide settles before a shot lands.
   */
  private predictEased(game: Game, t: number) {
    const L = game.launcher;
    const dt = clamp(t - this.aimT, 0, 0.1);
    this.aimT = t;
    if (!Number.isFinite(this.aimShown)) {
      this.aimShown = L.angle;
    } else {
      let d = L.angle - this.aimShown;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.aimShown += Math.abs(d) < 1e-4 ? d : d * (1 - Math.exp(-dt * 26));
    }
    const real = L.angle;
    L.angle = this.aimShown;
    game.predict(this.aimPts, this.aimMarks, this.aimOpen);
    L.angle = real;
  }

  /** The path as a trickle of ink: uneven beads that flow forward and meander a little. */
  private drawAimTrail(pts: number[], open: number[], cur: Readonly<RGB>, t: number) {
    const SP = 16; // Game.predict's sample spacing
    const flow = (t * 46) % SP;
    const r = cur[0] * 1.5;
    const g = cur[1] * 1.5;
    const b = cur[2] * 1.5;
    for (let i = 0; i + 5 < pts.length; i += 3) {
      const ax = pts[i]!;
      const ay = pts[i + 1]!;
      const sx = pts[i + 3]! - ax;
      const sy = pts[i + 4]! - ay;
      const len = Math.hypot(sx, sy) || 1;
      const k = flow / SP;
      const d = pts[i + 2]! + flow;
      // a gentle sideways meander that grows with distance from the muzzle
      const amp = Math.min(2.6, d / 260);
      const w = Math.sin(d * 0.021 - t * 2.1) * 0.6 + Math.sin(d * 0.053 + t * 1.3 + 1.7) * 0.4;
      const x = ax + sx * k - (sy / len) * amp * w;
      const y = ay + sy * k + (sx / len) * amp * w;
      // surface tension: the trickle gathers into uneven beads that travel along it
      const bead = 0.5 + 0.5 * (Math.sin(d * 0.09 - t * 3.2) * 0.55 + Math.sin(d * 0.031 + t * 1.1 + 0.6) * 0.45);
      const fade = clamp(1.15 - d / 2400, 0.3, 1);
      const swell = clamp(d / 40, 0.15, 1); // beads swell out of the muzzle
      const size = (2.3 + bead * 2.5) * swell * (0.75 + 0.25 * fade);
      const idx = i / 3;
      const inOpen = idx < open.length ? open[idx] !== 0 : true;
      if (!inOpen) {
        // Tunneling through solid territory: draw high-contrast beads so the path stays unmistakable.
        if (this.paper) {
          this.push(x, y, size * 1.32, K_DOT, 0.85, 0.85, 0.9, 0.85 * fade, 1, 0, 0, 0);
          this.push(x, y, size * 0.85, K_DOT, 0, 0, 0, 0.95 * fade, 1, 0, 0, 0);
        } else {
          this.push(x, y, size * 1.18, K_DOT, 0.16, 0.16, 0.22, 0.65 * fade, 1, 0, 0, 0);
          this.push(x, y, size * 0.88, K_DOT, 1.35, 1.35, 1.4, 0.92 * fade, 1, 0, 0, 1);
        }
      } else {
        this.push(x, y, size, K_DOT, r, g, b, (0.7 + 0.3 * bead) * fade, 1, 0, 0, 1);
        if (bead > 0.92) this.glow(x, y, 11, cur, 0.28 * fade);
      }
    }
  }

  /** Bounce and peg hits ripple like drops on water; the landing point is a living blot. */
  private drawAimMarks(m: number[], cur: Readonly<RGB>, t: number) {
    let n = 0;
    for (let i = 0; i + 2 < m.length; i += 3) {
      const x = m[i]!;
      const y = m[i + 1]!;
      const kind = m[i + 2]!;
      if (kind === 2) {
        this.drawBlot(x, y, cur, t);
        continue;
      }
      const wall = kind === 1;
      for (let j = 0; j < 2; j++) {
        const ph = (t * 0.85 + n * 0.37 + j * 0.5) % 1;
        const rad = (wall ? 5 : 4) + ph * (wall ? 20 : 12);
        const a = (1 - ph) * (wall ? 0.95 : 0.6);
        this.push(x, y, rad, K_RING, cur[0] * 1.4, cur[1] * 1.4, cur[2] * 1.4, a, 1, 0, 0, 1, 0.2 + 0.14 * (1 - ph));
      }
      this.push(x, y, wall ? 3.4 : 2.6, K_DOT, cur[0] * 1.5, cur[1] * 1.5, cur[2] * 1.5, 0.9, 1, 0, 0, 1);
      n++;
    }
  }

  /** Where the ink will land: a core blot with satellite droplets that creep and breathe. */
  private drawBlot(x: number, y: number, cur: Readonly<RGB>, t: number) {
    // a big jump (the aim swung onto another wall) re-forms the splat
    if (Math.hypot(x - this.blotX, y - this.blotY) > 40 && t - this.blotBorn > 0.2) this.blotBorn = t;
    this.blotX = x;
    this.blotY = y;
    const k = clamp((t - this.blotBorn) / 0.3, 0, 1);
    const pop = k < 1 ? 1 - Math.pow(1 - k, 3) * Math.cos(k * 7) : 1; // elastic re-form
    const breathe = 1 + 0.06 * Math.sin(t * 2.4) + 0.04 * Math.sin(t * 3.7 + 1.3);
    const r = cur[0] * 1.5;
    const g = cur[1] * 1.5;
    const b = cur[2] * 1.5;
    this.push(x, y, 9 * pop * breathe, K_DOT, r, g, b, 0.95, 1, 0, 0, 1);
    for (let j = 0; j < 7; j++) {
      const ang = j * 1.45 + 0.35 * Math.sin(t * 0.6 + j * 2.1);
      const rad = (12 + 3.5 * Math.sin(t * 1.1 + j * 1.9)) * pop;
      const s = (2.2 + 1.8 * (0.5 + 0.5 * Math.sin(t * 1.5 + j * 2.7))) * pop;
      this.push(x + Math.cos(ang) * rad, y + Math.sin(ang) * rad, s, K_DOT, r, g, b, 0.85, 1, 0, 0, 1);
    }
    this.push(x, y, (18 + 2 * Math.sin(t * 2.4)) * pop, K_RING, cur[0] * 1.2, cur[1] * 1.2, cur[2] * 1.2, 0.45, 1, 0, 0, 1, 0.12);
    this.glow(x, y, 30 * pop, cur, 0.45);
  }

  /**
   * A wisp's face, front-on: two eyes side by side whose pupils look where
   * it's heading (a hunter's heading is its chase, so it glares at the ink).
   * Hunters get angry brows. Pop-locked wisps widen their eyes with tiny startled
   * trembling pupils.
   */
  private eyes(w: Game['wisps'][number], x: number, y: number, r: number, t: number, panicked = false) {
    const sp = Math.hypot(w.vx, w.vy) || 1;
    const hx = w.vx / sp;
    const hy = w.vy / sp;
    const blink = panicked ? 1 : Math.sin(t * 0.9 + w.seed * 7) > 0.985 ? 0.25 : 1;
    const er = r * (panicked ? 0.58 : 0.5);
    // Paper: white eyes with dark pupils. Dark: dark eyes cut into the lit
    // body, with a small bright glint as the "pupil" (white eyes on a glowing
    // body bloomed away to nothing).
    const pr = er * (panicked ? (this.paper ? 0.34 : 0.28) : this.paper ? 0.58 : 0.42);
    const white = this.paper ? 0 : 0.02;
    const pupil = this.paper ? 1 : 1.1;
    const brow = this.paper ? 1 : 0.02;
    const jitterScale = panicked && !this.reducedMotion ? r * 0.09 : 0;
    const jx = jitterScale ? Math.sin(t * 43 + w.seed * 13) * jitterScale : 0;
    const jy = jitterScale ? Math.cos(t * 37 + w.seed * 19) * jitterScale : 0;
    for (const side of SIDES_BOTH) {
      const ex = x + side * r * 0.47 + hx * r * 0.08;
      const ey = y - r * 0.12 + hy * r * 0.08;
      this.push(ex, ey, er, K_DOT, white, white, white, 1, 1, 0, 0, 0);
      this.push(ex + hx * er * 0.36 + jx, ey + hy * er * 0.36 + jy, pr * blink, K_DOT, pupil, pupil, pupil, 1, 1, 0, 0, 0);
      if (w.kind === 'hunter') {
        // brow: a short stroke above each eye, slanting down toward the middle
        const ang = side * -0.5;
        this.push(ex - side * er * 0.1, ey - er * 1.2, er * 0.24, K_DROP, brow, brow, brow, 1, Math.cos(ang), Math.sin(ang), 2.8);
      }
    }
  }

  /** Paper only: a small pencil-grey shadow offset down and right, drawn under an object. */
  private shade(x: number, y: number, r: number) {
    if (!this.paper) return;
    this.push(x + r * 0.16, y + r * 0.22, r * 1.02, K_DOT, 0.4, 0.4, 0.42, 0.28, 1, 0, 0, 1);
  }

  // ------------------------------------------------------------ frame

  render(game: Game, alpha: number) {
    if (this.lost || this.gl.isContextLost()) return;
    const gl = this.gl;
    const t = game.t + (game.paused ? 0 : alpha * STEP);
    const v = this.view;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const theme = currentTheme();
    const light = theme === 'light';
    const lightF = light ? 1 : 0;
    const reducedF = this.reducedMotion ? 1 : 0;

    // world -> clip transform, with screen shake
    const tr = game.trauma * game.trauma * this.shakeScale;
    const shX = tr * 13 * (Math.sin(t * 47.3) * 0.6 + Math.sin(t * 29.7 + 1.3) * 0.4);
    const shY = tr * 13 * (Math.sin(t * 41.1 + 2.1) * 0.6 + Math.sin(t * 33.9 + 0.4) * 0.4);
    const sx = (2 * v.scale * v.dpr) / W;
    const sy = (-2 * v.scale * v.dpr) / H;
    const ox = (2 * (v.offX + shX * v.scale) * v.dpr) / W - 1;
    const oy = 1 - (2 * (v.offY + shY * v.scale) * v.dpr) / H;

    // ripples, wisps & gravity wells for shaders
    const rd = this.rippleData;
    const r0 = Math.max(0, game.ripples.length - 8);
    let rippleCount = 0;
    for (let i = r0, o = 0; i < game.ripples.length; i++, o += 4) {
      const r = game.ripples[i]!;
      rd[o] = r.x;
      rd[o + 1] = r.y;
      rd[o + 2] = r.t0;
      rd[o + 3] = r.amp;
      rippleCount++;
    }
    const wd = this.wispData;
    const wispCount = Math.min(10, game.wisps.length);
    for (let i = 0, o = 0; i < wispCount; i++, o += 3) {
      const w = game.wisps[i]!;
      wd[o] = w.px + (w.x - w.px) * alpha;
      wd[o + 1] = w.py + (w.y - w.py) * alpha;
      wd[o + 2] = clamp((t - w.born) / 0.4, 0, 1) * (0.6 + w.hot);
    }
    const gwd = this.wellData;
    let wellCount = 0;
    for (const w of game.wells) {
      if (w.popped || wellCount >= 4) continue;
      const b = clamp((t - w.born) / 0.6, 0, 1);
      if (b <= 0) continue;
      const o = wellCount * 3;
      gwd[o] = w.x;
      gwd[o + 1] = w.y;
      gwd[o + 2] = b;
      wellCount++;
    }

    // upload territory only when dirty/animating/theme-changed
    if (this.forceUpload || game.grid.needsPack(t, theme)) {
      game.grid.pack(t, this.fieldData, this.colorData, theme, game.cureTime());
      gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RGBA, gl.UNSIGNED_BYTE, this.fieldData);
      gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RGBA, gl.UNSIGNED_BYTE, this.colorData);
      this.forceUpload = false;
    }

    // ---- scene pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fb);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);

    // background
    gl.useProgram(this.bg.p);
    gl.uniform2f(this.loc(this.bg, 'uScale'), sx, sy);
    gl.uniform2f(this.loc(this.bg, 'uOffset'), ox, oy);
    gl.uniform1f(this.loc(this.bg, 'uTime'), t);
    gl.uniform2f(this.loc(this.bg, 'uArena'), WORLD_W, ARENA_H);
    gl.uniform1f(this.loc(this.bg, 'uBayH'), BAY_H);
    gl.uniform1f(this.loc(this.bg, 'uPx'), 1 / (v.scale * v.dpr));
    gl.uniform4fv(this.loc(this.bg, 'uRipples'), this.rippleData);
    gl.uniform1i(this.loc(this.bg, 'uRippleCount'), rippleCount);
    gl.uniform3fv(this.loc(this.bg, 'uWisps'), this.wispData);
    gl.uniform1i(this.loc(this.bg, 'uWispCount'), wispCount);
    gl.uniform3fv(this.loc(this.bg, 'uWells'), this.wellData);
    gl.uniform1i(this.loc(this.bg, 'uWellCount'), wellCount);
    gl.uniform1f(this.loc(this.bg, 'uLight'), lightF);
    gl.uniform1f(this.loc(this.bg, 'uReducedMotion'), reducedF);
    gl.bindVertexArray(this.triVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // splash stains sit on the page under the territory, so new ink covers them
    if (game.stains.length > 0) {
      this.count = 0;
      this.buildStains(game, t);
      this.drawSprites(sx, sy, ox, oy, t);
    }

    // territory
    gl.useProgram(this.terrain.p);
    gl.uniform2f(this.loc(this.terrain, 'uScale'), sx, sy);
    gl.uniform2f(this.loc(this.terrain, 'uOffset'), ox, oy);
    gl.uniform2f(this.loc(this.terrain, 'uArena'), WORLD_W, ARENA_H);
    gl.uniform2f(this.loc(this.terrain, 'uGrid'), GW, GH);
    gl.uniform1f(this.loc(this.terrain, 'uCell'), CELL);
    gl.uniform1f(this.loc(this.terrain, 'uTime'), t);
    gl.uniform3f(this.loc(this.terrain, 'uWipe'), WORLD_W / 2, ARENA_H / 2, game.wipeRadius);
    gl.uniform1f(this.loc(this.terrain, 'uHard'), game.shot && game.shot.hard ? 1 : 0);
    gl.uniform1f(this.loc(this.terrain, 'uLight'), lightF);
    gl.uniform1f(this.loc(this.terrain, 'uReducedMotion'), reducedF);
    gl.uniform1f(this.loc(this.terrain, 'uBouncy'), game.spec.wallBounces > 0 ? 1 : 0);
    gl.uniform3f(this.loc(this.terrain, 'uWallHit'), game.wallHit.x, game.wallHit.y, Math.min(10, t - game.wallHit.t));
    gl.uniform4fv(this.loc(this.terrain, 'uRipples'), this.rippleData);
    gl.uniform1i(this.loc(this.terrain, 'uRippleCount'), rippleCount);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.uniform1i(this.loc(this.terrain, 'uField'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    gl.uniform1i(this.loc(this.terrain, 'uColor'), 1);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);

    // sprites
    this.count = 0;
    this.buildSprites(game, alpha, t);
    this.drawSprites(sx, sy, ox, oy, t);
    gl.disable(gl.BLEND);

    // ---- bloom (skipped completely in Light / paper theme)
    gl.bindVertexArray(this.triVao);
    const [hA, hB] = this.half;
    const [qA, qB] = this.quarter;
    if (!light) {
      this.pass(this.bright, hA, this.scene.tex, (p) => this.gl.uniform2f(this.loc(p, 'uTexel'), 0.5 / W, 0.5 / H));
      this.pass(this.blur, hB, hA.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 1 / hA.w, 0));
      this.pass(this.blur, hA, hB.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 0, 1 / hA.h));
      this.pass(this.blur, qA, hA.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 1.5 / hA.w, 0));
      this.pass(this.blur, qB, qA.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 0, 1.5 / qA.h));
      this.pass(this.blur, qA, qB.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 2.5 / qA.w, 0));
      this.pass(this.blur, qB, qA.tex, (p) => this.gl.uniform2f(this.loc(p, 'uDir'), 0, 2.5 / qA.h));
    }

    // ---- composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.composite.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(this.loc(this.composite, 'uScene'), 0);
    if (!light) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, hA.tex);
      gl.uniform1i(this.loc(this.composite, 'uBloom'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, qB.tex);
      gl.uniform1i(this.loc(this.composite, 'uBloom2'), 2);
    }
    gl.uniform1f(this.loc(this.composite, 'uTime'), t);
    const flash = game.phase === 'clearing' ? Math.max(0, 0.18 - game.phaseTime * 0.25) : 0;
    gl.uniform1f(this.loc(this.composite, 'uFlash'), flash);
    gl.uniform1f(this.loc(this.composite, 'uFreeze'), clamp((game.freezeUntil - t) / 0.6, 0, 1) * 0.85);
    gl.uniform1f(this.loc(this.composite, 'uLight'), lightF);
    gl.uniform3f(this.loc(this.composite, 'uPaper'), PAPER[0], PAPER[1], PAPER[2]);
    gl.uniform1f(this.loc(this.composite, 'uInkDepth'), INK_DEPTH);
    gl.uniform1f(this.loc(this.composite, 'uInkDensity'), INK_DENSITY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  private pass(prog: Prog, dst: Target, src: WebGLTexture, set: (p: Prog) => void) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.loc(prog, 'uTex'), 0);
    gl.uniform2f(this.loc(prog, 'uScale'), 1, 1);
    gl.uniform2f(this.loc(prog, 'uOffset'), 0, 0);
    set(prog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private buildSprites(game: Game, alpha: number, t: number) {
    this.aimOrbs.clear();
    const paper = currentTheme() === 'light';
    this.paper = paper;
    const colorblind = game.save.data.settings.colorblind;
    const bumper = paper ? BUMPER_L : BUMPER;
    const pegGlow = paper ? PEG_GLOW_L : PEG_GLOW;
    const spinner = paper ? SPINNER_L : SPINNER_CORE;
    const well = paper ? WELL_L : WELL_COLOR;
    const pegBall = paper ? PEG_BALL_L : PEG_BALL_D;
    const driftBall = paper ? DRIFT_BALL_L : DRIFT_BALL_D;
    const orbitDot = paper ? ORBIT_DOT_L : ORBIT_DOT_D;
    const L = game.launcher;
    const cur = paletteAt(game.queue[0]);
    const playing = game.phase === 'playing' || game.phase === 'title';

    // ---- aiming guide
    const fdt = clamp(t - this.aimFadeT, 0, 0.1);
    this.aimFadeT = t;
    const want = this.aimGuide && playing && !game.shot && !game.wipe && game.phase === 'playing';
    this.aimFade = want ? Math.min(1, this.aimFade + fdt / 0.12) : Math.max(0, this.aimFade - fdt / 0.2);
    if (this.aimFade > 0 && playing && !game.shot && !game.wipe && game.phase === 'playing') {
      const from = this.count;
      this.predictEased(game, t);
      const pts = this.aimPts;
      // power orbs on the path: the shot will collect them, so ring them
      const reach = ORB_RADIUS + SHOT_RADIUS + 4;
      for (const o of game.orbs) {
        if (o.claimAt >= 0) continue;
        for (let i = 0; i + 1 < pts.length; i += 3) {
          if ((pts[i]! - o.x) ** 2 + (pts[i + 1]! - o.y) ** 2 < reach * reach) {
            this.aimOrbs.add(o);
            break;
          }
        }
      }
      this.drawAimTrail(pts, this.aimOpen, cur, t);
      this.drawAimMarks(this.aimMarks, cur, t);
      if (this.aimFade < 1) {
        const k = this.aimFade * this.aimFade * (3 - 2 * this.aimFade);
        for (let i = from; i < this.count; i++) this.inst[i * FLOATS + 7] = this.inst[i * FLOATS + 7]! * k;
      }
    } else {
      this.aimFade = 0;
      this.aimShown = NaN; // next time the guide appears it starts on the real aim
    }

    // ---- pegs
    for (const p of game.pegs) {
      if (p.popped) continue;
      const b = clamp((t - p.born) / 0.5, 0, 1);
      if (b <= 0) continue;
      const pop = b < 1 ? 1 - Math.pow(1 - b, 3) * Math.cos(b * 9) : 1; // elastic pop-in
      const x = p.px + (p.x - p.px) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      let s = p.r * pop * (1 + p.wob * 0.08);
      let warn = 0;
      if (p.absorbedAt >= 0) {
        const k = clamp(1 - (p.absorbedAt - t) / 0.4, 0, 1);
        s *= 1 + k * 0.3;
        warn = k;
      }
      const drift = p.orbitR > 0;
      if (drift && p.absorbedAt < 0) {
        // faint dotted orbit so bounces can be timed
        for (let k = 0; k < 28; k++) {
          const a = (k / 28) * Math.PI * 2 + t * 0.15;
          this.push(
            p.ox + Math.cos(a) * p.orbitR,
            p.oy + Math.sin(a) * p.orbitR * 0.6,
            1.8,
            K_DOT,
            orbitDot[0],
            orbitDot[1],
            orbitDot[2],
            0.45 * b,
            1,
            0,
            0,
            1,
          );
        }
      }
      this.shade(x, y, s * (p.bumper ? 1.1 : 1));
      if (p.bumper) {
        // studded gold bumper; the halo ring jumps out when struck
        this.glow(x, y, s * 3.2, bumper, p.flash * 0.8 + warn * 0.5); // inert: glows only when struck
        const ringR = s * (1.28 + p.flash * 0.45);
        this.push(x, y, ringR, K_RING, bumper[0] * 1.4, bumper[1] * 1.4, bumper[2] * 1.4, (0.35 + p.flash * 0.6) * b, 1, 0, 0, 1, 0.1);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + t * 0.6;
          this.push(
            x + Math.cos(a) * s * 1.06,
            y + Math.sin(a) * s * 1.06,
            1.9,
            K_DOT,
            bumper[0] * 1.4,
            bumper[1] * 1.4,
            bumper[2] * 1.4,
            0.9 * b,
            1,
            0,
            0,
            1,
          );
        }
        this.push(x, y, s, K_BALL, bumper[0] * 0.9, bumper[1] * 0.9, bumper[2] * 0.9, 1, 1, 0, 0, 0, p.flash * 0.8 + warn);
        continue;
      }
      this.glow(x, y, s * 2.6, pegGlow, p.flash * 0.6 + warn * 0.5);
      if (drift) this.push(x, y, s, K_BALL, driftBall[0], driftBall[1], driftBall[2], 1, 1, 0, 0, 0, p.flash + warn);
      else this.push(x, y, s, K_BALL, pegBall[0], pegBall[1], pegBall[2], 1, 1, 0, 0, 0, p.flash + warn);
    }

    // ---- gravity wells
    for (const w of game.wells) {
      if (w.popped) continue;
      const b = clamp((t - w.born) / 0.6, 0, 1);
      if (b <= 0) continue;
      let k = 0;
      if (w.absorbedAt >= 0) k = clamp(1 - (w.absorbedAt - t) / 0.4, 0, 1);
      const size = 52 * (1 - Math.pow(1 - b, 3)) * (1 + k * 0.3);
      // faint dotted horizon of its pull
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2 - t * 0.25 + w.seed;
        this.push(
          w.x + Math.cos(a) * WELL_RANGE * 0.62,
          w.y + Math.sin(a) * WELL_RANGE * 0.62,
          1.4,
          K_DOT,
          well[0] * 0.88,
          well[1] * 1.14,
          well[2],
          0.28 * b,
          1,
          0,
          0,
          1,
        );
      }
      this.glow(w.x, w.y, size * 2.2, well, 0.3 + w.flash * 0.5 + k * 0.4);
      this.push(w.x, w.y, size, K_WELL, well[0], well[1], well[2], 1, 1, 0, 0, 0, w.flash + k, WELL_CORE / size);
    }

    // ---- spinners
    for (const sp of game.spinners) {
      if (sp.popped) continue;
      const b = clamp((t - sp.born) / 0.5, 0, 1);
      if (b <= 0) continue;
      const pop = b < 1 ? 1 - Math.pow(1 - b, 3) * Math.cos(b * 9) : 1;
      let k = 0;
      if (sp.absorbedAt >= 0) k = clamp(1 - (sp.absorbedAt - t) / 0.4, 0, 1);
      const a = sp.pa + (sp.angle - sp.pa) * alpha;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const len = sp.len * pop;
      this.glow(sp.x + ux * len, sp.y + uy * len, 26, spinner, sp.flash * 0.5);
      this.glow(sp.x - ux * len, sp.y - uy * len, 26, spinner, sp.flash * 0.5);
      this.glow(sp.x, sp.y, len * 1.6, spinner, sp.flash * 0.3 + k * 0.4);
      const th = SPINNER_THICK * (1 + k * 0.3);
      this.push(sp.x, sp.y, th, K_BAR, spinner[0], spinner[1], spinner[2], 1, ux, uy, len / th, 0, sp.flash + k);
    }

    // ---- power orbs
    const onPath = this.aimOrbs;
    for (const o of game.orbs) {
      const b = clamp((t - o.born) / 0.5, 0, 1);
      if (b <= 0) continue;
      const pop = b < 1 ? 1 - Math.pow(1 - b, 3) * Math.cos(b * 9) : 1;
      const x = o.px + (o.x - o.px) * alpha;
      const y = o.py + (o.y - o.py) * alpha;
      let s = ORB_RADIUS * pop * (1 + 0.06 * Math.sin(t * 4 + o.seed));
      let a = 1;
      if (o.claimAt >= 0) {
        const k = clamp(1 - (o.claimAt - t) / 0.4, 0, 1);
        s *= 1 + k * 0.6;
        a = 1 - k * 0.5;
      }
      // Pickups read as tokens, not creatures: a pale-gold rounded diamond
      // (a colour no ink uses) that bobs gently, with a line icon inside.
      const by = y + Math.sin(t * 2.2 + o.seed) * 2.5;
      const ts = s * 1.9;
      this.shade(x, by, ts * 0.85);
      this.glow(x, by, ts * 3, TOKEN, (0.35 + 0.15 * Math.sin(t * 3 + o.seed)) * a);
      if (o.kind === 'prism') {
        const pr = this.prismRgb(t, o.seed);
        this.push(x, by, ts * 1.02, K_RING, pr[0] * 1.3, pr[1] * 1.3, pr[2] * 1.3, 0.72 * a, 1, 0, 0, 1, 0.12);
      }
      if (onPath.has(o)) {
        // the aim guide runs through it: a pulsing ring says "this shot collects it"
        const p = 0.5 + 0.5 * Math.sin(t * 7);
        this.push(x, by, ts * (1.05 + 0.12 * p), K_RING, TOKEN[0] * 1.3, TOKEN[1] * 1.3, TOKEN[2] * 1.3, 0.85, 1, 0, 0, 1, 0.14);
      }
      this.push(x, by, ts, K_TOKEN, TOKEN[0], TOKEN[1], TOKEN[2], a);
      // the icon is a white glyph on the gold face in both themes
      const ic = this.paper ? 0 : 1.15; // white glyph: paper-white on paper (ink density 0)
      const iw = ts * 0.34;
      if (o.kind === 'freeze') {
        // snowflake: three crossed strokes
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI) / 3 + Math.PI / 2;
          this.push(x, by, iw * 0.2, K_DROP, ic, ic, ic, a, Math.cos(ang), Math.sin(ang), 4);
        }
      } else if (o.kind === 'harden') {
        // a small solid diamond
        this.push(x, by, ts * 0.38, K_TOKEN, ic, ic, ic, a, 1, 0, 0, 0, 1);
      } else if (o.kind === 'prism') {
        // radiant star + crisp diamond core
        this.push(x, by, iw * 0.16, K_DROP, ic, ic, ic, a, 1, 0, 4.4);
        this.push(x, by, iw * 0.16, K_DROP, ic, ic, ic, a, 0, 1, 4.4);
        this.push(x, by, iw * 0.14, K_DROP, ic, ic, ic, a, Math.SQRT1_2, Math.SQRT1_2, 3.1);
        this.push(x, by, iw * 0.14, K_DROP, ic, ic, ic, a, Math.SQRT1_2, -Math.SQRT1_2, 3.1);
        this.push(x, by, ts * 0.24, K_TOKEN, ic, ic, ic, a, 1, 0, 0, 0, 1);
      } else if (o.kind === 'quickdry') {
        // sharp lightning bolt
        const th = ts * 0.068;
        for (const seg of QUICKDRY_SEGS) {
          this.push(x + seg.mx * ts, by + seg.my * ts, th, K_DROP, ic, ic, ic, a, seg.dx, seg.dy, (seg.halfLen * ts) / th);
        }
      } else if (o.kind === 'blot') {
        // organic ink splat cluster
        for (const [bx, byOff, br] of BLOT_DOTS) {
          this.push(x + bx * ts, by + byOff * ts, br * ts, K_DOT, ic, ic, ic, a, 1, 0, 0, 0);
        }
      } else {
        // +1 drop
        this.push(x, by + ts * 0.06, ts * 0.26, K_DROP, ic, ic, ic, a, 0, -1, 0.5);
      }
    }

    // ---- particles
    const P = game.particles;
    for (let i = 0; i < P.count; i++) {
      const life = P.life[i]! / P.maxLife[i]!;
      if (P.kind[i] === P_GLOW) {
        const s = P.size[i]! * (0.4 + 0.6 * life) * 2.2;
        this.push(P.x[i]!, P.y[i]!, s, K_GLOW, P.r[i]! * 1.6, P.g[i]! * 1.6, P.b[i]! * 1.6, life, 1, 0, 0, 1);
      } else {
        const vx = P.vx[i]!;
        const vy = P.vy[i]!;
        const sp = Math.hypot(vx, vy);
        const s = P.size[i]! * Math.min(1, life * 3);
        this.push(P.x[i]!, P.y[i]!, s, K_DROP, P.r[i]!, P.g[i]!, P.b[i]!, 1, vx, vy, Math.min(sp / 220, 1.6));
      }
    }

    // ---- splash droplets in the air: bigger and lifted the higher they are, over a faint shadow
    for (const d of game.drops) {
      const c = paletteAt(d.color);
      const lift = d.z / 60;
      if (this.paper) this.push(d.x + 2, d.y + 2, d.size * 0.9, K_DOT, 0.3, 0.3, 0.32, 0.18 / (1 + lift), 1, 0, 0, 0);
      this.push(d.x, d.y - d.z * 0.35, d.size * (1 + 0.35 * lift), K_DOT, c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, 0.9, 1, 0, 0, 1);
    }

    // ---- wisps
    // the colour that can pop wisps right now: the shot in flight, or the loaded ink
    const popColor = game.shot ? game.shot.color : game.phase === 'playing' ? game.queue[0] : -1;
    const prismPop = game.shot ? game.shot.prism : game.phase === 'playing' && game.prismReady;
    for (const w of game.wisps) {
      const b = clamp((t - w.born) / 0.45, 0, 1);
      if (b <= 0) continue;
      const pop = 1 - Math.pow(1 - b, 3) * Math.cos(b * 8);
      const x = w.px + (w.x - w.px) * alpha;
      const y = w.py + (w.y - w.py) * alpha;
      // drawn a touch larger than the collision radius so the face reads on phones
      let s = ((w.r * 1.12) / 0.42) * pop;
      let sealed = 0;
      if (w.popAt >= 0) {
        const k = clamp(1 - (w.popAt - t) / 0.35, 0, 1);
        s *= 1 + k * 0.5;
        sealed = k;
      }
      const frz = clamp((game.freezeUntil - t) / 0.6, 0, 1) * 0.65;
      const core: Readonly<RGB> = w.color > 0 ? paletteAt(w.color) : WISP_NEUTRAL;
      const tint = this.tint;
      const halo0 = core[0] + (1 - core[0]) * 0.12;
      const halo1 = core[1] + (1 - core[1]) * 0.12;
      const halo2 = core[2] + (1 - core[2]) * 0.12;
      tint[0] = halo0 + (ICE[0] - halo0) * frz;
      tint[1] = halo1 + (ICE[1] - halo1) * frz;
      tint[2] = halo2 + (ICE[2] - halo2) * frz;
      const cr = core[0] + (ICE[0] - core[0]) * frz;
      const cg = core[1] + (ICE[1] - core[1]) * frz;
      const cb = core[2] + (ICE[2] - core[2]) * frz;
      // a locked-on hunter stretches along its velocity, an eater faces its
      // heading (its mouth); otherwise jelly squash
      let dx = w.defX;
      let dy = w.defY;
      let st = w.def;
      if (w.kind === 'eater') {
        dx = w.vx;
        dy = w.vy;
      } else if (w.hunting > 0.05 && Math.abs(w.def) < 0.08) {
        dx = w.vx;
        dy = w.vy;
        st = 0.28 * w.hunting;
      } else if (Math.abs(w.def) < 0.04) {
        // cruising: stretch a touch along the direction of travel
        dx = w.vx;
        dy = w.vy;
        st = Math.min(0.12, Math.hypot(w.vx, w.vy) / 2000);
      }
      const wob = w.kind === 'hunter' ? 1.8 : w.kind === 'eater' ? 0.6 : 1;
      // a small, faint glow only: a big one blurred the face and merged nearby wisps
      this.glow(x, y, s * 1.5, tint, 0.08 + w.hot * 0.5 + sealed * 0.6);
      const locked = game.popPreview.includes(w) && b >= 1 && this.aimFade > 0.5;
      // the shot as aimed would pop this wisp: lock on with a bolder, quicker
      // ring and four ticks that close in and turn, so it reads as "fire now"
      if (locked) {
        const p = 0.5 + 0.5 * Math.sin(t * 9 + w.seed);
        const R = w.r * (2.05 + 0.18 * p);
        this.push(x, y, R, K_RING, core[0] * 1.6, core[1] * 1.6, core[2] * 1.6, 0.95, 1, 0, 0, 1, 0.3);
        const spin = t * 1.6 + w.seed;
        for (let k = 0; k < 4; k++) {
          const a = spin + (k * Math.PI) / 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const d = R + w.r * (0.55 + 0.35 * (1 - p));
          this.push(x + ca * d, y + sa * d, w.r * 0.2, K_DROP, core[0] * 1.4, core[1] * 1.4, core[2] * 1.4, 1, ca, sa, 1.4);
        }
        this.glow(x, y, R * 2.2, core, 0.25 + 0.2 * p);
      } else if ((w.color === popColor || (prismPop && w.color > 0)) && w.popAt < 0 && b >= 1) {
        // a pulsing ring marks wisps the current ink can pop
        const pulse = 0.5 + 0.5 * Math.sin(t * 5 + w.seed);
        this.push(
          x,
          y,
          w.r * (1.9 + 0.3 * pulse),
          K_RING,
          core[0] * 1.5,
          core[1] * 1.5,
          core[2] * 1.5,
          0.75 + 0.25 * pulse,
          1,
          0,
          0,
          1,
          0.2,
        );
      }
      this.push(x, y, s, K_WISP, cr, cg, cb, 1, dx, dy, st, 0, w.seed, wob * (1 - frz * 0.7), w.hot, WISP_STYLE[w.kind]);
      const wr = s * 0.42;
      this.eyes(w, x, y, wr, t, locked || w.popAt >= 0);
      if (colorblind && w.color > 0 && w.popAt < 0) {
        this.drawColorBadge(x, y + wr * 1.25, 5.2 * pop, w.color, b, false);
      }
    }

    // ---- shot
    const sh = game.shot;
    if (sh) {
      const x = sh.px + (sh.x - sh.px) * alpha;
      const y = sh.py + (sh.y - sh.py) * alpha;
      const c = paletteAt(sh.color);
      this.glow(x, y, 26, c, 0.4);
      if (sh.hard) {
        this.glow(x, y, 60, GOLD, 0.6);
        this.push(x, y, SHOT_RADIUS * 1.9, K_RING, 1.3, 1.05, 0.5, 0.9, 1, 0, 0, 1, 0.18);
      }
      if (sh.prism) {
        const p1 = this.prismRgb(t, 0);
        this.glow(x, y, 52, p1, 0.55);
        this.push(
          x,
          y,
          SHOT_RADIUS * (2.15 + 0.2 * Math.sin(t * 10)),
          K_RING,
          p1[0] * 1.4,
          p1[1] * 1.4,
          p1[2] * 1.4,
          0.95,
          1,
          0,
          0,
          1,
          0.22,
        );
        const p2 = this.prismRgb(t, Math.PI);
        this.push(x, y, SHOT_RADIUS * 1.55, K_RING, p2[0] * 1.4, p2[1] * 1.4, p2[2] * 1.4, 0.85, 1, 0, 0, 1, 0.18);
      }
      this.push(x, y, SHOT_RADIUS, K_DROP, c[0], c[1], c[2], 1, sh.vx, sh.vy, 0.9);
    }

    // ---- launcher: a living drop of ink
    const lx0 = L.px + (L.x - L.px) * alpha;
    const ly0 = L.py + (L.y - L.py) * alpha;
    this.turretMotion(L, lx0, ly0, t);
    // a squash presses the whole turret into the wall; the lean tilts the dome
    const lx = lx0 + L.nx * this.squash * 12;
    const ly = ly0 + L.ny * this.squash * 12;
    // the drop's local frame: x along the wall, y into it (a liquid doesn't
    // tilt: the lean becomes a slosh of its mass instead)
    const tx = -L.ny;
    const ty = L.nx;
    const rec = clamp(L.recoil * 0.6, -9, 4);
    const ready = game.canFire();
    const dtR = clamp(t - this.lastT, 0, 0.1);
    this.lastT = t;
    // the drop only gathers itself to aim while the guide is up; otherwise it
    // relaxes back to rest, its tip settling along the wall normal
    const aiming = ready && this.aimGuide;
    this.aimPose += ((aiming ? 1 : 0) - this.aimPose) * (1 - Math.exp(-dtR * (aiming ? 12 : 7)));
    this.charge = !ready ? 0 : aiming ? Math.min(1, this.charge + dtR * 3.2) : Math.max(0, this.charge - dtR * 2.5);
    const an = Math.atan2(L.ny, L.nx);
    const rel = Math.atan2(Math.sin(L.angle - an), Math.cos(L.angle - an));
    const pose = this.aimPose * this.aimPose * (3 - 2 * this.aimPose);
    const shown = an + rel * pose;
    const dx = Math.cos(shown);
    const dy = Math.sin(shown);
    const charge = this.charge;
    const hard = game.hardCharges > 0 && game.phase === 'playing';
    const prism = game.prismReady && game.phase === 'playing';
    const ink = hard ? GOLD : cur;
    const fired = t - L.firedAt;

    this.drawPuffs(L, cur, t);
    this.glow(lx + L.nx * 6, ly + L.ny * 6, 80, cur, 0.05 + 0.08 * charge);
    // the aim in the drop's own frame (x along the wall, y into it)
    const ax = dx * tx + dy * ty;
    const ay = -dx * ty + dy * tx;
    // the tip grows as it charges and lunges forward when it fires, then
    // shrinks back and regrows with the next charge
    const lunge = fired >= 0 && fired < 0.3 ? Math.sin((Math.PI * fired) / 0.3) * 0.75 : 0;
    const stretch = clamp(0.3 + 0.7 * charge + lunge + 2 * this.squash + rec * 0.02, 0.03, 1.5);
    const size = TURRET_R * (1 + 0.12 * this.squash);
    // a new loaded ink rises through the drop over most of a second; the next
    // ink in the queue tints its base, easing over when the queue changes
    const curIdx = game.queue[0] ?? 0;
    if (curIdx !== this.inkIdx) {
      const old = this.inkIdx >= 0 ? paletteAt(this.inkIdx) : cur;
      this.dropPrev[0] = old[0];
      this.dropPrev[1] = old[1];
      this.dropPrev[2] = old[2];
      this.inkT0 = this.inkIdx >= 0 ? t : -10;
      this.inkIdx = curIdx;
    }
    this.dropPrev[3] = clamp((t - this.inkT0) / 0.9, 0, 1);
    const nxt = game.queue.length > 1 ? paletteAt(game.queue[1]) : cur;
    // the pool at the base holds the next ink. When the loaded ink changes,
    // that pool is what rises through the drop; once it has risen, the
    // following ink seeps in at the base as the new pool
    const since = t - this.inkT0;
    const refill = clamp((since - 0.75) / 0.45, 0, 1);
    if (refill === 0) {
      this.dropNext[0] = nxt[0];
      this.dropNext[1] = nxt[1];
      this.dropNext[2] = nxt[2];
    } else {
      const ke = 1 - Math.exp(-dtR * 5);
      this.dropNext[0] = this.dropNext[0]! + (nxt[0] - this.dropNext[0]!) * ke;
      this.dropNext[1] = this.dropNext[1]! + (nxt[1] - this.dropNext[1]!) * ke;
      this.dropNext[2] = this.dropNext[2]! + (nxt[2] - this.dropNext[2]!) * ke;
    }
    this.dropNext[3] = 0.97 * refill * refill * (3 - 2 * refill);
    this.dropU[0] = this.lean * 1.6;
    this.dropU[1] = clamp(this.dropVel / 900, -1, 1);
    this.dropU[2] = size;
    this.push(lx, ly, size, K_TURRET, cur[0], cur[1], cur[2], 1, tx, ty, 0, 0, charge, ax, ay, stretch);
    // where the tip is, in the world
    const tipL = 0.5 + stretch;
    const tlx = this.dropU[1] * -0.3 + this.dropU[0] + ax * tipL;
    const tly = -0.24 + ay * tipL;
    const tipX = lx + (tx * tlx - ty * tly) * size;
    const tipY = ly + (ty * tlx + tx * tly) * size;
    const tipD = Math.hypot(tipX - lx, tipY - ly);
    if (hard && ready) {
      const k = clamp((charge - 0.35) / 0.45, 0, 1);
      this.push(tipX + dx * 4, tipY + dy * 4, 10 * (1 + 0.12 * Math.sin(t * 6)) * k, K_RING, 1.3, 1.05, 0.5, 0.85, 1, 0, 0, 1, 0.16);
    }
    if (prism && ready) {
      const pr = this.prismRgb(t, 0);
      const pulse = 1 + 0.14 * Math.sin(t * 7);
      this.glow(tipX + dx * 4, tipY + dy * 4, 34, pr, 0.45);
      this.push(tipX + dx * 4, tipY + dy * 4, 12.5 * pulse, K_RING, pr[0] * 1.4, pr[1] * 1.4, pr[2] * 1.4, 0.95, 1, 0, 0, 1, 0.2);
    }
    this.glow(tipX, tipY, 22, ink, 0.08 + 0.2 * charge);
    // muzzle flash
    if (fired >= 0 && fired < 0.18) {
      const f = 1 - fired / 0.18;
      // the flash sits on the real aim, whatever pose the drop has eased to
      const mx = lx + Math.cos(L.angle) * tipD;
      const my = ly + Math.sin(L.angle) * tipD;
      this.glow(mx, my, 30 + 26 * (1 - f), cur, 0.5 * f);
      this.push(mx, my, 8 + 26 * (1 - f), K_RING, cur[0] * 1.5, cur[1] * 1.5, cur[2] * 1.5, f, 1, 0, 0, 1, 0.12);
    }

    // ---- bay: the loaded colour and the next ones, centred as living ink pools
    const bayY = ARENA_H + BAY_H * 0.58;
    const nextStart = game.shot ? 0 : 1;
    for (let slot = 0; slot < 2; slot++) {
      const qi = nextStart + slot;
      if (qi >= game.queue.length) break;
      const colorIdx = game.queue[qi]!;
      const c = paletteAt(colorIdx);
      const px = NEXT_X + slot * NEXT_DX;
      const s = slot === 0 ? 15 : 11;
      this.glow(px, bayY, s * 3, c, 0.35);
      this.shade(px, bayY, s);
      this.push(px, bayY, s, K_CHIP, c[0], c[1], c[2], 1, 1, 0, 0, 0, (slot + 1) * 2.1);
      if (colorblind) this.drawColorBadge(px, bayY, s * 0.46, colorIdx, 1, true);
    }
    // the loaded colour: a big ringed liquid ink pool left of the queue
    if (game.queue.length > 0) {
      const loadedIdx = game.shot ? game.shot.color : game.queue[0]!;
      const c = paletteAt(loadedIdx);
      const px = LOADED_X;
      this.glow(px, bayY, 66, c, 0.55);
      if (prismPop) {
        const pr = this.prismRgb(t, 0.5);
        this.push(px, bayY, 28, K_RING, pr[0] * 1.4, pr[1] * 1.4, pr[2] * 1.4, 0.95, 1, 0, 0, 1, 0.15);
      } else {
        this.push(px, bayY, 28, K_RING, 1, 1, 1, 0.9, 1, 0, 0, 1, 0.12);
      }
      this.shade(px, bayY, 21);
      this.push(px, bayY, 21, K_CHIP, c[0], c[1], c[2], 1, 1, 0, 0, 0, 0.4);
      if (colorblind) this.drawColorBadge(px, bayY, 8.8, loadedIdx, 1, true);
    }
  }
}
