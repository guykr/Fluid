# Inkbound

A single-player physics arcade game about sealing off the void with living ink.

Fire a ribbon of ink from the launcher, which slides along all four walls. A shot stops at the first wall or piece of your own
territory it meets, and pegs deflect it along the way. On levels with **bouncy walls** (marked by a coil along
the edge) it rebounds once first, like a bubble-shooter bank shot. When it lands, the wet ink hardens into a wall,
and every pocket of the board that has **no wisps inside** floods with color in a
wave that pours down from the new line, like ink running down paper. The ribbon also **cures as it goes**:
each stretch hardens 0.7 s after it's laid, so it dries matte behind the glossy wet head. If a wisp
touches the still-wet part, that part splashes and you lose a drop (a life); cured ink just bounces
wisps off, and if the wet part splashes, the cured stretch stays on the board as a thin wall. Strike a wisp with the tip of the
shot, though, and it is **knocked aside**, clear of the ribbon.

**Match to pop.** Every wisp wears one of the ink colors. Trap a wisp in a small
pocket (at most 25% of the board) with ink of its own color and it doesn't hold the
pocket open: if no other-colored wisp shares it, the pocket floods and the wisp pops.
A matching shot that leaves the pocket bigger than that shows "Trap it smaller". While you aim, a pulsing ring marks the
wisps your loaded ink can pop; swap to the next color to change it. The ink queue
mostly deals colors that wisps on the board are wearing.

**Telling things apart.** Each kind of moving thing has its own look in both themes:

- **Wisps** (the enemies) are living ink drops with **eyes** that look where they're
  heading, and they stretch as they travel. Hunters are spiky and scowl; eaters have
  a chomping mouth.
- **Power orbs** are **gold rounded-diamond tokens** with an icon (snowflake, diamond,
  drop, prism, bolt, blot). They bob gently and never wear an ink color.
- **Pegs, bumpers, drifters and spinners** are flat and inert, with no eyes and no glow
  until a shot strikes them. Drifting pegs show their path as a dotted track.

Fill the target percentage, or pop every wisp, to clear the level.

