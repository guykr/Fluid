import './style.css';
import { ARENA_H, MAX_BOUNCES, STEP, WORLD_W } from './config';
import { Sound } from './audio';
import { DebugOverlay } from './debug';
import { Game } from './game';
import { Hud } from './hud';
import { Renderer } from './renderer';

const canvas = document.getElementById('c') as HTMLCanvasElement;
let renderer: Renderer;
try {
  renderer = new Renderer(canvas);
} catch (err) {
  console.error(err);
  (document.getElementById('nogl') as HTMLElement).hidden = false;
  throw err;
}

const game = new Game();
const sound = new Sound();

const hud = new Hud(game, renderer, {
  play: () => {
    sound.unlock();
    sound.start();
    game.paused = false;
    game.startGame();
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
  mute: () => sound.toggleMute(),
  pause: () => togglePause(),
});
hud.setMuted(sound.muted);
const debug = new DebugOverlay(game, renderer);

function togglePause() {
  if (game.phase !== 'playing') return;
  game.paused = !game.paused;
  sound.click();
}

// ------------------------------------------------------------------ input

interface Touchy {
  id: number;
  mode: 'aim' | 'bay' | 'move';
  startX: number;
  startY: number;
  moved: boolean;
}
let active: Touchy | null = null;
/** Last mouse position over the board, so the aim keeps tracking it while the launcher slides. */
let mouseAim: [number, number] | null = null;

/** How close (world units) a press must be to the turret to grab it. */
const GRAB_R = 46;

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
  if (wx < 40 + MAX_BOUNCES * 30 + 20) {
    game.setBounces((game.bounces + 1) % (MAX_BOUNCES + 1));
    return true;
  }
  if (wx > WORLD_W - 110) {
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
  if (e.pointerType === 'mouse') {
    game.aimAt(wx, wy);
    game.fire();
    return;
  }
  // touch / pen: aim while held, fire on release
  active = { ...start, mode: 'aim' };
  game.aimAt(wx, wy);
});

canvas.addEventListener('pointermove', (e) => {
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (active && active.id === e.pointerId) {
    if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > 8) active.moved = true;
    if (active.mode === 'aim') game.aimAt(wx, wy);
    else if (active.moved) game.moveLauncherToward(wx, wy);
    return;
  }
  if (e.pointerType !== 'mouse') return;
  const playing = game.phase === 'playing' && !game.paused;
  const grab = playing && (nearTurret(wx, wy) || (!inBoard(wx, wy) && !inBay(wy)));
  setCursor(grab ? 'grab' : 'crosshair');
  mouseAim = inBoard(wx, wy) && !nearTurret(wx, wy) ? [wx, wy] : null;
  if (mouseAim) game.aimAt(wx, wy);
});

canvas.addEventListener('pointerleave', () => {
  mouseAim = null;
});

function endPointer(e: PointerEvent, cancelled: boolean) {
  if (!active || active.id !== e.pointerId) return;
  const a = active;
  active = null;
  if (a.mode === 'move') setCursor('grab');
  if (cancelled || game.phase !== 'playing') return;
  const [wx, wy] = renderer.screenToWorld(e.clientX, e.clientY);
  if (a.mode === 'bay') {
    if (!a.moved && !bayTap(wx)) game.moveLauncherToward(wx, wy);
  } else if (a.mode === 'aim' && !inBay(wy)) {
    game.aimAt(wx, wy);
    game.fire();
  }
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (game.phase !== 'playing' || game.paused) return;
    game.setBounces(game.bounces + (e.deltaY < 0 ? 1 : -1));
  },
  { passive: false },
);

const held = new Set<string>();
function updateMove() {
  const l = held.has('ArrowLeft') || held.has('KeyA');
  const r = held.has('ArrowRight') || held.has('KeyD');
  game.launcher.move = (r ? 1 : 0) - (l ? 1 : 0);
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
      togglePause();
      break;
    case 'KeyM':
      hud.setMuted(sound.toggleMute());
      break;
    case 'Enter':
      if (game.phase === 'title') document.getElementById('btn-play')!.click();
      else if (game.phase === 'cleared') document.getElementById('btn-next')!.click();
      else if (game.phase === 'gameover') document.getElementById('btn-again')!.click();
      else if (game.paused) document.getElementById('btn-resume')!.click();
      break;
    case 'Digit0':
    case 'Digit1':
    case 'Digit2':
    case 'Digit3':
      if (game.phase === 'playing') game.setBounces(Number(e.code.slice(5)));
      break;
    case 'KeyW':
    case 'ArrowUp':
      if (game.phase === 'playing') game.setBounces(game.bounces + 1);
      break;
    case 'KeyS':
    case 'ArrowDown':
      if (game.phase === 'playing') game.setBounces(game.bounces - 1);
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
        hud.levelToast(ev.level, ev.target);
        break;
      case 'swap':
        sound.swap();
        break;
      case 'bounces':
        sound.click();
        break;
      case 'lives':
        break;
      case 'power':
        sound.power(ev.kind);
        buzz(15);
        break;
      case 'bite':
        sound.bite();
        break;
      case 'intro':
        hud.intro(ev.title, ev.text);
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
  if (mouseAim && !active && game.phase === 'playing' && !game.paused) game.aimAt(mouseAim[0], mouseAim[1]);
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
