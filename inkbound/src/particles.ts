/** Struct-of-arrays particle pool: no per-frame allocation, cheap to iterate. */
export const P_GLOW = 0; // additive spark
export const P_INK = 1; // opaque ink droplet

export class Particles {
  readonly max: number;
  count = 0;
  private cursor = 0;
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  size: Float32Array;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  drag: Float32Array;
  grav: Float32Array;
  kind: Uint8Array;

  constructor(max = 3000) {
    this.max = max;
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.r = new Float32Array(max);
    this.g = new Float32Array(max);
    this.b = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.kind = new Uint8Array(max);
  }

  spawn(x: number, y: number, vx: number, vy: number, life: number, size: number, c: readonly number[], kind = P_GLOW, drag = 2, grav = 0) {
    let i = this.count;
    if (i >= this.max) {
      // Overwrite deterministically in ring order rather than dropping the new particle.
      i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
    } else {
      this.count++;
    }
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.r[i] = c[0] ?? 0;
    this.g[i] = c[1] ?? 0;
    this.b[i] = c[2] ?? 0;
    this.kind[i] = kind;
    this.drag[i] = drag;
    this.grav[i] = grav;
  }

  burst(x: number, y: number, n: number, speed: number, life: number, size: number, c: readonly number[], kind = P_GLOW, grav = 0) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.spawn(
        x,
        y,
        Math.cos(a) * s,
        Math.sin(a) * s,
        life * (0.6 + Math.random() * 0.6),
        size * (0.6 + Math.random() * 0.7),
        c,
        kind,
        2.5,
        grav,
      );
    }
  }

  update(dt: number) {
    let i = 0;
    while (i < this.count) {
      const life = this.life[i]! - dt;
      this.life[i] = life;
      if (life <= 0) {
        this.copy(this.count - 1, i);
        this.count--;
        continue;
      }
      const d = Math.exp(-this.drag[i]! * dt);
      const vx = this.vx[i]! * d;
      const vy = this.vy[i]! * d + this.grav[i]! * dt;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.x[i] = this.x[i]! + vx * dt;
      this.y[i] = this.y[i]! + vy * dt;
      i++;
    }
  }

  clear() {
    this.count = 0;
    this.cursor = 0;
  }

  private copy(from: number, to: number) {
    this.x[to] = this.x[from]!;
    this.y[to] = this.y[from]!;
    this.vx[to] = this.vx[from]!;
    this.vy[to] = this.vy[from]!;
    this.life[to] = this.life[from]!;
    this.maxLife[to] = this.maxLife[from]!;
    this.size[to] = this.size[from]!;
    this.r[to] = this.r[from]!;
    this.g[to] = this.g[from]!;
    this.b[to] = this.b[from]!;
    this.drag[to] = this.drag[from]!;
    this.grav[to] = this.grav[from]!;
    this.kind[to] = this.kind[from]!;
  }
}
