// The score: pure data plus a few helpers, proofread in Node by test/score.mjs. Written in F; band.js plays it.
//
// One tune runs through the whole game: C–F–G–A, so–do–re–mi, a carp's leap in four notes. In the shop it breaks off on the
// G, every time. On the in-run C, F and G are the count-in, and the A is yours: it lands on the lip, as you pop.
// Home (F in the bass of an F chord) is a place on the ground. In the air the harmony keeps circling it, IV–V–iii–vi, and
// won't set down; a landing does. At the Dragon Gate the song moves up a tone, and from then on home is up in the sky.

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pc = s => (PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0) + 12) % 12;
export const midi = s => PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0) + 12 * (+s.at(-1) + 1);
const words = s => s.trim().split(/\s+/);

export const S16 = 15 / 108; // s per sixteenth, at 108 beats a minute; a bar is 2.2 s

// ---------- chords: bass, a rootless voicing for two hands in the middle of the keyboard, the scale a tune can use over
// it, and five of those notes that always sound good (`sing`): lanterns, rings, climbs and stingers are tuned to them.

const F = 'F G A Bb C D E', BB = 'Bb C D Eb F G A', DM = 'D E F G A Bb C#', YO = 'C D F G A', CP = 'C D E G A';
const chord = (bass, v, scale, sing) => ({ bass: midi(bass), v: words(v).map(midi), scale: words(scale).map(pc), sing: words(sing).map(pc).sort((a, b) => a - b) });
export const CH = {
  F69:   chord('F1', 'A3 C4 D4 G4', F, YO),
  F69A:  chord('A1', 'A3 C4 D4 G4', F, YO),           // the same with A in the bass: near home, not there
  FM9:   chord('F1', 'A3 C4 E4 G4', F, CP),
  BbM9:  chord('Bb1', 'A3 C4 D4 F4', F, YO),
  C9sus: chord('C2', 'Bb3 D4 F4 G4', F, YO),
  C13:   chord('C2', 'Bb3 D4 E4 A4', F, CP),
  Am11:  chord('A1', 'G3 C4 D4 E4', F, CP),
  Dm9:   chord('D2', 'A3 C4 E4 F4', F, YO),
  Gm9:   chord('G1', 'A3 Bb3 D4 F4', F, YO),
  Cm9:   chord('C2', 'Bb3 D4 Eb4 G4', BB, 'C D Eb G Bb'),
  F13:   chord('F1', 'A3 D4 Eb4 G4', BB, 'F G A C D'),
  F13s:  chord('F1', 'Bb3 D4 Eb4 G4', BB, 'F G Bb C D'),
  // secondary dominants, tritone substitutes, and chords borrowed from F minor
  A7alt: chord('A1', 'G3 Bb3 C#4 F4', DM, 'A Bb C# E G'),
  A7Cs:  chord('C#2', 'A3 C#4 E4 G4', DM, 'A C# D E G'),
  A7sus: chord('A1', 'G3 A3 D4 E4', F, 'A C D E G'),
  D7b9:  chord('D2', 'A3 C4 Eb4 F#4', 'G A Bb C D Eb F#', 'D Eb F# A C'),
  Em7b5: chord('E2', 'G3 Bb3 D4 E4', F, 'E G A Bb D'),
  Bm7b5: chord('B1', 'A3 B3 D4 F4', 'B C D E F G A', 'B D E F A'),
  Bbm6:  chord('Bb1', 'G3 C4 Db4 F4', 'Bb C Db Eb F G A', 'Bb C Db F G'),
  Eb9:   chord('Eb2', 'G3 Bb3 Db4 F4', 'Eb F G A Bb C Db', 'Eb F G Bb C'),
  DbM9:  chord('Db2', 'Ab3 C4 Eb4 F4', 'Db Eb F G Ab Bb C', 'Db Eb F Ab C'),
  EbM9:  chord('Eb2', 'Bb3 D4 F4 G4', BB, 'Eb F G Bb D'),
  Abdim: chord('Ab1', 'Ab3 B3 D4 F4', 'Ab Bb B C# D E F G', 'Ab B D F G'),
  Gb7:   chord('Gb1', 'Ab3 Bb3 C4 E4', 'Gb Ab Bb C Db Eb E', 'Gb Ab Bb C E'),
  C69:   chord('C2', 'G3 A3 D4 E4', F, CP),
  C5:    chord('C2', 'G3 C4 D4 G4', F, YO),
};

