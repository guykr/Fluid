import './style.css';
import { ARENA_H, STEP, WORLD_W, currentTheme, setPaletteTheme, type Theme } from './config';
import { Sound } from './audio';
import { DebugOverlay } from './debug';
import { Game, KEY_RAMP, KEY_SPEED_MAX, KEY_SPEED_MIN } from './game';
import { Hud } from './hud';
import { Renderer, SWAP_HALF_W } from './renderer';
import { SaveStore } from './save';
import { SecondaryTouches, TapGate } from './taps';

// ------------------------------------------------------------------ query & theme

const params = new URLSearchParams(location.search);
const rawSeed = params.get('seed');
const parsedSeed = rawSeed !== null && /^-?\d+$/.test(rawSeed.trim()) ? Number.parseInt(rawSeed.trim(), 10) : NaN;
const urlSeed = Number.isSafeInteger(parsedSeed) ? parsedSeed >>> 0 || 1 : undefined;

// one save for the run, records and settings (see save.ts)
const save = new SaveStore();
const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const systemTheme = (): Theme => (lightQuery.matches ? 'light' : 'dark');
const savedTheme = (): Theme | null => save.data.settings.theme;
function applyTheme(t: Theme) {
  setPaletteTheme(t);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#ebe6dc' : '#05060c');
}
applyTheme(savedTheme() ?? systemTheme());

const canvas = document.getElementById('c') as HTMLCanvasElement;
let renderer: Renderer;
try {
  renderer = new Renderer(canvas);
} catch (err) {
  console.error(err);
  (document.getElementById('nogl') as HTMLElement).hidden = false;
  throw err;
}
renderer.setReducedMotion(motionQuery.matches);
motionQuery.addEventListener('change', (e) => {
  renderer.setReducedMotion(e.matches);
});

const game = new Game(save, urlSeed);
const sound = new Sound(save.data.settings.muted);
let audioUnlocked = false;
function unlockAudio() {
  audioUnlocked = true;
  sound.unlock();
}

/** Toggle sound and remember it. */
function toggleMute() {
  const m = sound.toggleMute();
  save.setMuted(m);
  return m;
}

function setTheme(t: Theme) {
  applyTheme(t);
  hud.setTheme(t === 'light');
  save.setTheme(t);
}

function toggleTheme() {
  setTheme(currentTheme() === 'light' ? 'dark' : 'light');
}

function setColorblind(on: boolean) {
  save.setColorblind(on);
  hud.setColorblind(on);
  return on;
}

function toggleColorblind() {
  return setColorblind(!save.data.settings.colorblind);
}

function savePainting() {
  void renderer.capturePainting(game).then((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inkbound-level-${game.level}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

async function shareDaily(): Promise<boolean> {
  const text = game.dailyShareText();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      hud.announce('Daily result copied to clipboard.');
      return true;
    }
  } catch {
    /* fall through to legacy textarea copy */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) hud.announce('Daily result copied to clipboard.');
    return ok;
  } catch {
    return false;
  }
}

const hud = new Hud(game, renderer, {
  play: () => {
    unlockAudio();
    sound.start();
    game.paused = false;
    game.startGame();
  },
  daily: () => {
    unlockAudio();
    sound.start();
    game.paused = false;
    game.startDaily();
  },
  continue: () => {
    unlockAudio();
    sound.start();
    game.paused = false;
    game.continueRun();
  },
  reset: () => {
    sound.click();
    resetProgress();
  },
  next: () => {
    unlockAudio();
    sound.click();
    game.nextLevel();
  },
  resume: () => {
    sound.click();
    game.paused = false;
  },
  menu: () => {
    sound.click();
    game.paused = false;
    game.toTitle();
  },
  mute: () => toggleMute(),
  pause: () => togglePause(),
  theme: () => toggleTheme(),
  colorblind: () => toggleColorblind(),
  savePainting: () => savePainting(),
  shareDaily: () => shareDaily(),
});
hud.setMuted(sound.muted);
hud.setTheme(currentTheme() === 'light');
hud.setColorblind(save.data.settings.colorblind);

