import type { Game } from './game';
import type { Renderer } from './renderer';

/**
 * Performance overlay for development: open with `?debug` or toggle with the
 * backtick key. Shows frames per second, the slowest frame in the last half
 * second (turns red above 20 ms, i.e. a dropped frame at 60 Hz), the adaptive
 * render resolution and live particle count.
 */
export class DebugOverlay {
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
    if (this.el.hidden) return;
    this.frames++;
    this.acc += rawDt;
    this.worst = Math.max(this.worst, rawDt);
    if (this.acc < 0.5) return;
    const fps = this.frames / this.acc;
    const worstMs = this.worst * 1000;
    const r = this.renderer;
    this.el.textContent =
      `${fps.toFixed(0)} fps  worst ${worstMs.toFixed(1)} ms\n` +
      `res ${Math.round(r.quality * 100)}%  ${r.canvas.width}×${r.canvas.height}\n` +
      `particles ${this.game.particles.count}  wisps ${this.game.wisps.length}`;
    this.el.classList.toggle('slow', worstMs > 20);
    this.frames = 0;
    this.acc = 0;
    this.worst = 0;
  }
}