// ---------- tunes: "step:note:length" in sixteenths, one string a bar

const tune = (...bars) => bars.map(b => (b ? words(b).map(x => { const [s, n, l] = x.split(':'); return [+s, midi(n), +l]; }) : []));
export const LEAP = ['C5', 'F5', 'G5', 'A5'].map(midi);

// the chorus: three leaps, each higher than the last, and a fall back to try again
const RISE = tune('0:A5:6 6:G5:2 8:A5:2 10:C6:6', '0:A5:2 2:G5:4 6:E5:2 8:G5:4 12:E5:2 14:F5:2',
  '0:G5:6 6:E5:2 8:G5:2 10:C6:4 14:A5:2', '0:A5:3 3:F5:3 6:E5:5 11:C5:1 12:D5:2 14:F5:2',
  '0:A5:3 3:Bb5:3 6:C6:2 8:D6:6 14:C6:2', '0:C6:3 3:A5:3 6:G5:2 8:A5:4 12:G5:2 14:E5:2',
  '0:F5:3 3:G5:3 6:C5:6 12:D5:2 14:F5:2', '0:G5:4 4:Eb5:3 8:D5:2 10:C5:2 12:F5:2 14:G5:2');
// the verse: lower, clipped, in the pocket
const STRUT = tune('2:D5:1 3:D5:2 5:F5:1 6:A5:5 12:G5:2 14:F5:2', '0:G5:3 3:F5:3 6:E5:2 8:C#5:5',
  '2:D5:1 3:D5:2 5:F5:1 6:E5:4 10:A5:4 14:C6:2', '0:D6:3 3:C6:3 6:Bb5:2 8:A5:3 11:G5:3 14:F5:2',
  '2:D5:1 3:D5:2 5:F5:1 6:C6:5 12:Bb5:2 14:A5:2', '0:Bb5:2 2:A5:4 6:G5:2 8:F5:6',
  '0:E5:3 3:D5:3 6:E5:2 8:F5:4 12:Eb5:4', '0:D5:3 3:C5:3 6:D5:2 8:E5:2 10:C5:2 12:F5:2 14:G5:2');
// the falls: the bass comes down a semitone a bar, all the way from B to F, while the tune climbs against it
const CLIMB = tune('0:A4:6 6:B4:2 8:D5:8', '0:C5:6 6:Db5:2 8:F5:8', '0:E5:6 6:D5:2 8:G5:8', '0:F5:6 6:Ab5:2 8:B5:7',
  '0:A5:4 4:Bb5:4 8:D6:8', '0:C6:8 8:Bb5:4 12:Ab5:4', '0:G5:4 4:Bb5:4 8:D6:8', '0:C6:6 6:A5:2 8:G5:2 10:C5:2 12:F5:2 14:G5:2');
// after hours: the leap, tried twice an octave down and left hanging on the G; then he talks himself down
const HOURS = tune('8:C4:2 10:F4:2 12:G4:8', '', '8:C4:2 10:F4:2 12:G4:9', '', '4:F4:2 6:D4:2 8:C4:7', '', '4:E4:2 6:G4:2 8:C5:6', '4:Bb4:2 6:A4:2 8:G4:6');
const LATER = tune('4:A4:6 10:F4:2 12:D4:4', '8:E4:2 10:F4:2 12:G4:4', '0:E4:8', '', '4:D5:4 8:A4:2 10:F4:2 12:D4:4', '4:C4:2 6:D4:2 8:E4:6', '8:C4:2 10:F4:2 12:G4:12', '');
const TRIED = tune('8:C4:2 10:F4:2 12:G4:2 14:A4:10', '', '8:C4:2 10:F4:2 12:G4:2 14:A4:9', '', '4:F4:2 6:G4:2 8:C5:7', '', '4:E4:2 6:G4:2 8:C5:6', '4:Bb4:2 6:A4:2 8:G4:6'); // once he is a dragon he can finish it