/** "Reset progress": erase the save, put the settings back to defaults, go to the title. */
function resetProgress() {
  game.resetProgress();
  sound.setMuted(false);
  hud.setMuted(false);
  hud.setColorblind(false);
  const t = systemTheme();
  applyTheme(t);
  hud.setTheme(t === 'light');
  game.paused = false;
  if (game.phase !== 'title') game.toTitle();
}
// follow the system setting until the player picks one
lightQuery.addEventListener('change', (e) => {
  if (savedTheme()) return;
  applyTheme(e.matches ? 'light' : 'dark');
  hud.setTheme(e.matches);
});
const debug = new DebugOverlay(game, renderer);

function togglePause() {
  if (game.phase !== 'playing') return;
  game.paused = !game.paused;
  hud.confirming = false;
  sound.click();
}

// ------------------------------------------------------------------ input

interface Touchy {
  id: number;
  mode: 'aim' | 'bay' | 'move';
  startX: number;
  startY: number;
  moved: boolean;
  /** An aiming hold where a second finger's tap already fired: lifting it doesn't fire again. */
  triggered?: boolean;
}
let active: Touchy | null = null;
/** Where the aiming finger is (world units): re-aimed every frame so it tracks while the launcher slides. */
let aimPos: [number, number] | null = null;
/** Other fingers that land while one is holding to aim. */
const secondary = new SecondaryTouches();
/** When the last launcher drag ended (ms): a press right after it is a grab, not a shot. */
let moveEndedAt = -1e9;
const FIRE_LOCKOUT_MS = 300;
/** Single tap = fire (after a short wait), double tap = send the launcher to the nearest wall point (touch/pen). */
const taps = new TapGate();

let cancelHintShown = false;
function setCancelHint(show: boolean) {
  if (cancelHintShown === show) return;
  cancelHintShown = show;
  hud.setCancelHint(show);
}

function capturePointer(id: number) {
  try {
    canvas.setPointerCapture(id);
  } catch {
    /* pointer already ended or synthetic event */
  }
}

/** A still touch/pen tap on the board: fire it later, or move the launcher if it completes a double tap. */
function boardTap(e: PointerEvent, wx: number, wy: number) {
  const r = taps.tap({ t: performance.now(), sx: e.clientX, sy: e.clientY, wx, wy });
  if (r === 'double') {
    game.moveLauncherToward(wx, wy);
    moveEndedAt = performance.now(); // the fire lockout covers the slide
  }
}
/** Last mouse position over the board, so the aim keeps tracking it while the launcher slides. */
let mouseAim: [number, number] | null = null;
/** The mouse is over the board: the aim guide shows only then (or while a finger is down). */
let mouseInBoard = false;

/** How close (world units) a press must be to the turret to grab it. */
const GRAB_R = 64;
/** A press this close to the turret never fires: too easy to mean "grab". */
const NO_FIRE_R = 96;

function inBay(wy: number) {
  return wy > ARENA_H + 4;
}

function inBoard(wx: number, wy: number) {
  return wx >= 0 && wx <= WORLD_W && wy >= 0 && wy <= ARENA_H;
}

function nearTurret(wx: number, wy: number) {
  const L = game.launcher;
  return Math.hypot(wx - L.x, wy - L.y) < GRAB_R;
}

function setCursor(c: string) {
  if (canvas.style.cursor !== c) canvas.style.cursor = c;
}

