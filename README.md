# BallHead

A single-player Three.js soccer game. Beat eight rivals in order, from Palm Beach to Crown Arena. Each match is first to seven. Winning unlocks the next court. The browser saves unlocked courts and the championship in local storage.

## Run

Use Node.js 22.12+ or Node.js 24. Run `npm ci` on a fresh checkout, then `npm run dev`. Open the local URL printed by Vite. The game needs WebGL 2 and works best in landscape.

Build with `npm run build`. Serve `dist/` from the root of a static website or run `npm run preview` locally. No Blender instance or external asset service is needed to play.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | A / D or left / right | ◀ ▶ bubbles, bottom left |
| Jump | W or up | ▲ bubble, above the two kicks |
| Lob | S, down or L | Blue arc bubble, bottom right |
| Kick low | Space or K | Gold boot bubble, far bottom right |
| Pause | Escape or P | Pause icon |

On phones the game plays in landscape.
- **Holding the phone upright** shows a "Rotate your phone" screen and pauses the match.
- **Kick off** asks for full screen and a landscape lock. Android Chrome honours both; iOS Safari supports neither, so it relies on the rotate screen.
- **Home screen install:** the web manifest asks for landscape full screen.
- **Sliding:** on either side you can slide your thumb between bubbles without lifting it. The gap between two bubbles presses both, for example ▲ and the boot for a jumping kick.

Defend the left goal. Heads automatically redirect the ball on impact. Time your jump for a header. There are two kicks:
- **Lob** always climbs to crossbar height, whatever height you strike it from, then drops. Chip it over a rival standing in front of you, or strike it nine to twelve metres out (from about the middle of your half to just past halfway) and it falls under the bar.
- **Kick low** drives the ball along the turf. A standing rival blocks it with their legs, but it slips under a rival who has jumped. Struck in the air, it drives the ball down.

Hold either button for repeated swings. Every six successful foot kicks, of either kind, charge a power shot, which plays a brief slow-motion camera rush. A power shot that hits the other player's head leaves them dizzy for 3 seconds: stars circle their head and they cannot move, jump or kick. The goals stand taller than the players, so a high ball can drop in over a keeper who stays on the ground. Missing a swing preserves the charge.

No parking in the goal. If a player stands still inside their own goal box for 3 seconds, a 3-second countdown appears above their head. Step out of the box to cancel it. When it runs out, roots grow around the player's feet. A rooted player can still kick but cannot move or jump. The roots burst when the opponent scores. If both players are rooted at once, the match ends in a draw. This rule applies to the AI too.

## Project

