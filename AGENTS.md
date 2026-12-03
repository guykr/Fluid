# Inkbound — Agent Engineering Handbook

## Workspace Layout

- The app lives in `inkbound/`. Run every npm command from `inkbound/` (or via `npm --prefix inkbound <cmd>`).
- Leave untracked root files untouched (`.claude/`, `inkbound-explainer.html`, `inkbound-explainer.md`).
- Never commit or push unless explicitly requested.

## Verification Gate (Required Before Finishing)

```bash
cd inkbound && npm run check && npm run build:artifact
```

Never claim work is complete until all five pass:

1. `npm run typecheck` (`tsc --noEmit`)
2. `npm run lint` (`eslint .`)
3. `npm run format:check` (`prettier --check .`)
4. `npm test` (`vitest run`)
5. `npm run build:artifact` (`vite build` + single-file `dist-artifact/inkbound.html`)

## Critical Cross-File Contracts

Breaking any of these causes subtle visual corruption, test nondeterminism, or broken Artifact builds:

1. **Light ("paper") theme inverted ink-density model** (`src/config.ts`, `src/renderer.ts`, `src/shaders.ts` / `src/shaders/*.glsl`)
   - In Light mode, scene RGB encodes **ink density** (`0 = bare paper white`, higher values = darker ink soaking into paper) and `COMPOSITE_FS` converts density into tinted paper.
   - **Never** draw `vec3(0.0)` expecting black in Light mode — it renders bare paper white.
   - **Never** add bright white (`vec3(1.0)`) for a highlight/flash in Light mode — high RGB composites as heavy dark ink.
   - **Never** run bloom passes in Light mode — bloom smears dark ink halos onto the paper.

2. **Territory texture bit packing** (`src/grid.ts` <-> `src/shaders/terrain.frag.glsl` / `src/shaders.ts`)
   - `uColor.rgb` = palette RGB; `uColor.a` = stroke paint layer (`0 = empty`, `1..254 = stroke order`, `255 = border`). **Never** treat `uColor.a` as alpha or coverage — seam compositing compares integer paint layers.
   - `uField.rgb` = solid / wet / flash coverage; `uField.a` = `(drip7 << 1) | nearSeamBit` (upper 7 bits = drip progress `0..127`, bit 0 = exact seam/drip flag). Always read `uField.a` via `texelFetch` (nearest integer texel), never bilinear `texture()`, or bit 0 gets smeared and corrupts seam/drip rendering.

3. **Live palette mutation** (`src/config.ts`, `src/renderer.ts`, `src/hud.ts`)
   - `PALETTE` is mutated **in place** by `setPaletteTheme()` so cached references stay valid across theme toggles. Do not replace the `PALETTE` array or freeze its entries.
   - For DOM styling, always use `rgbTuple()` / `cssColor()` from `src/config.ts` so UI chrome stays synced with the active theme's composited ink colors.

4. **Fixed 120 Hz step & zero hot-path allocations** (`src/grid.ts`, `src/game.ts`, `src/renderer.ts`, `src/hud.ts`)
   - Physics runs at fixed `STEP = 1 / 120` with render interpolation.
   - Do **not** allocate per-frame or per-cell arrays, objects, or closures inside `Grid`, `Game.step`, `Renderer.render`, or `Hud.update`. Reuse typed arrays, struct-of-arrays pools (`particles.ts`), and scratch structs to avoid GC frame hitches.

5. **Single-file Artifact build** (`scripts/build-artifact.mjs`, `index.html`, `src/style.css`)
   - The compiled JS bundle must never contain the literal substring `</script`.
   - The compiled CSS must not retain relative `url(./...)` paths (fonts are inlined as base64 data URIs).
   - Manifest `<link rel="manifest">` and service worker registration tags are stripped for Artifact output so the standalone HTML makes zero network requests.