function bayTap(wx: number) {
  // the LOADED / NEXT chips sit in the middle of the bay: tap them to swap
  if (Math.abs(wx - WORLD_W / 2) < SWAP_HALF_W) {
    game.swapColors();
    return true;
  }
  return false;
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (game.phase !== 'playing' || game.paused) return;
  if (e.pointerType === 'mouse') {
    if (e.button === 2) {
      game.swapColors();
      return;
    }
    if (e.button === 1) {
      e.preventDefault();
      if (inBoard(wx, wy)) {
        game.moveLauncherToward(wx, wy);
        moveEndedAt = performance.now();
      }
      return;
    }
    if (e.button !== 0) return;
    if (e.shiftKey && inBoard(wx, wy)) {
      game.moveLauncherToward(wx, wy);
      moveEndedAt = performance.now();
      return;
    }
  }
  const start = { id: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
  // A finger is already holding to aim: this one may only double-tap (move) or press bay buttons.
  if (active && active.mode === 'aim' && e.pointerType !== 'mouse') {
    secondary.down(e.pointerId, e.clientX, e.clientY, inBay(wy));
    capturePointer(e.pointerId);
    return;
  }
  if (inBay(wy)) {
    active = { ...start, mode: 'bay' };
    capturePointer(e.pointerId);
    return;
  }
  // Grab the turret, or press anywhere off the board, to slide it along the walls.
  if (nearTurret(wx, wy) || !inBoard(wx, wy)) {
    active = { ...start, mode: 'move' };
    capturePointer(e.pointerId);
    if (!inBoard(wx, wy)) game.moveLauncherToward(wx, wy);
    setCursor('grabbing');
    return;
  }
  // Touch / pen double tap: handled when the second press is released.
  if (e.pointerType !== 'mouse' && taps.wouldDouble(performance.now(), e.clientX, e.clientY)) {
    active = { ...start, mode: 'aim' };
    capturePointer(e.pointerId);
    return;
  }
  // A press near (but not on) the turret is ambiguous: treat it as a grab, never a shot.
  // So is any press while the turret is still sliding after a drag, or just after one.
  if (
    Math.hypot(wx - game.launcher.x, wy - game.launcher.y) < NO_FIRE_R ||
    (game.launcher.move === 0 && game.launcherSliding()) ||
    performance.now() - moveEndedAt < FIRE_LOCKOUT_MS
  ) {
    active = { ...start, mode: 'move' };
    capturePointer(e.pointerId);
    setCursor('grabbing');
    return;
  }
  if (e.pointerType === 'mouse') {
    game.aimAt(wx, wy);
    game.fire();
    return;
  }
  // touch / pen: aim while held, fire on release
  active = { ...start, mode: 'aim' };
  capturePointer(e.pointerId);
  secondary.endHold();
  aimPos = [wx, wy];
  setCancelHint(false);
  game.aimAt(wx, wy);
});

canvas.addEventListener('pointermove', (e) => {
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (secondary.has(e.pointerId)) {
    secondary.move(e.pointerId, e.clientX, e.clientY);
    return;
  }
  if (active && active.id === e.pointerId) {
    if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > 8) active.moved = true;
    if (active.mode === 'aim') {
      aimPos = [wx, wy];
      const cancelling = inBay(wy);
      setCancelHint(cancelling);
      if (!cancelling) game.aimAt(wx, wy);
    } else if (active.moved) game.moveLauncherToward(wx, wy);
    return;
  }
  if (e.pointerType !== 'mouse') return;
  mouseInBoard = inBoard(wx, wy);
  const playing = game.phase === 'playing' && !game.paused;
  const grab = playing && (nearTurret(wx, wy) || (!inBoard(wx, wy) && !inBay(wy)));
  setCursor(grab ? 'grab' : 'crosshair');
  mouseAim = inBoard(wx, wy) && !nearTurret(wx, wy) ? [wx, wy] : null;
  if (mouseAim) game.aimAt(wx, wy);
});

canvas.addEventListener('pointerleave', () => {
  mouseAim = null;
  mouseInBoard = false;
});

