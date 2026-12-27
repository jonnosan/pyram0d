import { describe, expect, it } from "vitest";
import { Session, type Exchange } from "jtx-panel-kit/core/session";
import type { CardPath, DemoOptions } from "../src/contracts.js";
import { demoPatch, demoPatcher, demoStock } from "../src/firmware/demo.js";
import { firmwareIn, readCore, readTrack, trackFile } from "../src/demo/files.js";
import { known } from "../src/demo/draw.js";
import { Machine } from "../src/demo/machine.js";
import { draw } from "../src/demo/screens.js";
import { makeDemo, standIn } from "../src/demo/index.js";
import { slideX } from "../src/fence.js";
import { type Encoder, KEYS, keyCode, pressWord, releaseWord } from "../src/keys.js";
import * as at from "../src/map.js";
import { PING, UnitMemory } from "../src/memory.js";
import { encode, u32le } from "../src/protocol.js";

function rig(o: DemoOptions = {}) {
  const demo = makeDemo({ instant: true, ...o });
  const session = new Session(demo, PING, 60);
  const memory = new UnitMemory(session, { call: 60, card: 80, mount: 100, quiet: 5 });
  return { demo, session, memory };
}
type Rig = ReturnType<typeof rig>;
/** Card work the way jtx-studio's pyramidfs does it, put together here by hand: the demo has to do for that what the unit did. */
async function card<T>(r: Rig, fn: (c: Files) => Promise<T>): Promise<T> {
  return r.session.job("test", async (x) => {
    const h = await r.memory.borrow(x);
    const c = new Files(r, x, h.address);
    await r.memory.poke(x, h.address + at.HEAP.file, new Uint8Array(at.HEAP.info + 0x40 - at.HEAP.file));
    for (const s of ["unmount", "off", "init"] as const) await c.do(s, 0);
    expect(await c.do("check", 0)).toBe(0);
    expect(await c.do("mount", 0)).toBe(0);
    const v = await fn(c);
    await c.do("unmount", 0);
    await c.do("off");
    await r.memory.giveBack(x);
    return v;
  });
}
class Files {
  constructor(private r: Rig, private x: Exchange, private h: number) {}
  do = (name: at.FatCall, ...a: number[]) => this.r.memory.run(this.x, name, a);
  async path(p: string, where: number = at.HEAP.path) {
    await this.r.memory.poke(this.x, this.h + where, new TextEncoder().encode(`${p}\0`));
    return this.h + where;
  }
  file = () => this.h + at.HEAP.file;
  async open(p: string, mode: number) {
    return this.do("open", this.file(), await this.path(p), mode);
  }
  async move(name: "read" | "write", n: number) {
    const bad = await this.do(name, this.file(), this.h + at.HEAP.data, n, this.h + at.HEAP.count);
    return bad ? -bad : u32le(await this.r.memory.fetch(this.x, this.h + at.HEAP.count, 4));
  }
  async get(p: string) {
    expect(await this.open(p, 1)).toBe(0);
    const out: number[] = [];
    for (let n = 0; (n = await this.move("read", 512)) > 0; ) out.push(...(await this.r.memory.fetch(this.x, this.h + at.HEAP.data, n)));
    expect(await this.do("close", this.file())).toBe(0);
    return Uint8Array.from(out);
  }
  async put(p: string, d: Uint8Array) {
    const r = await this.open(p, 2 | 4);
    if (r) return r;
    for (let i = 0; i < d.length; i += 512) {
      await this.r.memory.poke(this.x, this.h + at.HEAP.data, d.subarray(i, i + 512));
      const n = await this.move("write", Math.min(512, d.length - i));
      if (n < Math.min(512, d.length - i)) return n;
    }
    return this.do("close", this.file());
  }
  async list(p: string) {
    const out: [string, number, boolean][] = [];
    expect(await this.do("opendir", this.h + at.HEAP.dir, await this.path(p))).toBe(0);
    for (;;) {
      const info = new Uint8Array(32);
      new DataView(info.buffer).setUint32(24, this.h + at.HEAP.longName, true);
      new DataView(info.buffer).setUint32(28, 256, true);
      await this.r.memory.poke(this.x, this.h + at.HEAP.info, info);
      expect(await this.do("readdir", this.h + at.HEAP.dir, this.h + at.HEAP.info)).toBe(0);
      const i = await this.r.memory.fetch(this.x, this.h + at.HEAP.info, 24);
      const long = await this.r.memory.fetch(this.x, this.h + at.HEAP.longName, 256);
      const s = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, b.indexOf(0)));
      if (!i[9]) return out;
      out.push([s(long) || s(i.subarray(9, 22)), u32le(i), ((i[8] ?? 0) & 0x10) !== 0]);
    }
  }
}
const peek = (r: Rig, a: number, n: number) => r.session.run((x) => r.memory.peek(x, a, n)) as Promise<Uint8Array>;