6. **Deterministic simulation** (`src/math.ts`, `src/game.ts`, `src/grid.ts`, `src/levelgen.ts`)
   - Always use `rng(seed)` from `src/math.ts` — **never** raw `Math.random()` — inside `Game`, `levelgen`, or `Grid.pour()`. Deterministic PRNG keeps unit tests, Daily Ink seeds, and visual QA snapshots reproducible.

## Debug & QA Controls

- **URL query parameters**:
  - `?debug` (or backtick `` ` ``): toggle performance overlay (FPS, worst frame ms, render scale, particle count).
  - `?q=0.5`: pin render resolution scale and disable adaptive quality scaling.
  - `?manual`: suspend the `requestAnimationFrame` loop for deterministic frame stepping.
  - `?seed=12345`: pin simulation RNG seed for reproducible boards and QA captures.
- **Console API (`window.inkbound`)**:
  - `game`, `renderer`, `hud` — live runtime instances
  - `manual(on)` — toggle manual stepping mode
  - `advance(sec)` — step fixed-rate simulation by `sec` seconds and render one frame
  - `snapshot()` — capture current canvas/state snapshot for verification
  - `goto(level)` — jump directly to a target level
  - `setTheme(theme)` — switch `'dark' | 'light'` theme programmatically
  - `fireAt(x, y)` — aim at world coordinates `(x, y)` and fire
- **Automated visual QA**: `npm run qa:snap` (outputs ephemeral screenshots to `inkbound/qa-out/`, gitignored).

## File Ownership Map

```text
inkbound/
  index.html                DOM shell, HUD, overlays, meta/manifest links
  public/
    manifest.webmanifest    PWA install manifest
    icon.svg                App icon (matches favicon)
    sw.js                   Cache-first offline service worker
  scripts/
    build-artifact.mjs      Inlines dist/ into dist-artifact/inkbound.html
  src/
    config.ts               World/physics constants, dark/light palettes, level specs, power types
    math.ts                 clamp, lerp, smoothstep, deterministic mulberry32 rng(seed)
    grid.ts                 120x180 territory grid, wet ink curing, flood-fill capture, texture packing
    levelgen.ts             Deterministic level/obstacle/wisp layout generation
    scoring.ts              Capture, combo, pop, obstacle, and level-clear scoring rules
    game.ts                 Core rules, shot/wisp/obstacle physics, knockback, level flow, attract demo
    track.ts                Rounded-corner launcher rail along all four arena walls
    particles.ts            Zero-allocation struct-of-arrays particle pool
    save.ts                 Versioned localStorage persistence (inkbound.save.v1) + fallback
    taps.ts                 Touch tap/double-tap disambiguation and secondary-touch tracking
    renderer.ts             WebGL2 pipeline, instanced SDF sprite batching, bloom, viewport fitting
    shaders.ts              Shader registry/loaders paired with src/shaders/*.glsl
    shaders/*.glsl          GLSL sources (background, terrain, SDF sprites, bloom, composite)
    audio.ts                Procedural WebAudio synthesizer, reverb, compressor
    hud.ts                  DOM HUD updates, overlays, intro cards, score popups, controls
    main.ts                 Input handling, 120 Hz loop, adaptive resolution, window.inkbound hook
    debug.ts                ?debug performance overlay
    style.css               Typography, themes, HUD, and responsive overlay styles
  tests/
    grid.test.ts            Territory capture, sealing, and flood-fill correctness
    sim.test.ts             Headless multi-shot simulation & physical invariants
    track.test.ts           Rail geometry, aiming, and corner firing
    depth.test.ts           Power orbs, hard ink, knockback, hunters, eaters, obstacles, late levels
    cure.test.ts            Progressive wet-ink curing and partial splash persistence
    pickup.test.ts          Direct-hit and flood-fill power-orb collection
    save.test.ts            Save serialization, migration, corruption recovery, blocked storage
    taps.test.ts            TapGate timing and secondary-touch handling
    keyboard.test.ts        Launcher keyboard ramp, tap step, and fine movement
    theme.test.ts           Dark/light palette mutation and ink-on-paper color mapping
```
