// What the player is holding. A control can be held by several things at once (W and ↑, Space and Shift, a thumb on the
// pad), and stays held until the last of them lets go. Pure JS: test/edge.mjs runs it in Node.

export const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'boost', ShiftLeft: 'boost', ShiftRight: 'boost' };

export function makeInput() {
  const inp = { up: false, down: false, boost: false, jump: false }; // what physics.js reads; jump = ↑ was just pressed
  const held = { up: new Set(), down: new Set(), boost: new Set() };
  function press(name, on, by = 'pad') {
    const h = held[name];
    if (on) { if (name === 'up' && !h.size) inp.jump = true; h.add(by); } else h.delete(by);
    inp[name] = h.size > 0;
  }
  // a key-up can go missing (another window, a call, the ⌘ key on a Mac): forget everything, a queued pop too
  function letGo() {
    for (const h of Object.values(held)) h.clear();
    inp.up = inp.down = inp.boost = inp.jump = false;
  }
  // true if the key is one of ours (and the browser should leave it alone)
  function keydown(e) {
    if (e.key === 'Meta') letGo(); // macOS sends no key-up for anything released while ⌘ is down
    const k = KEYS[e.code];
    if (!k || e.metaKey || e.ctrlKey || e.altKey) return false; // ⌘S is the browser's, not a tuck
    if (!e.repeat || k === 'down') press(k, true, e.code); // ↓ held since the menu still tucks (↑/boost repeats must not pop/fire)
    return true;
  }
  function keyup(e) { const k = KEYS[e.code]; if (k) press(k, false, e.code); }
  return { inp, press, letGo, keydown, keyup };
}
