import { afterEach, describe, expect, it, vi } from "vitest";
import { NoAnswer, Refused } from "jtx-panel-kit/core/session";
import type { Demo, DemoOptions, Unit } from "../src/contracts.js";
import { shades } from "../src/demo/draw.js";
import { makeDemo } from "../src/demo/index.js";
import { KEYS, keyCode, pressWord, releaseWord } from "../src/keys.js";
import * as at from "../src/map.js";
import { WIDE } from "../src/panel.js";
import { decode, encode, type Message } from "../src/protocol.js";
import { LampReader, SET, type Look } from "../src/unit/lamps.js";
import { makeUnit, sessionOn, unitLog, unitOver, type Lent, type UnitOptions } from "../src/unit/index.js";
import { Link } from "jtx-panel-kit/core/link";
import type { MidiAccessLike } from "jtx-panel-kit/core/midi";
import { actOn } from "jtx-panel-kit/view/act";

const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const units: Unit[] = [];
afterEach(async () => {
  for (const u of units.splice(0)) await u.close();
});
function rig(o: DemoOptions = {}, u: Partial<UnitOptions> = {}) {
  const demo = makeDemo({ instant: true, ...o });
  const heard: { t: number; m: Message }[] = [];
  const send = demo.send.bind(demo);
  demo.send = (m, t) => {
    const d = decode(m);
    if (!d) throw new Error("not a message of ours");
    heard.push({ t: performance.now(), m: d });
    send(m, t);
  };
  const unit = makeUnit(demo, { kind: "demo", still: true, hidden: () => false, timeoutMs: 60, times: { call: 60, quiet: 5 }, ...u });
  units.push(unit);
  /** what the panel's routine was given, "type code" in hex */
  const words = () => heard.flatMap(({ m }) => (m.op === "call" && m.target === at.PANEL ? [`${m.a0.toString(16)} ${m.a1}`] : []));
  const peeks = (from: number, length: number) => heard.filter(({ m }) => m.op === "peek" && m.address >= from && m.address < from + length).length;
  return { demo, unit, heard, words, peeks };
}
/** Lose the answer to the nth call of the panel's routine from now. */
function loseAnswer(demo: Demo, nth: number) {
  const send = demo.send.bind(demo);
  demo.send = (m, t) => {
    const d = decode(m);
    if (d?.op === "call" && d.target === at.PANEL && --nth === 0) {
      demo.faults.loseEvery = 1;
      send(m, t);
      setTimeout(() => (demo.faults.loseEvery = 0), 20);
    } else send(m, t);
  };
}
const word = (k: string, up = false) => {
  const w = (up ? releaseWord : pressWord)(keyCode(k));
  return `${w.type.toString(16)} ${w.code}`;
};