// ---------- form. A section is a list of blocks; storm: the same tune over other chords (here a bass that sinks by
// semitones from D, the oldest lament there is); gold: after the leap.

const bars = s => s.split('|').map(b => words(b).map(n => CH[n]));
const block = (groove, ch, mel, alt = {}) => ({ groove, mel, ch: bars(ch), storm: bars(alt.storm ?? ch), gold: bars(alt.gold ?? alt.storm ?? ch) });
const CHORUS = 'BbM9 | C13 | Am11 | Dm9 | Gm9 | C9sus C13 | F69A | Cm9 F13'; // the royal road (IV–V–iii–vi), then ii–V to a home it sidesteps
const chorus = block('drive', CHORUS, RISE, { storm: 'Dm9 | A7Cs | C69 | Bm7b5 | BbM9 | A7alt | DbM9 | Cm9 F13', gold: CHORUS.replace('F69A', 'F69') });
export const SONG = {
  lounge: [
    block('lounge', 'F69 | Em7b5 A7alt | Dm9 | Cm9 F13 | BbM9 | Bbm6 Eb9 | Am11 D7b9 | Gm9 C9sus', HOURS),
    block('lounge', 'BbM9 | A7alt | Dm9 | Cm9 F13 | Gm9 | C9sus C13 | F69 | Gm9 Gb7', LATER),
  ],
  slope: [block('slope', 'C9sus | C13 | C9sus | C13', null, { storm: 'A7sus | A7alt | A7sus | A7alt', gold: 'C9sus | C13 | C9sus | C13' })], // one long dominant, held until the lip lets it go
  air: [ // 32 bars, 71 seconds: about as long as it takes to reach Tokyo Tower. A longer flight hears more of the song.
    chorus,
    block('strut', 'BbM9 | A7alt | Dm9 | Cm9 F13 | BbM9 | Eb9 | Dm9 DbM9 | C9sus C13', STRUT), // Marusa (IV–III7–vi–I7)
    block('falls', 'Bm7b5 | Bbm6 | Am11 | Abdim | Gm9 | Gb7 | F13s | F13', CLIMB),
    chorus,
  ],
  ride: [block('ride', 'C9sus | C9sus | C13 | C9sus', null, { storm: 'A7sus | A7sus | A7alt | A7sus', gold: 'C9sus | C9sus | C13 | C9sus' })],
  // the reveal: a bar on an open fifth, then ♭VI–♭VII–I in the new key, a tone up. The fifth is D, home of the storm; the
  // ♭VII is F, the old home; and the tune's last note comes back as the major third of a chord he has never stood on.
  gate: [block('gate', 'C5 | DbM9 EbM9', null), block('drive', 'F69 | F69', tune('0:A5:6 6:G5:2 8:A5:2 10:C6:6', '0:D6:8 8:C6:2 10:C5:2 12:F5:2 14:G5:2'))],
  finale: [block('gate', 'DbM9 EbM9', null), block('drive', 'F69', tune('0:A5:6 6:G5:2 8:A5:2 10:C6:6'))],
};
export const TURN = 1; // the song goes round again from this block of `air`, not from the top
export const GOLD = 2; // semitones up, once he's a dragon

