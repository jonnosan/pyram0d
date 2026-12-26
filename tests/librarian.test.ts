/** The unit's own SysEx pages as data: the list of addresses, the status blocks, the words, and what the fence lets through because of them. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AT, headOf, LINES, madeUpDump } from "../src/demo/pages.js";
import { whyNotSend } from "../src/files/traffic.js";
import { sysexFiles } from "../src/files/sysex.js";
import { Fence, Fenced } from "../src/fence.js";
import { amount, badAdvice, canName, damageWords, librarian, notSavedWords, receiving, refusal, sending, sentWords, type Receiving, type Sending } from "../src/librarian.js";
import { ADDON, HEAD, HEAD_LEN } from "../src/map.js";

const head = (catches = true, change: (b: Uint8Array) => void = () => undefined) => {
  const b = new Uint8Array(HEAD_LEN).fill(0xbf);
  b.set(headOf(catches));
  change(b);
  return b;
};
const put32 = (b: Uint8Array, at: number, v: number) => new DataView(b.buffer).setUint32(at, v, true);

describe("the list of addresses", () => {
  it("M5's has the send page, M6's both", () => {
    expect(librarian(head(false))).toMatchObject({ sending: AT.sending, name: AT.name, receiving: null });
    expect(Object.keys(librarian(head(false))!.entries)).toEqual(["send", "sendStop"]);
    expect(librarian(head())).toMatchObject({ sending: AT.sending, name: AT.name, receiving: AT.receiving });
    expect(Object.keys(librarian(head())!.entries)).toHaveLength(6);
  });
  it("anything odd in it: nothing is used", () => {
    for (const [what, change] of Object.entries<(b: Uint8Array) => void>({
      "another firmware": (b) => (b[0] = 0x4b),
      "a layout this page doesn't know": (b) => (b[0x14] = 3),
      "a status in main memory": (b) => put32(b, 4, 0x20001000),
      "a status over the name": (b) => put32(b, 4, AT.name),
      "a status at an odd place": (b) => put32(b, 24, AT.receiving + 2),
      "an entry in Squarp's code": (b) => put32(b, 12, 0x0802c7e9),
      "an entry that isn't Thumb": (b) => put32(b, 28, ADDON + 0x34f0),
      "two entries the same": (b) => put32(b, 40, ADDON + 0x362b),
    })) expect(librarian(head(true, change)), what).toBeNull();
    expect(librarian(new Uint8Array(HEAD_LEN))).toBeNull();
    expect(librarian(head().subarray(0, 20))).toBeNull();
  });
  const image = process.env.PYRAOS_M6;
  it.skipIf(!image || !existsSync(image))("the demo's is the one in the real 4.03-M6", () => {
    const file = new Uint8Array(readFileSync(image!)), at = HEAD - 0x08010000;
    expect([...file.subarray(at, at + HEAD_LEN)]).toEqual(headOf(true));
  });
});

describe("the fence", () => {
  const l = librarian(head())!;
  it("lets nothing of it through before the list was read, or after the unit was off", () => {
    const f = new Fence();
    for (let i = 0; i < 2; i++) {
      expect(() => f.read(AT.sending, 16)).toThrow(Fenced);
      expect(() => f.enter("send", 1)).toThrow(Fenced);
      expect(() => f.name("A.SYX")).toThrow(Fenced);
      f.adopt(l);
      f.read(AT.sending, 16);
      f.forget();
    }
  });
  it("then exactly the two blocks, the name and the six entries", () => {
    const f = new Fence();
    f.adopt(l);
    f.read(HEAD, HEAD_LEN), f.read(AT.sending, 64), f.read(AT.name, 64), f.read(AT.receiving, 32);
    for (const [a, n] of [[HEAD - 1, 2], [HEAD, HEAD_LEN + 1], [AT.sending - 1, 4], [AT.name, 65], [AT.receiving, 33], [AT.receiving - 4, 8]] as const) expect(() => f.read(a, n), `${a} ${n}`).toThrow(Fenced);
    expect([1, 2].map((o) => f.enter("send", o))).toEqual([l.entries.send, l.entries.send]);
    for (const e of ["sendStop", "listenStop", "save", "drop"] as const) expect(f.enter(e, 0)).toBe(l.entries[e]);
    expect(f.enter("listen", 2)).toBe(l.entries.listen);
    // not to USB: those bytes would come back here
    for (const [e, a] of [["send", 3], ["send", 0], ["listen", 3], ["save", 1], ["toString", 0]] as const) expect(() => f.enter(e as "send", a), `${e} ${a}`).toThrow(Fenced);
    // the ordinary ways don't open by it
    for (const a of Object.values(l.entries)) expect(() => f.call(a, 0, 0)).toThrow(Fenced);
    expect(() => f.write(AT.name, 8)).toThrow(Fenced);
    expect(f.name("A.SYX")).toBe(AT.name);
    for (const n of ["", "A/B.SYX", "..\\A", "0:A", "é.syx", "A\0B", "x".repeat(63)]) expect(() => f.name(n), n).toThrow(Fenced);
  });
  it("of M5 the receive page stays shut", () => {
    const f = new Fence();
    f.adopt(librarian(head(false)));
    expect(f.enter("send", 1)).toBeGreaterThan(ADDON);
    expect(() => f.enter("listen", 1)).toThrow(Fenced);
    expect(() => f.read(AT.receiving, 16)).toThrow(Fenced);
  });
});

describe("the status, in numbers and in words", () => {
  const s = (o: Partial<Sending>): Sending => ({ done: 0, total: 1000, messages: 0, all: 5, state: 7, error: 0, output: 1, job: 1, ...o });
  const r = (o: Partial<Receiving>): Receiving => ({ bytes: 100, room: 1, messages: 1, state: 10, damage: 0, error: 0, input: 1, count: 1, asides: 0, name: "", card: 0, left: false, ...o });
  it("is read as it is laid out", () => {
    expect(sending(Uint8Array.from([0x10, 0x27, 0, 0, 0, 0, 1, 0, 3, 0, 44, 1, 4, 0, 2, 9]))).toEqual({ done: 10_000, total: 65_536, messages: 3, all: 300, state: 4, error: 0, output: 2, job: 9 });
    const d = Uint8Array.from([5, 1, 0, 0, 0, 0, 2, 0, 7, 0, 10, 4, 5, 2, 3, 8, ...Array.from("DUMP012", (c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 7, 1]);
    expect(receiving(d)).toEqual({ bytes: 261, room: 131_072, messages: 7, state: 10, damage: 4, error: 5, input: 2, count: 3, asides: 8, name: "DUMP012", card: 7, left: true });
  });
  it("every end of a job has words, and nothing incomplete is called good", () => {
    expect(sentWords(s({ done: 1000, messages: 5 }), "A.SYX")).toEqual({ text: "A.SYX was sent out of MIDI A: 5 messages, 1,000 bytes.", bad: false });
    for (let e = 1; e <= 16; e++) {
      const none = sentWords(s({ error: e }), "A.SYX"), some = sentWords(s({ error: e, done: 300, messages: 1 }), "A.SYX");
      expect(none.text, `${e}`).toMatch(e === 11 || e === 12 ? /Nothing of A.SYX was sent/ : /was not sent: .+Nothing went out/);
      expect(some.text, `${e}`).toMatch(/doesn't have all of/);
      expect(some.bad).toBe(true);
      expect(`${none.text}${some.text}`).not.toMatch(/undefined|\bE\d/);
    }
  });
  it("damage, refusals and a failed save", () => {
    expect(damageWords(0)).toBe("");
    for (const bit of [1, 2, 4, 8, 16, 32, 64]) expect(damageWords(bit).length).toBeGreaterThan(5);
    expect(damageWords(5)).toContain("; ");
    for (const c of [0x81, 0x82, 0x83, 0x84, 0x99]) expect(refusal(c)).toMatch(/The Pyramid/);
    for (let e = 1; e <= 9; e++) expect(notSavedWords(r({ error: e }))).toMatch(/^Not saved: .+still in the Pyramid's memory.+press Save again/);
    for (const e of [5, 6]) expect(notSavedWords(r({ error: e }))).toMatch(/Leave the Pyramid on\. Take the card out/); // the page itself can't make room then
    expect([badAdvice(4), badAdvice(4, true)].every((x) => /repeat the dump/.test(x))).toBe(true);
    for (const x of [badAdvice(16 + 8), badAdvice(16, true)]) expect(x).toMatch(/^(?!.*repeat the dump).*120,000/);
    expect(notSavedWords(r({ error: 4, left: true, name: "DUMP003" }))).toContain("DUMP003.TMP");
    expect(amount(1, 1)).toBe("1 message, 1 byte");
  });
  it("the demo's bottom lines go on its display whole", () => {
    for (const l of Object.values(LINES)) expect(l.length, l).toBeLessThanOrEqual(21);
  });
  it("which files are offered", () => {
    const f = (name: string, bytes: Uint8Array, size = bytes.length) => ({ name, size, report: sysexFiles.inspect(bytes) });
    const good = madeUpDump(false);
    expect(whyNotSend(f("DUMP001.SYX", good))).toBeNull();
    for (const [x, why] of [
      [f("DUMP001.BAD", good), /damaged/], [f("A.SYX", madeUpDump(true)), /damaged/], [{ name: "A.SYX", size: 9, report: null }, /looks inside/], [f("A.SYX", good, 120_001), /larger/],
      [f("A.SYX", Uint8Array.from([0xf0, 0x7d, 1, 0xf7])), /our own firmware/], [f("A.SYX", Uint8Array.from([0xf0, 0x42, ...new TextEncoder().encode("firmware"), 0xf7])), /firmware update/], [f(`${"x".repeat(60)}.SYX`, good), /shorter name/],
    ] as const) expect(whyNotSend(x)).toMatch(why);
    expect(canName("Über.syx")).toBe(false);
  });
});
