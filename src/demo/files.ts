/** What the demo unit's card holds at first: made-up projects, definition files and SysEx files, all written here. And the stand-ins for
 *  firmware files: they hold a line of text and nothing else, and no real unit would take them for firmware. */
import type { CardPath, Version } from "../contracts.js";
import { ADDON, ADDON_SIG, VERSION_AT, VERSION_LEN } from "../map.js";

export type Runs = "original" | Version;
/** How a unit with this firmware calls itself on its display. */
export const shownName = (runs: Runs) => (runs === "original" ? "4.03" : runs === "4.03-M3" ? runs : `PYRAM0D ${runs.slice(5)}`);
const text = (s: string) => new TextEncoder().encode(s);
const ascii = (b: ArrayLike<number>) => Array.from(b, (c) => String.fromCharCode(c)).join("");

// ---- firmware files ----
const STANDS = "pyram0d demo unit, not firmware. Stands in for: ";
/** What the demo unit's boot loader takes for "the original" or one of ours. 4 KB. */
export function standIn(runs: Runs): Uint8Array {
  const b = new Uint8Array(4096).fill(0x2e);
  b.set(text(`${STANDS}${runs}\n`));
  return b;
}
/** Where the maker's file starts in the unit's memory, and how long 4.03 is. */
const APP = 0x08010000, STOCK_LENGTH = 567_504;
/** The practice files of the Firmware tab (src/firmware/demo.ts): how they start, their lengths, and what the change leaves at the end. */
const PRACTICE = { starts: "Demo unit only. This is not firmware.", original: 24_000, ours: 24_111, ends: "m0d" };
/** What the demo's boot loader makes of a file: one of the stand-ins, a practice file, a file built by this page, the size of the original,
 *  or null. */
export function firmwareIn(b: Uint8Array): Runs | null {
  const known = (v: string): Runs | null => (v === "original" || v === "4.03-M3" || v === "4.03-M4" || v === "4.03-M5" || v === "4.03-M6" ? v : null);
  if (ascii(b.subarray(0, STANDS.length)) === STANDS) return known(ascii(b.subarray(STANDS.length, STANDS.length + 12)).split("\n")[0] ?? "");
  if (ascii(b.subarray(0, PRACTICE.starts.length)) === PRACTICE.starts)
    return b.length === PRACTICE.original ? "original" : b.length === PRACTICE.ours && ascii(b.subarray(-3)) === PRACTICE.ends ? "4.03-M6" : null;
  const at = ADDON - APP;
  if (ADDON_SIG.every((x, i) => b[at + i] === x)) return known(ascii(b.subarray(VERSION_AT - APP, VERSION_AT - APP + VERSION_LEN)));
  return b.length === STOCK_LENGTH ? "original" : null;
}

// ---- projects ----
export interface Core {
  bpm: number;
  mode: number;
  track: number;
  sequence: number;
}
/** In every project of the demo unit: such a file is no real project, and the page never puts one on a real unit. */
export const DEMO_MARK = "Demo:pyram0d";
/** Our own first line. It begins as src/card/names.ts wants it, and has none of the real format's texts. */
const HEAD = "PYRAMID project of the demo unit";
/** A project's core.pyr as this demo writes and reads it. */
export const coreFile = (c: Core) =>
  text([HEAD, `Mode:${c.mode}`, `Track:${c.track}`, `Sequence:${c.sequence}`, `BPM:${Math.round(c.bpm * 10)}`, "Swing:50", DEMO_MARK, ""].join("\n"));
export function readCore(b: Uint8Array): Core | null {
  const t = ascii(b);
  if (!t.startsWith(`${HEAD}\n`)) return null;
  const n = (key: string, least: number, most: number, or: number) => {
    const v = Number(new RegExp(`^${key}:(\\d+)\\s*$`, "m").exec(t)?.[1] ?? NaN);
    return v >= least && v <= most ? v : or;
  };
  return { bpm: n("BPM", 200, 3000, 1200) / 10, mode: n("Mode", 0, 3, 0), track: n("Track", 1, 64, 1), sequence: n("Sequence", 1, 32, 1) };
}
const u32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
/** A standard MIDI file of one bar: `steps` are 16ths, `note` their note. */
export function trackFile(track: number, steps: readonly number[], note: number): Uint8Array {
  const name = text(`PYRAMID TR${String(track).padStart(2, "0")} P01 .mid`);
  const ev: number[] = [0, 0xff, 3, name.length, ...name];
  let t = 0;
  const wait = (n: number) => (n > 127 ? [0x80 | (n >> 7), n & 127] : [n]);
  for (const s of [...steps].sort((a, b) => a - b)) {
    ev.push(...wait(s * 24 - t), 0x90, note, 100, 18, 0x80, note, 0);
    t = s * 24 + 18;
  }
  ev.push(...wait(384 - t), 0xff, 0x2f, 0);
  return Uint8Array.from([...text("MThd"), 0, 0, 0, 6, 0, 1, 0, 1, 0, 96, ...text("MTrk"), ...u32(ev.length), ...ev]);
}
/** The 16ths and the note of a file as `trackFile` writes it, or null. */
export function readTrack(b: Uint8Array): { steps: number[]; note: number } | null {
  if (ascii(b.subarray(0, 4)) !== "MThd" || ascii(b.subarray(14, 18)) !== "MTrk") return null;
  const steps: number[] = [];
  let i = 22, t = 0, note = 60, status = 0;
  while (i < b.length) {
    for (let d = 0, more = true; more && i < b.length; ) {
      const x = b[i++] ?? 0;
      d = d * 128 + (x & 127);
      more = x > 127;
      if (!more) t += d;
    }
    const x = b[i] ?? 0;
    if (x === 0xff) {
      i += 3 + (b[i + 2] ?? 0);
      continue;
    }
    if (x > 127) (status = x), i++;
    const kind = status >> 4;
    if (kind < 8 || kind === 15) return null;
    if (kind === 9 && (b[i + 1] ?? 0) > 0) (steps.push(Math.round(t / 24)), (note = b[i] ?? 60));
    i += kind === 12 || kind === 13 ? 1 : 2;
  }
  return { steps, note };
}

