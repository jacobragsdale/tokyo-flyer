# Tokyo Flyer 東京フライヤー

A neon night-time launch game in Three.js. Slide down a rain-slick in-run under the cherry blossoms, leap off
the kicker, and fly as far as you can over Tokyo. Swim up the falls of rain that rise from the streets, land on the
backs of dragons and leap off their heads. Every run earns yen; spend it on better rides, higher start gates, boosters,
gliders and charms, then go again. Distance is scored like ski
jumping — where you first touch down past the lip — and a jump that reaches Tokyo Tower at 3,333 m wins.

![Tokyo Flyer](docs/screenshot.jpg)

## Controls

| | Keyboard | Touch |
|---|---|---|
| Tuck (in-run) / nose down (air) | ↓ or S | ▼ |
| Pop at the lip / nose up (air) | ↑ or W | ▲ |
| Booster | Space or Shift | BOOST |
| End run | Esc | END |

Tips: tuck all the way down the in-run and tap ↑ in the last instant before the lip for a perfect pop. The neon 跳
sign by the lip counts you in: its arrows fill as you close in, and it flashes when it's time to press.
Land parallel to the slope (let go of the keys near the ground and the rider eases into it). With a glider, keep the nose a little above your direction of
travel — too high and it stalls, dive to pick up speed, pull up to trade it for height.

In the sky:

- **Rising falls.** Hold ↑ inside one to swim up it. Come in low and fast, with room to climb the whole of it; let go when
  it's spent. Each fall carries you once per run, and drifting straight through one does nothing.
- **Dragons.** One climbs out of a fall ahead of you every so often. Come down onto its back, tuck, and pop ↑ off its head
  just as you would off the lip.
- **Lanterns** trace a good line and top up the booster a little; **rings** are a kick of speed at the foot of a fall.

## Run it

No build step and no dependencies — any static file server works:

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

