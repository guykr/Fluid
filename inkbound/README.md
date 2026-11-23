# Inkbound

A single-player physics arcade game about sealing off the void with living ink.

Fire a ribbon of ink from the launcher. It **bounces** off walls, pegs and your own
territory like a bubble-shooter shot. When it lands, the wet ink hardens into a wall,
and every pocket of the board that has **no wisps inside** floods with color in a
wave that pours out from the new line. If a wisp touches the ink while it is still
wet, the ink splashes and you lose a drop (a life). Fill the target percentage to
clear the level.

## Play

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/ (relative paths, host anywhere)
npm run preview  # serve the production build
npm test         # unit tests + a headless gameplay simulation
```

### Controls

| Action         | Mouse / keyboard              | Touch                   |
| -------------- | ----------------------------- | ----------------------- |
| Aim            | move the mouse                | drag on the board       |
| Fire           | left click                    | release                 |
| Bounces (0–3)  | mouse wheel, `0`–`3`, `W`/`S` | tap the dots in the bay |
| Swap ink color | right click or `Space`        | tap **NEXT**            |
| Move launcher  | `A`/`D` or arrow keys         | drag in the bottom bay  |
| Pause / mute   | `P` or `Esc` / `M`            | top-right buttons       |

### Scoring

- Each captured cell is worth points, multiplied by **×1.5 per bounce** the shot made.
- Sealing several pockets at once adds **+25% per extra pocket**.
- **Color link ×1.5**: the new pocket touches existing territory of the same color
  (swap colors to set these up).
- Pegs swallowed by your territory pop for a bonus.
- Level clear bonus: remaining drops, level number, and few shots used.

Each level adds a wisp, a peg and a little speed, and raises the fill target.

### New mechanics, one per level

| Level | Mechanic                  | What it does                                                                                                                                                                                            |
| ----- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | **Power orbs**            | Drifting orbs that you claim by sealing them inside your ink (or shooting a trail over them). The power fires when the color wave reaches the orb. Orbs in a pocket that holds a wisp can't be claimed. |
|       | ❄ Freeze                  | Wisps and drifting pegs slow to 30% for 6 s (stacks).                                                                                                                                                   |
|       | ◆ Hard ink                | Your next shot's wet ink can't be splashed: wisps bounce off it, and the shot passes through them. Up to 3 charges.                                                                                     |
|       | ● Drop                    | +1 life.                                                                                                                                                                                                |
| 3     | **Hunters** (red)         | While a shot is in flight they steer toward the nearest wet ink. They turn at a limited rate and get a 30% speed boost.                                                                                 |
| 4     | **Drifters** (lilac pegs) | Pegs on slow elliptical orbits, shown by a dotted path. One that wanders into your territory is swallowed for points.                                                                                   |
| 5     | **Eaters** (green)        | Each time one bounces off your territory it bites a chunk back into open space (never the border).                                                                                                      |

Each mechanic gets an intro card the first time it appears.

## Development

### Setup

Requires Node 20+ (22 recommended; `.nvmrc` pins it, so `nvm use` picks it up).

```bash
cd inkbound
nvm use        # optional, if you use nvm
npm ci         # exact dependency versions from package-lock.json
npm run dev    # http://localhost:5173 with hot reload
```

### Scripts

| Command                           | What it does                                                |
| --------------------------------- | ----------------------------------------------------------- |
| `npm run dev`                     | Dev server with hot reload, also reachable from your LAN    |
| `npm test` / `npm run test:watch` | Unit and simulation tests (Vitest), once or on every save   |
| `npm run typecheck`               | TypeScript, no emit                                         |
| `npm run lint`                    | ESLint (TypeScript rules)                                   |
| `npm run format` / `format:check` | Prettier: rewrite or verify formatting                      |
| `npm run check`                   | Everything above in one go. Run it before committing.       |
| `npm run build`                   | Production build in `dist/` (relative paths, host anywhere) |
| `npm run build:artifact`          | Single self-contained `dist-artifact/inkbound.html`         |
| `npm run preview`                 | Serve the production build                                  |

### VS Code

Open the `inkbound/` folder and accept the recommended extensions (ESLint,
Prettier, Vitest, EditorConfig, GLSL highlighting inside template strings).
Files format on save. Two launch configs are included:

- **Debug game in Chrome**: starts the dev server and opens Chrome with
  breakpoints in the TypeScript source.
- **Debug tests**: runs Vitest under the debugger.

### Testing on a phone

The dev server listens on your network. Run `npm run dev`, then open the
`Network:` URL it prints (for example `http://192.168.1.20:5173`) on a phone
connected to the same Wi-Fi.

### Debug tools

- `?debug` in the URL, or the backtick key, shows a performance overlay: frames
  per second, the slowest recent frame (red above 20 ms, a dropped frame at
  60 Hz), render resolution and particle count.
- `?q=0.5` pins the render resolution, so the automatic quality scaling stays
  out of the way while profiling.
- `?manual` starts with the game loop suspended. `window.inkbound.advance(seconds)`
  then steps the simulation and renders one frame. `window.inkbound.game` is the
  live game state.

## Tech stack

The brief was 60 fps, organic, physically smooth motion, so the game is written
directly against the GPU with no engine:

- **TypeScript + Vite**: tiny bundle (about 22 KB gzipped), instant dev reloads.
- **Raw WebGL2**: everything is drawn in about 5 draw calls per frame.
  - **Territory** is a 120×180 grid uploaded as two small textures each frame. A
    fragment shader blurs the field, warps it with animated noise and thresholds
    it. That gives soft, wobbling gel edges with lighting from the field
    gradient, marbled interiors and a glowing wet-ink layer, instead of
    blocky cells.
  - **Sprites** (wisps, pegs, droplets, sparks, aim guide) are one instanced draw
    of signed-distance-field shapes with squash and stretch.
  - **HDR bloom** (half-float targets, two-level blur), ACES tone mapping,
    vignette and grain.
  - Shockwave **ripples** distort the background lattice and the territory.
- **Fixed-step physics at 120 Hz** with render interpolation, so motion is identical
  and smooth at 60, 120 or 144 Hz. Shots are swept in 2-unit sub-steps (no
  tunneling) and get surface normals from a smoothed sample of nearby territory
  cells, so bounces follow the blobby shapes you see. Wisps collide elastically
  with each other and squash on impact with a spring.
- **Adaptive resolution**: if frames run long, the render scale drops (down to
  45%) and later recovers, keeping the frame rate steady on weak GPUs.
  `?q=0.5` pins it.
- **Procedural audio** (WebAudio): pentatonic bounce tones, a "whump" plus
  arpeggio that follows the fill wave, a convolution reverb and a compressor.
- **No per-frame allocations** on the hot paths (struct-of-arrays particle pool,
  typed-array grid), so garbage collection does not cause hitches.

## Code map

```
src/
  config.ts     constants, palette, level progression
  grid.ts       territory grid: wet ink, sealing, flood-fill capture, reveal timing
  game.ts       rules, shot/wisp/peg physics, level flow, attract-mode demo
  particles.ts  struct-of-arrays particle pool
  renderer.ts   WebGL2 pipeline, sprite batching, bloom, view fitting
  shaders.ts    GLSL: background, territory, SDF sprites, bloom, composite
  audio.ts      procedural sound
  hud.ts        DOM HUD, overlays, score popups
  main.ts       input, game loop, adaptive quality
  debug.ts      ?debug performance overlay
tests/
  grid.test.ts  capture and flood-fill correctness
  sim.test.ts   thousands of random shots with physical invariants checked
  depth.test.ts power orbs, hard ink, hunters, eaters, drifters, late-level sim
```
