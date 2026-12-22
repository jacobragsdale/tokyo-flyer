# Sound direction

Notes from the audio pass. Companion to [design.md](design.md) (the play) and [art-direction.md](art-direction.md) (the look).
Spoilers for the story. Numbers come from rendering whole runs of the real game offline and measuring the result.

## Critique: what was there

**Worth keeping.** No files and no dependencies. The royal road progression. Lanterns that climb a scale, a fall that sings as
you swim up it, bells and gongs for the shrine side of the story, and an engine that never throws into the game.

**Weak.**

1. **One loop, everywhere.** Title, shop, in-run, flight and results played the same 16 bars with the same instruments, at the
   same loudness (-24 to -22 LUFS from shop to in-run) and nearly in mono (side/mid 0.13-0.21). Nothing in it knew where you were.
2. **The effects sat beside the music.** Every chime was fixed to F pentatonic, so an F rang against the E of a C7, and fanfares
   landed wherever the bar happened to be.
3. **One sound for many things.** The same sparkle meant a perfect pop, a full climb, a smooth boarding and a butter landing.
   Sketchy and hard landings were identical.
4. **Silences.** Nothing for a stall, a booster running dry, the approach to the lip (the most timed moment in the game), the
   bill on the results screen, or a purchase you can't afford.
5. **A groove without a pocket.** No swing, no ghost notes, a bass that never led anywhere, no room around anything. Big moments
   had to compete with it, because nothing stepped back for them.
6. **The switches were wired together.** Turning off *Sound effects* silenced the music too.

## Thesis: the song is the flight

One idea: **the tune has a note missing, and the note is your jump.**

The theme is C-F-G-A, *so-do-re-mi*: a carp's leap. In the shop someone at the piano tries it and always stops on the G. On the
in-run, wooden clappers and a koto count you in with C, F, G, an eighth apart, and the A is the downbeat of the chorus. It falls
on the lip, as you pop. So the count-in teaches the timing of the perfect pop by ear, and every launch finishes the phrase.

That needs the band to know when you'll leave. `main.js` runs the physics ahead on a copy of the rider a few times a second
(0.2 ms), and `band.js` stretches the sixteenths by a few per cent so they come out even. Measured, the downbeat is within
20 ms of the leap. A dragon's head works the same way.

**The harmony tells the same story.** Home is an F chord over an F bass. On the ground, that's where the lounge starts. In the
air the chords keep circling it and never land on it. Landing does: a butter landing *is* the resolution.

## How the music is built

108 bpm, in F. Rhodes, slapped bass, chorus guitar, brass, a big gated snare; koto, taiko, gong and bells for the legend.

| Section | When | What |
|---|---|---|
| lounge | title, shop, results | 16 bars: F6/9, a walk through secondary dominants, B♭m6-E♭9 borrowed from the minor, a tritone substitute home. Rhodes, rim shots, a worn record |
| slope | the in-run | One long dominant. The band is behind a door that opens with speed |
| air, chorus | leaving a lip | The royal road: B♭maj9-C13-Am11-Dm9, then ii-V to an F with A in the bass, near home but not there |
| air, verse | | *Marusa*: B♭maj9-A7alt-Dm9-Cm9-F13, disco bass, clipped tune |
| air, falls | | The bass sinks by semitones from B to F while the tune climbs against it. He's a carp in a waterfall |
| ride | on a dragon | Taiko, koto riff, dominant pedal: a break that the next leap turns back into the chorus |
| gate | the reveal | See below |

- **The form is as long as the legend.** Chorus, verse, falls and chorus take 71 seconds, about a flight to Tokyo Tower. A first
  run hears a bar of it. Flying further is how you hear the rest of the song.
- **Weather is harmony.** In the storm the same tune gets other chords: D-C♯-C-B-B♭-A in the bass, the oldest lament there is.
- **Progress is instruments.** The tune passes from a flute to a reed, brass, a distorted lead, and a dragon's stacked octaves
  with koto. Launches alternate between two of them, and fills and arpeggios rotate.
- **Height is width.** Strings, glass arpeggios, reverb and stereo open as you climb.

**The reveal.** The band is cut off, the wind holds its breath, and a flute plays the first three notes over an open fifth on D:
the storm's home. Then ♭VI-♭VII-I, a tone higher. The ♭VII is the old home chord, now one step short. The new home is G major,
the missing note is its third, and it comes in the sky, not on the ground. Everything afterwards is in G, and in the shop he can
finish the tune.

## Effects and foley

- **Pitched cues ask the band.** `harmony()` gives the chord and five notes that suit it, `grid()` the next thirty-second. Runs
  of lanterns, rings, climbs, milestones and purchases play in the music and on it. The first four notes of a climb are the theme.
- **Blows never wait.** Pops, landings and crashes sound at once. Only their tails join the beat.
- **Five landings, five sounds.** Butter blooms and brings the band home, clean thumps, sketchy judders with a sour note, hard
  clanks and drops out the low end, a wipeout stops the band like a hand on a record. Then three drips.
- **Each ride has a surface**: scuffing cardboard, a rubber koi that squeaks, wheels over road joints, a dry hiss, a cloud's hum.
  The shinkansen nose climbs a scale as it speeds up, like the old Keikyū trains. The satellite thruster hums in B-flat, as its
  label says.
- **The wing** beats harder the harder it pulls. In a stall a reed horn sounds at once, and if it lasts, the band slumps with you.

## The mix

- Each stem was measured alone and set to its own loudness, so nobody has to shout: lead, drums and bass level, the rest 3-8 dB under.
- The shop sits at about -20 LUFS, flight at -17. The last stage is a curve that can't pass 0.95, so nothing can clip.
- For the big moments the band ducks. For chimes only the 2.7 kHz region does.
- The two switches are independent.

## Rules

- **Never finish the leap in the shop** before the reveal: no C-F-G-A there. Never put an F chord over an F bass in the air before it either
  (`test/score.mjs` checks both).
- **New pitched effects use `n()` and `grid()`**, not fixed notes.
- **Impacts are immediate.** If a sound answers a key press, it doesn't wait for the beat.
- **If two outcomes matter differently, they sound different.**
- **`safe()` hides exceptions from the game, not from you.** `audio.peek().fault` holds the first one.
- **Test at 48 kHz too.** A convolver refuses a buffer at another rate; that once muted the whole band on real devices only.