Add `?yen=50000` to the URL once to top up the save for a demo (the parameter is removed after it's used).

## Deploy

https://flying.ragsdale.dev is a Cloudflare Worker serving the game as static assets. With the
[Cloudflare CLI](https://developers.cloudflare.com/cf/) logged in (`cf auth login`):

```sh
npm ci && npm run deploy   # copies index.html, style.css, src and vendor to dist/, then cf deploy
```

## Physics

`src/physics.js` is a small custom model tuned for feel, and runs unchanged in Node:

- Fixed 240 Hz step with render interpolation; the whole game runs at 1.2× time scale.
- Terrain is an analytic height field (value, slope and curvature), so the rider is glued to the ground by
  the real normal force `N = g·cosθ + v²κ` and takes off over crests exactly when `N` drops below zero.
- Coulomb friction (ride μ, plus soft ground after the lip), quadratic drag (tucking cuts it), booster
  thrust along the body.
- Gliders: lift `CL = cla·α` up to stall, induced drag, stall break. Lift is applied as a rotation of the
  velocity vector, so no pitch-pumping trick can create energy (asserted in the tests).
- Rising falls (`src/sky.js`): a push of 2.2 g on a rider who holds ↑, paid out per metre climbed up to a fixed allowance
  per fall per run. The energy in a sky is therefore finite and known in advance (also asserted), so every flight ends.
- Dragons are smooth tracks `y(x)` ridden like the in-run. They're boarded from above, once each, and touching one doesn't
  count as landing.
- The sky is seeded by the run number: every run differs, and the tests fly the same skies the game does.
- Touchdown is found by bisection; landings are judged by body-vs-slope angle and impact speed into the
  ground (butter, clean, sketchy, hard, wipeout). Butter landings and landed flips give a speed kick.

```sh
node test/sim.mjs            # physics + sky self-checks, distance per loadout in still air and in real skies
node test/sim.mjs progress   # simulated playthroughs by a clumsy and a decent bot pilot
node test/edge.mjs           # damaged saves, stuck keys, exact prices, and hundreds of riders who do everything but fly
node test/score.mjs          # proofreads the score and checks the instruments
```

[docs/design.md](docs/design.md) explains why the sky works the way it does.

## Look

Everything is drawn in code with Three.js: vector strokes, canvas atlases and shaders, no image files.

- `src/mood.js` holds the colour script. Every part of the world reads its colours from there, and they move with progress.
- `src/backdrop.js` is the sky, city, dragons and weather; `src/tower.js` and `src/sakura.js` are Tokyo Tower and the cherry trees.
- `src/view.js` is the gameplay plane and the passes: scene, bloom, rider (after bloom, so he stays crisp),
  then `src/grade.js`, which mirrors the frame in the wet street and grades it.

[docs/art-direction.md](docs/art-direction.md) has the critique behind it and the rules to keep.

## Sound

Everything is synthesised in the browser with the Web Audio API, no audio files: an adaptive city-pop score, sound effects
tuned to its chords, and the wind, rain and street.

- `src/audio.js` is the only module the game talks to: `play(cue)`, `frame(dt, telemetry)` and the two switches.
- `src/audio/score.js` is the music as data; `band.js` plays it, following the run. On the in-run it counts you in with the
  first three notes of the theme and lands the chorus on the lip as you leave it.
- `src/audio/bank.js` computes the instruments (in a worker), `sfx.js` holds the cues, `foley.js` the physical world and
  `mixer.js` the desk.

[docs/sound-direction.md](docs/sound-direction.md) has the critique behind it, how the music is built and the rules to keep.

## The Dragon Gate (spoilers)

The items are also a story: 登竜門, the legend of the carp that leaps the Dragon Gate waterfall and becomes a
dragon. 鯉の滝登り, a carp climbing the waterfall, is also the Japanese idiom for getting ahead in life, so the rider
is a tired office worker taking the leap. He never learns what is happening to him.

- `progress()` in `src/items.js` is the mean of rungs owned and yen spent, 0 → 1. Every purchase moves it; most of
  it lands late, when the prices climb.
- `DRIFT` lists outfit stages that each pass for what a salaryman might wear on a big night out, and each is a koi
  trait: a novelty tie (kohaku markings), a dojō-hige mustache (barbels; the Japanese name comes from the loach's),
  a hachimaki with a red sun disc (the tanchō's crown spot), a sukajan (a white body with red patches), an orange
  pompadour (the dorsal fin, with sequins for scales), round gold glasses (a koi's eye) and frilled happi cuffs
  (pectoral fins). Last comes the tail: the red tie he has worn all along splits into a butterfly-koi tail and
  starts to pulse. The first stage lands on the second purchase and the tie grows on every one; in the air he moves
  more like a fish the further he has drifted. The shop frames him in a mirror at the start gate, so each change
  shows.
- `weather()`: cherry-blossom petals give way to rain, then a thunderstorm; dragons bring the rain.
- One sky dragon wears the koi's colours (white, red patches, gold). It turns up more, comes closer and lingers as
  progress grows.
- The falls are the legend's waterfall, and climbing them is the game. The last and greatest stands at the foot of Tokyo
  Tower, falling upward in gold through a colossal torii marked 龍門.
- The dragon that carries you wears the koi's colours too, and while it's with you the sky one is gone.
- The first flight past Tokyo Tower is the reveal: lightning, his glasses fly off, and a kohaku dragon (built by the
  same code as the sky dragons, following the path his tie traced) unfurls in his place while the other dragons
  come to escort it. The koi-coloured one is never seen in the sky again, and the dragons that carry
  you from then on are blue. Every run after is flown as a dragon.
- The theme is a leap in four notes. In the shop it always breaks off before the last one, until the reveal, when the song
  changes key under it. From then on he can finish it.
- Resetting progress after that leaves your dragon up in the sky for the next salaryman.

## Credits

Built with [three.js](https://threejs.org) (MIT, vendored in `vendor/three`). Colors from the
[Tokyo Night](https://github.com/folke/tokyonight.nvim) palette. MIT licensed.
