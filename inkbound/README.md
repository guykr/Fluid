# Inkbound

A single-player physics arcade game about sealing off the void with living ink.

Fire a ribbon of ink from the launcher, which slides along all four walls. It **bounces** off walls, pegs and your own
territory like a bubble-shooter shot. When it lands, the wet ink hardens into a wall,
and every pocket of the board that has **no wisps inside** floods with color in a
wave that pours out from the new line. If a wisp touches the ink while it is still
wet, the ink splashes and you lose a drop (a life). Strike a wisp with the tip of the
shot, though, and it is **knocked aside**, clear of the ribbon.

**Match to pop.** Every wisp wears one of the ink colors. Trap a wisp in a small
pocket (at most 25% of the board) with ink of its own color and it doesn't hold the
pocket open: if no other-colored wisp shares it, the pocket floods and the wisp pops.
A matching shot that leaves the pocket bigger than that shows "Trap it smaller". While you aim, a pulsing ring marks the
wisps your loaded ink can pop; swap to the next color to change it. The ink queue
mostly deals colors that wisps on the board are wearing.

Fill the target percentage, or pop every wisp, to clear the level.

## Play

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/ (relative paths, host anywhere)
npm run preview  # serve the production build
npm test         # unit tests + a headless gameplay simulation
```

### Controls

| Action         | Mouse / keyboard                                    | Touch                              |
| -------------- | --------------------------------------------------- | ---------------------------------- |
| Aim            | move the mouse                                      | drag on the board                  |
| Fire           | left click                                          | release                            |
| Bounces (0–3)  | mouse wheel, `0`–`3`, `W`/`S`                       | tap the dots in the bay            |
| Swap ink color | right click or `Space`                              | tap **NEXT**                       |
| Move launcher  | drag it, click off the board, `A`/`D` or arrow keys | drag it, or drag in the bottom bay |
| Pause / mute   | `P` or `Esc` / `M`                                  | top-right buttons                  |

### Scoring

- Each captured cell is worth points, multiplied by **×1.5 per bounce** the shot made.
- Sealing several pockets at once adds **+25% per extra pocket**.
- Popping a wisp is worth 250, multiplied by the shot's bounce multiplier.
- Clearing a level by popping every wisp adds 1,000.
- Pegs swallowed by your territory pop for a bonus (+150); spinners and wells pay +200.
- Each shot that strikes a bumper pays +25.
- Level clear bonus: remaining drops, level number, and few shots used.

Level 1 is a single wisp on an empty board with a 70% target. Every other level adds a
wisp, and wisp speed and the fill target rise a little each level. The hostile wisps
(hunters, eaters) only arrive from level 6, once you have had a few levels with the
friendlier tools.

### New mechanics, one per level

| Level | Mechanic                           | What it does                                                                                                                                                                                            |
| ----- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | **Pegs**                           | Static pegs that shots bounce off without using up a bounce. Sealing one inside your territory pops it for +150.                                                                                        |
| 3     | **Power orbs**                     | Drifting orbs that you claim by sealing them inside your ink (or shooting a trail over them). The power fires when the color wave reaches the orb. Orbs in a pocket that holds a wisp can't be claimed. |
|       | ❄ Freeze                           | Wisps, drifting pegs and spinners slow to 30% for 6 s (stacks).                                                                                                                                         |
|       | ◆ Hard ink                         | Your next shot's wet ink can't be splashed: wisps bounce off it, and the shot knocks them harder. Up to 3 charges.                                                                                      |
|       | ● Drop                             | +1 life.                                                                                                                                                                                                |
| 4     | **Bumpers** (gold)                 | Springy pegs. A wisp that touches one is flung away, and every shot that strikes one scores +25.                                                                                                        |
| 5     | **Drifters** (lilac pegs)          | Pegs on slow elliptical orbits, shown by a dotted path. One that wanders into your territory is swallowed for points.                                                                                   |
| 6     | **Hunters** (spiky, red motes)     | While a shot is in flight they steer toward the nearest wet ink. They turn at a limited rate and get a 30% speed boost. A knocked hunter is dazed for a moment.                                         |
| 7     | **Spinners** (teal bars)           | Bars rotating about their centre. Shots bounce off them (the aim guide shows where), and they swat wisps along.                                                                                         |
| 8     | **Eaters** (chomping, green motes) | Each time one bounces off your territory it bites a chunk back into open space (never the border).                                                                                                      |
| 9     | **Gravity wells**                  | Swirling vortices that curve any shot passing nearby (the aim guide curves too) and pull wisps in. The black core is solid.                                                                             |

Each mechanic gets an intro card the first time it appears. Level 1 introduces match to pop.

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

- **TypeScript + Vite**: tiny bundle (about 26 KB gzipped), instant dev reloads.
- **Fredoka** (variable, Latin subset, self-hosted via `@fontsource-variable/fredoka`): the
  rounded UI face. Its width axis stretches the wordmark and keeps small labels compact.
  The Artifact build inlines it as a data URI.
- **Raw WebGL2**: everything is drawn in about 5 draw calls per frame.
  - **Territory** is a 120×180 grid uploaded as two small textures each frame. A
    fragment shader blurs the field, warps it with animated noise and thresholds
    it. That gives soft, wobbling gel edges with lighting from the field
    gradient, marbled interiors and a glowing wet-ink layer, instead of
    blocky cells.
  - **Sprites** (wisps, pegs, spinners, wells, the launcher, droplets, sparks, aim guide) are one instanced draw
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
  game.ts       rules, shot/wisp/obstacle physics, knockback, level flow, attract-mode demo
  track.ts      the launcher's rail around all four walls (rounded corners)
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
  track.test.ts the rail, aiming from any wall, firing from sides and corners
  depth.test.ts power orbs, hard ink, knockback, hunters, eaters, drifters,
                bumpers, spinners, wells, late-level sim
```
