import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LostReply, NotWhole } from "../src/contracts.js";
import { Fence, Fenced, isTouchWord, padOff, padOn, slideX, slideY } from "../src/fence.js";
import * as at from "../src/map.js";
import { NoAnswer } from "jtx-panel-kit/core/session";
import { LENT, STATE_AT, rig } from "./fake.js";

describe("the fence", () => {
  it("reads the fixed list and no byte more", () => {
    const f = new Fence();
    for (const [a, n] of [[at.SCREEN, 1024], [at.LAMPS, at.LAMPS_LEN], [at.PINS.e, 2], [at.VERSION_AT, 7]] as const) {
      expect(() => f.read(a, n)).not.toThrow();
      expect(() => f.read(a, 1025)).toThrow(Fenced);
    }
    for (const [a, n] of [[at.PINS.a, 4], [0x40004404, 1], [0x08000000, 16], [at.RAM.from, 1], [at.SCREEN, 0], [at.SCREEN + 0.5, 1], [NaN, 1]] as const) expect(() => f.read(a, n)).toThrow(Fenced);
  });
  it("follows a pointer only into main memory, and forgets", () => {
    const f = new Fence();
    expect(() => f.read(STATE_AT, 1)).toThrow(Fenced);
    expect(f.follow("state", STATE_AT)).toBe(true);
    f.read(STATE_AT + at.STATE.bpm, 2);
    expect(() => f.read(STATE_AT + at.STATE_LEN, 1)).toThrow(Fenced);
    for (const bad of [0, 0x40020000, 0x2002ffff, 0xffffffff]) expect(f.follow("state", bad)).toBe(false);
    expect(() => f.read(STATE_AT, 1)).toThrow(Fenced);
    f.follow("volume", 0x2002fab4);
    f.read(0x2002fab4, at.VOLUME_LEN);
    expect(() => f.read(0x2002fab4, at.VOLUME_LEN + 1)).toThrow(Fenced);
  });
  it("writes only into lent memory, and not over the helper", () => {
    const f = new Fence();
    expect(() => f.write(LENT + 0x100, 1)).toThrow(Fenced);
    f.lend({ address: LENT, length: at.HEAP_SIZE });
    f.write(LENT + at.HEAP.file, at.HEAP_SIZE - at.HEAP.file);
    for (const [a, n] of [[LENT, 1], [LENT + at.HEAP.file - 1, 2], [LENT + at.HEAP_SIZE - 1, 2], [at.SCREEN, 1], [0x1000f001, 1]] as const) expect(() => f.write(a, n)).toThrow(Fenced);
    expect(() => f.write(LENT, at.HELPER_GUARDED.length + 1, true)).toThrow(Fenced);
    expect(() => f.lend({ address: 0x1000f000, length: 16 })).toThrow(Fenced);
  });
  it("calls only what is listed, with arguments that make sense", () => {
    const f = new Fence();
    f.call(at.PANEL, 0xf0, 0);
    f.call(at.TOUCH, slideX(127), 0);
    f.call(at.HW_VERSION, 0, 0);
    for (const c of [[at.PANEL, 0xf0, 1], [at.PANEL, 0x30, 0], [at.TOUCH, 0x00f5bb80, 0], [at.TOUCH, 0xf00000, 0], [at.MALLOC, 7000, 0], [at.FREE, LENT, 0], [LENT, 0, 0], [at.FAT.unlink, 0, 0], [0x08000000, 0, 0]]) expect(() => f.call(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0)).toThrow(Fenced);
  });
  it("card routines: pointers into lent memory only, one sector at most", () => {
    const f = new Fence();
    expect(() => f.fat("off", [])).toThrow(Fenced);
    f.lend({ address: LENT, length: at.HEAP_SIZE });
    const file = LENT + at.HEAP.file, data = LENT + at.HEAP.data, count = LENT + at.HEAP.count;
    f.fat("write", [file, data, 512, count]);
    for (const a of [[file, data, 513, count], [file, data, 0, count], [file, LENT, 16, count], [at.SCREEN, data, 512, count], [file, data + 4096 - 16, 32, count]]) expect(() => f.fat("write", a)).toThrow(Fenced);
    expect(() => f.fat("toString" as never, [])).toThrow(Fenced);
    // one sector of the card's first 4 GB, into the data's place
    f.fat("sector", [0, data, at.PAST - 1, 1]);
    for (const a of [[0, data, at.PAST, 1], [0, data, 5, 2], [1, data, 5, 1], [0, count, 5, 1], [0, data + 4096 - 16, 5, 1], [0, data, -1, 1], [0, data, 1.5, 1], [0, data]]) expect(() => f.fat("sector", a)).toThrow(Fenced);
  });
  it("the touchpad's words", () => {
    expect([slideX(5), slideY(5), padOn(0x28, 100), padOff(0x28)]).toEqual([0x00f5bb05, 0x01f5bb05, 0x64f51828, 0x00f51928]);
    for (const w of [slideX(0), slideY(127), padOn(0, 1), padOn(127, 127), padOff(0)]) expect(isTouchWord(w)).toBe(true);
    for (const w of [0, 0x00f51828, 0x80f51828, 0x02f5bb00, 0x00f5bc00, 0x64f51928, 2 ** 32]) expect(isTouchWord(w)).toBe(false);
    expect(() => slideX(128)).toThrow(RangeError);
    expect(() => padOn(1, 0)).toThrow(RangeError);
  });
});