describe("connecting", () => {
  it("says which version, and sends nothing before it is asked to", async () => {
    for (const firmware of ["4.03-M3", "4.03-M4", "4.03-M5", "4.03-M6"] as const) {
      const { unit, heard, demo } = rig({ firmware });
      await wait(20);
      expect(heard).toEqual([]);
      expect(unit.info).toBeNull();
      const i = await unit.connect();
      expect([i.version, i.features?.safeCard, i.hardware]).toEqual([firmware, firmware !== "4.03-M3", 0x84]);
      expect(heard[0]?.m).toEqual({ op: "peek", address: at.ADDON, length: 4 });
      expect(demo.mistakes).toEqual([]);
    }
  });
  it("the original doesn't answer: only the ping went out, and nothing can be sent", async () => {
    const { unit, heard, words } = rig({ firmware: "original" });
    await expect(unit.connect()).rejects.toBeInstanceOf(NoAnswer);
    expect(heard).toHaveLength(1);
    await expect(unit.press("play")).rejects.toBeInstanceOf(Refused);
    await expect(unit.readScreen()).rejects.toBeInstanceOf(Refused);
    expect(words()).toEqual([]);
  });
  it("a version this page doesn't know: nothing is called, read or pressed", async () => {
    const { unit, heard, demo, words } = rig({}, { still: false, every: { retry: 20 } });
    (demo as { firmware: string }).firmware = "4.03-M9";
    const i = await unit.connect();
    expect([i.version, i.features]).toEqual(["4.03-M9", null]);
    unit.keys.press(keyCode("play"));
    await wait(80);
    expect(words()).toEqual([]);
    expect(heard.every(({ m }) => m.op === "peek" && m.address >= at.ADDON && m.address < at.ADDON + 16)).toBe(true);
    expect(unit.keys.state().note?.text).toMatch(/doesn't know/);
  });
  it("goes on trying, and finds a unit that is switched on later, flashed, or restarted", async () => {
    const { unit, demo } = rig({ firmware: "original" }, { still: false, every: { retry: 20 } });
    await expect(unit.connect()).rejects.toThrow();
    demo.card.set("/PyraOs.bin", new Uint8Array(0));
    const { standIn } = await import("../src/demo/index.js");
    demo.card.set("/PyraOs.bin", standIn("4.03-M6"));
    demo.switchOff();
    demo.switchOn({ encoderHeld: true });
    await wait(120);
    expect(unit.info).toBeNull();
    demo.switchOff();
    demo.switchOn();
    await vi.waitFor(() => expect(unit.info?.version).toBe("4.03-M6"), { timeout: 1000 });
    await vi.waitFor(() => expect(unit.state?.mode).toBe("LIVE"));
  });
  it("gone for longer than a moment, it is asked again who it is", async () => {
    const { unit, demo } = rig({}, { still: false, every: { retry: 50 } });
    await unit.connect();
    const infos: (string | null)[] = [];
    unit.on("info", () => infos.push(unit.info?.version ?? null));
    demo.faults.silent = true;
    await wait(300);
    demo.faults.silent = false;
    await vi.waitFor(() => expect(unit.session.status.phase).toBe("ready"));
    expect(infos).toEqual([]);
    demo.switchOff();
    await wait(2300);
    demo.switchOn();
    await vi.waitFor(() => expect(infos).toEqual([null, "4.03-M6"]), { timeout: 1000 });
  });
});

describe("reading", () => {
  it("the screen, whole and the right way round", async () => {
    const { unit, demo } = rig();
    await unit.connect();
    await unit.readScreen();
    const now = await unit.session.run((x) => unit.memory.peek(x, at.SCREEN, 1024));
    expect(Buffer.from(unit.screen.data)).toEqual(Buffer.from(shades(now as Uint8Array)));
    expect(unit.screen.data.some(Boolean)).toBe(true);
    let changes = 0;
    unit.screen.subscribe(() => changes++);
    demo.hand("fx", "press");
    await unit.readScreen();
    expect(changes).toBe(1);
  });
  it("the state follows the unit, also what lies behind pointers that move", async () => {
    const { unit, demo } = rig();
    await unit.connect();
    expect(await unit.readState()).toEqual({ mode: "LIVE", playing: false, projectScreen: false, bpm: 120, track: 1, sequence: 1, project: "", sysex: 0 });
    let told = 0;
    unit.on("state", () => told++);
    for (const k of ["track:down", "pad7:press", "track:up", "seq:down", "pad3:press", "seq:up", "step:press", "bpm:down", "enc+:press", "bpm:up", "play:press"]) {
      const [key = "", does = ""] = k.split(":");
      demo.hand(key, does as "press");
    }
    expect(await unit.readState()).toEqual({ mode: "STEP", playing: true, projectScreen: false, bpm: 121, track: 7, sequence: 3, project: "", sysex: 0 });
    await unit.readState(); // the same again: nobody is told
    expect(told).toBe(1);
    demo.hand("second", "down");
    demo.hand("time", "press");
    expect((await unit.readState()).projectScreen).toBe(true);
  });
  it("every light, by the control's name, with its brightness", async () => {
    const { unit, demo } = rig();
    await unit.connect();
    expect(Object.keys(await unit.readLamps()).sort()).toEqual(Object.keys(at.LAMP_BITS).sort());
    expect(unit.lamps).toMatchObject({ live: 1, stop: 1, assign: 1, play: 0, step: 0 });
    for (const k of ["step", "pad2", "pad9"]) demo.hand(k, "press");
    for (let i = 0; i < 90; i++) (await unit.readLamps(), await wait(1 + 9 * Math.random())); // never in step with how the lights are dimmed, as in the page
    expect(unit.lamps).toMatchObject({ step: 1, live: 0, assign: 0, pad1: 0 });
    for (const p of ["pad2", "pad9"]) {
      expect(unit.lamps[p]).toBeGreaterThan(0.05);
      expect(unit.lamps[p]).toBeLessThan(0.55);
    }
  });
  it("STEP mode: what the unit says of its steps shows at the first look, and goes at the first look", () => {
    const r = new LampReader();
    const look = (set: number, here = 0, latch = 0): Look => ({ latch: [latch, 0, 0], pins: { a: 0, b: 0, d: 0, e: 0 }, step: { set, here } });
    for (let i = 0; i < 40; i++) r.add(look(0));
    r.add(look(0b10001));
    expect(r.lamps).toMatchObject({ pad1: SET, pad2: 0, pad5: SET });
    r.add(look(0b10001, 0b10, 0b10011)); // the player is on pad 2
    expect(r.lamps).toMatchObject({ pad1: SET, pad2: 1, pad5: SET });
    r.add(look(0b10000, 0b100, 0b100));
    expect(r.lamps).toMatchObject({ pad1: 0, pad2: 0, pad3: 1, pad5: SET });
    // out of STEP mode only the lights count
    const { step: _, ...plain } = look(0);
    r.add(plain);
    expect(r.lamps).toMatchObject({ pad3: 0, pad5: 0 });
  });
  it("brightness: a change shows at the second look, a dim light stays steady", () => {
    const r = new LampReader();
    const look = (on: boolean): Look => ({ latch: [on ? 1 : 0, 0, 0], pins: { a: 0, b: 0, d: 0, e: 0 } });
    for (let i = 0; i < 40; i++) r.add(look(true));
    r.add(look(false));
    r.add(look(false));
    expect(r.lamps.pad1).toBe(0);
    for (let i = 0; i < 40; i++) r.add(look(false));
    r.add(look(true));
    r.add(look(true));
    expect(r.lamps.pad1).toBe(1);
    // lit a quarter of the time, by a rule and not by chance, so that the test is the same each time
    const seen: number[] = [];
    let x = 7;
    for (let i = 0; i < 400; i++) {
      x = (x * 1103515245 + 12345) % 2147483648;
      r.add(look(x / 2147483648 < 0.25));
      if (i > 60) seen.push(r.lamps.pad1 ?? 0);
    }
    const mean = seen.reduce((a, b) => a + b, 0) / seen.length;
    expect(mean).toBeGreaterThan(0.12);
    expect(mean).toBeLessThan(0.4);
    expect(seen.filter((v) => v === 0 || v === 1).length / seen.length).toBeLessThan(0.1);
  });
});

describe("reading over and over, at a real unit's speed", () => {
  it("lights often, the screen 2 or 3 times a second and at once after a key, less while it plays", async () => {
    const { unit, demo, peeks, heard } = rig({ instant: false }, { still: false, timeoutMs: 300 });
    await unit.connect();
    await wait(400);
    heard.length = 0;
    await wait(2000);
    const looks = peeks(at.LAMPS, 16) / 2, screens = peeks(at.SCREEN, 1024) / 64;
    expect(looks).toBeGreaterThan(14);
    expect(looks).toBeLessThan(45);
    expect(screens).toBeGreaterThan(3.5);
    expect(screens).toBeLessThan(6.5);
    const was = Buffer.from(unit.screen.data);
    const t = performance.now();
    await unit.press("fx");
    await vi.waitFor(() => expect(Buffer.from(unit.screen.data).equals(was)).toBe(false), { timeout: 1500, interval: 10 });
    expect(performance.now() - t).toBeLessThan(900);
    demo.hand("bpm", "press");
    await unit.press("play");
    await wait(900);
    expect(unit.state?.playing).toBe(true);
    heard.length = 0;
    await wait(2000);
    expect(peeks(at.SCREEN, 1024) / 64).toBeLessThan(3.2);
    expect(peeks(at.LAMPS, 16)).toBeGreaterThan(14);
    expect(demo.mistakes).toEqual([]);
  }, 15_000);
  it("nothing while the tab is hidden, or while a long job has the unit", async () => {
    let hidden = false;
    const { unit, heard } = rig({}, { still: false, hidden: () => hidden });
    await unit.connect();
    await wait(100);
    hidden = true;
    await wait(20);
    heard.length = 0;
    await wait(150);
    expect(heard).toEqual([]);
    hidden = false;
    await vi.waitFor(() => expect(heard.length).toBeGreaterThan(10));
    await unit.session.job("Card", async () => {
      await wait(20);
      heard.length = 0;
      await wait(150);
      expect(heard).toEqual([]);
    });
  });
  it("goes on over lost answers without losing the unit", async () => {
    const { unit, demo } = rig({}, { still: false });
    demo.faults.loseEvery = 23;
    await unit.connect();
    const phases = new Set<string>();
    unit.on("link", () => phases.add(unit.session.status.phase));
    await wait(700);
    demo.faults.loseEvery = 0;
    expect([...phases].filter((p) => p !== "ready")).toEqual([]);
    expect(unit.lamps.live).toBe(1);
    expect(demo.mistakes).toEqual([]);
  });
});

describe("keys", () => {
  it("every key by name: down, up, and nothing between that isn't theirs", async () => {
    const { unit, demo, words } = rig();
    await unit.connect();
    for (const k of KEYS.keys()) {
      const before = words().length;
      await unit.press(k, { holdMs: 1 });
      expect(words().slice(before)).toEqual([word(k), word(k, true)]);
    }
    expect(demo.mistakes).toEqual([]);
    expect(() => unit.press("bogus")).toThrow(RangeError);
  });
  it("a chord, and turning with a key held", async () => {
    const { unit, words } = rig();
    await unit.connect();
    await unit.chord("track", "pad4");
    expect(words()).toEqual([word("track"), word("pad4"), word("pad4", true), word("track", true)]);
    expect((await unit.readState()).track).toBe(4);
    await unit.turn("enc", 3, { held: "bpm" });
    expect((await unit.readState()).bpm).toBe(123);
    await unit.turn("enc", -2, { held: "bpm" });
    expect((await unit.readState()).bpm).toBe(121);
    const n = words().length;
    await unit.turn("enc", 0, { held: "bpm" });
    expect(words()).toHaveLength(n);
    expect(() => unit.turn("enc", 1000)).toThrow(RangeError);
  });
  it("the drawing's hands: a click, a hold, a latch, an encoder", async () => {
    const { unit, words } = rig({}, { still: false });
    await unit.connect();
    const act = actOn(WIDE, () => unit.keys);
    act("step", { do: "press" });
    await vi.waitFor(async () => expect(unit.state?.mode).toBe("STEP"), { timeout: 1500 });
    act("second", { do: "down", latch: true });
    await vi.waitFor(() => expect(words()).toContain(word("second")));
    act("fx", { do: "press" });
    act("enc", { do: "turn", steps: 2 });
    await vi.waitFor(() => expect(words().filter((w) => w === "20 0")).toHaveLength(2));
    unit.releaseAll();
    await vi.waitFor(() => expect(words()).toContain(word("second", true)));
    expect(unit.keys.state().down.size).toBe(0);
  });
  it("a missed answer to a down: the call isn't repeated, and the key is let go", async () => {
    const { unit, demo, words } = rig();
    await unit.connect();
    loseAnswer(demo, 1);
    await expect(unit.press("play")).rejects.toThrow();
    expect(words()).toEqual([word("play"), word("play", true)]);
    const by = rig({}, { still: false, every: { retry: 20 } });
    await by.unit.connect();
    loseAnswer(by.demo, 1);
    by.unit.keys.down(keyCode("stop"), {});
    await vi.waitFor(() => expect(by.words()).toEqual([word("stop"), word("stop", true)]), { timeout: 2000 });
    await wait(150);
    expect(by.words()).toHaveLength(2);
  });
  it("a missed answer to an up: not repeated, and the page says so", async () => {
    const { unit, demo, words } = rig();
    await unit.connect();
    loseAnswer(demo, 2);
    await expect(unit.press("fx")).rejects.toThrow(/FX: .*press it once on the unit/);
    expect(words()).toHaveLength(2);
    loseAnswer(demo, 2);
    unit.keys.press(keyCode("live"));
    await vi.waitFor(() => expect(unit.keys.state().note?.text).toMatch(/LIVE: .*press it once on the unit/));
    expect(words()).toHaveLength(4);
  });
  it("a chord whose second key is lost lets both go", async () => {
    const { unit, demo, words } = rig();
    await unit.connect();
    loseAnswer(demo, 2);
    await expect(unit.chord("track", "pad2")).rejects.toThrow();
    expect(words()).toEqual([word("track"), word("pad2"), word("pad2", true), word("track", true)]);
  });
  it("not while a long job has the unit", async () => {
    const { unit, words } = rig();
    await unit.connect();
    await unit.session.job("Reading the card", async () => {
      await expect(unit.press("play")).rejects.toThrow("Reading the card");
    });
    expect(words()).toEqual([]);
  });
  it("the touchpad: only the newest place waits", async () => {
    const { unit, demo, heard } = rig();
    await unit.connect();
    const n = heard.length;
    await Promise.all(Array.from({ length: 40 }, (_, i) => unit.touch(i, 2 * i)));
    const sent = heard.slice(n).flatMap(({ m }) => (m.op === "call" && m.target === at.TOUCH ? [m.a0] : []));
    expect(sent.length).toBeLessThan(6);
    expect(sent.slice(-2)).toEqual([0x00f5bb00 + 39, 0x01f5bb00 + 78]);
    await expect(unit.touch(128, 0)).rejects.toThrow(RangeError);
    expect(demo.mistakes).toEqual([]);
  });
  it("closing lets go of what is held, and then nothing goes out", async () => {
    const { unit, words, heard } = rig({}, { still: false });
    await unit.connect();
    unit.keys.down(keyCode("second"), { latch: true });
    await vi.waitFor(() => expect(words()).toEqual([word("second")]));
    await unit.close();
    expect(words()).toEqual([word("second"), word("second", true)]);
    const n = heard.length;
    await wait(100);
    expect(heard).toHaveLength(n);
    expect(unit.info).toBeNull();
  });
  it("the tab closing: the ups go at once, waiting for nothing", async () => {
    const { unit, words } = rig();
    await unit.connect();
    unit.keys.down(keyCode("second"), { latch: true });
    await vi.waitFor(() => expect(unit.keys.state().down.size).toBe(1));
    expect(unit.keys.releaseAtOnce()).toBe(true);
    expect(words()).toEqual([word("second"), word("second", true)]);
  });
  it("the tab closing just after the unit answers again: 2ND isn't left held", async () => {
    for (const ms of [100, 150, 300, 550]) {
      const demo = makeDemo(), sent: string[] = [], send = demo.send.bind(demo);
      demo.start();
      demo.send = (m) => {
        const d = decode(m);
        if (d?.op === "call" && d.target === at.PANEL) sent.push(d.a0.toString(16));
        send(m);
      };
      const unit = makeUnit(demo, { kind: "demo", still: true, hidden: () => false });
      await unit.connect();
      unit.keys.down(keyCode("second"), { latch: true });
      await vi.waitFor(() => expect(sent).toEqual(["b0"]));
      demo.faults.silent = true;
      await unit.readState().catch(() => undefined);
      await wait(600);
      demo.faults.silent = false;
      void unit.readState().catch(() => undefined);
      await vi.waitFor(() => expect(unit.session.status.phase).toBe("ready"));
      await wait(ms);
      const before = sent.length;
      expect([unit.keys.releaseAtOnce(), sent.at(-1)], `after ${ms} ms`).toEqual([true, "a0"]);
      expect(sent.length - before).toBeLessThan(2);
      await unit.close();
    }
  }, 20_000);
  it("silent again after each of the first dozen messages once it is back: 2ND is let go all the same, or the page says what to do", async () => {
    await Promise.all(Array.from({ length: 13 }, (_, i) => i + 1).map(async (good) => {
      const { unit, demo, words } = rig({}, { still: false, every: { retry: 20 } });
      await unit.connect();
      unit.keys.down(keyCode("second"), { latch: true });
      await vi.waitFor(() => expect(unit.keys.state().down.size).toBe(1));
      demo.faults.silent = true;
      await vi.waitFor(() => expect(unit.session.status.phase).toBe("silent"));
      await wait(100);
      let left = good;
      const send = demo.send.bind(demo);
      demo.send = (m, t) => ((demo.faults.silent = left-- <= 0), send(m, t));
      demo.faults.silent = false;
      await wait(400);
      if (!words().includes(word("second", true))) expect(unit.keys.state().note?.text, `after ${good}`).toMatch(/lets go of it as soon as it answers/);
      left = Infinity;
      await vi.waitFor(() => expect(words(), `after ${good}`).toEqual([word("second"), word("second", true)]), { timeout: 3000 });
      await wait(150);
      expect(words(), "an up that was sent isn't sent twice").toHaveLength(2);
      expect(demo.mistakes).toEqual([]);
    }));
  }, 20_000);
  it("away for long with a key held: who it is comes first, and firmware this page doesn't know gets no up, no call and no look", async () => {
    for (const other of [false, true]) {
      const { unit, demo, heard, words } = rig({}, { still: false, every: { retry: 50 } });
      await unit.connect();
      unit.keys.down(keyCode("second"), { latch: true });
      await vi.waitFor(() => expect(unit.keys.state().down.size).toBe(1));
      demo.faults.silent = true;
      await wait(2400);
      if (other) {
        // flashed meanwhile, on a port that stayed open
        const send = demo.send.bind(demo), { ears } = demo as unknown as { ears: Set<(m: Uint8Array) => void> };
        demo.send = (m, t) => {
          const d = decode(m);
          if (d?.op !== "peek" || d.address !== at.VERSION_AT) return send(m, t);
          heard.push({ t: performance.now(), m: d });
          setTimeout(() => ears.forEach((e) => e(encode({ op: "peekData", data: new TextEncoder().encode("4.03-M9") }))), 1);
        };
      }
      const n = heard.length;
      demo.faults.silent = false;
      await vi.waitFor(() => expect(unit.info?.version).toBe(other ? "4.03-M9" : "4.03-M6"), { timeout: 3000 });
      await wait(200);
      const after = heard.slice(n).map(({ m }) => m).filter((m) => !(m.op === "peek" && m.address === at.ADDON));
      expect(after[0]).toMatchObject({ op: "peek", address: at.VERSION_AT });
      if (other) {
        expect(after.every((m) => m.op === "peek" && m.address === at.VERSION_AT)).toBe(true);
        expect(unit.keys.state().note?.text).toMatch(/2ND.*doesn't know the firmware 4\.03-M9/);
        expect(unit.keys.releaseAtOnce()).toBe(true); // nothing is owed any more
      } else expect(words()).toEqual([word("second"), word("second", true)]);
    }
  }, 20_000);
});

describe("the log", () => {
  it("says every message in words; regular reading is counted, card work is one line and shows no contents", async () => {
    const { unit } = rig();
    await unit.connect();
    await unit.readScreen();
    await unit.readLamps();
    await unit.readState();
    await unit.press("play", { holdMs: 1 });
    await unit.press("stop", { holdMs: 1 });
    await unit.touch(1, 2);
    const secret = new TextEncoder().encode("WHAT IS IN SOMEBODYS FILE. ".repeat(20));
    await unit.session.run(async (x) => {
      const h = await unit.memory.borrow(x);
      await unit.memory.poke(x, h.address + at.HEAP.data, secret);
      await unit.memory.fetch(x, h.address + at.HEAP.data, secret.length);
      await unit.memory.giveBack(x);
    });
    const lines = unit.log.entries.map((e) => e.text);
    expect(lines.filter((l) => /unknown/.test(l))).toEqual([]);
    expect(lines).toContain("PLAY down");
    expect(lines).toContain("done: PLAY up");
    expect(lines).toContain("which version?");
    expect(lines.filter((l) => l.startsWith("Card work:"))).toHaveLength(1);
    expect(unit.log.pollCount).toBeGreaterThan(130);
    const kept = unit.log.entries.filter((e) => e.group).map((e) => e.bytes.length);
    expect(Math.max(...kept)).toBeLessThanOrEqual(10);
  });
});

it("on the owner's ports, by the kit's Link: unplugged, nothing is sent; back, it is asked again", async () => {
  const demo = makeDemo({ instant: true });
  let there = true;
  const inputs = new Set<(e: { data: Uint8Array | null }) => void>(), changes = new Set<(e: unknown) => void>();
  demo.listen((m) => inputs.forEach((f) => f({ data: m })));
  let sent = 0;
  const port = { id: "1", name: "Pyramid", get state() { return there ? "connected" : "disconnected"; }, open: async () => undefined };
  const input = Object.defineProperties({ addEventListener: (_: string, f: never) => inputs.add(f), removeEventListener: (_: string, f: never) => inputs.delete(f) }, Object.getOwnPropertyDescriptors(port));
  const output = Object.defineProperties({ send: (d: Uint8Array) => (sent++, demo.send(Uint8Array.from(d))) }, Object.getOwnPropertyDescriptors(port));
  const map = <T,>(v: T) => ({ forEach: (f: (p: T) => void) => f(v), get: () => v });
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => undefined });
  let unit!: Lent;
  const log = unitLog(() => unit), access = { inputs: map(input), outputs: map(output), addEventListener: (_: string, f: never) => changes.add(f), removeEventListener: (_: string, f: never) => changes.delete(f) } as unknown as MidiAccessLike;
  const link = new Link({ name: "unit-test", log, session: (p) => sessionOn(p, 60), begin: (s) => ((unit = unitOver(s, log, { kind: "real", hidden: () => false, every: { retry: 20 } })), () => unit.gone()), end: () => unit.leave(), last: () => unit.lastWords() }, async () => access);
  expect(await link.connect()).toBe(true);
  await vi.waitFor(() => expect(unit).toBeDefined());
  await link.ports!.choose("input", "1");
  await link.ports!.choose("output", "1");
  expect((await unit.connect()).version).toBe("4.03-M6");
  there = false;
  changes.forEach((f) => f(null));
  await vi.waitFor(() => expect(unit.session.status.phase).toBe("unplugged"));
  expect(unit.info).toBeNull();
  await wait(20);
  const n = sent;
  await wait(100);
  expect(sent).toBe(n);
  there = true;
  changes.forEach((f) => f(null));
  await vi.waitFor(() => expect(unit.info?.version).toBe("4.03-M6"), { timeout: 1000 });
  await link.disconnect();
  expect([link.mode, unit.session.status.phase, unit.info]).toEqual(["none", "closed", null]);
});
