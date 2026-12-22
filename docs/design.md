# Why the sky works the way it does

Notes from the design pass that added the rising falls and the rideable dragons. The numbers come from bot pilots in Node
(`node test/sim.mjs`), so compare them with each other rather than with a human player.

## Diagnosis: a great launch, then nothing to do

What was already good, and is untouched: the in-run and the timed pop, ski-jump scoring (where you *first* touch down),
the drift from salaryman to koi, the look and sound of the city.

What was missing was the flight itself, which is most of every run:

- **Flying well didn't pay.** With a glider, letting go of the keys reached 89-97% of what the best fixed angle did, and an
  optimised twelve-step flight plan beat that angle by only 3-13%.
- **The sky was empty where you flew.** Lanterns and rings sat near the street. A fully upgraded flight passed 199 of them
  and touched fewer than one.
- **The booster was one decision.** Burning it all off the lip was always right.
- **Nothing peaked.** A long flight was a long, smooth descent, and the legend the whole game is about, a carp climbing a
  waterfall, never happened in play.

## Thesis: the sky is a river, and you swim up it

One idea, using only the keys that were already there.

1. **Rising falls** give flight a rhythm. Hold ↑ inside one to climb; drift through and you get nothing. Between falls you
   manage height and speed to arrive at the next one low, fast, and with room above.
2. **Dragons** are the peak of a run: a landing and a pop, the two best verbs from the launch, in mid-air.
3. **Lanterns** draw the line, and each is a little booster fuel, so flying well pays for the next burn.
4. **The Dragon Gate**, the last fall before Tokyo Tower, makes the legend's climb the climb that wins the game.

## Rules worth keeping

- **Every fall pays once per run.** Otherwise bobbing in and out of one would be endless height and yen.
- **↑ in the water means swim.** The nose settles at a climb instead of looping, so simply holding the key works.
- **The push is short and strong.** A gentler, longer one left the umbrella hanging in the water for seven seconds.
- **Falls stand on low ground.** Placed blindly, a hill near 1000 m ended 28% of mid-game flights just short of the fall
  that would have cleared it. Now it's 9%.
- **The first umbrella reaches the first fall**, and is cheap enough to be an early purchase: the game's main idea should
  arrive in the first minute or two.
- **Gaps widen with distance**, faster past the tower, so every flight comes down.

Tried and dropped: air that lifts you whether or not you act (rewards holding still), sinking air between falls, and a
cushion of ground effect (the umbrella floated 170 m by itself).

## Where it landed

Mean distance over 16 skies, in metres. *Hands off* boosts and lets go; *novice* holds ↑ in the falls with sloppy timing;
*decent* also dives for the foot of each fall.

| Loadout | Hands off | Novice | Decent |
|---|---|---|---|
| Gate 2, glider 1 | 40 | 141 | 190 |
| Gate 3, ride 2, glider 2, booster 1 | 451 | 1062 | 1139 |
| Gate 4, ride 3, glider 3, booster 2 | 915 | 1120 | 1324 |
| Gate 5, ride 4, glider 4, booster 3 | 1674 | 3081 | 3567 |
| Everything | 3787 | 5316 | 5881 |

The bots reach Tokyo Tower in 18-21 runs, about 20 minutes. Before, a bot flying each loadout's best angle took 28 runs
and 29 minutes.
