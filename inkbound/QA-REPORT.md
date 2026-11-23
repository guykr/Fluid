# Inkbound QA report

Played on 2026-11-23 against the uncommitted working tree (dev server, built-in browser). I played levels 1–7 with real mouse, keyboard and touch-style drags. Levels 1–3 and 6–7 were at desktop size, levels 4–5 at phone size (375×812). One run ended in game over on L7, followed by Play Again. The console showed no errors during the whole session.

Screenshots are in `qa-screens/`.

## Bugs

| #   | Severity   | Bug                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | **High**   | **Dragging the launcher can fire a shot.** On L1 (second run) I dragged the turret down the right wall from y≈300. Instead of moving, it fired a pink ribbon straight down along the wall, and the turret barely moved. A second drag from the same spot moved it correctly. _Expected:_ a press that starts on the launcher only moves it. _Actual:_ the shot is wasted, and a drop is at risk if a wisp touches the ink. See `qa-screens/l1-drag-fired-pink-strip.jpg` (the pink strip on the right wall). Likely the press sometimes isn't recognised as a launcher grab, for example when it starts on the launcher's edge, so it is treated as aim-and-fire. |
| B2  | Medium     | **"TRAP IT SMALLER" shows on the same shot that clears the level.** L1: the third shot sealed a pocket larger than 25% that held the matching wisp, which crossed 70%, and the board flooded to 100%. The hint still popped up over the clearing flood. _Expected:_ no hint when the level ends. See `qa-screens/l1-trap-smaller-on-clear.jpg`.                                                                                                                                                                                                                                                                                                                   |
| B3  | Medium     | **Instant game over on L7.** 4 shots with 3 bounces gave 4 splashes, 0% filled, and "The ink ran dry". There was no warning when I was down to the last drop. 3-bounce ribbons are long and stay wet a long time, and the L7 hunter plus 4 wisps at speed 159 splash almost all of them. After six forgiving levels this cliff feels unfair. See `qa-screens/l7-gameover-4-shots.jpg`.                                                                                                                                                                                                                                                                            |
| B4  | Low        | **A/D taps barely move the launcher.** 30 taps of `A` moved it 7 px. It only moves when the key is held. Players who tap the key will think it is broken.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B5  | Low        | **The bounce count carries over between levels and into Play Again.** After game over, the new L1 started with 3 bounces selected, so the first-time player sees a confusing three-leg aim guide.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| B6  | Low (docs) | **The README says "every other level adds a wisp", but the levels don't.** I observed L1 = 1, L2 = 1, L3 = 2, L5 = 3, L6 = 3, L7 = 4. Either the README is wrong or the level spec is.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| B7  | Low        | **The ink queue deals colors no wisp wears.** L1 (second run): the queue was `[2,2,1]` while the only wisp was color 2. L3: the queue was `[4,2,2]` with wisps 2 and 5, so color 5 never came up. On L1 this muddies the lesson about why colors matter.                                                                                                                                                                                                                                                                                                                                                                                                          |

## UX and clarity

1. **On L1 you can't practise match to pop.** One shot fills 41–47% and the target is 70%, so the level almost always clears before you can trap the wisp in a pocket of 25% or less. I tried twice and both times hit 67–70% before a small pocket was possible. The level-1 card says "Trap a wisp in a small pocket…", but the game never gives you the chance. Suggested fixes:
   - Raise the L1 target, or end L1 on the pop rather than on fill.
   - Or start L1 with pre-built walls so a small pocket is one shot away.
2. **It's hard to tell which ink is loaded.** NEXT shows the upcoming colors, and the current color is only the turret tint and aim dots. Swapping between two identical colors looks like nothing happened. On phone, tapping NEXT and then firing gave a color I didn't expect. Show the loaded color as a large chip next to NEXT.
3. **The pulsing "can pop" ring is subtle.** In stills it is hard to tell from the wisp's own glow. Wisps are pale glows that read as white more than as their ink color, so the color match isn't obvious at a glance.
4. **The phone HUD hides the target.** It shows "0%" instead of "0% of 74". The bounce dots are about 8 px across, too small to hit reliably with a finger. There is also roughly 80 px of dead space above the board.
5. **The desktop HUD is tiny.** The drop count, freeze timer and fill text are very small at the default pane size. I misread lives several times.
6. **The title screen is a wall of text.** It is three dense bullet blocks, with the Play button low on the screen. Most players will skip it. Lean on the per-level intro cards instead.
7. **The L6 card says "Red wisps chase your wet ink",** but hunters now wear ink colors (the one I saw was pink, color 2). Say "Spiky wisps…" instead.
8. **The level-cleared card's Next Level button moves.** When the pane width changed it was at the bottom edge (y≈756). Minor, but worth checking how the card is anchored.
9. **Drops are plentiful until they suddenly aren't.** Every clear gives +1 drop, and I never fell below 4 drops on L1–L6. Then L7 took them all in 4 shots (B3).

