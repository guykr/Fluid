import { ALL_POPPED_BONUS, ARENA_H, BAY_H, DAILY_LEVELS, WORLD_W, cssColor, dailyDateKey, rgbTuple } from './config';
import type { Game } from './game';
import { LOADED_X, NEXT_DX, NEXT_X, type Renderer } from './renderer';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const svg = (body: string, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON_DROP = svg('<use href="#icon-drop" />', 'drop');
const ICON_FREEZE = svg(
  '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/></g>',
);
const ICON_QUICKDRY = svg('<path fill="currentColor" d="M13.5 2.5 5.5 13h5.5l-1 8.5L18.5 11H13z"/>');
const ICON_HARD = svg(
  '<path fill="currentColor" d="M12 2.5 20 12l-8 9.5L4 12z"/><path fill="rgba(255,255,255,.45)" d="M12 2.5 16 12H8z"/>',
);
const ICON_PRISM = svg('<path fill="currentColor" d="M12 2 14.8 9.2 22 12 14.8 14.8 12 22 9.2 14.8 2 12 9.2 9.2z"/>');

export interface HudActions {
  play(): void;
  daily(): void;
  continue(): void;
  reset(): void;
  next(): void;
  resume(): void;
  menu(): void;
  mute(): boolean;
  pause(): void;
  theme(): void;
  colorblind(): boolean;
  savePainting(): void;
  shareDaily(): Promise<boolean>;
}

const MODAL_PANELS = new Set(['paused', 'reset', 'cleared', 'gameover']);

export class Hud {
  private shownScore = 0;
  private lastText: Record<string, string> = {};
  private overlay: HTMLElement;
  private panels: Record<string, HTMLElement> = {};
  private current = '';
  private popLayer: HTMLElement;
  private toast: HTMLElement;
  private toastTimer = 0;
  private touch = window.matchMedia('(pointer: coarse)').matches;
  /** The "Erase progress?" card is up. */
  confirming = false;
  /** Matches the phone layout in style.css: the HUD bar is tight, so lives use the compact form. */
  private narrow = window.matchMedia('(max-width: 480px)');

  // Cached DOM references (zero per-frame querySelector)
  private elHud: HTMLElement;
  private elLevelLabel: HTMLElement;
  private elLevel: HTMLElement;
  private elScore: HTMLElement;
  private elBest: HTMLElement;
  private elPct: HTMLElement;
  private elBar: HTMLElement;
  private elFill: HTMLElement;
  private elTarget: HTMLElement;
  private elPowers: HTMLElement;
  private elLives: HTMLElement;
  private elStatLeft: HTMLElement;
  private elRow: HTMLElement;
  private elBayLabels: HTMLElement;
  private elLblInk: HTMLElement;
  private elLblNext: HTMLElement;
  private elCancelHint: HTMLElement;
  private elIntro: HTMLElement;
  private elLive: HTMLElement;
  private elBtnPlay: HTMLButtonElement;
  private elBtnNew: HTMLButtonElement;
  private elBtnDaily: HTMLButtonElement;
  private elRunInfo: HTMLElement;
  private elTitleBest: HTMLElement;
  private elDailyBadge: HTMLElement;
  private elClearTitle: HTMLElement;
  private elClearShots: HTMLElement;
  private elClearBest: HTMLElement;
  private elClearBonus: HTMLElement;
  private elClearPop: HTMLElement;
  private elClearDrop: HTMLElement;
  private elBtnNext: HTMLButtonElement;
  private elBtnShareDaily: HTMLButtonElement;
  private elBtnClearMenu: HTMLButtonElement;
  private elOverScore: HTMLElement;
  private elOverBest: HTMLElement;
  private elOverLevelLabel: HTMLElement;
  private elOverLevel: HTMLElement;
  private elBtnAgain: HTMLButtonElement;
  private elBtnShareOver: HTMLButtonElement;
  private elBtnKeep: HTMLButtonElement;
  private themeBtns: HTMLElement[];
  private muteBtns: HTMLElement[];
  private cbBtns: HTMLElement[];

  // Dirty-checking caches for update()
  private lastFillScale = '';
  private lastTargetPct = '';
  private lastReached = false;
  private lastHidden = true;
  private lastDropWarn = false;
  private lastAriaPct = '';
  private lastHasRun: boolean | null = null;
  private lastPlayed: boolean | null = null;
  private lastAllPopped: boolean | null = null;
  private lastNewBest: boolean | null = null;
  private lastDailyDone: boolean | null = null;
  private lastOverDaily: boolean | null = null;
  private cancelHintShown = false;

  constructor(
    private game: Game,
    private renderer: Renderer,
    actions: HudActions,
  ) {
    this.overlay = $('#overlay');
    this.popLayer = $('#popups');
    this.toast = $('#toast');
    this.elHud = $('#hud');
    this.elLevelLabel = $('#hud .stat.left .label');
    this.elLevel = $('#level');
    this.elScore = $('#score');
    this.elBest = $('#best');
    this.elPct = $('#pct');
    this.elBar = $('#hud .bar');
    this.elFill = $('#fill');
    this.elTarget = $('#target');
    this.elPowers = $('#powers');
    this.elLives = $('#lives');
    this.elStatLeft = $('#hud .stat.left');
    this.elRow = $('#hud .row');
    this.elBayLabels = $('#bay-labels');
    this.elLblInk = $('#bay-labels .lbl-ink');
    this.elLblNext = $('#bay-labels .lbl-next');
    this.elCancelHint = $('#cancel-hint');
    this.elIntro = $('#intro');
    this.elLive = $('#live-status');
    this.elBtnPlay = $<HTMLButtonElement>('#btn-play');
    this.elBtnNew = $<HTMLButtonElement>('#btn-new');
    this.elBtnDaily = $<HTMLButtonElement>('#btn-daily');
    this.elRunInfo = $('#run-info');
    this.elTitleBest = $('#title-best');
    this.elDailyBadge = $('#daily-badge');
    this.elClearTitle = $('#clear-title');
    this.elClearShots = $('#clear-shots');
    this.elClearBest = $('#clear-best');
    this.elClearBonus = $('#clear-bonus');
    this.elClearPop = $('#clear-pop');
    this.elClearDrop = $('#clear-drop');
    this.elBtnNext = $<HTMLButtonElement>('#btn-next');
    this.elBtnShareDaily = $<HTMLButtonElement>('#btn-share-daily');
    this.elBtnClearMenu = $<HTMLButtonElement>('#btn-clear-menu');
    this.elOverScore = $('#over-score');
    this.elOverBest = $('#over-best');
    this.elOverLevelLabel = $('#over-level-label');
    this.elOverLevel = $('#over-level');
    this.elBtnAgain = $<HTMLButtonElement>('#btn-again');
    this.elBtnShareOver = $<HTMLButtonElement>('#btn-share-over');
    this.elBtnKeep = $<HTMLButtonElement>('#btn-keep');
    this.themeBtns = Array.from(document.querySelectorAll<HTMLElement>('.btn-theme'));
    this.muteBtns = Array.from(document.querySelectorAll<HTMLElement>('.btn-mute'));
    this.cbBtns = Array.from(document.querySelectorAll<HTMLElement>('.btn-cb'));

    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.panel'))) this.panels[el.dataset.panel!] = el;

    // Play continues a saved run when there is one; New game always starts over
    this.elBtnPlay.addEventListener('click', () => (game.save.data.run ? actions.continue() : actions.play()));
    this.elBtnNew.addEventListener('click', actions.play);
    this.elBtnDaily.addEventListener('click', actions.daily);

    // Reset progress: a confirm card first
    for (const b of Array.from(document.querySelectorAll('.btn-reset')))
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.confirming = true;
      });
    this.elBtnKeep.addEventListener('click', () => (this.confirming = false));
    $('#btn-erase').addEventListener('click', () => {
      this.confirming = false;
      actions.reset();
    });
    this.elBtnNext.addEventListener('click', actions.next);
    $('#btn-resume').addEventListener('click', actions.resume);
    this.elBtnAgain.addEventListener('click', () => (game.daily ? actions.daily() : actions.play()));
    for (const b of Array.from(document.querySelectorAll('.btn-menu'))) b.addEventListener('click', actions.menu);
    for (const b of Array.from(document.querySelectorAll('.btn-save'))) b.addEventListener('click', actions.savePainting);
    for (const b of this.muteBtns)
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMuted(actions.mute());
      });
    for (const b of this.themeBtns)
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        actions.theme();
      });
    for (const b of this.cbBtns)
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setColorblind(actions.colorblind());
      });
    $('#btn-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      actions.pause();
    });

    const bindShare = (btn: HTMLButtonElement) => {
      let timer = 0;
      const defaultLabel = btn.textContent || 'Share Daily result';
      btn.addEventListener('click', () => {
        void actions.shareDaily().then((ok) => {
          if (!ok) return;
          btn.textContent = 'Copied!';
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            btn.textContent = defaultLabel;
          }, 1800);
        });
      });
    };
    bindShare(this.elBtnShareDaily);
    bindShare(this.elBtnShareOver);

    // Trap keyboard Tab cycling inside open modal dialogs
    this.overlay.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !MODAL_PANELS.has(this.current)) return;
      const panel = this.panels[this.current];
      if (!panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden])')).filter(
        (el) => el.offsetParent !== null,
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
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
    root.setProperty('--ink-current-rgb', rgbTuple(idx));
  }

  /** Re-read colours after the palette changed theme. */
  setTheme(light: boolean) {
    this.inkShown = -1;
    this.setInk(this.game.queue[0] ?? 3);
    for (const b of this.themeBtns) {
      b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
      b.setAttribute('aria-pressed', String(light));
    }
  }

  setMuted(m: boolean) {
    for (const b of this.muteBtns) {
      b.classList.toggle('off', m);
      b.setAttribute('aria-pressed', String(m));
      b.setAttribute('aria-label', m ? 'Unmute' : 'Mute');
    }
  }

  setColorblind(on: boolean) {
    for (const b of this.cbBtns) {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  setCancelHint(show: boolean) {
    if (show === this.cancelHintShown) return;
    this.cancelHintShown = show;
    this.elCancelHint.hidden = !show;
    this.elBayLabels.classList.toggle('cancelling', show);
  }

  announce(text: string) {
    if (!text) return;
    if (this.elLive.textContent === text) this.elLive.textContent = '';
    this.elLive.textContent = text;
  }

  /** Position elements that sit over the WebGL board. */
  layout() {
    // Phones: the drops leave the fill row (too tight beside the score) and
    // sit under the level number instead.
    const home = this.narrow.matches ? this.elStatLeft : this.elRow;
    if (this.elLives.parentElement !== home) home.appendChild(this.elLives);
    const v = this.renderer.view;
    const bay = this.elBayLabels;
    bay.style.left = v.offX + 'px';
    bay.style.top = v.offY + (ARENA_H + BAY_H * 0.16) * v.scale + 'px';
    bay.style.width = WORLD_W * v.scale + 'px';
    bay.style.fontSize = Math.max(9, Math.min(13, 11 * v.scale * 1.2)) + 'px';
    // labels sit over the LOADED chip and the NEXT pair
    this.elLblInk.style.left = (LOADED_X / WORLD_W) * 100 + '%';
    this.elLblNext.style.left = ((NEXT_X + NEXT_DX / 2) / WORLD_W) * 100 + '%';
    // the bar may run a little wider than the board so the score, the drops and three buttons fit
    const w = Math.max(460, WORLD_W * v.scale);
    this.elHud.style.width = Math.min(w, v.cssW - 16) + 'px';
    const root = document.documentElement.style;
    root.setProperty('--bx', v.offX + 'px');
    root.setProperty('--by', v.offY + 'px');
    root.setProperty('--bw', WORLD_W * v.scale + 'px');
    root.setProperty('--bh', (ARENA_H + BAY_H) * v.scale + 'px');
  }

  private set(el: HTMLElement, key: string, text: string) {
    if (this.lastText[key] === text) return;
    this.lastText[key] = text;
    el.textContent = text;
  }

  /** Like set(), for trusted markup built here. Returns true when it changed. */
  private html(el: HTMLElement, key: string, markup: string) {
    if (this.lastText[key] === markup) return false;
    this.lastText[key] = markup;
    el.innerHTML = markup;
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
    if (name === 'reset') {
      this.elBtnKeep.focus({ preventScroll: true });
    } else if (MODAL_PANELS.has(name)) {
      const panel = this.panels[name];
      const primary =
        panel?.querySelector<HTMLElement>('button.big:not([hidden])') ?? panel?.querySelector<HTMLElement>('button:not([hidden])');
      primary?.focus({ preventScroll: true });
    }
  }

  levelToast(level: number, target: number, bouncy = false) {
    const title = this.game.daily ? `Daily ${level}/${DAILY_LEVELS}` : `Level ${level}`;
    const goal = level === 1 ? '<b>Pop the wisp</b> to clear' : `Fill <b>${Math.round(target * 100)}%</b> of the void, or pop every wisp`;
    const walls = bouncy ? '<div class="t3">Bouncy walls</div>' : '';
    this.toast.innerHTML = `<div class="t1">${title}</div><div class="t2">${goal}</div>${walls}`;
    this.toast.classList.remove('show');
    void this.toast.offsetWidth;
    this.toast.classList.add('show');
    this.toastTimer = 2.4;
  }

  popup(x: number, y: number, text: string, color: number, size: number) {
    const [sx, sy] = this.renderer.worldToScreen(x, y);
    const v = this.renderer.view;
    const boardW = WORLD_W * v.scale;
    const boardH = ARENA_H * v.scale;
    const padX = Math.min(72, boardW * 0.16);
    const padY = 24;
    const cx = Math.min(v.offX + boardW - padX, Math.max(v.offX + padX, sx));
    const cy = Math.min(v.offY + boardH - padY, Math.max(v.offY + padY, sy));

    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.left = cx + 'px';
    el.style.top = cy + 'px';
    el.style.color = color === 0 ? '#fff' : color < 0 ? '#ffd45e' : cssColor(color);
    // Fraunces sets smaller than the old rounded face at the same size: scale up so small popups stay legible
    el.style.fontSize = 27 * size * Math.max(0.75, v.scale) + 'px';
    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      el.remove();
    };
    el.addEventListener('animationend', cleanup, { once: true });
    window.setTimeout(cleanup, 1800);
    this.popLayer.appendChild(el);
  }

  /** The "New:" card for this level's new idea(s), one block per idea. */
  intro(cards: { title: string; text: string }[]) {
    const el = this.elIntro;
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
    this.set(this.elScore, '#score', Math.round(this.shownScore).toLocaleString());
    this.set(this.elBest, '#best', 'Best ' + Math.max(g.best, g.score).toLocaleString());
    this.set(this.elLevelLabel, '#level-label', g.daily ? 'Daily' : 'Level');
    this.set(this.elLevel, '#level', g.daily ? `${g.level}/${DAILY_LEVELS}` : String(g.level));
    this.setInk(g.queue[0] ?? 0);

    const pct = g.progress();
    const pctN = Math.floor(pct * 100);
    const targetN = Math.round(g.spec.target * 100);
    this.html(this.elPct, '#pct', `${pctN}%<small> of ${targetN}%</small>`);
    const pctStr = String(pctN);
    if (pctStr !== this.lastAriaPct) {
      this.lastAriaPct = pctStr;
      this.elBar.setAttribute('aria-valuenow', pctStr);
    }
    const fillScale = Math.min(1, pct).toFixed(4);
    if (fillScale !== this.lastFillScale) {
      this.lastFillScale = fillScale;
      this.elFill.style.transform = `scaleX(${fillScale})`;
    }
    const targetPct = (g.spec.target * 100).toFixed(2) + '%';
    if (targetPct !== this.lastTargetPct) {
      this.lastTargetPct = targetPct;
      this.elTarget.style.left = targetPct;
    }
    const reached = pct >= g.spec.target;
    if (reached !== this.lastReached) {
      this.lastReached = reached;
      this.elHud.classList.toggle('reached', reached);
    }

    const frz = g.freezeUntil - g.t;
    const qd = g.quickDryUntil - g.t;
    const prism = g.prismReady || !!g.shot?.prism;
    this.html(
      this.elPowers,
      '#powers',
      (frz > 0 ? `<span class="p-freeze" title="Freeze">${ICON_FREEZE}${Math.ceil(frz)}s</span>` : '') +
        (qd > 0 ? `<span class="p-quickdry" title="Quick-dry">${ICON_QUICKDRY}${Math.ceil(qd)}s</span>` : '') +
        (g.hardCharges > 0 ? `<span class="p-hard" title="Hard ink">${ICON_HARD}×${g.hardCharges}</span>` : '') +
        (prism ? `<span class="p-prism" title="Prism ink">${ICON_PRISM}Prism</span>` : ''),
    );

    const lives = Math.max(0, g.lives);
    // Past three drops a row of icons crowds the bar on phones; show a count.
    const livesMarkup = lives > 3 || this.narrow.matches ? `${ICON_DROP}<span>×${lives}</span>` : ICON_DROP.repeat(lives);
    if (this.html(this.elLives, '#lives', livesMarkup)) {
      this.elLives.setAttribute('aria-label', `${lives} ink drop${lives === 1 ? '' : 's'}`);
    }
    const dropWarn = g.phase === 'playing' && lives === 1;
    if (dropWarn !== this.lastDropWarn) {
      this.lastDropWarn = dropWarn;
      this.elHud.classList.toggle('last-drop', dropWarn);
    }
    const hidden = g.phase === 'title';
    if (hidden !== this.lastHidden) {
      this.lastHidden = hidden;
      this.elHud.classList.toggle('hidden', hidden);
      this.elBayLabels.classList.toggle('hidden', hidden);
    }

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
      const dailyRec = g.save.data.records.daily;
      const todayDaily = dailyRec && dailyRec.date === dailyDateKey() ? dailyRec : null;
      this.set(this.elBtnPlay, '#btn-play', run ? `Continue · Level ${run.level}` : 'Play');
      this.set(
        this.elRunInfo,
        '#run-info',
        run ? `${run.score.toLocaleString()} points · ${run.lives} drop${run.lives === 1 ? '' : 's'}` : '',
      );
      const hasRun = !!run;
      if (hasRun !== this.lastHasRun) {
        this.lastHasRun = hasRun;
        this.elBtnNew.hidden = !hasRun;
      }
      // anyone who has started a game knows the rules, so the card folds them away
      const played = hasRun || far >= 1;
      if (played !== this.lastPlayed) {
        this.lastPlayed = played;
        this.panels.title?.classList.toggle('played', played);
      }
      this.set(
        this.elDailyBadge,
        '#daily-badge',
        todayDaily ? `Today's Daily: ${todayDaily.score.toLocaleString()} · ${todayDaily.cleared}/${DAILY_LEVELS}` : '',
      );
      const records = [g.best > 0 ? `Best ${g.best.toLocaleString()}` : '', far > 1 ? `furthest level ${far}` : ''];
      this.set(this.elTitleBest, '#title-best', records.filter(Boolean).join(' · '));
    }

    if (panel === 'cleared') {
      const clearTitle = g.daily
        ? g.dailyDone
          ? 'Daily Ink sealed!'
          : `Daily ${g.level}/${DAILY_LEVELS} sealed`
        : `Level ${g.level} sealed`;
      this.set(this.elClearTitle, '#clear-title', clearTitle);
      this.set(this.elClearShots, '#clear-shots', String(g.stats.shots));
      this.set(this.elClearBest, '#clear-best', g.stats.best.toLocaleString() + ' cells');
      this.set(this.elClearBonus, '#clear-bonus', '+' + g.clearBonus.toLocaleString());
      const popped = g.allPopped
        ? (g.spec.wisps === 1 ? 'Wisp popped!' : 'All wisps popped!') + ` +${ALL_POPPED_BONUS.toLocaleString()}`
        : '';
      this.set(this.elClearPop, '#clear-pop', popped);
      if (g.allPopped !== this.lastAllPopped) {
        this.lastAllPopped = g.allPopped;
        this.elClearPop.classList.toggle('show', g.allPopped);
      }
      if (g.dailyDone !== this.lastDailyDone) {
        this.lastDailyDone = g.dailyDone;
        this.elBtnNext.hidden = g.dailyDone;
        this.elBtnShareDaily.hidden = !g.dailyDone;
        this.elBtnClearMenu.hidden = !g.dailyDone;
        this.elClearDrop.hidden = g.dailyDone;
      }
    }

    if (panel === 'gameover') {
      this.set(this.elOverScore, '#over-score', g.score.toLocaleString());
      this.set(this.elOverLevelLabel, '#over-level-label', g.daily ? 'Reached Daily' : 'Reached level');
      this.set(this.elOverLevel, '#over-level', g.daily ? `${g.level}/${DAILY_LEVELS}` : String(g.level));
      this.set(this.elBtnAgain, '#btn-again', g.daily ? 'Try Daily again' : 'Play again');
      if (g.newBest !== this.lastNewBest) {
        this.lastNewBest = g.newBest;
        this.elOverBest.classList.toggle('show', g.newBest);
      }
      if (g.daily !== this.lastOverDaily) {
        this.lastOverDaily = g.daily;
        this.elBtnShareOver.hidden = !g.daily;
      }
    }

    this.show(panel);
  }
}
