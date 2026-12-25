/** The messages of our add-on to PyraOS: F0 7D, an op, a payload, F7. Pure functions, no I/O, and no rules: what may be sent is
 *  decided in fence.ts, and only memory.ts makes messages for the unit.
 *
 *  Addresses, lengths and arguments are 7 bits a byte, HIGH first; data is two 4-bit halves a byte, high first. A reply to a
 *  PEEK doesn't say which address it is from, a CALL's doesn't say which call, and a POKE has none.
 *  The same bytes as jtx-remote's `devices/pyramid.py` (tests/vectors/). */

export const HEAD = [0xf0, 0x7d] as const;
export const OP = { setFlags: 0x10, keyEvent: 0x21, peek: 0x50, peekData: 0x51, poke: 0x52, call: 0x54, callResult: 0x55 } as const;
/** the most bytes in one PEEK (the unit gives no more) */
export const PEEK_MAX = 16;
/** the most in one POKE: a SysEx over about 750 bytes arrived damaged over USB, every time */
export const POKE_MAX = 256;

export type Message =
  /** which of the unit's own reports are on; the page only ever sends 0 or `keys` */
  | { op: "setFlags"; flags: number }
  /** a key, turn or pad on the unit itself, while its report is on */
  | { op: "keyEvent"; type: number; code: number }
  | { op: "peek"; address: number; length: number }
  | { op: "peekData"; data: Uint8Array }
  | { op: "poke"; address: number; data: Uint8Array }
  | { op: "call"; target: number; a0: number; a1: number }
  | { op: "callResult"; value: number };

/** `n` as `k` 7-bit bytes, most significant first. */
export const septets = (n: number, k: number) => Array.from({ length: k }, (_, i) => Math.floor(n / 2 ** (7 * (k - 1 - i))) & 0x7f);
export const fromSeptets = (b: ArrayLike<number>, at: number, k: number) => {
  let n = 0;
  for (let i = 0; i < k; i++) n = n * 128 + ((b[at + i] ?? 0) & 0x7f);
  return n;
};
export const nibbles = (d: ArrayLike<number>) => Array.from(d).flatMap((x) => [(x >> 4) & 15, x & 15]);
export const fromNibbles = (b: ArrayLike<number>, at: number, n: number) => Uint8Array.from({ length: n }, (_, i) => (((b[at + 2 * i] ?? 0) & 15) << 4) | ((b[at + 2 * i + 1] ?? 0) & 15));

const u32 = (n: number, what: string) => {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new RangeError(`${what} ${n} is not a 32-bit number`);
  return n;
};
const size = (n: number, max: number) => {
  if (!Number.isInteger(n) || n < 1 || n > max) throw new RangeError(`${n} bytes: 1 to ${max} in one message`);
  return n;
};

export function encode(m: Message): Uint8Array {
  const body = (() => {
    switch (m.op) {
      case "setFlags": return [m.flags & 0x7f];
      case "keyEvent": return nibbles([m.type, m.code]);
      case "peek": return [...septets(u32(m.address, "address"), 5), ...septets(size(m.length, PEEK_MAX), 2)];
      case "peekData": return nibbles(m.data);
      case "poke": return [...septets(u32(m.address, "address"), 5), ...septets(size(m.data.length, POKE_MAX), 2), ...nibbles(m.data)];
      case "call": return [...septets(u32(m.target, "target"), 5), ...septets(u32(m.a0, "argument"), 5), ...septets(u32(m.a1, "argument"), 5)];
      case "callResult": return nibbles([24, 16, 8, 0].map((s) => (u32(m.value, "value") >>> s) & 0xff));
    }
  })();
  return Uint8Array.from([...HEAD, OP[m.op], ...body, 0xf7]);
}

/** A whole message in either direction, or null for anything that isn't exactly one of ours. */
export function decode(m: ArrayLike<number>): Message | null {
  const n = m.length - 4; // the payload's bytes
  if (n < 0 || m[0] !== HEAD[0] || m[1] !== HEAD[1] || m[m.length - 1] !== 0xf7) return null;
  for (let i = 2; i < m.length - 1; i++) if ((m[i] ?? 0x80) > 0x7f) return null;
  switch (m[2]) {
    case OP.setFlags: return n === 1 ? { op: "setFlags", flags: m[3] ?? 0 } : null;
    case OP.keyEvent: {
      const d = fromNibbles(m, 3, 2);
      return n === 4 ? { op: "keyEvent", type: d[0] ?? 0, code: d[1] ?? 0 } : null;
    }
    case OP.peek: return n === 7 ? { op: "peek", address: fromSeptets(m, 3, 5), length: fromSeptets(m, 8, 2) } : null;
    case OP.peekData: return n % 2 === 0 ? { op: "peekData", data: fromNibbles(m, 3, n / 2) } : null;
    case OP.poke: {
      const k = fromSeptets(m, 8, 2);
      return n === 7 + 2 * k ? { op: "poke", address: fromSeptets(m, 3, 5), data: fromNibbles(m, 10, k) } : null;
    }
    case OP.call: return n === 15 ? { op: "call", target: fromSeptets(m, 3, 5), a0: fromSeptets(m, 8, 5), a1: fromSeptets(m, 13, 5) } : null;
    case OP.callResult: return n === 8 ? { op: "callResult", value: fromNibbles(m, 3, 4).reduce((v, b) => v * 256 + b, 0) } : null;
    default: return null;
  }
}

/** Zlib's CRC-32, as the helper on the unit computes it. */
export function crc32(d: ArrayLike<number>): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) {
    c ^= d[i] ?? 0;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
export const u32le = (d: ArrayLike<number>, at = 0) => ((d[at] ?? 0) | ((d[at + 1] ?? 0) << 8) | ((d[at + 2] ?? 0) << 16) | ((d[at + 3] ?? 0) << 24)) >>> 0;
export const u16le = (d: ArrayLike<number>, at = 0) => (d[at] ?? 0) | ((d[at + 1] ?? 0) << 8);
