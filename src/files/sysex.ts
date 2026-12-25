/** .syx files: what is in one, before it goes anywhere. */
import type { SysexFiles, SysexMessage, SysexReport } from "../contracts.js";
import { MAKERS } from "./makers.js";
import { stem } from "./text.js";

/** MIDI's speed: 31250 bits a second, 10 bits a byte. */
export const BYTES_A_SECOND = 3125;
export const PAUSE = 0.1;

const hex = (b: readonly number[]) => b.map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join(" ");

/** Splits at F0 and F7. A message that isn't closed, or has any other status byte in it, isn't whole. A clock byte inside one is allowed on a
 *  cable; in a file it is a fault too. */
function split(d: Uint8Array): { messages: SysexMessage[]; stray: number } {
  const messages: SysexMessage[] = [];
  let at = -1, odd = false, stray = 0;
  const end = (to: number, whole: boolean) => {
    messages.push({ at, length: to - at, whole });
    at = -1;
  };
  for (let i = 0; i < d.length; i++) {
    const b = d[i] ?? 0;
    if (b === 0xf0) {
      if (at >= 0) end(i, false);
      at = i;
      odd = false;
    } else if (at < 0) stray++;
    else if (b === 0xf7) end(i + 1, !odd && i > at + 1);
    else if (b >= 0xf8) odd = true;
    else if (b >= 0x80) { // this ends a message on a cable: what follows belongs to nothing
      end(i, false);
      stray++;
    }
  }
  if (at >= 0) end(d.length, false);
  return { messages, stray };
}

/** The first data bytes of a message, as a unit would see them: clock bytes in between don't count. */
function head(d: Uint8Array, m: SysexMessage, n = 8): number[] {
  const out: number[] = [];
  for (let i = m.at + 1; i < m.at + m.length && out.length < n; i++) {
    const b = d[i] ?? 0;
    if (b < 0x80) out.push(b);
  }
  return out;
}
/** The maker's number: one byte, or three if the first is 0. */
const makerOf = (h: readonly number[]) => (h[0] === undefined || (h[0] === 0 && h.length < 3) ? null : hex(h.slice(0, h[0] === 0 ? 3 : 1)));
const nameOf = (id: string) => (Object.hasOwn(MAKERS, id) ? `${MAKERS[id]} (${id})` : `unknown (${id})`);

const is = (h: readonly number[], ...want: readonly number[]) => want.every((w, i) => h[i] === w);
/** Update messages we know from the makers' own files. */
const UPDATES: readonly { who: string; fits: (h: readonly number[]) => boolean }[] = [
  { who: "Novation", fits: (h) => is(h, 0x00, 0x20, 0x29, 0x00) && (h[4] ?? 0) >= 0x71 && (h[4] ?? 0) <= 0x76 },
  { who: "Novation", fits: (h) => is(h, 0x00, 0x20, 0x29, 0x01) && h[5] === 0x7f && (h[6] ?? 0) >= 0x7c },
  { who: "Behringer", fits: (h) => is(h, 0x00, 0x20, 0x32) && h[5] === 0x34 },
  { who: "Behringer", fits: (h) => is(h, 0x00, 0x20, 0x32, 0x00, 0x01, 0x0a) && (h[6] === 0x0a || h[6] === 0x0b || (h[6] === 0x03 && h[7] === 0x30)) },
  { who: "Strymon", fits: (h) => is(h, 0x00, 0x01, 0x55, 0x42) || (is(h, 0x00, 0x01, 0x55, 0x12) && h[5] === 0x1b) },
  { who: "Alesis", fits: (h) => is(h, 0x00, 0x00, 0x0e, 0x2d, 0x03) },
];
/** The largest bank of sounds we know is 195 KB, the smallest update over MIDI from a large unit 370. */
const LARGE = 250_000;
/** Program code, packed or scrambled, fills its bytes evenly; banks of sounds hold many zeros and small numbers. Measured on files from ten
 *  units, as a part of the most that is possible: sounds up to 0.75, updates 0.83 to 1, but for one maker's at 0.66 (known by its messages). */
const EVEN = 0.82, ENOUGH = 20_000;

function evenness(d: Uint8Array, messages: readonly SysexMessage[]): number {
  const n = new Uint32Array(128);
  let all = 0;
  for (const m of messages)
    for (let i = m.at + 9; i < m.at + m.length - 1; i++) {
      const b = d[i] ?? 0;
      if (b < 0x80) {
        n[b] = (n[b] ?? 0) + 1;
        all++;
      }
    }
  if (all < ENOUGH) return 0;
  let bits = 0, low = 0;
  n.forEach((c, b) => {
    if (c) bits -= (c / all) * Math.log2(c / all);
    if (b < 16) low += c;
  });
  return bits / (low > 0.95 * all ? 4 : 7); // 4: each byte sent as two halves
}

/** Careful: it may well take a bank of sounds for an update, and it can't know every maker's. */
function firmware(d: Uint8Array, messages: readonly SysexMessage[], heads: readonly number[][]): string | null {
  for (const h of heads) {
    const u = UPDATES.find((x) => x.fits(h));
    if (u) return `it has messages that ${u.who} units take for a firmware update`;
  }
  const word = /firmware|firmw|boot ?load|bootrom|updater/i.exec(new TextDecoder("latin1").decode(d))?.[0];
  if (word) return `the word “${word}” is in it`;
  // the MIDI sample dump standard: large and even by nature, and not a program
  if (heads.length && heads.every((h) => h[0] === 0x7e && (h[2] ?? 0) >= 1 && (h[2] ?? 0) <= 3)) return null;
  if (d.length > LARGE) return `it is ${Math.round(d.length / 1000)} KB, more than a bank of sounds`;
  if (evenness(d, messages) > EVEN) return "its bytes are spread like program code, not like sounds";
  return null;
}

function inspect(bytes: Uint8Array): SysexReport {
  const { messages, stray } = split(bytes);
  const heads = messages.map((m) => head(bytes, m));
  const ids = [...new Set(heads.map(makerOf).filter((x) => x !== null))];
  const flat = bytes.length / BYTES_A_SECOND;
  return {
    maker: !ids.length ? "none" : ids.length === 1 ? nameOf(ids[0] ?? "") : `several: ${ids.slice(0, 3).map(nameOf).join(", ")}${ids.length > 3 ? " and more" : ""}`,
    messages,
    whole: messages.length > 0 && !stray && messages.every((m) => m.whole),
    stray,
    seconds: { flat, paused: flat + PAUSE * messages.length },
    firmware: firmware(bytes, messages, heads),
    ours: heads.some((h) => h[0] === 0x7d),
  };
}

const cardName = (name: string) => `${(stem(name) || "FILE").toUpperCase()}.SYX`;

export const sysexFiles: SysexFiles = { inspect, cardName };
