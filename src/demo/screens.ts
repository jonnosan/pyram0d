/** The demo unit's screen, drawn by us with our own font: the same things in about the same places as on a Pyramid, not its pictures. */
import { Picture } from "./draw.js";
import { MODES, noteName, SMART, STEPMODES, ZOOMS, type Machine, type Page, type Track } from "./machine.js";

const two = (n: number) => String(n).padStart(2, "0");
/** What is shown, as a name: for tests and for fixed pictures (`DemoOptions.screens`). */
export const screenName = (m: Machine) => (m.page ? m.page.id : m.quick ? `quick-${m.quick}` : (MODES[m.mode] ?? "LIVE").toLowerCase() + (m.view ? "-view" : m.mode === 2 && m.showPatterns ? "-patterns" : ""));

/** `hint`: what the firmware writes on SAVE/LOAD about its SysEx pages. */
export function draw(m: Machine, t: number, hint = ""): Uint8Array {
  const p = new Picture();
  if (m.page) page(p, m, m.page);
  if (hint && m.page?.id === "project") p.text((128 - 6 * hint.length) >> 1, 57, hint);
  if (!m.page) mode(p, m, t);
  if (m.popup && (m.popup.click || t < m.popup.until)) box(p, m.popup.lines);
  return p.bytes;
}
function box(p: Picture, lines: string[]) {
  const w = Math.min(124, 10 + 6 * Math.max(...lines.map((l) => l.length))), h = 8 + 10 * lines.length;
  const x = (128 - w) >> 1, y = (64 - h) >> 1;
  p.fill(x, y, w, h, false);
  p.box(x, y, w, h);
  p.box(x + 1, y + 1, w - 2, h - 2);
  lines.forEach((l, i) => p.text((128 - 6 * l.length) >> 1, y + 5 + 10 * i, l, { most: 20 }));
}
function title(p: Picture, s: string, right = "") {
  p.fill(0, 0, 128, 9);
  p.text(2, 1, s, { inverse: true, most: 20 });
  if (right) p.text(127 - 6 * right.length, 1, right, { inverse: true });
}