describe("the demo unit answers as our firmware does", () => {
  it("says its version; the original says nothing at all", async () => {
    for (const firmware of ["4.03-M3", "4.03-M4", "4.03-M5", "4.03-M6"] as const) {
      const r = rig({ firmware });
      expect(new TextDecoder().decode(await peek(r, at.VERSION_AT, 7))).toBe(firmware);
    }
    const r = rig({ firmware: "original" });
    await expect(peek(r, at.VERSION_AT, 7)).rejects.toThrow();
    expect(r.demo.mistakes).toEqual([]);
  });
  it("takes the time a real one takes", async () => {
    const r = rig({ instant: false });
    await peek(r, at.SCREEN, 16);
    const t = performance.now();
    await peek(r, at.SCREEN, 320);
    const each = (performance.now() - t) / 20;
    expect(each).toBeGreaterThan(2);
    expect(each).toBeLessThan(12);
  });
  it("lends memory with rubbish in it, at another place each time, and takes it back", async () => {
    const r = rig();
    const seen = new Set<number>();
    for (let i = 0; i < 3; i++)
      await r.session.run(async (x) => {
        const h = await r.memory.borrow(x);
        seen.add(h.address);
        expect((await r.memory.peek(x, h.address + at.HEAP.file, 16)).some(Boolean)).toBe(true);
        await r.memory.giveBack(x);
      });
    expect(seen.size).toBe(3);
    expect(r.demo.mistakes).toEqual([]);
  });
  it("notes what a real unit would not survive, and hangs until it is switched off", async () => {
    const bad: [string, Uint8Array][] = [
      ["a routine that isn't one", encode({ op: "call", target: 0x08010101, a0: 0, a1: 0 })],
      ["memory given back that wasn't lent", encode({ op: "call", target: at.FREE, a0: 0x20010000, a1: 0 })],
      ["a card routine without the helper", encode({ op: "call", target: at.FAT.unlink, a0: 0, a1: 0 })],
    ];
    for (const [, m] of bad) {
      const r = rig();
      r.demo.send(m);
      await new Promise((ok) => setTimeout(ok, 5));
      expect(r.demo.mistakes).toHaveLength(1);
      await expect(peek(r, at.VERSION_AT, 7)).rejects.toThrow();
      r.demo.switchOff();
      r.demo.switchOn();
      expect((await peek(r, at.VERSION_AT, 7)).length).toBe(7);
    }
    const r = rig();
    r.demo.send(encode({ op: "poke", address: at.SCREEN, data: Uint8Array.of(1) }));
    expect(r.demo.mistakes[0]).toMatch(/not lent/);
    r.demo.send(encode({ op: "call", target: at.HW_VERSION, a0: 0, a1: 0 }));
    r.demo.send(encode({ op: "call", target: at.HW_VERSION, a0: 0, a1: 0 }));
    expect(r.demo.mistakes[1]).toMatch(/second call/);
  });
});