function endPointer(e: PointerEvent, cancelled: boolean) {
  if (secondary.has(e.pointerId)) {
    const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
    if (cancelled || game.phase !== 'playing' || game.paused) {
      secondary.cancel(e.pointerId);
      return;
    }
    const r = secondary.up(e.pointerId, performance.now(), e.clientX, e.clientY, wx, wy);
    // no moveEndedAt here: the aiming finger's release must still fire
    if (r === 'double') game.moveLauncherToward(wx, wy);
    else if (r === 'bay') bayTap(wx);
    else if (r === 'fire' && active?.mode === 'aim' && game.canFire()) {
      // a trigger tap: shoot along the held aim, and the aiming finger keeps aiming
      if (aimPos) game.aimAt(aimPos[0], aimPos[1]);
      game.fire();
      active.triggered = true;
    }
    return;
  }
  if (!active || active.id !== e.pointerId) return;
  const a = active;
  active = null;
  aimPos = null;
  setCancelHint(false);
  if (a.mode === 'aim') secondary.endHold();
  if (a.mode === 'move') {
    setCursor('grab');
    moveEndedAt = performance.now();
  }
  if (cancelled || game.phase !== 'playing') return;
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (a.mode === 'bay') {
    if (!a.moved && !bayTap(wx)) game.moveLauncherToward(wx, wy);
  } else if (a.mode === 'aim' && !inBay(wy) && !a.triggered) {
    game.aimAt(wx, wy);
    // a drag-to-aim fires at once; a still tap waits to see if it is a double tap
    if (a.moved) game.fire();
    else boardTap(e, wx, wy);
  }
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
canvas.addEventListener('lostpointercapture', (e) => {
  if (secondary.has(e.pointerId)) secondary.cancel(e.pointerId);
  else if (active && active.id === e.pointerId) endPointer(e, true);
});

const held = new Set<string>();
function updateMove() {
  const l = held.has('ArrowLeft') || held.has('KeyA');
  const r = held.has('ArrowRight') || held.has('KeyD');
  const fine = held.has('ShiftLeft') || held.has('ShiftRight');
  game.steerLauncher((r ? 1 : 0) - (l ? 1 : 0), fine);
}

window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.repeat && !e.code.startsWith('Arrow') && e.code !== 'KeyA' && e.code !== 'KeyD') return;
  held.add(e.code);
  updateMove();
  switch (e.code) {
    case 'Space':
      if (game.phase === 'playing' && !game.paused && !hud.confirming) {
        e.preventDefault();
        game.swapColors();
      }
      break;
    case 'KeyP':
    case 'Escape':
      // Escape first backs out of the "Erase progress?" card
      if (hud.confirming) hud.confirming = false;
      else togglePause();
      break;
    case 'KeyT':
      toggleTheme();
      break;
    case 'KeyM':
      hud.setMuted(toggleMute());
      break;
    case 'Enter': {
      if (hud.confirming) break; // never erase, or play, from a stray Enter
      const overlay = document.getElementById('overlay');
      const focused = document.activeElement;
      // Let native Enter activate whichever button inside an overlay panel is currently focused.
      if (focused instanceof HTMLButtonElement && overlay?.contains(focused)) break;
      let btn: HTMLElement | null = null;
      if (game.phase === 'title') btn = document.getElementById('btn-play');
      else if (game.phase === 'cleared') btn = document.getElementById('btn-next');
      else if (game.phase === 'gameover') btn = document.getElementById('btn-again');
      else if (game.paused) btn = document.getElementById('btn-resume');
      if (btn && !btn.hidden) {
        e.preventDefault();
        btn.click();
      }
      break;
    }
  }
});
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  updateMove();
});
window.addEventListener('blur', () => {
  held.clear();
  updateMove();
  active = null;
  aimPos = null;
  setCancelHint(false);
  if (game.phase === 'playing' && !game.paused) game.paused = true;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    held.clear();
    updateMove();
    active = null;
    aimPos = null;
    setCancelHint(false);
    taps.cancel();
    secondary.clear();
    if (game.phase === 'playing' && !game.paused) game.paused = true;
    sound.setMood(false, 0, false);
  } else if (audioUnlocked) {
    sound.unlock();
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
  hud.layout();
});

// ------------------------------------------------------------------ events

