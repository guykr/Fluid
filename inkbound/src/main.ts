import './style.css';
import { ARENA_H, STEP, WORLD_W, currentTheme, setPaletteTheme, type Theme } from './config';
import { Sound } from './audio';
import { DebugOverlay } from './debug';
import { Game } from './game';
import { Hud } from './hud';
import { Renderer, SWAP_HALF_W } from './renderer';
import { SaveStore } from './save';
import { SecondaryTouches, TapGate } from './taps';

// ------------------------------------------------------------------ theme

// one save for the run, records and settings (see save.ts)
const save = new SaveStore();
const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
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

const game = new Game(save);
const sound = new Sound(save.data.settings.muted);
/** Toggle sound and remember it. */
function toggleMute() {
  const m = sound.toggleMute();
  save.setMuted(m);
  return m;
}

const hud = new Hud(game, renderer, {
  play: () => {
    sound.unlock();
    sound.start();
    game.paused = false;
    game.startGame();
  },
  continue: () => {
    sound.unlock();
    sound.start();
    game.paused = false;
    game.continueRun();
  },
  reset: () => {
    sound.click();
    resetProgress();
  },
  next: () => {
    sound.unlock();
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
});
hud.setMuted(sound.muted);
hud.setTheme(currentTheme() === 'light');

function toggleTheme() {
  const t: Theme = currentTheme() === 'light' ? 'dark' : 'light';
  applyTheme(t);
  hud.setTheme(t === 'light');
  save.setTheme(t);
}

/** "Reset progress": erase the save, put the settings back to defaults, go to the title. */
function resetProgress() {
  game.resetProgress();
  sound.setMuted(false);
  hud.setMuted(false);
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
/** Single tap = fire (after a short wait), double tap = send the launcher to the nearest wall point. */
const taps = new TapGate();

/** A still tap on the board: fire it later, or move the launcher if it completes a double tap. */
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
/** A mouse press this close to the turret never fires: too easy to mean "grab". */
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
  sound.unlock();
  canvas.setPointerCapture(e.pointerId);
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (game.phase !== 'playing' || game.paused) return;
  if (e.pointerType === 'mouse' && e.button === 2) {
    game.swapColors();
    return;
  }
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const start = { id: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
  // A finger is already holding to aim: this one may only double-tap (move) or press bay buttons.
  if (active && active.mode === 'aim' && e.pointerType !== 'mouse') {
    secondary.down(e.pointerId, e.clientX, e.clientY, inBay(wy));
    return;
  }
  if (inBay(wy)) {
    active = { ...start, mode: 'bay' };
    return;
  }
  // Grab the turret, or press anywhere off the board, to slide it along the walls.
  if (nearTurret(wx, wy) || !inBoard(wx, wy)) {
    active = { ...start, mode: 'move' };
    if (!inBoard(wx, wy)) game.moveLauncherToward(wx, wy);
    setCursor('grabbing');
    return;
  }
  // The second press of a double tap: handled when it is released (touch) or now (mouse).
  if (taps.wouldDouble(performance.now(), e.clientX, e.clientY)) {
    if (e.pointerType === 'mouse') boardTap(e, wx, wy);
    else active = { ...start, mode: 'aim' };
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
    setCursor('grabbing');
    return;
  }
  if (e.pointerType === 'mouse') {
    game.aimAt(wx, wy);
    boardTap(e, wx, wy);
    return;
  }
  // touch / pen: aim while held, fire on release
  active = { ...start, mode: 'aim' };
  secondary.endHold();
  aimPos = [wx, wy];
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
      game.aimAt(wx, wy);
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

const held = new Set<string>();
function updateMove() {
  const l = held.has('ArrowLeft') || held.has('KeyA');
  const r = held.has('ArrowRight') || held.has('KeyD');
  const fine = held.has('ShiftLeft') || held.has('ShiftRight');
  game.steerLauncher((r ? 1 : 0) - (l ? 1 : 0), fine);
}

window.addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.repeat && !e.code.startsWith('Arrow') && e.code !== 'KeyA' && e.code !== 'KeyD') return;
  held.add(e.code);
  updateMove();
  switch (e.code) {
    case 'Space':
      e.preventDefault();
      game.swapColors();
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
    case 'Enter':
      if (hud.confirming) break; // never erase, or play, from a stray Enter
      if (game.phase === 'title') document.getElementById('btn-play')!.click();
      else if (game.phase === 'cleared') document.getElementById('btn-next')!.click();
      else if (game.phase === 'gameover') document.getElementById('btn-again')!.click();
      else if (game.paused) document.getElementById('btn-resume')!.click();
      break;
  }
});
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  updateMove();
});
window.addEventListener('blur', () => {
  held.clear();
  updateMove();
  if (game.phase === 'playing' && !game.paused) game.paused = true;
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
        sound.capture(ev.cells, ev.reveal, ev.pops);
        buzz(ev.cells > 1500 ? [18, 40, 18] : 12);
        break;
      case 'seal-empty':
        sound.sealEmpty();
        break;
      case 'popup':
        hud.popup(ev.x, ev.y, ev.text, ev.color, ev.size);
        break;
      case 'break':
        sound.breakTrail();
        buzz([40, 30, 60]);
        break;
      case 'absorb':
        sound.absorb();
        break;
      case 'wisp-pop':
        sound.wispPop(ev.i);
        break;
      case 'levelclear':
        sound.levelClear();
        break;
      case 'gameover':
        sound.gameOver();
        break;
      case 'levelstart':
        hud.levelToast(ev.level, ev.target, ev.bouncy);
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

// Keep the frame rate smooth on weaker GPUs by trading render resolution.
const forcedQ = Number(new URLSearchParams(location.search).get('q'));
if (forcedQ > 0) {
  renderer.quality = Math.min(1, Math.max(0.2, forcedQ));
  renderer.resize();
}
let slowTime = 0;
let fastTime = 0;
function adaptQuality(dt: number) {
  if (forcedQ > 0 || document.hidden) return;
  if (dt > 0.021) {
    slowTime += dt;
    fastTime = 0;
  } else {
    slowTime = Math.max(0, slowTime - dt * 0.5);
    if (dt < 0.0175) fastTime += dt;
  }
  if (slowTime > 0.6 && renderer.quality > 0.45) {
    renderer.quality = Math.max(0.45, renderer.quality * 0.8);
    renderer.resize();
    slowTime = 0;
  } else if (fastTime > 6 && renderer.quality < 1) {
    renderer.quality = Math.min(1, renderer.quality * 1.15);
    renderer.resize();
    fastTime = 0;
  }
}

// ------------------------------------------------------------------ loop

let last = performance.now();
let acc = 0;
let manual = new URLSearchParams(location.search).has('manual'); // debug: drive frames by hand
function frame(now: number) {
  if (manual) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  if (game.phase !== 'playing' || game.paused) {
    taps.cancel();
    secondary.clear();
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
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 12) {
    game.step(STEP);
    acc -= STEP;
    steps++;
  }
  if (steps >= 12) acc = 0;
  if (game.phase === 'playing' && !game.paused) {
    if (aimPos && active?.mode === 'aim') game.aimAt(aimPos[0], aimPos[1]);
    else if (mouseAim && !active) game.aimAt(mouseAim[0], mouseAim[1]);
  }
  // a tapped shot waiting out the double-tap window keeps the guide (and the drop's aim) up
  renderer.aimGuide = mouseInBoard || active?.mode === 'aim' || active?.mode === 'move' || taps.pending !== null;
  renderer.render(game, acc / STEP);
  drainEvents();
  hud.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// handy for debugging from the console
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
};