function mode(p: Picture, m: Machine, t: number) {
  const tr = m.now, right = 43;
  title(p, MODES[m.mode] ?? "", m.project.slice(0, 14));
  // left: the track, where it plays, the sequence
  p.text(1, 11, "TR");
  p.text(14, 11, two((m.track & 15) + 1), { size: 2 });
  p.text(4, 20, "ABCD"[m.track >> 4] ?? "A");
  p.dots(0, 27, 40);
  p.text(1, 30, tr.name || `${tr.out} ${two(tr.channel)}`, { most: 6 });
  p.fill(0, 38, 41, 1);
  p.text(1, 41, "SE");
  p.text(14, 41, two(m.sequence + 1), { size: 2 });
  p.fill(40, 9, 1, 47);
  // under everything: where the track is
  p.fill(0, 56, 128, 1);
  const n = m.lengthOf(tr), at = m.position(t) % n;
  const used = [...m.steps(tr)];
  for (const s of used) p.fill(1 + Math.floor((s * 110) / n), 60, Math.max(1, Math.floor(110 / n) - 1), 3);
  p.fill(1 + Math.floor((at * 110) / n), 57, 2, 7);
  p.text(116, 57, two(Math.floor(m.position(t) / 16) % 100));
  if (m.quick) return quick(p, m, m.quick);
  if (m.view) return view(p, m, t);
  if (m.mode === 2) return m.showPatterns ? patterns(p, m) : mutes(p, m);
  if (m.mode === 3) return chain(p, m);
  const whole = Math.floor(m.bpm);
  p.text(right, 11, "BPM");
  p.text(right, 20, String(whole), { size: 2 });
  const end = right + 12 * String(whole).length;
  p.text(end - 3, 27, ".");
  p.text(end + 2, 27, String(Math.round((m.bpm - whole) * 10)));
  p.text(right, 37, `${ZOOMS[tr.zoom]} ${tr.beats}/4`);
  if (m.playing) for (let i = 0; i < 4; i++) (i === Math.floor(m.position(t) / 4) % 4 ? p.fill(right + 21 + i * 5, 12, 4, 5) : p.box(right + 21 + i * 5, 12, 4, 5));
  if (m.mode === 0) {
    p.text(92, 11, (SMART[tr.smart] ?? "").slice(0, 6));
    p.text(92, 20, ["C", "1/8", "MAJ", "PAD"][tr.smart] ?? "", { size: tr.smart ? 1 : 2 });
    p.text(92, 37, `OCT ${tr.octave}`);
    p.text(right, 47, m.armed ? "REC ARMED" : tr.hold ? (tr.hold === 1 ? "HOLD" : "RELATCH") : `VEL ${m.velocity}`);
  } else {
    p.text(92, 11, (STEPMODES[tr.stepmode] ?? "").slice(0, 6));
    const what = [noteName(tr.note), "I", `${used.length}/16`, tr.effects[0]?.name.slice(0, 5), `CC${tr.note}`][tr.stepmode] ?? "";
    p.text(92, 20, what, { size: what.length < 4 ? 2 : 1 });
    p.text(92, 37, `P${two(m.stepPage + 1)}/${two(Math.ceil(n / 16))}`);
    p.text(right, 47, `V${m.velocity} W${m.width} O${m.offset}`, { most: 14 });
  }
}
function quick(p: Picture, m: Machine, q: NonNullable<Machine["quick"]>) {
  const tr = m.now;
  const [name, value] = {
    solo: [`SOLO BANK ${"ABCD"[m.bank]}`, m.tracks.findIndex((x) => x.solo) < 0 ? "--" : two(m.tracks.findIndex((x) => x.solo) + 1)],
    channel: [`OUT ${tr.out} CHANNEL`, two(tr.channel)],
    zoom: ["ZOOM", ZOOMS[tr.zoom] ?? ""],
    length: [`BARS (${m.lengthOf(tr)})`, String(tr.bars)],
    time: ["TIME SIG", `${tr.beats}/4`],
  }[q] as [string, string];
  p.text(44, 13, name, { most: 14 });
  p.text(60, 28, value, { size: 2 });
}
function grid(p: Picture, y: number, look: (i: number) => "full" | "box" | "dot", now: number) {
  for (let i = 0; i < 16; i++) {
    const x = 44 + (i % 8) * 10, r = y + (i >> 3) * 11;
    const l = look(i);
    if (l === "full") p.fill(x, r, 8, 8);
    else if (l === "box") p.box(x, r, 8, 8);
    else p.fill(x + 3, r + 3, 2, 2);
    if (i === now) p.fill(x, r + 9, 8, 1);
  }
}
function mutes(p: Picture, m: Machine) {
  p.text(44, 12, `BANK ${"ABCD"[m.bank]}${m.saveMutes ? " SAVES" : ""}`);
  grid(p, 24, (i) => {
    const x = m.tracks[m.bank * 16 + i] as Track;
    return !m.has(x) ? "dot" : x.muted ? "box" : "full";
  }, m.track >> 4 === m.bank ? m.track & 15 : -1);
}
function patterns(p: Picture, m: Machine) {
  if (!m.now.patterns) return void (p.text(44, 20, "PATTERNS ARE"), p.text(44, 30, "OFF"));
  p.text(44, 12, `PATTERN ${m.patternPage ? "17-32" : "1-16"}`);
  grid(p, 24, (i) => (i + 16 * m.patternPage === m.now.pattern ? "full" : m.now.steps.get(i + 16 * m.patternPage)?.size ? "box" : "dot"), (m.now.pattern >> 4 === m.patternPage ? m.now.pattern & 15 : -1));
}
function chain(p: Picture, m: Machine) {
  ["PERFORM", "PLAY", "LOOP"].forEach((s, i) => {
    const y = 11 + 11 * i;
    if (i === m.seqPlay) p.fill(44, y, 7, 7);
    else p.box(44, y, 7, 7);
    p.text(55, y, s, { inverse: i === m.seqCursor });
  });
  const cells = [...m.chain.map((c) => two(c.sequence + 1)), "+"];
  const from = Math.max(0, m.seqCursor - 3 - 3);
  cells.slice(from, from + 5).forEach((c, i) => p.text(45 + i * 16, 46, c, { inverse: from + i === m.seqCursor - 3 }));
}
function view(p: Picture, m: Machine, t: number) {
  if (m.mode === 1) {
    const n = m.lengthOf(m.now);
    for (const s of m.steps()) p.fill(44 + Math.floor((s * 82) / n), 50 - ((m.now.note % 24) + 8), Math.max(2, Math.floor(82 / n)), 3);
    p.fill(44 + Math.floor((m.stepAt(t) * 82) / n), 10, 1, 45);
    return p.text(44, 11, "NOTES");
  }
  if (m.mode === 0) return ["CMAJ", "DMIN", "EMIN", "FMAJ", "GMAJ", "AMIN", "BDIM", "CMAJ"].forEach((c, i) => p.text(45 + (i % 3) * 28, 14 + Math.floor(i / 3) * 14, c));
  for (let i = 0; i < 16; i++) {
    const tr = m.tracks[(m.mode === 2 ? m.bank * 16 : 0) + i] as Track;
    const x = 44 + (i >> 3) * 42, y = 11 + (i & 7) * 5;
    p.dots(x, y + 1, 38);
    if (m.has(tr) && (m.mode === 3 || !tr.muted)) p.fill(x, y, m.mode === 3 ? 38 : 1 + Math.floor(((m.position(t) % m.lengthOf(tr)) * 37) / m.lengthOf(tr)), 3);
  }
}