describe("its panel", () => {
  it("every key, pad and encoder shows on the screen or in the lights, in every mode where it means something", () => {
    // what has nothing to do there: the mode it is in already, stopping what stands still, the first page, a click on nothing
    const nothing = ["live", "step", "track", "seq", "assign", "bpm", "stop", "prev", "next", "enc", "seq:record", "seq:disp"];
    const shelf = { projects: () => [], load: () => null, save: () => "", remove: () => false, instruments: () => [] };
    let shown = 0;
    for (const mode of ["live", "step", "track", "seq"])
      for (const k of [...KEYS.keys(), "enc+", "enc1+", "enc2+", "enc3+", "enc4+", "enc5+"]) {
        const m = new Machine(shelf, "TEST", true, () => undefined);
        const press = (key: string) => m.word({ does: "press", key }, 0), release = (key: string) => m.word({ does: "release", key }, 50);
        press(mode);
        release(mode);
        const look = () => Buffer.from(draw(m, 0)).toString("hex") + JSON.stringify(m.lights(0));
        const was = look(), seen = new Set<string>();
        if (k.endsWith("+")) m.word({ does: "turn", encoder: k.slice(0, -1) as Encoder, up: true }, 0);
        else (press(k), seen.add(look()), release(k));
        seen.add(look());
        seen.delete(was);
        if (seen.size) shown++;
        else expect(nothing.includes(k) || nothing.includes(`${mode}:${k}`) || (mode === "track" && k === "enc+"), `${mode}: ${k}`).toBe(true);
      }
    expect(shown).toBeGreaterThan(150);
  });
  it("BPM: held with DATA, halved, doubled, tapped", () => {
    const m = new Machine({ projects: () => [], load: () => null, save: () => "", remove: () => false, instruments: () => [] }, "TEST", true, () => undefined);
    const key = (does: "press" | "release", k: string, t = 0) => m.word({ does, key: k }, t);
    key("press", "bpm");
    m.word({ does: "turn", encoder: "enc", up: true }, 0);
    expect(m.bpm).toBe(121);
    key("press", "next");
    expect(m.bpm).toBe(242);
    key("release", "next");
    key("press", "prev");
    expect(m.bpm).toBe(121);
    key("release", "bpm");
    for (const t of [5000, 5600, 6200]) (key("press", "bpm", t), key("release", "bpm", t + 50));
    expect(m.bpm).toBe(100);
  });
  it("modes, and a mode key held too long changes nothing", async () => {
    const r = rig({ instant: false });
    const mode = async () => (await peek(r, at.LAMPS + at.SRC.mode, 1))[0];
    for (const [k, n] of [["step", 1], ["track", 2], ["seq", 3], ["live", 0]] as const) {
      r.demo.hand(k, "press");
      expect(await mode()).toBe(n);
    }
    r.demo.hand("seq", "down");
    await new Promise((ok) => setTimeout(ok, 220));
    r.demo.hand("seq", "up");
    expect(await mode()).toBe(0);
  });
  it("a step goes in and out, is dim, and the player's place is lit; it plays in time", async () => {
    const r = rig();
    const state = u32le(await peek(r, at.STATE_PTR, 4));
    await r.session.run(async (x) => r.memory.pointer(x, "state", at.STATE_PTR));
    r.demo.hand("step", "press");
    r.demo.hand("pad5", "press");
    expect((await peek(r, at.LAMPS + at.SRC.steps, 2))[0]).toBe(1 << 4);
    let lit = 0;
    for (let i = 0; i < 200; i++) {
      lit += ((await peek(r, at.LATCH, 3))[0] ?? 0) & 16 ? 1 : 0;
      await new Promise((ok) => setTimeout(ok, 1));
    }
    expect(lit).toBeGreaterThan(20);
    expect(lit).toBeLessThan(90);
    r.demo.hand("play", "press");
    expect((await peek(r, state + at.STATE.playing, 1))[0]).not.toBe(0);
    const places = new Set<number>();
    const until = performance.now() + 420;
    while (performance.now() < until) (places.add((await peek(r, at.LAMPS + at.SRC.position, 1))[0] ?? 0), await new Promise((ok) => setTimeout(ok, 5)));
    expect(places.size).toBeGreaterThanOrEqual(3); // a 16th is 125 ms at 120
    expect(places.size).toBeLessThanOrEqual(6);
    r.demo.hand("stop", "press");
    expect((await peek(r, state + at.STATE.playing, 1))[0]).toBe(0);
    r.demo.hand("pad5", "press");
    expect((await peek(r, at.LAMPS + at.SRC.steps, 2))[0]).toBe(0);
  });
  it("loads, saves and deletes projects on its card by hand", async () => {
    const r = rig();
    const text = async () => String.fromCharCode(...(await peek(r, at.PROJECT, 32))).split("\0")[0];
    const open = () => (r.demo.hand("second", "down"), r.demo.hand("time", "press"), r.demo.hand("second", "up"));
    expect(await text()).toBe("");
    open();
    for (const k of ["enc+", "enc+", "enc+", "enc", "enc+", "enc"]) r.demo.hand(k, "press");
    expect(await text()).toBe("0://PYRA_SLOW TIDE");
    const had = readCore(r.demo.card.get("/PYRA_SLOW TIDE/core.pyr") as Uint8Array);
    expect(had?.bpm).toBe(84.5);
    r.demo.hand("bpm", "down");
    r.demo.hand("enc+", "press");
    r.demo.hand("bpm", "up");
    open();
    r.demo.hand("enc", "press"); // SAVE
    expect(readCore(r.demo.card.get("/PYRA_SLOW TIDE/core.pyr") as Uint8Array)?.bpm).toBe(85.5);
    expect(r.demo.card.has("/BACKUP/PYRA_SLOW TIDE/core.pyr")).toBe(true);
    open();
    for (const k of ["enc+", "enc", "enc+", "enc"]) r.demo.hand(k, "press"); // SAVE AS "B..."
    for (let i = 0; i < 60; i++) r.demo.hand("enc+", "press");
    r.demo.hand("enc", "press");
    expect(await text()).toBe("0://PYRA_B");
    expect(r.demo.card.has("/PYRA_B/track02.mid")).toBe(true);
    open();
    for (const k of ["enc+", "enc+", "enc+", "enc", "enc+", "enc+", "enc+"]) r.demo.hand(k, "press");
    r.demo.hand("second", "down");
    r.demo.hand("zoom", "press");
    expect([...r.demo.card.keys()].some((p) => p.startsWith("/PYRA_B/"))).toBe(false);
  });
  it("writes only letters its font has, and its own files read back", () => {
    for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:-_+/#!?'()%<>*=") expect(known(c), c).toBe(true);
    expect(readTrack(trackFile(3, [0, 7, 15], 45))).toEqual({ steps: [0, 7, 15], note: 45 });
    expect(readTrack(Uint8Array.of(1, 2, 3))).toBeNull();
  });
});

