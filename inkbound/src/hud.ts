import { ALL_POPPED_BONUS, ARENA_H, BAY_H, WORLD_W, cssColor } from './config';
import type { Game } from './game';
import { LOADED_X, NEXT_DX, NEXT_X, type Renderer } from './renderer';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const svg = (body: string, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON_DROP = svg('<path d="M12 2.8c3.4 4.4 6.6 8.1 6.6 11.9a6.6 6.6 0 0 1-13.2 0c0-3.8 3.2-7.5 6.6-11.9z"/>', 'drop');
const ICON_FREEZE = svg(
  '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/></g>',
);
const ICON_HARD = svg(
  '<path fill="currentColor" d="M12 2.5 20 12l-8 9.5L4 12z"/><path fill="rgba(255,255,255,.45)" d="M12 2.5 16 12H8z"/>',
);

export interface HudActions {
  play(): void;
  continue(): void;
  reset(): void;
  next(): void;
  resume(): void;
  menu(): void;
  mute(): boolean;
  pause(): void;
  theme(): void;
}

export class Hud {
  private shownScore = 0;
  private lastText: Record<string, string> = {};
  private overlay = $('#overlay');
  private panels: Record<string, HTMLElement> = {};
  private current = '';
  private popLayer = $('#popups');
  private toast = $('#toast');
  private toastTimer = 0;
  private touch = window.matchMedia('(pointer: coarse)').matches;
  /** The "Erase progress?" card is up. */
  confirming = false;
  /** Matches the phone layout in style.css: the HUD bar is tight, so lives use the compact form. */
  private narrow = window.matchMedia('(max-width: 480px)');

  constructor(
    private game: Game,
    private renderer: Renderer,
    actions: HudActions,
  ) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.panel'))) this.panels[el.dataset.panel!] = el;
    // Play continues a saved run when there is one; New game always starts over
    $('#btn-play').addEventListener('click', () => (game.save.data.run ? actions.continue() : actions.play()));
    $('#btn-new').addEventListener('click', actions.play);
    // Reset progress: a confirm card first
    for (const b of Array.from(document.querySelectorAll('.btn-reset')))
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.confirming = true;
      });
    $('#btn-keep').addEventListener('click', () => (this.confirming = false));
    $('#btn-erase').addEventListener('click', () => {
      this.confirming = false;
      actions.reset();
    });
    $('#btn-next').addEventListener('click', actions.next);
    $('#btn-resume').addEventListener('click', actions.resume);
    $('#btn-again').addEventListener('click', actions.play);
    for (const b of Array.from(document.querySelectorAll('.btn-menu'))) b.addEventListener('click', actions.menu);
    for (const b of Array.from(document.querySelectorAll('.btn-mute')))
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMuted(actions.mute());
      });
    for (const b of Array.from(document.querySelectorAll('.btn-theme')))
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        actions.theme();
      });
    $('#btn-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      actions.pause();
    });
    document.body.classList.toggle('touch', this.touch);
    this.layout();
    this.setInk(game.queue[0] ?? 3);
  }

  private inkShown = -1;
  /** Tint the UI accents with the ink color loaded in the launcher. */
  private setInk(idx: number) {
    if (idx === this.inkShown || !(idx > 0)) return;
    this.inkShown = idx;
    const root = document.documentElement.style;
    root.setProperty('--ink-current', cssColor(idx));
    root.setProperty('--ink-current-rgb', cssColor(idx).slice(5, -3));
  }

  /** Re-read colours after the palette changed theme. */
  setTheme(light: boolean) {
    this.inkShown = -1;
    this.setInk(this.game.queue[0] ?? 3);
    for (const b of Array.from(document.querySelectorAll('.btn-theme'))) {
      b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
      b.setAttribute('aria-pressed', String(light));
    }
  }

  setMuted(m: boolean) {
    for (const b of Array.from(document.querySelectorAll('.btn-mute'))) {
      b.classList.toggle('off', m);
      b.setAttribute('aria-pressed', String(m));
    }
  }

  /** Position elements that sit over the WebGL board. */
  layout() {
    // Phones: the drops leave the fill row (too tight beside the score) and
    // sit under the level number instead.
    const lives = $('#lives');
    const home = this.narrow.matches ? $('#hud .stat.left') : $('#hud .row');
    if (lives.parentElement !== home) home.appendChild(lives);
    const v = this.renderer.view;
    const bay = $('#bay-labels');
    bay.style.left = v.offX + 'px';
    bay.style.top = v.offY + (ARENA_H + BAY_H * 0.16) * v.scale + 'px';
    bay.style.width = WORLD_W * v.scale + 'px';
    bay.style.fontSize = Math.max(9, Math.min(13, 11 * v.scale * 1.2)) + 'px';
    // labels sit over the LOADED chip and the NEXT pair
    $('.lbl-ink').style.left = (LOADED_X / WORLD_W) * 100 + '%';
    $('.lbl-next').style.left = ((NEXT_X + NEXT_DX / 2) / WORLD_W) * 100 + '%';
    const bar = $('#hud');
    // the bar may run a little wider than the board so the score, the drops and three buttons fit
    const w = Math.max(460, WORLD_W * v.scale);
    bar.style.width = Math.min(w, v.cssW - 16) + 'px';
    const root = document.documentElement.style;
    root.setProperty('--bx', v.offX + 'px');
    root.setProperty('--by', v.offY + 'px');
    root.setProperty('--bw', WORLD_W * v.scale + 'px');
    root.setProperty('--bh', (ARENA_H + BAY_H) * v.scale + 'px');
  }

  private set(id: string, text: string) {
    if (this.lastText[id] === text) return;
    this.lastText[id] = text;
    $(id).textContent = text;
  }

  /** Like set(), for trusted markup built here. Returns true when it changed. */
  private html(id: string, markup: string) {
    if (this.lastText[id] === markup) return false;
    this.lastText[id] = markup;
    $(id).innerHTML = markup;
    return true;
  }

  show(name: string) {
    if (this.current === name) return;
    this.current = name;
    for (const [k, el] of Object.entries(this.panels)) el.classList.toggle('show', k === name);
    this.overlay.classList.toggle('show', name !== '');
    this.overlay.classList.toggle('dim', name !== '' && name !== 'title');
    // Hidden panels must not keep keyboard focus (Space would press them).
    const focused = document.activeElement as HTMLElement | null;
    if (focused && focused !== document.body && this.overlay.contains(focused)) focused.blur();
    if (name !== '' && name !== 'title') {
      const primary = this.panels[name]?.querySelector<HTMLElement>('button.big');
      primary?.focus({ preventScroll: true });
    }
  }

  levelToast(level: number, target: number, bouncy = false) {
    const goal = level === 1 ? '<b>Pop the wisp</b> to clear' : `Fill <b>${Math.round(target * 100)}%</b> of the void, or pop every wisp`;
    const walls = bouncy ? '<div class="t3">Bouncy walls</div>' : '';
    this.toast.innerHTML = `<div class="t1">Level ${level}</div><div class="t2">${goal}</div>${walls}`;
    this.toast.classList.remove('show');
    void this.toast.offsetWidth;
    this.toast.classList.add('show');
    this.toastTimer = 2.4;
  }

  popup(x: number, y: number, text: string, color: number, size: number) {
    const [sx, sy] = this.renderer.worldToScreen(x, y);
    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.left = sx + 'px';
    el.style.top = sy + 'px';
    el.style.color = color === 0 ? '#fff' : color < 0 ? '#ffd45e' : cssColor(color);
    // Fraunces sets smaller than the old rounded face at the same size: scale up so small popups stay legible
    el.style.fontSize = 27 * size * Math.max(0.75, this.renderer.view.scale) + 'px';
    this.popLayer.appendChild(el);
    // Keep the text on the board: popups near a wall used to spill off the edge.
    const v = this.renderer.view;
    const half = el.offsetWidth / 2 + 4;
    const lo = v.offX + half;
    const hi = v.offX + WORLD_W * v.scale - half;
    if (lo < hi) el.style.left = Math.min(hi, Math.max(lo, sx)) + 'px';
    const top = v.offY + el.offsetHeight / 2 + 4;
    if (sy < top) el.style.top = top + 'px';
    setTimeout(() => el.remove(), 1500);
  }

  /** The "New:" card for this level's new idea(s), one block per idea. */
  intro(cards: { title: string; text: string }[]) {
    const el = $('#intro');
    el.innerHTML = '';
    for (const c of cards) {
      const k = document.createElement('div');
      k.className = 'i0';
      k.textContent = 'New';
      const a = document.createElement('div');
      a.className = 'i1';
      a.textContent = c.title;
      el.append(k);
      const b = document.createElement('div');
      b.className = 'i2';
      b.textContent = c.text;
      el.append(a, b);
    }
    el.classList.remove('show');
    el.classList.toggle('two', cards.length > 1);
    void el.offsetWidth;
    el.classList.add('show');
  }

  update(dt: number) {
    const g = this.game;
    this.shownScore += (g.score - this.shownScore) * Math.min(1, dt * 7);
    if (Math.abs(g.score - this.shownScore) < 1) this.shownScore = g.score;
    this.set('#score', Math.round(this.shownScore).toLocaleString());
    this.set('#best', 'Best ' + Math.max(g.best, g.score).toLocaleString());
    this.set('#level', String(g.level));
    this.setInk(g.queue[0]);
    const pct = g.progress();
    const pctN = Math.floor(pct * 100);
    const targetN = Math.round(g.spec.target * 100);
    this.html('#pct', `${pctN}%<small> of ${targetN}%</small>`);
    const bar = $('.bar');
    if (bar.getAttribute('aria-valuenow') !== String(pctN)) bar.setAttribute('aria-valuenow', String(pctN));
    $('#fill').style.transform = `scaleX(${Math.min(1, pct)})`;
    $('#target').style.left = g.spec.target * 100 + '%';
    $('#hud').classList.toggle('reached', pct >= g.spec.target);
    const frz = g.freezeUntil - g.t;
    this.html(
      '#powers',
      (frz > 0 ? `<span class="p-freeze" title="Freeze">${ICON_FREEZE}${Math.ceil(frz)}s</span>` : '') +
        (g.hardCharges > 0 ? `<span class="p-hard" title="Hard ink">${ICON_HARD}×${g.hardCharges}</span>` : ''),
    );
    const lives = Math.max(0, g.lives);
    // Past three drops a row of icons crowds the bar on phones; show a count.
    const livesMarkup = lives > 3 || this.narrow.matches ? `${ICON_DROP}<span>×${lives}</span>` : ICON_DROP.repeat(lives);
    if (this.html('#lives', livesMarkup)) {
      $('#lives').setAttribute('aria-label', `${lives} ink drop${lives === 1 ? '' : 's'}`);
    }
    $('#hud').classList.toggle('hidden', g.phase === 'title');
    $('#bay-labels').classList.toggle('hidden', g.phase === 'title');

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }

    let panel = '';
    if (g.wipe) panel = '';
    else if (this.confirming && (g.phase === 'title' || g.paused)) panel = 'reset';
    else if (g.phase === 'title') panel = 'title';
    else if (g.phase === 'cleared') panel = 'cleared';
    else if (g.phase === 'gameover') panel = 'gameover';
    else if (g.paused) panel = 'paused';
    if (panel === 'title') {
      const run = g.save.data.run;
      const far = g.save.data.records.bestLevel;
      this.set('#btn-play', run ? `Continue · Level ${run.level}` : 'Play');
      this.set('#run-info', run ? `${run.score.toLocaleString()} points · ${run.lives} drop${run.lives === 1 ? '' : 's'}` : '');
      ($('#btn-new') as HTMLButtonElement).hidden = !run;
      // returning with a run: they know the rules, so the card becomes a compact welcome back
      this.panels.title.classList.toggle('has-run', !!run);
      const records = [g.best > 0 ? `Best ${g.best.toLocaleString()}` : '', far > 1 ? `furthest level ${far}` : ''];
      this.set('#title-best', records.filter(Boolean).join(' · '));
    }
    if (panel === 'cleared') {
      this.set('#clear-title', `Level ${g.level} sealed`);
      this.set('#clear-shots', String(g.stats.shots));
      this.set('#clear-best', g.stats.best.toLocaleString() + ' cells');
      this.set('#clear-bonus', '+' + g.clearBonus.toLocaleString());
      const popped = g.allPopped
        ? (g.spec.wisps === 1 ? 'Wisp popped!' : 'All wisps popped!') + ` +${ALL_POPPED_BONUS.toLocaleString()}`
        : '';
      this.set('#clear-pop', popped);
      $('#clear-pop').classList.toggle('show', g.allPopped);
    }
    if (panel === 'gameover') {
      this.set('#over-score', g.score.toLocaleString());
      this.set('#over-level', String(g.level));
      $('#over-best').classList.toggle('show', g.newBest);
    }
    this.show(panel);
  }
}