function page(p: Picture, m: Machine, g: Page) {
  title(p, g.title);
  if (g.look === "effect") {
    const fx = m.now.effects[g.at];
    fx?.values.forEach((v, i) => {
      p.text(2, 13 + i * 10, `${i + 1}`);
      p.box(14, 13 + i * 10, 82, 7);
      p.fill(15, 14 + i * 10, Math.round((v * 80) / 127), 5);
      p.text(102, 13 + i * 10, String(v));
    });
    return;
  }
  if (g.look === "name") {
    p.text(2, 13, `${g.head ?? ""}_`, { most: 20 });
    g.items.forEach((c, i) => {
      const word = i >= 38;
      p.text(word ? [2, 38, 68, 108][i - 38] ?? 0 : 3 + (i % 14) * 9, word ? 55 : 25 + Math.floor(i / 14) * 10, word ? ({ CANCEL: "CANCEL", BACK: "BACK", SPACE: "SPACE", SAVE: "OK" }[c] ?? c) : c, { inverse: i === g.at });
    });
    return;
  }
  if (g.look === "list") {
    const from = Math.max(0, Math.min(g.at - 2, g.items.length - 5));
    g.items.slice(from, from + 5).forEach((s, i) => {
      if (from + i === g.at) p.fill(0, 11 + i * 10, 128, 10);
      p.text(3, 13 + i * 10, s, { inverse: from + i === g.at, most: 20 });
    });
    return;
  }
  if (g.head !== undefined) {
    const size = g.look === "question" || g.head.length > 10 ? 1 : 2;
    p.text(64 - 3 * size * g.head.length, 17, g.head, { size });
  }
  // boxes, in rows of three (five for the effects, four or two along the bottom)
  const n = g.items.length;
  const across = n === 6 ? 3 : n;
  const w = Math.floor(126 / across), top = g.id === "project" ? 33 : g.head !== undefined || n <= 4 ? 38 : 13, h = n === 6 ? 22 : n === 5 ? 44 : 22;
  g.items.forEach((s, i) => {
    const x = 1 + (i % across) * w, y = top + Math.floor(i / across) * 25;
    const here = i === g.at;
    if (here) p.fill(x, y, w - 2, h);
    else p.box(x, y, w - 2, h);
    const most = Math.floor((w - 4) / 6);
    const words = s.length <= most ? [s] : /[ /]/.test(s) ? s.split(/[ /]/) : [s.slice(0, most), s.slice(most)];
    words.slice(0, 3).forEach((c, j) => p.text(x + Math.max(1, (w - 2 - 6 * Math.min(most, c.length)) >> 1), y + (h >> 1) - 4 * Math.min(3, words.length) + 8 * j + 1, c, { inverse: here, most }));
  });
}
