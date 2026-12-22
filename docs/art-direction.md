# Art direction

Notes from the graphics pass. Companion to [design.md](design.md), which covers the play. Spoilers for the story.

## Critique: what was there

**Worth keeping.** The ink-outlined rider and his red tie, the silhouettes (torii, Fuji, moon, the 跳 sign), the neon
dragons, and a story told without words in the shop mirror.

**Weak.**

1. **One night, all game long.** Weather changed, colour didn't. The first run and the last had the same purple sky.
2. **A dead street.** The lower third of most frames was a flat dark slab.
3. **Neon soup.** Every layer of the city was as bright as the one in front. Signs and distance boards blew out until they
   couldn't be read.
4. **A lost hero.** He is 20-50 px tall, and he vanished against lit windows and falls. Nothing in the world said how high he
   was or how the landing would go.
5. **The big moments burned out.** The dragon was a white blob in the mirror, lightning turned the whole screen grey, callouts
   covered the reveal, and Tokyo Tower, the goal of the game, was in sight for the last 200 m only.

## Five moves

1. **A colour script** (`src/mood.js`). Cherry-blossom dusk → rain and neon indigo → a cold electric storm → after the leap, a
   violet night opening on gold. Sky, city, clouds, street, trees, moonlight and the final grade read the same shared
   uniforms, so a mood is one row of a table.
2. **A street that mirrors the scene** (`src/grade.js`). The last pass reflects the finished frame about the ground line,
   smeared and rippled like wet asphalt, then does exposure, vignette and split tone. It took the place of the output pass, so
   it isn't an extra one.
3. **Air between the layers** (`src/backdrop.js`). Neon dims and haze thickens with distance, mist drifts between the blocks,
   and a strike lights the air behind the bolt while the near city goes black against it.
4. **A hero with light on him, and cues in the world** (`src/rider.js`, `src/view.js`). He has a rim light: moonlight normally,
   water in a fall, fire on the booster, red in a stall. A soft shade sits behind him. The street lights up where he is about to
   land: green for a good angle, amber for a poor one, red for a wipeout. Wingtips draw vapour when the wing pulls hard. The
   falls are long-exposure water, dimmer in the middle, where he swims.
5. **Tokyo Tower from the first jump** (`src/tower.js`). One object all the way: a small warm light over the far skyline on the
   title screen, growing with every metre until it stands at the finish.

And the staging: a lacquered mirror that dims everything around it, where the dragon lies in loops; dragons with real heads
and scales; cherry trees that lose their blossom to the storm and flower again after the leap (`src/sakura.js`); a hanko seal
for the landing. At the reveal other callouts are held back, 登竜門 hangs at the side like a scroll, and the camera starts
close and draws back until the whole dragon is in frame.

## Rules

- **Only light sources bloom.** Text, plates, the moon and steel stay under the threshold (1.0).
- **The rider wins.** If something behind him competes, it gets dimmer. He doesn't get brighter.
- **Don't explain the twist.** Before the reveal it shows in pictures only: clothes, weather, blossom, the colours of one dragon.
- **`weather()` is the story, `mood.js` is the paint.** A dragon still flies in the full storm. It is drawn as thin gilded rain.
- **No garbage in the frame loop.** Read ground heights from the table in `view.js` (`GT`): `T.at()` allocates.