## Play

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/ (relative paths, host anywhere)
npm run preview  # serve the production build
npm test         # unit tests + a headless gameplay simulation
```

### Modes, Accessibility & Sharing

- **Daily Ink**: a seeded daily challenge where everyone gets the same deterministic sequence of boards for the day, with its own saved daily best.
- **Save artwork**: export your finished ink canvas from the level-clear or game-over screen as an image.
- **Colorblind mode**: adds distinct visual markers alongside ink colors so matching wisps and loaded ink never relies on hue alone.
- **Offline PWA**: installable as a standalone app (`manifest.webmanifest` + cache-first `sw.js` service worker) so it plays offline after the first visit.

### Saving

Progress is saved in the browser (one versioned `localStorage` key, `inkbound.save.v1`):

- **The run in progress**, as it stood when its current level began. After a reload (or
  quitting to the menu) the title offers **Continue · Level N**, which replays that level
  fresh with the same score, drops and hard-ink charges. **New game** starts over. A
  finished run (game over) clears it.
- **Records**: best score, Daily Ink record, and furthest level reached, shown on the title screen.
- **Settings**: light/dark theme, colorblind mode, and sound.

**Reset progress** (in the pause menu, and a small link on the title screen) asks for
confirmation, then erases all of it: theme back to the system default, sound on. If the
browser blocks storage (private mode, a sandboxed page), the game still works; it just
doesn't remember anything between visits.

### Controls

| Action               | Mouse / keyboard                                                                                                                                                                               | Touch                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Aim                  | move the mouse                                                                                                                                                                                 | drag on the board                            |
| Fire                 | left click (instant)                                                                                                                                                                           | release (drag into bottom bay to cancel aim) |
| Swap ink color       | right click or `Space`                                                                                                                                                                         | tap **NEXT**                                 |
| Move launcher        | drag it, `Shift`+click, middle-click, click off the board, or hold `A`/`D` (or arrows): starts slow, speeds up, stops dead on release; tap for a small exact step; hold `Shift` for fine moves | drag it, or drag in the bottom bay           |
| Pause / mute / theme | `P` or `Esc` / `M` / `T`                                                                                                                                                                       | top-right buttons                            |

### Scoring

- Each captured cell is worth 1.5 points (rounded to 5s per pocket).
- Sealing several pockets at once adds **+25% per extra pocket**.
- Popping a wisp is worth 375.
- Clearing a level by popping every wisp adds 1,000.
- Pegs swallowed by your territory pop for a bonus (+150); spinners and wells pay +200.
- Each shot that strikes a bumper pays +25.
- Level clear bonus: remaining drops, level number, and few shots used.

Level 1 is a single wisp on an empty board, and you clear it by popping that wisp (its
95% fill target is a fallback); on levels 1–2 the ink queue only deals colors the wisps
wear. Wisps per level: 1, 2, 2, 2, 2, 3, 3, 3, 4 for levels 1–9, then one more every two
levels (up to 9). From level 2 the fill target starts at 71% and rises 1.2 points a level
(up to 85%), and wisp speed rises a little each level. The hostile wisps (hunters, eaters)
only arrive from level 7; on levels 7–8 hunters turn slower and ignore a shot for its first
0.9 s, and the HUD warns when you are down to your last drop.

### New mechanics, one per level

| Level | Mechanic                                          | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | **Pegs**                                          | Static pegs that deflect shots (they never end a shot). Sealing one inside your territory pops it for +150.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3     | **Power orbs**                                    | Gold rounded-diamond tokens with an icon inside (they bob, never wobble, and never wear an ink color) that you claim two ways: **hit one with the flying ink** (it's collected on the spot and the ribbon flows on; the aim guide rings any orb on its path), or seal it inside your territory (the power fires when the color wave reaches it; orbs in a pocket that holds a wisp can't be claimed this way). A splashed ribbon collects nothing further. Hard ink collected by a ribbon hardens that ribbon at once; otherwise it's saved for your next shot. |
|       | ❄ Freeze                                          | Wisps, drifting pegs and spinners slow to 30% for 6 s (stacks).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
|       | ◆ Hard ink                                        | Your next shot's wet ink can't be splashed: wisps bounce off it, and the shot knocks them harder. Up to 3 charges.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|       | ● Drop                                            | +1 life.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|       | ✦ Prism                                           | Universal ink charge: your shot matches and pops wisps of any color when trapped in a small pocket.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
|       | ⚡ Quick-Dry                                      | Temporarily cures wet ribbons far faster behind the head, leaving wisps much less wet ink to splash.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
|       | ◉ Ink Blot                                        | Stamps an instant burst of solid ink territory around the orb when claimed, carving space right out of the void.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 4     | **Bouncy walls**                                  | On some levels the walls are springy, shown by a coil along the edge and called out at level start: a shot rebounds once off a wall or your territory before it stops. Levels 4, 6, 11, 12 and 14 are bouncy, then 2 in every 5; hostile ideas always arrive on plain walls.                                                                                                                                                                                                                                                                                    |
| 5     | **Bumpers** (graphite on paper, gold in the dark) | Springy pegs. A wisp that touches one is flung away, and every shot that strikes one scores +25.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 6     | **Drifters** (dotted tracks)                      | Pegs on slow elliptical orbits, shown by a dotted path. One that wanders into your territory is swallowed for points.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 7     | **Hunters** (spiky, scowling)                     | While a shot is in flight they steer toward the nearest wet ink. They turn at a limited rate and get a 30% speed boost. A knocked hunter is dazed for a moment.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 8     | **Spinners** (teal bars)                          | Bars rotating about their centre. Shots bounce off them (the aim guide shows where), and they swat wisps along.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 9     | **Eaters** (chomping mouth)                       | Each time one bounces off your territory it bites a chunk back into open space (never the border).                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 10    | **Gravity wells**                                 | Swirling vortices that curve any shot passing nearby (the aim guide curves too) and pull wisps in. The black core is solid.                                                                                                                                                                                                                                                                                                                                                                                                                                     |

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
- `?seed=12345` pins the deterministic simulation RNG seed for reproducible levels
  and visual QA.
- `?manual` starts with the game loop suspended. `window.inkbound.advance(seconds)`
  then steps the simulation and renders one frame. `window.inkbound` also exposes
  `game`, `renderer`, `hud`, `manual()`, `snapshot()`, `goto()`, `setTheme()`,
  and `fireAt()`.

## Tech stack

The brief was 60 fps, organic, physically smooth motion, so the game is written
directly against the GPU with no engine:

- **TypeScript + Vite**: tiny bundle (about 46 KB gzipped JS), instant dev reloads.
- **Fraunces** (upright and italic) and **Bricolage Grotesque** (variable, Latin subsets,
  self-hosted via `@fontsource-variable`). Fraunces, a soft and slightly wonky serif, is the
  game's voice: the wordmark, level titles, menu headings, buttons, scores and stats, with its
  italic for asides and pencil-note labels. Bricolage Grotesque sets body copy and the small UI.
  Figures are tabular lining numerals. The Artifact build inlines all three files as data URIs
  (about 210 KB).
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
- **Offline PWA**: installable web manifest (`public/manifest.webmanifest`,
  `public/icon.svg`) paired with a cache-first service worker (`public/sw.js`).

## Code map

```
public/
  manifest.webmanifest  PWA install manifest
  icon.svg              app icon
  sw.js                 cache-first offline service worker
src/
  config.ts             constants, palettes, level progression, power types
  math.ts               clamp, lerp, smoothstep, deterministic PRNG
  grid.ts               territory grid: wet ink, sealing, flood-fill capture, reveal timing
  levelgen.ts           deterministic level, wisp, and obstacle placement
  scoring.ts            capture, combo, wisp-pop, obstacle, and clear-bonus scoring
  game.ts               rules, shot/wisp/obstacle physics, knockback, level flow, attract-mode demo
  track.ts              the launcher's rail around all four walls (rounded corners)
  particles.ts          struct-of-arrays particle pool
  save.ts               versioned localStorage save store and migration
  taps.ts               touch tap/double-tap gate and secondary-touch tracking
  renderer.ts           WebGL2 pipeline, sprite batching, bloom, view fitting
  shaders.ts            shader registry / program sources
  shaders/*.glsl        GLSL shaders: background, territory, SDF sprites, bloom, composite
  audio.ts              procedural sound
  hud.ts                DOM HUD, overlays, score popups, Daily Ink & artwork export
  main.ts               input, game loop, adaptive quality, debug console hook
  debug.ts              ?debug performance overlay
tests/
  grid.test.ts          capture and flood-fill correctness
  sim.test.ts           thousands of random shots with physical invariants checked
  track.test.ts         the rail, aiming from any wall, firing from sides and corners
  depth.test.ts         power orbs, hard ink, knockback, hunters, eaters, drifters,
                        bumpers, spinners, wells, late-level sim
  cure.test.ts          progressive wet-ink curing and partial splash persistence
  pickup.test.ts        direct-hit and flood-fill power-orb collection
  save.test.ts          save persistence, legacy migration, and blocked storage fallback
  taps.test.ts          tap/double-tap timing and multi-touch gating
  keyboard.test.ts      keyboard launcher ramp, tap steps, and fine steering
  theme.test.ts         light/dark palette mutation and ink-on-paper color math
```