const buzz = (ms: number | number[]) => {
  try {
    // Browsers block (and log) vibration until the user has interacted.
    if (!sound.muted && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
};

function drainEvents() {
  for (const ev of game.events) {
    switch (ev.type) {
      case 'shoot':
        sound.shoot();
        break;
      case 'bounce':
        sound.bounce(ev.n);
        break;
      case 'peg':
        sound.peg();
        break;
      case 'knock':
        sound.knock();
        buzz(10);
        break;
      case 'bumper':
        sound.bumper();
        break;
      case 'capture':
        sound.capture(ev.cells, ev.reveal, ev.pops, ev.combo);
        buzz(ev.cells > 1500 ? [18, 40, 18] : 12);
        break;
      case 'seal-empty':
        sound.sealEmpty();
        break;
      case 'popup':
        hud.popup(ev.x, ev.y, ev.text, ev.color, ev.size);
        if (ev.text === 'Last drop!') hud.announce('Last ink drop remaining.');
        break;
      case 'break':
        sound.breakTrail();
        buzz([40, 30, 60]);
        break;
      case 'absorb':
        sound.absorb();
        break;
      case 'wisp-pop':
        sound.wispPop(ev.i, ev.combo);
        break;
      case 'trick':
        sound.trick();
        break;
      case 'levelclear':
        sound.levelClear();
        hud.announce(`Level ${game.level} cleared. Bonus ${ev.bonus.toLocaleString()} points.`);
        break;
      case 'gameover':
        sound.gameOver();
        hud.announce(
          `Game over. Final score ${Math.round(game.score).toLocaleString()} on level ${game.level}.${ev.best ? ' New best!' : ''}`,
        );
        break;
      case 'levelstart':
        hud.levelToast(ev.level, ev.target, ev.bouncy);
        hud.announce(
          `Level ${ev.level}. Fill ${Math.round(ev.target * 100)} percent or pop all wisps.${ev.bouncy ? ' Bouncy walls.' : ''}`,
        );
        break;
      case 'swap':
        sound.swap();
        break;
      case 'lives':
        break;
      case 'pickup':
        sound.pickup();
        break;
      case 'power':
        sound.power(ev.kind);
        buzz(15);
        break;
      case 'bite':
        sound.bite();
        break;
      case 'intro':
        hud.intro(ev.cards);
        break;
    }
  }
  game.events.length = 0;
}

// ------------------------------------------------------------------ adaptive quality

// Keep the frame rate smooth on weaker GPUs by trading render resolution,
// adapting the target frame budget to the display's natural refresh rate.
const forcedQ = Number(params.get('q'));
if (forcedQ > 0) {
  renderer.quality = Math.min(1, Math.max(0.2, forcedQ));
  renderer.resize();
}
const MIN_BUDGET = 1 / 144;
const MAX_BUDGET = 1 / 30;
const RESIZE_COOLDOWN = 2.0;

let budget = 1 / 60;
let dtEma = 1 / 60;
let slowTime = 0;
let fastTime = 0;
let resizeCooldown = 0;

function targetRefreshPeriod(interval: number) {
  if (interval < 0.0078) return 1 / 144;
  if (interval < 0.011) return 1 / 120;
  if (interval < 0.013) return 1 / 90;
  if (interval < 0.022) return 1 / 60;
  return 1 / 30;
}

function adaptQuality(rawDt: number) {
  if (forcedQ > 0 || document.hidden || rawDt <= 0 || rawDt > 0.15) return;
  const dt = Math.min(rawDt, 0.1);
  if (resizeCooldown > 0) resizeCooldown = Math.max(0, resizeCooldown - dt);

  const clamped = Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, rawDt));
  const steady = rawDt >= MIN_BUDGET * 0.85 && rawDt <= MAX_BUDGET * 1.15 && Math.abs(rawDt - dtEma) < dtEma * 0.18;
  dtEma += (clamped - dtEma) * 0.08;
  if (steady) {
    const target = targetRefreshPeriod(dtEma);
    const rate = target < budget ? 0.1 : 0.04;
    budget = Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, budget + (target - budget) * rate));
  }

  if (rawDt > budget * 1.32) {
    slowTime += dt;
    fastTime = 0;
  } else {
    slowTime = Math.max(0, slowTime - dt * 0.5);
    if (rawDt < budget * 1.12) fastTime += dt;
    else fastTime = 0;
  }

  if (resizeCooldown > 0) return;
  if (slowTime > 0.75 && renderer.quality > 0.45) {
    renderer.quality = Math.max(0.45, renderer.quality * 0.8);
    renderer.resize();
    slowTime = 0;
    fastTime = 0;
    resizeCooldown = RESIZE_COOLDOWN;
  } else if (fastTime > 6 && renderer.quality < 1) {
    renderer.quality = Math.min(1, renderer.quality * 1.15);
    renderer.resize();
    fastTime = 0;
    slowTime = 0;
    resizeCooldown = RESIZE_COOLDOWN;
  }
}

// ------------------------------------------------------------------ loop

