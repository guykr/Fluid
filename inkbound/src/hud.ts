import { ARENA_H, BAY_H, WORLD_W, cssColor } from './config';
import type { Game } from './game';
import type { Renderer } from './renderer';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

export interface HudActions {
  play(): void;
  next(): void;
  resume(): void;
  menu(): void;
  mute(): boolean;
  pause(): void;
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

  constructor(
    private game: Game,
    private renderer: Renderer,
    actions: HudActions,
  ) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.panel'))) this.panels[el.dataset.panel!] = el;
    $('#btn-play').addEventListener('click', actions.play);
    $('#btn-next').addEventListener('click', actions.next);
    $('#btn-resume').addEventListener('click', actions.resume);
    $('#btn-again').addEventListener('click', actions.play);
    for (const b of Array.from(document.querySelectorAll('.btn-menu'))) b.addEventListener('click', actions.menu);
    const mute = $('#btn-mute');
    const setMute = (m: boolean) => mute.classList.toggle('off', m);
    mute.addEventListener('click', (e) => {
      e.stopPropagation();
      setMute(actions.mute());
    });
    $('#btn-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      actions.pause();
    });
    document.body.classList.toggle('touch', this.touch);
    this.layout();
  }

  setMuted(m: boolean) {
    $('#btn-mute').classList.toggle('off', m);
  }

  /** Position elements that sit over the WebGL board. */
  layout() {
    const v = this.renderer.view;
    const bay = $('#bay-labels');
    bay.style.left = v.offX + 'px';
    bay.style.top = v.offY + (ARENA_H + BAY_H * 0.16) * v.scale + 'px';
    bay.style.width = WORLD_W * v.scale + 'px';
    bay.style.fontSize = Math.max(9, Math.min(13, 11 * v.scale * 1.2)) + 'px';
    const bar = $('#hud');
    const w = Math.max(320, WORLD_W * v.scale);
    bar.style.width = Math.min(w, v.cssW - 16) + 'px';
  }

  private set(id: string, text: string) {
    if (this.lastText[id] === text) return;
    this.lastText[id] = text;
    $(id).textContent = text;
  }

  show(name: string) {
    if (this.current === name) return;
    this.current = name;
    for (const [k, el] of Object.entries(this.panels)) el.classList.toggle('show', k === name);
    this.overlay.classList.toggle('show', name !== '');
  }

  levelToast(level: number, target: number) {
    this.toast.innerHTML = `<div class="t1">LEVEL ${level}</div><div class="t2">fill ${Math.round(target * 100)}% of the void</div>`;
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
    el.style.fontSize = 22 * size * Math.max(0.7, this.renderer.view.scale) + 'px';
    this.popLayer.appendChild(el);
    setTimeout(() => el.remove(), 1500);
  }

  intro(title: string, text: string) {
    const el = $('#intro');
    el.innerHTML = '';
    const a = document.createElement('div');
    a.className = 'i1';
    a.textContent = 'New · ' + title;
    const b = document.createElement('div');
    b.className = 'i2';
    b.textContent = text;
    el.append(a, b);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  update(dt: number) {
    const g = this.game;
    this.shownScore += (g.score - this.shownScore) * Math.min(1, dt * 7);
    if (Math.abs(g.score - this.shownScore) < 1) this.shownScore = g.score;
    this.set('#score', Math.round(this.shownScore).toLocaleString());
    this.set('#best', 'BEST ' + Math.max(g.best, g.score).toLocaleString());
    this.set('#level', String(g.level));
    this.set('.lbl-bounce', g.bounces === 0 ? 'BOUNCES 0' : `BOUNCES ${g.bounces} · ×${1 + g.bounces * 0.5}`);
    const pct = g.progress();
    this.set('#pct', Math.floor(pct * 100) + '%');
    $('#fill').style.transform = `scaleX(${Math.min(1, pct / 1)})`;
    $('#target').style.left = g.spec.target * 100 + '%';
    $('#hud').classList.toggle('reached', pct >= g.spec.target);
    const frz = g.freezeUntil - g.t;
    const powers =
      (frz > 0 ? `<span class="p-freeze">❄ ${frz.toFixed(1)}s</span>` : '') +
      (g.hardCharges > 0 ? `<span class="p-hard">◆ ×${g.hardCharges}</span>` : '');
    if (this.lastText['#powers'] !== powers) {
      this.lastText['#powers'] = powers;
      $('#powers').innerHTML = powers;
    }
    const lives = '●'.repeat(Math.max(0, g.lives));
    this.set('#lives', lives);
    $('#hud').classList.toggle('hidden', g.phase === 'title');
    $('#bay-labels').classList.toggle('hidden', g.phase === 'title');

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }

    let panel = '';
    if (g.wipe) panel = '';
    else if (g.phase === 'title') panel = 'title';
    else if (g.phase === 'cleared') panel = 'cleared';
    else if (g.phase === 'gameover') panel = 'gameover';
    else if (g.paused) panel = 'paused';
    if (panel === 'title') this.set('#title-best', g.best > 0 ? `Best ${g.best.toLocaleString()}` : '');
    if (panel === 'cleared') {
      this.set('#clear-title', `Level ${g.level} sealed`);
      this.set('#clear-shots', String(g.stats.shots));
      this.set('#clear-best', g.stats.best.toLocaleString() + ' cells');
      this.set('#clear-bonus', '+' + g.clearBonus.toLocaleString());
    }
    if (panel === 'gameover') {
      this.set('#over-score', g.score.toLocaleString());
      this.set('#over-level', String(g.level));
      $('#over-best').classList.toggle('show', g.score > 0 && g.score >= g.best);
    }
    this.show(panel);
  }
}
