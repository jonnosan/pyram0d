import { describe, expect, it } from "vitest";
import { sysexFiles as s } from "../src/files/index.js";
import { stem } from "../src/files/text.js";

const msg = (...b: number[]) => [0xf0, ...b, 0xf7];
const file = (...m: number[][]) => Uint8Array.from(m.flat());
const fill = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i) & 0x7f);
/** A bank of sounds as they are: zeros, small numbers, some of everything. */
const bank = (count: number, size: number, ...head: number[]) => file(...Array.from({ length: count }, (_, k) => msg(...head, ...fill(size, (i) => ((i * 7 + k) % 3 ? 0 : i * k)))));
let r = 7;
const rnd = () => (r = (r * 48271) % 2147483647) >> 8;

describe("splitting", () => {
  it("finds each message, its place and its length", () => {
    const x = s.inspect(file(msg(0x18, 1, 2), msg(0x18, 3)));
    expect(x.messages).toEqual([{ at: 0, length: 5, whole: true }, { at: 5, length: 4, whole: true }]);
    expect(x).toMatchObject({ maker: "E-mu (18)", whole: true, stray: 0, firmware: null, ours: false });
  });
  it("knows a damaged one", () => {
    const look = (...b: number[]) => {
      const x = s.inspect(Uint8Array.from(b));
      return [x.messages.map((m) => [m.length, m.whole]), x.stray, x.whole];
    };
    expect(look(0xf0, 0x41, 1)).toEqual([[[3, false]], 0, false]); // no end
    expect(look(0xf0, 0x41, 0xf0, 0x41, 0xf7)).toEqual([[[2, false], [3, true]], 0, false]); // one cut off by the next
    expect(look(0xf0, 0x41, 0xf8, 1, 0xf7)).toEqual([[[5, false]], 0, false]); // a clock byte inside
    expect(look(0xf0, 0x41, 0x90, 1, 0xf7)).toEqual([[[2, false]], 3, false]); // a note inside
    expect(look(0xf0, 0xf7)).toEqual([[[2, false]], 0, false]); // nobody's
    expect(look(0, 0xf0, 0x41, 1, 0xf7, 0xf7)).toEqual([[[4, true]], 2, false]); // bytes round it
    expect(look()).toEqual([[], 0, false]);
    expect(look(1, 2, 3)).toEqual([[], 3, false]);
  });
  it("reckons the time as measured files need", () => {
    const x = s.inspect(bank(256, 278, 0x18));
    expect(x.messages).toHaveLength(256);
    expect(x.seconds.flat).toBeCloseTo((256 * 281) / 3125);
    expect(Math.round(x.seconds.flat)).toBe(23);
    expect(Math.round(x.seconds.paused)).toBe(49);
  });
});

describe("makers", () => {
  it("names one, three bytes too, and says when it doesn't know or there are several", () => {
    const m = (...h: number[][]) => s.inspect(file(...h.map((x) => msg(...x)))).maker;
    expect([m([0x41, 1]), m([0, 0x20, 0x29, 1]), m([0, 0x21, 0x7f]), m([0x60]), m([0, 1]), m([0x7e, 0, 6, 1])]).toEqual(["Roland (41)", "Novation, Focusrite (00 20 29)", "unknown (00 21 7F)", "unknown (60)", "none", "universal (7E)"]);
    expect(m([0x41], [0x42], [0x42])).toBe("several: Roland (41), Korg (42)");
    expect(m([1], [4], [6], [7])).toContain("and more");
  });
});