let last = performance.now();
let acc = 0;
let manual = params.has('manual'); // debug: drive frames by hand
function frame(now: number) {
  if (manual) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  if (game.phase !== 'playing' || game.paused) {
    taps.cancel();
    secondary.clear();
    setCancelHint(false);
  } else {
    const shot = taps.due(performance.now());
    if (shot) {
      game.aimAt(shot.wx, shot.wy);
      game.fire();
    }
  }
  const rawDt = (now - last) / 1000;
  const dt = Math.min(rawDt, 0.1);
  last = now;
  adaptQuality(rawDt);
  debug.frame(rawDt);

  const aimInCancelZone = active?.mode === 'aim' && aimPos !== null && inBay(aimPos[1]);
  // a tapped shot waiting out the double-tap window keeps the guide (and the drop's aim) up
  const showGuide = !aimInCancelZone && (mouseInBoard || active?.mode === 'aim' || active?.mode === 'move' || taps.pending !== null);
  renderer.aimGuide = showGuide;
  game.aimPreviewEnabled = showGuide;

  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 12) {
    game.step(STEP);
    acc -= STEP;
    steps++;
  }
  if (steps >= 12) acc = 0;
  const activePlay = game.phase === 'playing' && !game.paused;
  if (activePlay) {
    if (aimPos && active?.mode === 'aim' && !aimInCancelZone) game.aimAt(aimPos[0], aimPos[1]);
    else if (mouseAim && !active) game.aimAt(mouseAim[0], mouseAim[1]);
  }
  sound.setMood(activePlay && !game.wipe, game.progress(), game.frozen());
  if (activePlay && !game.wipe) {
    const L = game.launcher;
    let slideSpeed = Math.abs(L.vs);
    if (L.move !== 0 && !L.fine) {
      const k = Math.min(1, L.keyHeld / KEY_RAMP);
      slideSpeed = KEY_SPEED_MIN + (KEY_SPEED_MAX - KEY_SPEED_MIN) * k * k * (3 - 2 * k);
    }
    if (slideSpeed > 220) sound.slide(Math.min(1, slideSpeed / 1000));
  }

  renderer.render(game, acc / STEP);
  drainEvents();
  hud.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ PWA

if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') &&
  !import.meta.env.DEV
) {
  const registerSw = () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {});
  };
  if (document.readyState === 'complete') registerSw();
  else window.addEventListener('load', registerSw, { once: true });
}

// ------------------------------------------------------------------ debug & agent API

(window as unknown as { inkbound: unknown }).inkbound = {
  game,
  renderer,
  hud,
  /** Suspend the real-time loop; then `advance(sec)` steps and renders one frame. */
  manual(on: boolean) {
    manual = on;
  },
  advance(sec: number) {
    for (let i = 0; i < Math.round(sec / STEP); i++) game.step(STEP);
    renderer.render(game, 0);
    drainEvents();
    hud.update(sec);
  },
  snapshot() {
    const L = game.launcher;
    return {
      phase: game.phase,
      paused: game.paused,
      level: game.level,
      daily: game.daily,
      dailyDate: game.dailyDate,
      dailyCleared: game.dailyCleared,
      dailyDone: game.dailyDone,
      seed: game.seed,
      score: game.score,
      best: game.best,
      lives: game.lives,
      hardCharges: game.hardCharges,
      prismReady: game.prismReady,
      progress: game.progress(),
      target: game.spec.target,
      bouncy: game.spec.wallBounces > 0,
      theme: currentTheme(),
      colorblind: save.data.settings.colorblind,
      quality: renderer.quality,
      fps: debug.fps,
      launcher: { x: L.x, y: L.y, s: L.s, angle: L.angle },
      queue: [...game.queue],
      wisps: game.wisps.map((w) => ({ x: w.x, y: w.y, kind: w.kind, color: w.color, popAt: w.popAt })),
      orbs: game.orbs.map((o) => ({ x: o.x, y: o.y, kind: o.kind })),
      popPreviewCount: game.popPreview.length,
      hasShot: !!game.shot,
      glError: renderer.gl.getError(),
    };
  },
  goto(level: number, seed?: number) {
    const lv = Math.max(1, Math.floor(level));
    game.wipe = null;
    game.wipeRadius = 0;
    game.paused = false;
    game.daily = false;
    game.dailyDate = '';
    game.dailyCleared = 0;
    game.dailyDone = false;
    game.setupLevel(lv, false, seed);
    game.phase = 'playing';
    game.phaseTime = 0;
    renderer.render(game, 0);
    drainEvents();
    hud.update(0);
  },
  setTheme(t: Theme) {
    setTheme(t);
  },
  setColorblind(on: boolean) {
    setColorblind(on);
  },
  fireAt(wx: number, wy: number) {
    game.aimAt(wx, wy);
    return game.fire();
  },
  startDaily(dateKey?: string) {
    game.paused = false;
    game.startDaily(dateKey);
  },
};