const EVERY = [0, 4, 8, 12], OFF = [2, 6, 10, 14];
/** Made-up projects: name, tempo, mode, and for each track its steps and note. */
const PROJECTS: readonly [string, Core, readonly [number, readonly number[], number][]][] = [
  ["NIGHTBUS", { bpm: 126, mode: 1, track: 1, sequence: 1 }, [[1, EVERY, 36], [2, OFF, 42], [3, [0, 3, 6, 10, 13], 48], [17, [0, 7], 60]]],
  ["SLOW TIDE", { bpm: 84.5, mode: 0, track: 2, sequence: 1 }, [[1, [0, 10], 36], [2, [4, 12], 38], [5, [0, 2, 4, 6, 8, 10, 12, 14], 67]]],
  ["COPPER", { bpm: 141, mode: 2, track: 3, sequence: 2 }, [[1, EVERY, 36], [3, [0, 2, 3, 5, 6, 8, 10, 11, 13, 14], 45]]],
];
/** Characters to the width the unit shows, so that no line's end is taken into a name. */
const pad = (s: string, n: number) => s.padEnd(n);
const SYNTH = [`NAME:${pad("DEMOSYNT", 8)}`, "CHANNEL:3", "OUT:A", `74:${pad("CUTOFF", 8)}`, `71:${pad("RESO", 8)}`, `73:${pad("ATTACK", 8)}`, `72:${pad("RELEASE", 8)}`];
const DRUMS = [`NAME:${pad("DEMODRUM", 8)}`, "CHANNEL:10", "OUT:B", `7:${pad("VOLUME", 8)}`, `N36:${pad("KICK", 4)}`, `N38:${pad("SNAR", 4)}`, `N42:${pad("HAT", 4)}`];

export function firstCard(runs: Runs): Map<CardPath, Uint8Array> {
  const card = new Map<CardPath, Uint8Array>([["/PyraOs.bin", standIn(runs)]]);
  for (const [name, core, tracks] of PROJECTS) {
    card.set(`/PYRA_${name}/core.pyr`, coreFile(core));
    for (const [n, steps, note] of tracks) card.set(`/PYRA_${name}/track${String(n).padStart(2, "0")}.mid`, trackFile(n, steps, note));
  }
  card.set("/demosynth.txt", text(`${SYNTH.join("\r\n")}\r\n`));
  card.set("/demodrum.txt", text(`${DRUMS.join("\r\n")}\r\n`));
  // SysEx: universal messages only, so that they are nobody's. An identity request; a tuning of 128 notes, then the same cut short.
  const tuning = [0xf0, 0x7e, 0x7f, 8, 1, 0, ...text("DEMO EQUAL TEMPR"), ...Array.from({ length: 128 }, (_, n) => [n, 0, 0]).flat(), 0];
  card.set("/SYX/IDENTITY.SYX", Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
  card.set("/SYX/TUNING.SYX", Uint8Array.from([...tuning, 0xf7]));
  // Twenty at once, long enough to watch them go
  card.set("/SYX/TUNINGS.SYX", Uint8Array.from(Array.from({ length: 20 }, (_, n) => [...tuning.slice(0, 5), n, ...tuning.slice(6), 0xf7]).flat()));
  card.set("/SYX/CUTSHORT.SYX", Uint8Array.from(tuning.slice(0, 200)));
  return card;
}

/** The instruments the unit reads from the card's root when it is switched on: at most 16, a line cut after 29 characters. */
export function instruments(card: ReadonlyMap<CardPath, Uint8Array>) {
  const out: { name: string; channel: number; out: number; controls: Map<number, string>; notes: Map<number, string> }[] = [];
  for (const [path, b] of card) {
    if (!/^\/[^/]+\.txt$/i.test(path)) continue;
    for (const line of ascii(b).split("\n")) {
      const [, key = "", value = ""] = /^([^:]*):(.*)$/s.exec(`${line}\n`.slice(0, 29)) ?? [];
      const k = key.trim().toUpperCase();
      if (k.startsWith("NAM")) out.push({ name: value.slice(0, 8), channel: 0, out: 0, controls: new Map(), notes: new Map() });
      const d = out[out.length - 1];
      if (!d) continue;
      if (k.startsWith("CHA")) d.channel = parseInt(value, 10) || 0;
      else if (k.startsWith("OUT")) d.out = Math.max(0, "ABU".indexOf(value.trim()[0]?.toUpperCase() ?? "A"));
      else if (/^N\d+$/.test(k)) d.notes.set(Number(k.slice(1)), value.slice(0, 4));
      else if (/^\d+$/.test(k)) d.controls.set(Number(k), value.slice(0, 8));
    }
  }
  return out.slice(0, 16);
}
