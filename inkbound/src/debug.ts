import { currentTheme } from './config';
import type { Game } from './game';
import type { Renderer } from './renderer';

/**
 * Performance overlay for development: open with `?debug` or toggle with the
 * backtick key. Shows frames per second, the slowest frame in the last half
 * second (turns red above 20 ms, i.e. a dropped frame at 60 Hz), the adaptive
 * render resolution, current theme mode, live particle count and level seed.
 */
export class DebugOverlay {
  fps = 60;
  private el: HTMLDivElement;
  private frames = 0;
  private worst = 0;
  private acc = 0;

  constructor(
    private game: Game,
    private renderer: Renderer,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'debug';
    this.el.hidden = !new URLSearchParams(location.search).has('debug');
    document.body.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Backquote') this.el.hidden = !this.el.hidden;
    });
  }

  frame(rawDt: number) {
    if (rawDt <= 0 || rawDt > 0.5) return;
    this.frames++;
    this.acc += rawDt;
    this.worst = Math.max(this.worst, rawDt);
    if (this.acc < 0.5) return;
    this.fps = Math.round(this.frames / this.acc);
    const worstMs = this.worst * 1000;
    if (!this.el.hidden) {
      const r = this.renderer;
      this.el.textContent =
        `${this.fps} fps  worst ${worstMs.toFixed(1)} ms\n` +
        `res ${Math.round(r.quality * 100)}%  ${r.canvas.width}×${r.canvas.height}  mode ${currentTheme()}\n` +
        `particles ${this.game.particles.count}  wisps ${this.game.wisps.length}  seed ${this.game.seed}`;
      this.el.classList.toggle('slow', worstMs > 20);
    }
    this.frames = 0;
    this.acc = 0;
    this.worst = 0;
  }
}