describe("the unit's memory", () => {
  it("reads in pieces of 16, and asks once more after a ping when an answer is lost", async () => {
    const { unit, session, memory } = rig();
    const picture = Uint8Array.from({ length: 1024 }, (_, i) => (i * 31) & 255);
    unit.set(at.SCREEN, picture);
    const phases = new Set<string>();
    unit.drop = (m, n) => m.op === "peek" && n === 10;
    const got = await session.run((x) => {
      session.subscribe((s) => phases.add(s.phase));
      return memory.peek(x, at.SCREEN, 1024);
    });
    expect(got).toEqual(picture);
    expect(phases.has("silent")).toBe(false);
    expect(unit.heard.length).toBe(1 + 64 + 2);
  });
  it("a late answer isn't taken for the next one's", async () => {
    const { unit, session, memory } = rig();
    unit.set(at.SCREEN, Uint8Array.from({ length: 64 }, (_, i) => i));
    unit.after = (_m, n) => (n === 2 ? 45 : n === 3 ? 10 : 0);
    expect(Array.from((await session.run((x) => memory.peek(x, at.SCREEN, 64))) ?? [])).toEqual(Array.from({ length: 64 }, (_, i) => i));
  });
  it("sends nothing for what is fenced", async () => {
    const { unit, session, memory } = rig();
    for (const act of [
      () => session.run((x) => memory.peek(x, 0x08000000, 16)),
      () => session.run((x) => memory.call(x, at.MALLOC, 100)),
      () => session.run((x) => memory.call(x, at.PANEL, 0x99, 0)),
      () => session.run((x) => memory.poke(x, at.SCREEN, Uint8Array.of(1))),
      () => session.run((x) => memory.run(x, "unlink", [1])),
    ]) await expect(act()).rejects.toThrow(Fenced);
    expect(unit.heard.every((m) => m.op === "peek" && m.address === at.ADDON)).toBe(true);
  });
  it("a call whose answer is lost is never sent again; the next waits until the line is clear", async () => {
    const { unit, session, memory } = rig();
    await session.run((x) => memory.call(x, at.HW_VERSION));
    unit.after = (m) => (m.op === "call" && m.target === at.PANEL && m.a0 === 0xf0 ? 55 : 0); // late, and 0 as any other
    await expect(session.run((x) => memory.call(x, at.PANEL, 0xf0, 0))).rejects.toThrow(LostReply);
    unit.heapLeft = 1234;
    expect(await session.run((x) => memory.call(x, at.HEAP_LEFT))).toBe(1234);
    expect(unit.calls.filter(([t]) => t === at.PANEL).length).toBe(1);
    expect(unit.calls.map(([t]) => t)).toEqual([at.HW_VERSION, at.PANEL, at.HW_VERSION, at.HEAP_LEFT]);
  });
  it("borrows, puts the helper there, runs a card routine and gives back", async () => {
    const { unit, session, memory } = rig();
    const seen: unknown[] = [];
    unit.fat = (r, a) => (seen.push([r, a]), 7);
    const out = await session.job("test", async (x) => {
      const h = await memory.borrow(x);
      await memory.poke(x, h.address + at.HEAP.path, new TextEncoder().encode("0:/A.TXT\0"));
      const r = await memory.run(x, "unlink", [h.address + at.HEAP.path]);
      const text = await memory.fetch(x, h.address + at.HEAP.path, 9);
      await memory.giveBack(x);
      return [r, new TextDecoder().decode(text)];
    });
    expect(out).toEqual([7, "0:/A.TXT\0"]);
    expect(seen).toEqual([["unlink", [LENT + at.HEAP.path, 0, 0, 0]]]);
    expect([unit.lent, memory.heap]).toEqual([false, null]);
    await expect(session.run((x) => memory.poke(x, LENT + 0x200, Uint8Array.of(1)))).rejects.toThrow(Fenced);
  });
  it("each helper is asked only for what it can do: the whole start and end in one call, or step by step", async () => {
    for (const free of [false, true]) {
      const { unit, session, memory } = rig(), ran: string[] = [];
      unit.fat = (r) => (ran.push(r), 0);
      await session.run((x) => memory.borrow(x, free));
      const own = ["begin", "end"] as const, steps = ["unmount", "off", "init", "check", "mount"] as const;
      for (const r of free ? steps : own) await expect(session.run((x) => memory.run(x, r))).rejects.toThrow(/not with this helper/);
      expect(ran).toEqual([]);
      const word = LENT + at.HEAP.block + at.BLOCK_OURS;
      unit.set(word, [1, 2, 3, 4]); // the helper's
      for (const r of free ? own : steps) await session.run((x) => memory.run(x, r));
      expect([ran, Array.from(unit.get(word, 4))]).toEqual([[...(free ? own : steps)], [1, 2, 3, 4]]);
      await expect(session.run((x) => memory.run(x, "end", [LENT]))).rejects.toThrow(Fenced);
      await session.run((x) => memory.giveBack(x));
    }
  });
  it("damaged data is sent again; three times bad is an error and nothing is run from it", async () => {
    const { unit, session, memory } = rig();
    unit.spoil = 1; // the helper itself, once
    await session.run((x) => memory.borrow(x));
    unit.spoil = 2;
    await session.run((x) => memory.poke(x, LENT + at.HEAP.data, new Uint8Array(600).fill(9)));
    expect(Array.from(unit.get(LENT + at.HEAP.data, 600)).every((b) => b === 9)).toBe(true);
    unit.spoil = 99;
    let ran = 0;
    unit.fat = () => ran++;
    await expect(session.run((x) => memory.run(x, "init"))).rejects.toThrow(NotWhole);
    expect(ran).toBe(0);
    unit.spoil = 0;
    await session.run((x) => memory.giveBack(x));
    expect(unit.lent).toBe(false);
  });
  it("a helper that never arrives whole is not run, and the memory goes back", async () => {
    const { unit, session, memory } = rig();
    unit.spoil = 99;
    await expect(session.run((x) => memory.borrow(x))).rejects.toThrow(/helper/);
    expect([unit.lent, memory.heap]).toEqual([false, null]);
  });
  it("too little memory on the unit: nothing is borrowed", async () => {
    const { unit, session, memory } = rig();
    unit.heapLeft = 9000;
    await expect(session.run((x) => memory.borrow(x))).rejects.toThrow(NotWhole);
    expect(unit.calls.map(([t]) => t)).toEqual([at.HEAP_LEFT]);
  });
  it("a card routine whose answer comes late: not sent again, and its answer isn't taken for the next one's", async () => {
    const { unit, session, memory } = rig();
    let n = 0;
    unit.fat = () => ++n;
    await session.run((x) => memory.borrow(x));
    unit.after = (m) => (m.op === "call" && m.target === LENT && n === 1 ? 75 : 0);
    await expect(session.run((x) => memory.run(x, "init"))).rejects.toThrow(LostReply);
    expect(await session.run((x) => memory.run(x, "off"))).toBe(2);
    expect(n).toBe(2);
    await session.run((x) => memory.giveBack(x));
    expect(unit.lent).toBe(false);
  });
  it("a unit that stops answering: the job fails, and nothing is freed on a guess", async () => {
    const { unit, session, memory } = rig();
    await session.run((x) => memory.borrow(x));
    unit.drop = () => true;
    await expect(session.run((x) => memory.run(x, "init"))).rejects.toThrow(NoAnswer);
    const before = unit.calls.length;
    await expect(session.run((x) => memory.giveBack(x))).rejects.toThrow(NoAnswer); // the ping comes first
    expect(unit.calls.length).toBe(before);
    expect(memory.heap).not.toBeNull();
  });
  it("points at the state, or says it can't", async () => {
    const { unit, session, memory } = rig();
    expect(await session.run((x) => memory.pointer(x, "state", at.STATE_PTR))).toBe(STATE_AT);
    unit.set(STATE_AT + at.STATE.bpm, [0xb0, 4]);
    expect(await session.run((x) => memory.peek(x, STATE_AT + at.STATE.bpm, 2))).toEqual(Uint8Array.of(0xb0, 4));
    unit.set(at.STATE_PTR, [0, 0, 0, 0]);
    expect(await session.run((x) => memory.pointer(x, "state", at.STATE_PTR))).toBeNull();
    memory.forget();
    await expect(session.run((x) => memory.peek(x, STATE_AT, 1))).rejects.toThrow(Fenced);
  });
});

it("only memory.ts and the demo unit make messages", () => {
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
  const makers = files("src").filter((f) => /\.tsx?$/.test(f) && /import[^;]*\bencode\b[^;]*protocol\.js/.test(readFileSync(f, "utf8")));
  expect(makers.filter((f) => f !== join("src", "memory.ts") && !f.startsWith(join("src", "demo")))).toEqual([]);
  expect(makers).toContain(join("src", "memory.ts"));
});