describe("firmware updates", () => {
  const why = (d: Uint8Array) => s.inspect(d).firmware;
  it("knows the messages of some makers", () => {
    for (const [who, h] of [["Novation", [0, 0x20, 0x29, 0, 0x71, 0, 0x33]], ["Novation", [0, 0x20, 0x29, 1, 0x40, 0x7f, 0x7f, 0]], ["Behringer", [0, 0x20, 0x32, 0x7f, 0x12, 0x34, 1]], ["Behringer", [0, 0x20, 0x32, 0, 1, 0x0a, 0x0b, 0]],
      ["Strymon", [0, 1, 0x55, 0x12, 3, 0x1b]], ["Strymon", [0, 1, 0x55, 0x42, 0x11]], ["Alesis", [0, 0, 0x0e, 0x2d, 3, 0x30]]] as [string, number[]][]) {
      expect(why(file(msg(0x41, 1), msg(...h)))).toContain(who);
      expect(why(Uint8Array.from([0xf0, 0xf8, ...h]))).toContain(who); // damaged, with a clock byte in it: still one
    }
  });
  it("leaves the same makers' sounds alone", () => {
    for (const h of [[0, 0x20, 0x29, 1, 0x40, 0x7f, 2, 0], [0, 0x20, 0x29, 0, 0x33, 0], [0, 0x20, 0x32, 0, 0x12, 0x20], [0, 0x20, 0x32, 0, 1, 0x0a, 0x78], [0, 1, 0x55, 0x12, 3, 0x62], [0, 0, 0x0e, 0x2d, 5]]) expect(why(bank(100, 300, ...h))).toBeNull();
  });
  it("warns of one it doesn't know by its size, its words and how even its bytes are", () => {
    expect(why(file(msg(0x41, ...Array.from("New Firmware", (c) => c.charCodeAt(0)))))).toContain("Firmware");
    expect(why(bank(900, 300, 0x41))).toContain("273 KB");
    expect(why(bank(300, 650, 0x41))).toBeNull(); // 196 KB of sounds
    expect(why(file(...Array.from({ length: 100 }, () => msg(0x41, ...fill(300, rnd)))))).toContain("program code");
    expect(why(file(...Array.from({ length: 100 }, () => msg(0x41, ...fill(300, () => rnd() & 15)))))).toContain("program code"); // sent as halves
    expect(why(file(...Array.from({ length: 3000 }, () => msg(0x7e, 0, 2, 0, ...fill(121, rnd)))))).toBeNull(); // a sample dump
  });
});

describe("our own commands", () => {
  it("are found wherever they are, damaged ones too", () => {
    const ours = (...b: number[]) => s.inspect(Uint8Array.from(b)).ours;
    expect([ours(...msg(0x41, 1), ...msg(0x7d, 0x54, 0)), ours(0xf0, 0x7d, 0x50), ours(0xf0, 0xf8, 0x7d, 0x50, 0xf7), ours(...msg(0x41, 0x7d))]).toEqual([true, true, true, false]);
  });
});

describe("a name for the card", () => {
  it("is plain, in capitals, and leads nowhere else", () => {
    const n = s.cardName;
    expect([n("Orbit user.syx"), n("../../PyraOs.bin"), n("C:\\x\\é:*?.SYX"), n(""), n(".syx"), n("con.syx"), n("a.b.c.syx"), n("noext"), n("  x  .syx"), n("%evil`.syx")]).toEqual(
      ["ORBIT USER.SYX", "PYRAOS.SYX", "E___.SYX", "FILE.SYX", "_SYX.SYX", "CON_.SYX", "A_B_C.SYX", "NOEXT.SYX", "X.SYX", "_EVIL_.SYX"]);
    expect(n("x".repeat(5000)).length).toBe(44);
    expect(stem("日本.syx")).toBe("__");
  });
});

it("lives through any bytes, and accounts for each of them", () => {
  for (let i = 0; i < 2000; i++) {
    const d = Uint8Array.from({ length: rnd() % 200 }, () => [0xf0, 0xf7, 0x7d, rnd() & 255, rnd() & 127][rnd() % 5] ?? 0);
    const x = s.inspect(d);
    expect(x.messages.reduce((k, m) => k + m.length, x.stray)).toBe(d.length);
    for (const m of x.messages.filter((k) => k.whole)) expect([d[m.at], d[m.at + m.length - 1], d.subarray(m.at + 1, m.at + m.length - 1).every((b) => b < 128)]).toEqual([0xf0, 0xf7, true]);
  }
});