- `src/match.js` contains the fixed 120 Hz simulation, scoring, level definitions and AI. Later rivals run faster, aim more accurately, react sooner, predict further ahead and contest more aerial balls. `EASE` softens every rival but the last so a new player wins the first courts and the difficulty climbs from there: slower reactions and running, noisier reads, fewer jumps and kicks, softer shots and headers. `npm run simulate` plays a scripted striker against every rival to check the curve. The rival lobs over a striker planted close in front, or into the goal from range while its keeper is upfield, and drives otherwise. `camp()` runs the goal-box countdown and rooting. `LOB` and `DRIVE` set the two kicks' speeds. `CHARGE`, `DAZE` and `BAR` set the power-shot charge, the dizzy time and the crossbar height.
- `src/render.js` animates the players, soccer ball and effects.
  - **Post-processing.** `src/post.js` renders each frame in three steps with a single multisampled buffer. First the scene draws into a packed 11/11/10-bit float target (half-float where that format isn't supported), and its depth is never resolved. Then bloom picks out only the true highlights, such as floodlights, lit windows and the ball's glow, and blurs them at quarter resolution. Finally one pass to the screen adds the bloom, tone maps, and applies the colour grade and the power-shot effects. Each court's bloom is set in `src/env/stages.js`. It stays tight and faint so the picture stays crisp.
  - **Adaptive quality.** The game holds its frame rate by turning off bloom first, then lowering render resolution, then reducing multisampling, and restores them in reverse when there's headroom, so sharpness goes last. If turning off bloom doesn't help, bloom comes back and resolution goes next. If any other step doesn't speed things up, for example on a 30 Hz display or when the CPU is the bottleneck, it undoes the step and stops downgrading.
  - **Phones** start with a smaller pixel budget and a 1024 shadow map. On 120 Hz screens they draw at 60 fps, which halves the GPU work, battery drain and heat. The physics runs at 120 Hz either way. A refresh is skipped only when it arrives before the next 60 fps frame is due, so a phone that slows down as it warms up still holds 60 fps instead of dropping to 40.
  - **Resizing** happens only just before a render and only when the size actually changes. Resizing clears the canvas, and an empty canvas left on screen flashes the page background.
  - **Court changes** free the previous court's geometry, textures, instance buffers and shadow maps, so memory stays flat however many courts you play.
  - **Loading.** The game compiles every shader while the court loads, so the first goal or power shot doesn't stutter. Once a match is under way, it quietly downloads the next rival and court. `src/main.js` handles menus, input and saves. `src/audio.js` generates sound effects.
- `src/world.js` assembles each court from a recipe in `src/env/stages.js`: sky, clouds, lighting, fog, ground, water, props and living details. The other files in `src/env/` are the building blocks:
  - `core.js` holds the shared wind, gust, ball-wake and shockwave shader code.
  - `sky.js`, `water.js` and `ground.js` build the sky, the sea or ice, and the terrain.
  - `goal.js` builds the goals; its nets ripple on goals and sway in the wind.
  - `fx.js` handles particles: petals, leaves, embers, snow, sparks.
  - `life.js` animates boats, birds, crowds, traffic, fireworks, the volcano and more.
  - To change a court's mood, edit its recipe in `stages.js`.
- `art/Environment.blend` contains the 52 editable environment props: palms, mesas, pines, buildings, torii, stands and so on. Each prop is a single mesh with three vertex attributes:
  - `Col` is the colour with baked ambient occlusion.
  - `_wind` sets how much each vertex sways.
  - `_glow` marks the emissive areas: windows, lanterns, lava.
  - Blender writes the props to `art/export/env`, and the game loads the compressed copies in `public/env` (see below). Regenerate them the same way as the squad, with `art/environment.py`. Add `"ONLY": ["palm_a", ...]` to the globals to rebuild only some props; only a full run saves the .blend. The ambient occlusion bake uses Cycles and takes a few minutes for the full set.
- `art/Squad.blend` contains the nine editable figures, generated by `art/squad.py`. Each one is a caricature footballer: a big oval head, a tiny body and huge glossy boots.
  - **How the models are made.** Every part is sculpted as a signed distance field in numpy: ellipsoids, round cones and boxes, blended with smooth unions and carved with smooth subtractions. The script meshes each field with surface nets, snaps the vertices onto the surface, and decimates the result in Blender. Creases and ridges are shaded from the field itself, then Cycles bakes ambient occlusion into the vertex colours.
  - **The head.** `Head` sculpts the cranium, cheekbones, jawline, chin, brow ridge, a broad nose with nostrils, full lips, a mouth pocket with teeth and tongue, and detailed ears. `TEAMS[i]['face']` scales the jaw, chin, nose, lips, cheeks, brow and ears to give each figure its own character.
  - **Hair and beards.** `hair_field()` sculpts the crop, spikes, mohawk, fauxhawk, afro and bun over a skin fade with a buzz texture. `strands()` adds coiled twists with coloured tips and hanging locs. `beard_field()` sculpts full beards and goatees.
  - **The kit.** Shirt and shorts carry side panels, a V-collar, a crest and a painted number. Opponents are drawn mirrored, so their numbers are painted mirrored too. The boots have a sole, studs, laces, two swept flashes and dirt.
  - **Surfaces.** A `_surf` vertex attribute tags each surface as skin, cloth, hair, gloss or metal. The game shader uses it to set roughness, soft skin light and cloth sheen.
  - **Expressions.** The `Face` mesh carries Happy, Angry, Sad, Focus and Dizzy shape keys, which the game exports as sparse morph targets. `deform()` builds each one from the dials in `EXPRESSIONS`: jaw drop, lip pulls, smile, cheek raise, sneer, pout and brows. `REST` is the closed-lip resting face that the keys are measured against.
  - **Moods in the game.** The game adds the eyelids, which blink, squint and slant. It picks a mood from the match: focused in play, gritting on strikes, joyful after scoring, angry or sad after conceding. The scoreboard portraits follow the mood.
  - **Editing.** Edit `TEAMS` to change a figure's colours, hairstyle, beard, boots, number or face proportions. Use Material Preview to see the vertex colours.
  - **Export.** Blender writes the figures to `art/export/squad`, and the game loads the compressed copies in `public/squad`. Player 0 is the human. Opponents 1–8 follow tour order.
- To regenerate the models, run the following in Blender's Python console, substituting the absolute project directory. This creates a new scene and overwrites the generated GLB files and Squad.blend. Back up manual model edits before regenerating. The squad bakes ambient occlusion in Cycles. Add `"BAKE": False` to the globals for a quick unbaked preview, or `"ONLY": [3]` to rebuild only some figures.

```python
PROJECT = "/absolute/path/to/BallHead"
exec(compile(open(PROJECT + "/art/squad.py").read(), "squad.py", "exec"), {"PROJECT": PROJECT})
exec(compile(open(PROJECT + "/art/environment.py").read(), "environment.py", "exec"), {"PROJECT": PROJECT})
```

- After regenerating, run `npm run pack` to compress `art/export` into `public/`. This brings the models from about 46 MB and 1.13 M triangles down to about 3.2 MB and 0.3 M triangles.
  - **Simplify.** `scripts/pack-models.mjs` first decimates each mesh with meshoptimizer to the detail that shows at game size. The error measure weighs vertex colours, normals, the custom shading scalars and, for faces, every expression shape, so features and expressions survive. Character parts keep their borders locked, so they still meet without gaps. The `DETAIL` table sets each mesh's limits.
  - **Compress.** It then uses gltfpack to apply meshopt compression. Positions stay at full precision, colours stay 16-bit and normals use 10 bits.
  - **Rerun part of it.** `npm run pack -- palm_a 3` repacks only the files whose names start with those words. `VERBOSE=1` prints each mesh's triangle counts.
  - **Custom attributes.** gltfpack drops custom vertex attributes, so the script first moves `_SURF`, `_WIND` and `_GLOW` into a float UV channel. `src/models.js` moves them back when the game loads.

## Verification

Run `npm test` for physics and match tests. For browser checks, start the dev server at http://127.0.0.1:5173 and run `npm run test:browser` in another terminal. Install the Playwright browser with `npx playwright install chromium` if needed, or set `CHROME_PATH` to an existing Chromium executable. The browser test advances to match point in its own tab to exercise rematches, unlocks, persistence and the championship quickly. Run `npm run simulate` for a randomized balance check over 60 full matches per court.