describe("its card, through the same addresses and calls", () => {
  it("lists, reads, writes, renames and deletes, and leaves nothing behind", async () => {
    const r = rig();
    const before = [...r.demo.card.keys()];
    const data = Uint8Array.from({ length: 1300 }, (_, i) => (i * 7) & 255);
    await card(r, async (c) => {
      const root = await c.list("0:/");
      expect(root.map(([n]) => n)).toEqual(["PyraOs.bin", "PYRA_NIGHTBUS", "PYRA_SLOW TIDE", "PYRA_COPPER", "demosynth.txt", "demodrum.txt", "SYX"]);
      expect(root.find(([n]) => n === "SYX")?.[2]).toBe(true);
      expect((await c.list("0:/SYX")).map(([n]) => n)).toEqual([".", "..", "IDENTITY.SYX", "TUNING.SYX", "TUNINGS.SYX", "CUTSHORT.SYX"]);
      expect(await c.get("0:/pyra_nightbus/CORE.PYR")).toEqual(r.demo.card.get("/PYRA_NIGHTBUS/core.pyr"));
      expect(await c.do("mkdir", await c.path("0:/PYRA_X"))).toBe(0);
      expect(await c.do("mkdir", await c.path("0:/pyra_x"))).toBe(8);
      expect(await c.put("0:/PYRA_X/a.new", data)).toBe(0);
      expect(await c.put("0:/PYRA_X/a.new", data)).toBe(8);
      expect(await c.do("rename", await c.path("0:/PYRA_X/a.new"), await c.path("/PYRA_X/a.mid", at.HEAP.path2))).toBe(0);
      expect(await c.get("0:/PYRA_X/a.mid")).toEqual(data);
      expect(await c.do("unlink", await c.path("0:/PYRA_X"))).toBe(7);
      expect(await c.do("unlink", await c.path("0:/PYRA_X/a.mid"))).toBe(0);
      expect(await c.do("unlink", await c.path("0:/PYRA_X"))).toBe(0);
      expect(await c.open("0:/PYRA_X/a.mid", 1)).toBe(5);
      expect(await c.open("0:/nothing", 1)).toBe(4);
    });
    expect([...r.demo.card.keys()]).toEqual(before);
    expect(r.demo.mistakes).toEqual([]);
  });
  it("a file that wasn't closed when the unit was switched off is empty", async () => {
    const r = rig();
    await r.session.run(async (x) => {
      const h = await r.memory.borrow(x);
      const c = new Files(r, x, h.address);
      for (const s of ["unmount", "off", "init", "check", "mount"] as const) await c.do(s, 0);
      expect(await c.open("0:/new.bin", 6)).toBe(0);
      expect(await c.move("write", 512)).toBe(512);
      r.demo.switchOff();
    });
    expect(r.demo.card.get("/new.bin")).toEqual(new Uint8Array(0));
  });
  it("faults: a damaged block is found, a full card, a bad sector, the card pulled", async () => {
    const r = rig();
    const data = new Uint8Array(1200).fill(9);
    r.demo.faults.spoilNextWrite = true;
    await card(r, async (c) => expect(await c.put("0:/a.bin", data)).toBe(0));
    expect(r.demo.faults.spoilNextWrite).toBe(false);
    expect(r.demo.card.get("/a.bin")).toEqual(data);
    r.demo.faults.cardRoom = 700;
    await card(r, async (c) => expect(await c.put("0:/b.bin", data)).toBe(188));
    r.demo.faults.cardRoom = 1e6;
    r.demo.faults.badSector = 6;
    await card(r, async (c) => expect(await c.put("0:/c.bin", data)).toBeLessThan(0));
    await expect(card(r, async (c) => {
      expect(await c.open("0:/a.bin", 1)).toBe(0);
      r.demo.faults.cardOut = true;
      expect(await c.move("read", 512)).toBe(-1);
      throw new Error("out");
    })).rejects.toThrow("out");
    expect(r.demo.mistakes).toEqual([]);
  });
  it("before M4 a pulled card hangs the unit until it is switched off", async () => {
    const r = rig({ firmware: "4.03-M3" });
    await expect(card(r, async (c) => {
      await c.open("0:/PyraOs.bin", 1);
      r.demo.faults.cardOut = true;
      await c.move("read", 512);
    })).rejects.toThrow();
    expect(r.demo.mistakes[0]).toMatch(/hangs/);
    r.demo.faults.cardOut = false;
    r.demo.switchOff();
    r.demo.switchOn();
    r.memory.forget();
    expect((await peek(r, at.VERSION_AT, 7)).length).toBe(7);
  });
  it("loses every nth answer, and memory.ts gets over it", async () => {
    const r = rig();
    r.demo.faults.loseEvery = 9;
    expect(await peek(r, at.SCREEN, 1024)).toHaveLength(1024);
    r.demo.faults.loseEvery = 0;
    r.demo.faults.silent = true;
    await expect(peek(r, at.SCREEN, 16)).rejects.toThrow();
  });
});

