import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KEYS, keyCode, panelWord, pressWord, releaseWord, turnCode, ENCODERS } from "../src/keys.js";
import { crc32, decode, encode, fromSeptets, POKE_MAX, septets, type Message } from "../src/protocol.js";

interface Taped { sent: string[]; got: string[]; result: unknown }
const v = JSON.parse(readFileSync("tests/vectors/protocol.json", "utf8")) as {
  septets: [number, number, number[]][];
  peek: (Taped & { address: number; length: number })[];
  poke: (Taped & { address: number; data: string })[];
  call: (Taped & { target: number; a0: number; a1: number })[];
  results: [number, string][];
  flags: [boolean, string][];
  keyEvents: [number, number, string][];
  keys: Record<string, [number, number]>;
  press: Record<string, string[]>;
  turn: Record<string, string[]>;
  crc32: [string, number][];
};
const hex = (d: Uint8Array) => Buffer.from(d).toString("hex");
const bytes = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));

describe("the messages equal jtx-remote's", () => {
  it("numbers: high seven bits first", () => {
    for (const [n, k, want] of v.septets) (expect(septets(n, k)).toEqual(want), expect(fromSeptets(want, 0, k)).toBe(n));
  });
  it("PEEK and its answers", () => {
    for (const c of v.peek) {
      const sent = [], got = [];
      for (let i = 0; i < c.length; i += 16) sent.push(hex(encode({ op: "peek", address: c.address + i, length: Math.min(16, c.length - i) })));
      expect(sent).toEqual(c.sent);
      for (const g of c.got) {
        const m = decode(bytes(g));
        if (m?.op !== "peekData") throw new Error(g);
        got.push(hex(m.data));
        expect(hex(encode(m))).toBe(g);
      }
      expect(got.join("")).toBe(c.result);
    }
  });
  it("POKE, in blocks of 256", () => {
    for (const c of v.poke) {
      const d = bytes(c.data), sent = [];
      for (let i = 0; i < d.length; i += POKE_MAX) sent.push(hex(encode({ op: "poke", address: c.address + i, data: d.subarray(i, i + POKE_MAX) })));
      expect(sent).toEqual(c.sent);
    }
  });
  it("CALL and its results, all 32 bits", () => {
    for (const c of v.call) {
      expect([hex(encode({ op: "call", target: c.target, a0: c.a0, a1: c.a1 }))]).toEqual(c.sent);
      expect(decode(bytes(c.got[0] ?? ""))).toEqual({ op: "callResult", value: c.result });
    }
    for (const [n, h] of v.results) (expect(decode(bytes(h))).toEqual({ op: "callResult", value: n }), expect(hex(encode({ op: "callResult", value: n }))).toBe(h));
  });
  it("flags and the unit's own key reports", () => {
    for (const [on, h] of v.flags) expect(hex(encode({ op: "setFlags", flags: on ? 1 : 0 }))).toBe(h);
    for (const [type, code, h] of v.keyEvents) expect(decode(bytes(h))).toEqual({ op: "keyEvent", type, code });
  });
  it("CRC-32 as zlib's", () => {
    for (const [h, want] of v.crc32) expect(crc32(bytes(h))).toBe(want);
  });
});

describe("the codec by itself", () => {
  it("every message survives the round trip", () => {
    const all: Message[] = [
      { op: "setFlags", flags: 1 }, { op: "keyEvent", type: 0x90, code: 15 }, { op: "peek", address: 0xffffffff, length: 16 },
      { op: "peekData", data: Uint8Array.of(0, 255, 128) }, { op: "poke", address: 0x20001000, data: Uint8Array.from({ length: 256 }, (_, i) => i) },
      { op: "call", target: 0x0802c7e8, a0: 0xffffffff, a1: 0x80000000 }, { op: "callResult", value: 0x80000001 },
    ];
    for (const m of all) expect(decode(encode(m))).toEqual(m);
  });
  it("cut, longer, foreign or damaged ones are null", () => {
    for (const h of v.poke[1]?.sent ?? []) {
      const m = bytes(h);
      expect(decode(m.subarray(0, -1))).toBeNull();
      expect(decode(Uint8Array.of(...m.subarray(0, -3), 0xf7))).toBeNull();
      const bad = m.slice();
      bad[20] = 0x90;
      expect(decode(bad)).toBeNull();
    }
    for (const m of [[], [0xf0, 0xf7], [0xf0, 0x7d, 0xf7], [0xf0, 0x7e, 0x50, 0xf7], [0xf0, 0x7d, 0x41, 0x56, 0, 0xf7], [0xf0, 0x7d, 0x55, 0, 0xf7], [0xf0, 0x7d, 0x51, 1, 0xf7]]) expect(decode(m)).toBeNull();
  });
  it("refuses sizes and numbers that don't fit", () => {
    expect(() => encode({ op: "peek", address: 0, length: 17 })).toThrow(RangeError);
    expect(() => encode({ op: "peek", address: 0, length: 0 })).toThrow(RangeError);
    expect(() => encode({ op: "poke", address: 0, data: new Uint8Array(257) })).toThrow(RangeError);
    expect(() => encode({ op: "call", target: -1, a0: 0, a1: 0 })).toThrow(RangeError);
    expect(() => encode({ op: "call", target: 1, a0: 2 ** 32, a1: 0 })).toThrow(RangeError);
  });
});

describe("the panel's codes equal jtx-remote's", () => {
  it("every key, pad and encoder", () => {
    expect(new Set(KEYS.keys())).toEqual(new Set(Object.keys(v.keys)));
    for (const [n, [type, code]] of Object.entries(v.keys)) expect(pressWord(keyCode(n)), n).toEqual({ type, code });
    expect(() => keyCode("nothing")).toThrow();
  });
  it("press and release, and turns, are the same messages", () => {
    const call = (w: { type: number; code: number }) => hex(encode({ op: "call", target: 0x0802c7e8, a0: w.type, a1: w.code }));
    for (const [n, sent] of Object.entries(v.press)) expect([call(pressWord(keyCode(n))), call(releaseWord(keyCode(n)))]).toEqual(sent);
    ENCODERS.forEach((e, i) => expect([true, false].map((up) => call(pressWord(turnCode(e, up))))).toEqual(v.turn[String(i)]));
  });
  it("say what a word means, and know no others", () => {
    expect(panelWord(0xf0, 0)).toEqual({ does: "press", key: "live" });
    expect(panelWord(0x80, 15)).toEqual({ does: "release", key: "pad16" });
    expect(panelWord(0xc6, 0)).toEqual({ does: "release", key: "enc5" });
    expect(panelWord(0x15, 0)).toEqual({ does: "turn", encoder: "enc5", up: false });
    let known = 0;
    for (let t = 0; t < 256; t++) for (let c = 0; c < 256; c++) if (panelWord(t, c)) known++;
    expect(known).toBe(2 * (19 + 6 + 16) + 12);
    for (const [t, c] of [[0xd5, 0], [0x90, 16], [0xf0, 1], [0x16, 0], [0x26, 0], [0x75, 0], [0x00, 0], [0x20, 1]] as const) expect(panelWord(t, c)).toBeNull();
  });
});