## Difficulty, level by level

| Lvl       | Shots to clear | Drops lost    | Notes                                                                                                                                        |
| --------- | -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1         | 3              | 0             | The first shot alone filled 47%. It is easy, but not over in one shot, so that goal is met. You can't realistically pop the wisp (see UX 1). |
| 2         | 2              | 0             | Trivial: 1 wisp, 2 pegs, and a 2-bounce shot filled 65%. It is easier than L1. Consider 2 wisps here.                                        |
| 3         | 7              | 0             | First real thinking: a pocket stayed open because a wisp was inside. The drop orb was claimed. A good level.                                 |
| 4 (phone) | 5              | 1             | Bumpers were fine. Hard to read on phone.                                                                                                    |
| 5 (phone) | 10             | 1             | A step up: 3 wisps plus a drifter, 15% after 5 shots. Feels right.                                                                           |
| 6         | 14             | ~1            | The hunter is noticeable but manageable. A freeze orb helped.                                                                                |
| 7         | —              | 4 (game over) | Spinner, hunter, 4 wisps. With 3-bounce shots it ends almost immediately (B3).                                                               |

The curve feels like **L1 ≈ L2 (too easy) → L3–6 (good ramp) → L7 (wall)**.

## Controls checklist

| Control                                                         | Result                                    |
| --------------------------------------------------------------- | ----------------------------------------- |
| Mouse aim / click to fire                                       | ✅                                        |
| Bounces via wheel                                               | ✅                                        |
| Bounces via keys 0–3                                            | ✅                                        |
| Bounces by tapping the dots                                     | ✅ (dots tiny on phone)                   |
| Swap via Space                                                  | ✅ (can't tell when colors are identical) |
| Swap via right-click                                            | ✅                                        |
| Swap by tapping NEXT                                            | ✅                                        |
| Drag launcher along a wall and around a corner (right → bottom) | ✅, but see B1                            |
| A/D keys                                                        | ⚠️ hold only (B4)                         |
| Touch drag-to-aim, release to fire                              | ✅                                        |
| Pause (P / Esc), Resume                                         | ✅                                        |
| Mute (M)                                                        | ✅ (icon toggles)                         |
| Title → game → cleared → next level                             | ✅                                        |
| Game over → Play Again                                          | ✅ (B5)                                   |

What I did not cover: dragging the launcher along the top and left walls, knockback and splash in isolation, a successful pop (UX 1 blocked it), and the Hard ink orb.

## Recommended fixes, in priority order

1. **B1:** make a press that starts on or near the launcher never fire.
2. **L1:** make match to pop achievable and the point of the level (higher target, pop-to-clear, or a pre-shaped board). Deal only colors that wisps wear on L1–2.
3. **L7 cliff (B3):** give hunters a grace period, warn on the last drop, or ramp more gently from L6.
4. **Show the loaded color clearly** next to NEXT, and make wisp colors more saturated so the color match reads at a glance.
5. **Suppress "TRAP IT SMALLER"** on the shot that clears the level (B2).
6. **Phone:** show "of N%" in the HUD and make the bounce dots larger.
7. **Small fixes:** tapping A/D should move the launcher (B4), reset bounces to 0 on new runs and levels (B5), fix the hunter card copy (UX 7), and fix the README wisp count (B6).

---

# Re-test after fixes (same day)

I re-tested the fixer session's uncommitted changes in the browser: L1 and L2 played by hand, L7 reached with the debug hook (`setupLevel(7)` with 5 drops), and the phone HUD at 375×812. The console showed no errors. New screenshots: `qa-screens/retest-*.jpg`.

| Item                                       | Status           | Notes                                                                                                                                                                                                                                                                              |
| ------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1: a launcher drag fires a shot           | ✅ Fixed         | Dragging from on or next to the turret only moved it. A press within about 96 units never fires.                                                                                                                                                                                   |
| B2: "TRAP IT SMALLER" on the clearing shot | ✅ Fixed         | It now shows only when the level continues. I checked the code: the two hint sites sit on separate paths, so it never shows twice.                                                                                                                                                 |
| B3: L7 cliff                               | ⚠️ Better        | L7 now has 3 wisps and slower wisps, hunters wait 0.9 s before chasing and turn more slowly, and "LAST DROP!" appears on the last drop. Spamming 3-bounce shots still cost 3 drops in 4 shots, but that is now a fair punishment for long wet ribbons rather than an instant wipe. |
| B4: A/D taps                               | ✅ Fixed         | One tap moves the launcher about 18 world units (it was 0.2).                                                                                                                                                                                                                      |
| B5: bounces carry over                     | ✅ Fixed         | Bounces reset to 0 on each new level.                                                                                                                                                                                                                                              |
| B6: README wisp count                      | ✅ Fixed         | The wisp table is now 1, 2, 2, 2, 3, 3, 3, 4.                                                                                                                                                                                                                                      |
| B7: off-board colors                       | ✅ Fixed on L1–2 | The L2 queue was `[2,4,4]` with wisps 2 and 4.                                                                                                                                                                                                                                     |
| UX 1: L1 pop                               | ✅ Fixed         | L1 clears by popping (the target is 95%), and the intro card says so. I popped the wisp in 4 shots. The pocket-cutting puzzle teaches the rule well. See `retest-l1-pop.jpg`.                                                                                                      |
| UX 2: loaded color                         | ✅ Fixed         | A big LOADED chip sits next to NEXT.                                                                                                                                                                                                                                               |
| UX 3: wisp colors                          | ✅ Better        | Wisps are now clearly teal, gold, pink and so on.                                                                                                                                                                                                                                  |
| UX 4: phone HUD                            | ✅ Mostly fixed  | It shows "61% of 77%", and the bounce dots are larger. The dead space above the board is unchanged, as the fixer noted.                                                                                                                                                            |
| UX 7: hunter card copy                     | ✅ Fixed         |                                                                                                                                                                                                                                                                                    |

## New or remaining observations

- **(Low) A click after a drag can fire.** The launcher eases slowly around corners. Right after a long drag, the turret is still travelling, so a click where it appears in the last frame is far from where it actually is, and that click fires a shot. This happened once on L1.
- **(Low) The cleared card doesn't celebrate a pop clear.** L1 cleared by popping, but the card shows only shots, biggest pour and bonus. A "Wisp popped!" line would reinforce the lesson.
- **(Low) Phone dead space** above the board, still unchanged.
- **Difficulty after the fixes:** L1 took 4 thoughtful shots; easy but not trivial, which is what was wanted. L2 sat at 62% after 3 shots, a little harder than L1. L7 is survivable with careful 0–1 bounce shots.

**Verdict:** every high and medium item is fixed. What remains is polish.

---

# Re-test 2: polish items

| Item                                      | Status                     | Notes                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A click right after a launcher drag fires | ✅ Fixed                   | I dragged the turret around the corner and clicked the board at once: no shot (`stats.shots` stayed 0).                                                                                                                                                                                                                                                                                                                 |
| Cleared card celebrates a pop             | ⚠️ Shows, wrong text on L1 | The gold "ALL WISPS POPPED! +1,000" line appears. On L1 it should say "Wisp popped!", but `hud.ts` checks `g.wisps.length === 1`, and popped wisps are spliced out of `game.wisps` (`game.ts` ~1293), so the length is 0 at clear time. It should use `g.spec.wisps === 1`. I triggered the clear through the debug hook, so this checks how the card renders, not the gameplay. See `qa-screens/retest2-pop-card.jpg`. |
| Phone dead space                          | ✅ Better                  | The board now sits right under the HUD. On 375×812 the spare space (about 170 px) has moved below the bounce/LOADED bay, which is arguably fine since that area is where your thumb rests. See `qa-screens/retest2-phone-layout.jpg`.                                                                                                                                                                                   |

The console showed no errors.

---

# Re-test 3: double-tap to move, pop-card text

| Item                                       | Status           | Notes                                                                                                                                                                                                   |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Double-click on the board moves the turret | ✅ Works         | I double-clicked near the top-right. The turret slid to (590, 61), the nearest wall point, and no shot fired. A double-click near the bottom-left sent it around the frame to the left wall near y≈800. |
| Touch double-tap                           | ✅ Works         | Tested with synthetic touch pointer events, not a real finger. The turret moved to the nearest bottom-wall point and no shot fired.                                                                     |
| A single click or tap still fires          | ✅ Works         | It fires after the short double-tap window (220 ms).                                                                                                                                                    |
| Pop card on L1                             | ✅ Fixed in code | `hud.ts` now uses `g.spec.wisps === 1`, so L1 says "Wisp popped!".                                                                                                                                      |

Observations:

- **(Low) Clicks are ignored while the turret is still sliding.** This comes from the B1 lockout. A double-tap across the board makes the turret travel a long way, and any click before it stops is silently dropped. It would help to show the drop somehow, or to make long moves faster.
- **Not verified:** how the 220 ms delay feels in real time. The browser pane was hidden, which throttled the game to about 1 frame per second.

`npm run check` passes: 51 tests.

---

# Re-test 4: aim with one finger, double-tap with another

I tested this with synthetic two-finger touch events in the browser. In the page only, I wrapped `setPointerCapture` so that fake pointer ids are accepted. I have not tested it on a real phone.

| Case                                                           | Result                                                                                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finger 1 holds aim and finger 2 double-taps near the top-right | ✅ The turret slid to (590, 102) and no shot fired. The aim followed finger 1 the whole way. The angle matched the direction to finger 1 both before and after the slide. |
| Finger 1 lifts afterwards                                      | ✅ It fires.                                                                                                                                                              |
| A single finger-2 tap while aiming                             | ✅ It does nothing: no shot, no move, and the aim is unchanged.                                                                                                           |
| A finger-2 tap on the 2-bounce dot while aiming                | ✅ Bounces went from 0 to 2 and the aim was unchanged.                                                                                                                    |

`npm run check` passes: 55 tests.

---

# Re-test 5: light (paper) mode

I played L6 in light mode at desktop size and at 375×812, stepping frames by hand with the `manual` / `advance` debug hook. I then switched to dark mode mid-game with the top-bar button. The console showed no new errors: the only two are left over from my synthetic-pointer test in re-test 4. Screenshots: `qa-screens/retest5-light-l6.jpg` and `qa-screens/retest5-light-phone.jpg`.

| Check                                          | Result                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Title screen in light mode                     | ✅ Readable. A brown Play button, and the help text mentions T and double-click.                           |
| The board looks like paper and the ink is dark | ✅ Off-white paper with grain. The sepia and green fills look like real ink, with soft feathered edges.    |
| Ink colors tell apart                          | ✅ Sepia, green, blue and violet are clearly distinct, on desktop and on phone.                            |
| Wisps                                          | ✅ Soft ink blots in their own colors. The "can pop" ring reads well on the blue wisp.                     |
| HUD, bay, popups                               | ✅ Dark text on light, and the score popups are legible.                                                   |
| Switch mid-game from the top-bar button        | ✅ It switches at once, the board state is kept, no shot fired, and the choice is saved to `localStorage`. |
| Dark mode after switching back                 | ✅ It looks the same as before.                                                                            |

Observations (low):

- **The sepia wisp is the faintest.** A brown blot on cream paper, near sepia territory, was easy to miss on the phone. Give that blot a darker core or a thin outline.
- **Popups in sepia over sepia territory** (for example "+295") have little contrast. A light outline or halo behind popup text in light mode would fix it.

---

# Re-test 6: light-mode look and downward ink fill

I played L6 in light mode at desktop size, then forced a level clear at 375×812, then played L3 in dark mode. I stepped frames by hand with the debug hook. The console showed no errors. Screenshots: `qa-screens/retest6-light-pour-early.jpg` and `qa-screens/retest6-light-phone-flood.jpg`.

| Check                           | Result                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The dark all-round halo is gone | ✅ Pegs are clean grey discs with only a slight shadow. There is no smudge around orbs, the turret or the bay chips, and the board edge reads as a torn paper edge. |
| Wisps                           | ✅ Crisp ink drops with a darker rim. The sepia wisp is now easy to see.                                                                                            |
| A sealed pocket fills downward  | ✅ The blue fill ran down from the ribbon in uneven fingers, then settled into a flat wash with slightly darker edges.                                              |
| The level-clear flood           | ✅ It pours down from the top and from the existing ink, with a soft wet leading edge. It reads like liquid.                                                        |
| Popups                          | ✅ A paper-colored outline makes "+1720" readable over the ink.                                                                                                     |
| Dark mode                       | ✅ Glow look unchanged, and the new downward fill works there too.                                                                                                  |

Nothing new to report. A small taste note: the wet leading edge of the flood is a soft, pale band, not a dark wet line. It reads fine.

---

# Re-test 7: no bounce chooser, phone HUD overlap

The user reported from a real Android phone that with 3 lives the drop icons were drawn over the score (`qa-screens/user-phone-hud-overlap.jpg`).

| Check                                                      | Result                                                                                                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bounce chooser removed                                     | ✅ No dots in the bay, and no wheel or 0–3 keys in the code. Every shot uses `SHOT_BOUNCES = 1` (config.ts). The help and README say "bounces once". |
| Bay                                                        | ✅ Only LOADED and NEXT, centred.                                                                                                                    |
| 360 px, 3 lives, 6-digit score                             | ✅ "drop ×3" sits under the level number and nothing overlaps. See `qa-screens/retest7-phone-360-hud.jpg`.                                           |
| 412 px, 6 lives, 7-digit score, freeze and hard ink active | ✅ Everything fits: "27% of 95%", the power icons, the score and pause.                                                                              |
| Phone top bar                                              | ✅ Pause only. Dark mode and mute moved into the pause menu.                                                                                         |
| Desktop top bar                                            | ✅ Pause, theme and mute are still there.                                                                                                            |

The console showed no errors.

---

# Re-test 8: bouncy walls on some levels

The bouncy levels in the first 12 are L3, L5, L8, L10 and L11 (`BOUNCY` in config.ts).

| Check                   | Result                                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1, plain walls         | ✅ The ink stopped at the left wall at (16, 338), matching the aim guide's end at (13, 332). No rebound.                                                                                                                     |
| L3, bouncy walls        | ✅ One rebound, then the ink stops. Unsplashed shots ended within about 8 units of the aim guide: (513, 20) vs (508, 12), and (585, 215) vs (580, 213). Shots that ended elsewhere had been splashed by a wisp, as intended. |
| L4, plain again         | ✅ `wallBounces` is 0, the walls are drawn as straight lines, and the toast has no "Bouncy walls" line.                                                                                                                      |
| Bouncy look, dark mode  | ✅ A clear glowing coil all round the board.                                                                                                                                                                                 |
| Bouncy look, light mode | ⚠️ A fine grey zigzag coil. You can tell it from a plain wall, but it's subtle at a glance. See `qa-screens/retest8-l3-bouncy-light.jpg`.                                                                                    |
| Level toast             | ✅ L3 says "Bouncy walls".                                                                                                                                                                                                   |

Observations:

- **(Low) The light-mode coil is subtle.** A coloured band, or a thicker coil, would make bouncy levels obvious before the first shot.
- **(Low) L3 introduces two things at once.** The intro card stacks "New: Power orbs" and "New: Bouncy walls". Consider moving bouncy walls to L4 so each level teaches one idea.
- The console showed shader errors about `uArena`. They came from live reload while the fixer was mid-edit, and they're gone after a clean reload.

---

# Re-test 9: typography, bouncy-wall polish, telling enemies apart

I checked the title screen on desktop (light), L9 at 375×812 in light and dark mode (it has a hunter, an eater, 2 wisps, 2 orbs, 8 pegs and a spinner), and L4 at 375×812 in light mode. The console errors I saw are stale live-reload errors from mid-edit (`uArena`, `BOUNCY_INTRO`); the game ran normally.

| Check                               | Result                                                                                                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typography                          | ✅ A Fraunces serif logo and headings, Figtree for the UI, sentence case, and readable help text with a clear hierarchy. See `qa-screens/retest9-title-light.jpg`.                                                                                            |
| Bouncy walls, light mode            | ✅ A clear taupe zigzag band all round the board. You can see it before the first shot. See `qa-screens/retest9-l4-bouncy-light.jpg`.                                                                                                                         |
| One idea per level                  | ✅ Bouncy walls now start at L4, with its own card. Bouncy levels in the first 12: L4, L6, L11 and L12.                                                                                                                                                       |
| Enemies vs other things, light mode | ✅ Wisps are ink blobs with eyes; the eater has a chomping mouth and the hunter a spiky ring and face. Orbs are diamond tokens with icons, and pegs and spinners are flat grey. See `qa-screens/retest9-l9-phone-light.jpg`.                                  |
| Enemies vs other things, dark mode  | ⚠️ The wisps' faces are lost in their glow. Two nearby wisps (purple and pink) merge into one bright cloud, so you can't tell where each one is. Orbs (glowing gold diamonds) and pegs (metal spheres) read fine. See `qa-screens/retest9-l9-phone-dark.jpg`. |

Observations (low):

- **The light-mode orb tokens are pale beige and small.** They are easy to overlook. A richer gold would make them read as pickups.
- **The title screen:** the tagline is pale, and the keys line wraps awkwardly ("• slide" ends up alone on a line).

---

# Re-test 10: dark-mode wisp faces, tokens, title

| Check                    | Result                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dark mode, L9 at 375×812 | ✅ Wisps are solid bodies with thin rims and readable faces: the hunter's face sits in a ring, and the eater and the normal wisps each have their own face. There is no glow cloud, and nearby wisps stay separate. Orbs are glowing gold diamonds and pegs are metal spheres, so all three categories read at a glance. See `qa-screens/retest10-l9-phone-dark.jpg`. |
| Light-mode orb tokens    | ✅ Bigger, mustard-gold diamonds with white icons.                                                                                                                                                                                                                                                                                                                    |
| Title tagline            | ✅ Crisp and readable.                                                                                                                                                                                                                                                                                                                                                |
| Desktop keys line        | ✅ Each key wraps together with its action.                                                                                                                                                                                                                                                                                                                           |
| Phone hint line          | Nit: "Double-tap" breaks at the hyphen across two lines. Fix with `white-space: nowrap` or a non-breaking hyphen.                                                                                                                                                                                                                                                     |

---

# Re-test 11: menu typography

I checked every panel at 375×812: title, paused and level-cleared in light mode, and game over in dark mode. I also checked the HUD at 360 px with 3 lives, a 6-digit score and both powers active: no box overlaps. The console showed only the stale live-reload errors from earlier.

| Panel                | Result                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Title                | ✅ Bricolage Grotesque body, a Fraunces "Play" button and an italic "Best".                                                                                                                                        |
| Paused               | ✅ A serif "Paused", an ornament rule, the italic aside "The ink will wait.", an inked Resume button and an italic "Quit to menu". Theme and mute icons sit below. See `qa-screens/retest11-paused-light.jpg`.     |
| Level cleared        | ✅ A ledger with dotted leaders (Shots, Biggest pour), a large serif bonus, the pencil-style note "Wisp popped! +1,000" (correctly singular on L1) and "+1 ink drop". See `qa-screens/retest11-cleared-light.jpg`. |
| Game over, dark mode | ✅ A serif "The ink ran dry", a big score, an italic "Reached level 2" and a coral "Play again" button. See `qa-screens/retest11-gameover-dark.jpg`.                                                               |

Nit: the title panel shows a thin scrollbar at the right edge at 375×812. It is harmless, but it could be hidden.

---

# Re-test 12: saving progress and resetting it

| Check                           | Result                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration from the old keys     | ✅ `inkbound.best=5000`, `muted=1` and `theme=light` all moved into `inkbound.save.v1`, and the old keys were removed.                                      |
| The run is saved at level start | ✅ After clearing L1 and pressing Next, the save holds level 2, 19,876 points and 4 lives.                                                                  |
| Reload, then Continue           | ✅ The title shows "Continue · Level 2", "19,876 points · 4 drops" and New game. Continue resumes L2 with the same score and lives.                         |
| Game over                       | ✅ The saved run is cleared and the best becomes 19,876.                                                                                                    |
| Reset progress, pause menu      | ✅ It opens a confirm card ("Erase progress?", Erase everything / Keep my progress). See `qa-screens/retest12-reset-confirm.jpg`.                           |
| Keep my progress                | ✅ Back to the pause menu, and nothing is erased.                                                                                                           |
| Erase everything                | ✅ Storage is cleared, the best is 0, sound is back on, the theme follows the system, and the game returns to the title with Play only and the rules shown. |

Bugs:

- **(Medium) Abandoning a run loses its score.** A run at 65,108 points, then a reload and New game, left `records.best` at 19,876. The best only updates at game over, and the title even shows "Best 5,000" under a 19,876-point Continue.
- **(Low) A big empty gap on the title panel when a run is saved.** The rules are hidden, but the panel keeps its height, leaving about 150 px of blank paper above Continue. See `qa-screens/retest12-continue-gap.jpg`.

---

# Re-test 13: persistence bugs

| Check                                  | Result                                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Best banked during the run             | ✅ Starting from best 5,000, a 75,108-point run that reached L2 saved `records.best = 75108` and `bestLevel = 2` straight away.                                           |
| New game after a reload keeps the best | ✅ The run was cleared and the best stayed at 75,108.                                                                                                                     |
| Title in the Continue state            | ✅ No gap. It shows the logo, Continue · Level 2, "75,108 points · 4 drops", New game and "Best 75,108 · furthest level 2". See `qa-screens/retest13-continue-title.jpg`. |

---

# Re-test 14: keyboard turret movement

I sent synthetic key events and stepped frames by hand at 0.05 s each.

| Check                           | Result                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| A tap of D                      | ✅ Exactly 10 units.                                                               |
| Hold for 0.25 s                 | ✅ About 90 units: a slow, precise start.                                          |
| Hold for 1 s                    | ✅ About 780 units. It ramps to about 950 u/s, so a full lap takes a few seconds.  |
| Release                         | ✅ Zero drift over the next second, and `launcherSliding()` is false.              |
| Fire right after releasing      | ✅ The shot fires and is not locked out.                                           |
| Shift + D (Shift held as a key) | ✅ 90 units in 1 s: fine control.                                                  |
| Holding through corners         | ✅ Smooth from the top wall to the left wall to the bottom, with no stall or snap. |

Observation:

- **(Low, design) The key direction flips on the top wall.** D always moves the same way around the loop, so on the top wall D moves the turret left on screen, and on the side walls it moves up or down. Consider mapping A/D to screen left/right on the top and bottom walls, plus W/S or the up/down arrows for the side walls. Or keep the loop and show a hint.

---

# Re-test 15: collecting power orbs by hitting them with ink

On L3 I parked the wisps out of the way, placed one orb on a straight-up shot path on a fresh board each time, and stepped the shot at 0.01 s.

| Check                               | Result                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| Freeze orb hit by the ink           | ✅ Claimed in flight, and the freeze is active.                                        |
| +1 drop orb hit                     | ✅ Claimed, and lives went from 3 to 4.                                                |
| Hard-ink orb hit                    | ✅ Claimed, and the rest of that ribbon was hard (`shot.hard` became true mid-flight). |
| A glancing hit, 14 units off-centre | ✅ Claimed.                                                                            |
| A miss, 200 units off the path      | ✅ Not claimed.                                                                        |
| Aim-guide hint                      | ✅ A ring appears around an orb when the guide's path crosses it.                      |

The seal-to-claim path is covered by the fixer's unit tests; I didn't re-test it by hand.

---

# Aim guide: organic ink trail

This change was made in this session, in `src/renderer.ts` (`predictEased`, `drawAimTrail`, `drawAimMarks` and `drawBlot`).

- **Eased aim.** The guide is drawn along an eased copy of the aim angle. It catches 90% of a 0.9 rad swing in about 6 frames, so it follows like a brush without snapping to every jitter. When the guide reappears after a shot, it starts on the real aim.
- **Trail.** Uneven ink beads flow forward along the path (surface-tension beading), meander slightly more with distance, and swell out of the muzzle.
- **Bounces and pegs.** They send out two staggered ripples, like drops on water.
- **Landing point.** A living blot: a breathing core, seven satellite droplets that creep slowly, and a faint wet rim. It re-forms with a small elastic pop when the landing point jumps.
- The power-orb ring on the path is unchanged.

I checked both themes at 375×812. See `qa-screens/aim-trail-light-phone.jpg` and `qa-screens/aim-trail-dark-phone.jpg`. `npm run check` passes: 89 tests.