describe("from the original to ours and back", () => {
  it("knows the stand-ins, the practice files and a built file, and nothing else", async () => {
    for (const v of ["original", "4.03-M3", "4.03-M4", "4.03-M5", "4.03-M6"] as const) expect(firmwareIn(standIn(v))).toBe(v);
    expect(firmwareIn(demoStock())).toBe("original");
    const ours = await demoPatcher.build(demoStock(), demoPatch);
    expect(firmwareIn(ours)).toBe("4.03-M6");
    expect(firmwareIn(ours.subarray(0, 20_000))).toBeNull();
    expect(firmwareIn(new TextEncoder().encode("<html>"))).toBeNull();
    const built = new Uint8Array(0x8b000 + 64).fill(255);
    built.set([...at.ADDON_SIG, 0, 0, ...new TextEncoder().encode("4.03-M6\0")], 0x8b000);
    expect(firmwareIn(built)).toBe("4.03-M6");
  });
  it("is flashed with the encoder held, answers after it was switched off and on again, and goes back the same way", async () => {
    const r = rig({ firmware: "original" });
    const flash = (b: Uint8Array | null) => {
      if (b) r.demo.card.set("/PyraOs.bin", b);
      else r.demo.card.delete("/PyraOs.bin");
      r.demo.switchOff();
      r.demo.switchOn({ encoderHeld: true });
    };
    flash(null);
    expect([r.demo.firmware, r.demo.bootText.join()]).toEqual(["original", "UPDATE,NO PYRAOS.BIN ON THE CARD"]);
    flash(new Uint8Array(99));
    expect(r.demo.firmware).toBe("original");
    flash(await demoPatcher.build(demoStock(), demoPatch));
    expect(r.demo.firmware).toBe("4.03-M6");
    await expect(peek(r, at.VERSION_AT, 7)).rejects.toThrow();
    r.demo.switchOff();
    r.demo.switchOn();
    expect(new TextDecoder().decode(await peek(r, at.VERSION_AT, 7))).toBe("4.03-M6");
    r.demo.usb = false;
    r.demo.switchOff();
    r.demo.switchOn();
    await expect(peek(r, at.VERSION_AT, 7)).rejects.toThrow();
    flash(demoStock());
    expect(r.demo.firmware).toBe("original");
  });
  it("a card pulled out can't be flashed from, and the card's names have no case", () => {
    const { demo } = rig({ firmware: "original" });
    demo.card.delete("/PyraOs.bin");
    demo.card.set("/PYRAOS.BIN" as CardPath, standIn("4.03-M3"));
    demo.faults.cardOut = true;
    demo.switchOff();
    demo.switchOn({ encoderHeld: true });
    expect(demo.firmware).toBe("original");
    demo.faults.cardOut = false;
    demo.switchOff();
    demo.switchOn({ encoderHeld: true });
    expect(demo.firmware).toBe("4.03-M3");
  });
});

it("the panel's routine and the touchpad's words, as messages", async () => {
  const r = rig();
  const p = pressWord(keyCode("step")), u = releaseWord(keyCode("step"));
  await r.session.run(async (x) => {
    await r.memory.call(x, at.PANEL, p.type, p.code);
    await r.memory.call(x, at.PANEL, u.type, u.code);
    await r.memory.call(x, at.TOUCH, slideX(64));
  });
  expect((await peek(r, at.LAMPS + at.SRC.mode, 1))[0]).toBe(1);
  expect(r.demo.mistakes).toEqual([]);
});