// ---------- patterns: one character a sixteenth
// drums: k kick, s snare, g ghost note, c clap, r rim, h/m/l toms, x/o hats, X shaker; T/t taiko
// bass: r root, R octave (popped), f fifth, a the semitone that leads into the next chord, g a dead note
// keys: x chord, p the next bar's chord, early; gtr: x chord, m muted
export const GROOVE = {
  lounge: { kick: ['k.........k.....', 'k......k..k.....'], snare: ['....r.......r...', '....r.......r..r'], hat: ['X.XXX.XXX.XXX.XX'], bass: ['r.......f..g..a.', 'r.....g.r...f.a.'], keys: ['x.........x.....', 'x.....x.......p.'], gtr: null, brass: null },
  slope: { kick: ['k...k...k...k...'], snare: ['............c...'], hat: ['x.x.x.x.x.x.x.x.', 'x.xxx.xxx.xxx.xx'], bass: ['r.r.R.r.r.r.R.r.'], keys: ['x.....x...x.....'], gtr: ['m.mmm.mmm.mmx.mm'], brass: null },
  drive: { kick: ['k.....k.k.k.....', 'k..k..k.k...k...'], snare: ['....s..g.g..s..g', '....s..g.g..s.g.'], hat: ['x.xxx.xxx.xxx.xo', 'x.xxx.xox.xxx.xx'], bass: ['r..r.gR...r.f.ra', 'r.gr..R.gr..f.Ra'], keys: ['x..x......x..x..', 'x.....x...x....p'], gtr: ['..x.m.xm..x.m.xm', 'm.x.m.xxm.x.m.x.'], brass: { 1: '..........x..x..', 3: '......x...x.....', 5: '..........x..x..', 7: 'x..x..x.........' } },
  strut: { kick: ['k...k...k...k...', 'k...k...k...k..k'], snare: ['....c.......c...', '....c..g....c.g.'], hat: ['XxoXXxoXXxoXXxoX'], bass: ['r.Rr.gR.r.Rr.gRa', 'r.R..rR.r.R.f.Ra'], keys: ['..x..x....x..x..', '..x..x....x....p'], gtr: ['x.mxm.x.m.xmx.m.'], brass: { 1: 'x.....x.........', 3: '........x..x..x.', 5: 'x.x.............', 7: '..x..x..x.......' } },
  falls: { kick: ['k......k..k.....'], snare: ['........s.......', '........s......g'], hat: ['x...x...x...x...', 'x...x...x...x.x.'], bass: ['r......gr.....R.'], keys: ['x.......x.......'], gtr: null, brass: { 7: 'x..x..x.........' } },
  ride: { kick: ['k...............'], snare: ['................'], hat: ['X.XXX.XXX.XXX.XX'], bass: ['r..r..r.r..r..r.'], keys: ['x...............'], gtr: null, brass: { 0: 'x...............', 2: 'x...............' }, taiko: ['T..tT.t.T.tTt.tt', 'T..tT.t.TtTtTttt'] },
  gate: { kick: ['................'], snare: ['................'], hat: ['................'], bass: ['r.......r.......'], keys: ['x.......x.......'], gtr: null, brass: null },
};
export const FILLS = ['k.g.s.g.k.ss.sss', 'k...s..gh.hmm.ll', 'k..k..s.ss.shhml'];
export const RIFF = '0.2.4.3.2..1.0.24..3.2.4.5.4.3..'; // the koto on a dragon's back: steps of the chord's own five notes
export const ARPS = ['0.2.1.3.2.4.3.2.', '0..2..1.3..4..2.', '4.3.2.1.3.2.1.0.'];

// ---------- reading it

const mod = (a, n) => ((a % n) + n) % n;
// the nearest note to m that belongs to set (pitch classes), ties going down
export const snap = (m, set) => { for (let d = 0; d < 7; d++) { if (set.includes(mod(m - d, 12))) return m - d; if (set.includes(mod(m + d, 12))) return m + d; } return m; };
// the k-th note of the chord's five, counting up from the first one at or above `from`
export function sing(c, k, from = 72) {
  let m = from; while (!c.sing.includes(mod(m, 12))) m++;
  const i = c.sing.indexOf(mod(m, 12)) + k, n = c.sing.length;
  return m - mod(m, 12) + c.sing[mod(i, n)] + 12 * Math.floor(i / n);
}
// chords and tune of a block for a mood: 0 dusk, 1 neon, 2 storm, 3 gold
export const chordsOf = (b, mood) => (mood === 3 ? b.gold : mood === 2 ? b.storm : b.ch);
export const tuneOf = (b, mood) => (b.mel === HOURS && mood === 3 ? TRIED : b.mel);
