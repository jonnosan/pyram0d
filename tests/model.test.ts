/** The model with made-up MIDI ports: a demo unit behind them stands for the owner's own Pyramid. And the browser's keys. */
import { keep } from "jtx-panel-kit/core/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiAccessLike } from "jtx-panel-kit/core/midi";
import { sleep } from "jtx-panel-kit/core/timer";
import type { App, Demo } from "../src/contracts.js";
import { makeDemo } from "../src/demo/index.js";
import { Desk } from "../src/files/desk.js";
import { heldKeys } from "../src/held.js";
import { hiddenJobs, TITLES } from "../src/hidden.js";
import { keyCode } from "../src/keys.js";
import { PANEL } from "../src/map.js";
import { decode } from "../src/protocol.js";
import { Busy } from "jtx-panel-kit/core/busy";
import { bench, Bench } from "../src/firmware/bench.js";
import { demoStock, OF_THE_CARD } from "../src/firmware/index.js";
import { KEPT } from "../src/firmware/kept.js";
import { KEEPS, Model, type ModelOptions } from "../src/model.js";
import { labelOf, TRIALS, type Trial } from "../src/tried.js";
import { listen } from "../src/views/keyboard.js";

/** The demo as something the browser calls a MIDI port, or two of them. */
function cable(unit: Demo, name = "Port") {
  unit.start();
  const states = new Set<(e: unknown) => void>(), offs = new Map<unknown, () => void>();
  const input = {
    id: "i", name, state: "connected",
    addEventListener: (_: string, fn: (e: { data: Uint8Array | null }) => void) => void offs.set(fn, unit.listen((m) => fn({ data: m }))),
    removeEventListener: (_: string, fn: unknown) => offs.get(fn)?.(),
  };
  const output = { id: "o", name, state: "connected", send: (d: number[] | Uint8Array) => (sent.push([...d]), unit.send(Uint8Array.from(d))) };
  const sent: number[][] = [];
  const access = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), addEventListener: (_: string, f: (e: unknown) => void) => states.add(f), removeEventListener: (_: string, f: (e: unknown) => void) => states.delete(f) };
  return { access: access as unknown as MidiAccessLike, sent, gone: (gone: boolean) => {
    input.state = output.state = gone ? "disconnected" : "connected";
    for (const f of [...states]) f({});
  } };
}
function box() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
/** What the tabs of one browser share, as the kit's own tests have it: the store, which tells the others, and the locks (Node has real ones). */
const shared = box(), tabs = new Set<(e: unknown) => void>();
const put = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, value });
put("localStorage", { ...shared, setItem: (k: string, v: string) => { shared.setItem(k, v); for (const t of [...tabs]) t({ key: k, newValue: v }); } });
put("addEventListener", (t: string, f: (e: unknown) => void) => void (t === "storage" && tabs.add(f)));
put("isSecureContext", true);
Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => undefined });
beforeEach(() => (shared.m.clear(), tabs.clear()));
const models: Model[] = [];
const model = (o: ModelOptions) => {
  const m = new Model({ support: { ok: true }, store: null, ...o });
  models.push(m);
  return m;
};
const until = async (ok: () => unknown, ms = 4000) => {
  for (const end = performance.now() + ms; !ok(); await sleep(10)) if (performance.now() > end) throw new Error(`not in time: ${ok}`);
};
afterEach(async () => {
  for (const m of models.splice(0)) await m.disconnect();
});

describe("an own unit", () => {
  it("asks for MIDI only when told to, sends nothing before the owner has chosen, then opens the panel", async () => {
    const demo = makeDemo({ instant: true }), c = cable(demo);
    const request = vi.fn(async () => c.access);
    const m = model({ request });
    expect(request).not.toHaveBeenCalled();
    await m.connect();
    expect([m.unit, c.sent.length, m.ports?.link]).toEqual([null, 0, "none"]);
    await m.ports?.choose("output", "o");
    expect(c.sent.length).toBe(0);
    await m.ports?.choose("input", "i");
    await until(() => m.unit?.info);
    expect([m.unit?.kind, m.unit?.info?.version, m.tab, m.answered]).toEqual(["real", "4.03-M6", "Panel", true]);
    expect(JSON.parse(shared.m.get(KEEPS.ports)!)).toEqual({ input: "Port", output: "Port" });
    c.gone(true);
    await until(() => m.unit?.session.status.phase === "unplugged");
    const n = c.sent.length;
    await sleep(60);
    expect(c.sent.length).toBe(n);
    c.gone(false);
    await until(() => m.unit?.session.status.phase === "ready" && m.unit.info);
    await m.disconnect();
    expect([m.unit, m.card, m.ports, m.log !== null]).toEqual([null, null, null, true]);
    expect(demo.mistakes).toEqual([]);
  });
  const chosen = async (m: Model) => {
    await m.connect();
    await m.ports?.choose("output", "o");
    await m.ports?.choose("input", "i");
  };
  it("another tab has the unit: this one sends nothing until it takes over, and the other lets go of its keys and says why", async () => {
    const demo = makeDemo({ instant: true }), one = cable(demo), a = model({ request: async () => one.access });
    await chosen(a);
    await until(() => a.unit?.info?.features);
    const two = cable(demo), b = model({ request: async () => two.access });
    await chosen(b);
    await until(() => b.link.elsewhere);
    expect([b.unit, two.sent.length, a.unit?.kind]).toEqual([null, 0, "real"]);
    const keys = a.unit!.keys;
    keys.down(keyCode("second"), { latch: true });
    await until(() => keys.state().down.size);
    b.link.takeOver();
    await until(() => b.unit?.info?.features);
    expect([a.unit, a.ports, a.message, b.link.elsewhere, keys.state().down.size]).toEqual([null, null, expect.stringContaining("Another tab of this page has taken"), false, 0]);
    const n = one.sent.length;
    await sleep(60);
    expect([one.sent.length, demo.mistakes]).toEqual([n, []]);
  });
  it("a tab with a long job keeps the unit, and says what runs; no demo and no other ports meanwhile", async () => {
    const demo = makeDemo({ instant: true }), c = cable(demo), a = model({ request: async () => c.access }), b = model({ request: async () => cable(demo).access });
    await chosen(a);
    await until(() => a.unit?.info?.features);
    let end: () => void = () => undefined;
    const job = a.card!.use("Something long", () => new Promise<void>((ok) => (end = ok)));
    await until(() => a.unit!.session.busy.holds("job"));
    await chosen(b);
    await until(() => b.link.elsewhere);
    b.link.takeOver();
    await until(() => b.message);
    a.startDemo({ instant: true });
    expect([a.unit?.kind, a.message, b.message, b.link.elsewhere]).toEqual(["real", "Wait until this has ended: Something long.", expect.stringContaining("Something long"), true]);
    await sleep(100);
    end();
    await job;
  });
  it("a key whose down is out but not answered is let go when the unit goes for the demo", async () => {
    const demo = makeDemo({ instant: true }), c = cable(demo), m = model({ request: async () => c.access });
    await chosen(m);
    await until(() => m.unit?.info?.features);
    const words = () => c.sent.flatMap((d) => { const x = decode(Uint8Array.from(d)); return x?.op === "call" && x.target === PANEL ? [x.a0] : []; });
    demo.faults.slow = 200;
    m.unit!.keys.down(keyCode("second"), { latch: true });
    await until(() => words().length);
    expect(words()).toEqual([0xb0]);
    m.startDemo({ instant: true });
    expect([words(), m.unit?.kind]).toEqual([[0xb0, 0xa0], "demo"]);
  });
  it("the names of the page before this one are used once, and left as they are; two ports of one name: the owner chooses", async () => {
    shared.m.set("pyram0d.input", "Port").set("pyram0d.output", "Port");
    const c = cable(makeDemo({ instant: true })), m = model({ request: async () => c.access });
    await m.connect();
    await until(() => m.unit?.info);
    expect([...shared.m]).toEqual([["pyram0d.input", "Port"], ["pyram0d.output", "Port"], [KEEPS.ports, JSON.stringify({ input: "Port", output: "Port" })]]);
    await m.ports!.choose("input", null);
    await m.disconnect();
    await m.connect();
    expect([m.ports!.chosen.input, m.ports!.chosen.output?.name]).toEqual([null, "Port"]); // the old names don't come back
    await m.disconnect();
    const d = cable(makeDemo({ instant: true }));
    const outs = d.access.outputs as unknown as Map<string, object>;
    outs.set("o2", { ...outs.get("o"), id: "o2" });
    const n = model({ request: async () => d.access });
    await n.connect();
    expect([n.ports!.chosen.output, n.unit, d.sent.length]).toEqual([null, null, 0]);
  });
  it("the words about a cut-off card job outlast Disconnect and a take-over until the owner has seen to it", async () => {
    keep(KEEPS.job, "Putting the firmware file on the card");
    const demo = makeDemo({ instant: true }), one = cable(demo), a = model({ store: undefined, request: async () => one.access });
    await chosen(a);
    await until(() => a.unit?.info?.features);
    expect(a.unfinished).toContain("firmware file");
    await a.disconnect();
    expect(shared.m.get(KEEPS.job)).toContain("firmware file");
    await chosen(a);
    await until(() => a.unit?.info?.features && a.card);
    await a.card!.projects({}); // a job that goes well neither takes its place nor is called cut off
    expect(shared.m.get(KEEPS.job)).toBe("Putting the firmware file on the card");
    await until(() => a.unit?.info?.features);
    const two = cable(demo), b = model({ store: undefined, request: async () => two.access });
    await chosen(b);
    await until(() => b.link.elsewhere);
    b.link.takeOver();
    await until(() => b.unit?.info?.features);
    expect(b.unfinished).toContain("firmware file");
    b.seenUnfinished();
    expect([b.unfinished, shared.m.has(KEEPS.job)]).toEqual([null, false]);
  });
  it("a card job cut off by closing the tab is told at the next connection, one that ended isn't", async () => {
    const c = cable(makeDemo({ instant: true })), store = box();
    const start = async () => {
      const m = model({ request: async () => c.access, store });
      await m.connect();
      await m.ports?.choose("output", "o");
      await m.ports?.choose("input", "i");
      await until(() => m.unit?.info?.features);
      return m;
    };
    const m = await start();
    const seen: (string | undefined)[] = [];
    await m.card?.projects({ progress: () => void seen.push(store.m.get(KEEPS.job)) });
    expect(seen[0]).toBe("Reading the list of projects");
    expect([store.m.has(KEEPS.job), m.unfinished]).toEqual([false, null]);
    await m.disconnect();
    store.setItem(KEEPS.job, "Writing the project X"); // as a tab that went leaves it
    const n = await start();
    expect(n.unfinished).toBe("Writing the project X");
    n.seenUnfinished();
    expect([n.unfinished, store.m.has(KEEPS.job)]).toEqual([null, false]);
  });
  it("says why there is no MIDI, and when the browser refuses", async () => {
    const m = model({ support: { ok: false, reason: "safari" } });
    await m.connect();
    expect(m.message).toContain("Safari");
    const n = model({ request: async () => { throw new Error("no"); } });
    await n.connect();
    expect([n.message.includes("didn't give"), n.ports]).toEqual([true, null]);
    const d = model({ demoOnly: true });
    await d.connect();
    expect(d.message).toContain("only the demo");
  });
  it("a project of the demo unit can't go on it", async () => {
    const d = model({});
    d.startDemo({ instant: true });
    await until(() => d.unit?.info);
    const files = await d.card!.getProject("NIGHTBUS");
    await d.disconnect();
    const demo = makeDemo({ instant: true }), c = cable(demo), m = model({ request: async () => c.access });
    await m.connect();
    await m.ports?.choose("output", "o");
    await m.ports?.choose("input", "i");
    await until(() => m.unit?.info);
    const desk = new Desk(m, () => undefined);
    desk.waiting = [{ name: "NEW ONE", files }];
    await desk.put(desk.waiting[0]!);
    expect(desk.said?.text).toContain("demo unit");
    expect([...demo.card.keys()].some((k) => k.includes("NEW ONE"))).toBe(false);
  });
});

describe("the demo unit", () => {
  it("starts at once, can be asked again after it was switched off, and says when nothing answers", async () => {
    const m = model({});
    m.startDemo({ instant: true });
    expect([m.tab, m.unit?.kind]).toEqual(["Panel", "demo"]);
    expect(await m.ask()).toBe("4.03-M6");
    m.startDemo({ firmware: "original", instant: true });
    expect(m.unit?.info).toBe(null);
    expect(await m.ask()).toBe(null);
  }, 15_000);
});

it("since when a unit is silent is known to the page, not to the tab that is open", async () => {
  const m = model({});
  m.startDemo({ instant: true });
  await until(() => m.unit?.info);
  expect(m.silentSince).toBeNull();
  m.demo!.faults.silent = true;
  await until(() => m.silentSince !== null);
  const since = m.silentSince!;
  m.go("Help");
  await sleep(700); // it goes on asking
  expect(m.silentSince).toBe(since);
  m.demo!.faults.silent = false;
  await until(() => m.silentSince === null, 6000);
  await m.disconnect();
  expect(m.silentSince).toBeNull();
}, 15_000);

it("over USB nobody is asked about 4 GB: the page measures, on the Card tab as in the firmware steps", async () => {
  const m = model({});
  m.startDemo({ firmware: "4.03-M3", instant: true });
  await until(() => m.unit?.info);
  const b = bench(m);
  b.start("update", "usb");
  expect(b.journey!.steps.flatMap((s) => s.ticks ?? []).filter((t) => OF_THE_CARD.includes(t.id))).toEqual([]);
  m.demo!.faults.wasFull = true;
  const put = () => m.card!.use("t", (c) => c.put("/a.txt", new Uint8Array(3)));
  await expect(put()).rejects.toMatchObject({ fault: "large-card" });
  expect(m.demo!.card.has("/a.txt")).toBe(false);
  expect((await m.card!.projects()).length).toBe(3); // it still reads
  m.demo!.faults.wasFull = false;
  await put();
  expect(m.demo!.card.has("/a.txt")).toBe(true);
  expect(m.demo!.mistakes).toEqual([]);
});
it("the owner's word about a card can be taken back, and goes with the unit it was said of", async () => {
  const ears = new Set<() => void>(), app = { card: {} as unknown, demo: null, demoOnly: true, subscribe: (f: () => void) => (ears.add(f), () => void ears.delete(f)) };
  const b = new Bench(app as unknown as App), another = () => ((app.card = {}), ears.forEach((f) => f()));
  b.start("back", "reader");
  const j = b.journey!;
  const all = () => { for (const t of j.step.ticks ?? []) j.tick(t.id, true); };
  const word = () => OF_THE_CARD.map((id) => j.ticked(id)); // less than 4 GB on it; a small card; or a formatted one
  all();
  expect([j.next(), j.at]).toEqual([true, "ready"]);
  all();
  j.tick("small", true);
  expect(word()).toEqual([true, true, false]);
  j.tick("under4gb", false);
  expect([word(), j.next()]).toEqual([[false, true, false], false]);
  all();
  j.tick("fresh", true); // one or the other
  expect(word()).toEqual([true, false, true]);
  expect(j.next()).toBe(true);
  ears.forEach((f) => f()); // something else changed in the page
  expect(word()).toEqual([true, false, true]);
  another();
  expect([word(), j.at, j.ticked("copied")]).toEqual([[false, false, false], "ready", true]);
  // from the step where it is flashed the unit comes and goes, and nobody is asked again, unless they go back
  all();
  j.tick("small", true);
  j.next();
  await j.pick(demoStock());
  j.next();
  j.didSave();
  j.look("PyraOs.bin", j.toSave()!.bytes);
  j.tick("cardback", true);
  expect(j.next()).toBe(true);
  another();
  expect([word(), j.at]).toEqual([[true, true, false], "flash"]);
  j.back();
  expect([word(), j.at]).toEqual([[false, false, false], "ready"]);
});

describe("the firmware steps over a reload of the page", () => {
  /** For an own Pyramid with a made-up patcher: Squarp's file isn't here. */
  const visit = (store: ReturnType<typeof box>) => {
    const ears = new Set<() => void>(), app = { card: null as unknown, demo: null as unknown, unit: null, demoOnly: false, subscribe: (f: () => void) => (ears.add(f), () => void ears.delete(f)), go: () => undefined, disconnect: async () => (((app.demo = null), ears.forEach((f) => f()))) };
    return { b: new Bench(app as unknown as App, store), app, changed: () => ears.forEach((f) => f()) };
  };
  const ticksOf = (b: Bench) => { for (const t of [...(b.journey!.step.oneOf ?? []).slice(0, 1), ...(b.journey!.step.ticks ?? [])]) b.journey!.tick(t.id, true); };
  /** To a step, as far as it goes without Squarp's file: then as a store that says so. */
  const at = (store: ReturnType<typeof box>, step: string) => {
    const k = JSON.parse(store.getItem(KEPT)!) as object;
    store.setItem(KEPT, JSON.stringify({ ...k, step }));
  };
  const toFile = (store: ReturnType<typeof box>) => {
    const { b } = visit(store);
    b.start("install", "reader");
    ticksOf(b);
    expect([store.m.has(KEPT), b.journey!.next(), store.m.has(KEPT)]).toEqual([false, true, true]); // nothing is kept before there is something to lose
    while (b.journey!.at !== "file") ticksOf(b), b.journey!.next();
    return b;
  };
  it("the way, the step and the ticks are kept, never the file, and nothing that is true only now", () => {
    const store = box();
    toFile(store);
    expect(JSON.parse(store.getItem(KEPT)!)).toEqual({ for: "4.03-M6", way: "install-reader", step: "file", ticks: ["is403", "reader", "risk", "usbon", "copied"] });
    const { b } = visit(store), k = b.keeps!;
    expect(b.journey).toBeNull(); // offered, never begun by itself
    void b.resume(k, false, null);
    // the card may be another one by now: it is asked about again, and not shown as ticked
    expect([b.journey!.at, b.journey!.ticked("small"), b.journey!.ticked("copied"), b.journey!.missing("ready").length]).toEqual(["ready", false, true, 1]);
  });
  const stock = Uint8Array.of(1, 2, 3);
  const known = (b: Bench) => vi.spyOn(b.journey as unknown as { parts: { patcher: unknown } }, "parts", "get").mockReturnValue({ patcher: { identify: async (x: Uint8Array) => (x.length === 3 ? { is: "stock" } : { is: "other", why: "another" }), build: async () => Uint8Array.of(4) }, patch: { version: "4.03-M6", stock: {}, result: {} } } as never);
  it("after the file was put on: only with the owner's word on the card and the file again, and what the display shows is asked anew", async () => {
    const store = box();
    toFile(store);
    at(store, "ask");
    for (const still of [false, true]) {
      const { b } = visit(store), k = b.keeps!;
      expect(k.put).toBe(true);
      b.start(k.route, k.via);
      known(b);
      b.journey!.restore(k, still);
      expect(b.journey!.at).toBe(still ? "file" : "ready");
      await b.journey!.pick(new Uint8Array(9)); // a wrong file leads nowhere
      expect([b.journey!.file.is, b.journey!.at]).toEqual(["bad", still ? "file" : "ready"]);
      await b.journey!.pick(stock);
      expect([b.journey!.at, b.journey!.shows]).toEqual([still ? "flash" : "ready", null]);
      if (!still) {
        ticksOf(b);
        expect([b.journey!.next(), b.journey!.next(), b.journey!.at, b.journey!.next(), b.journey!.saved]).toEqual([true, true, "put", false, null]);
      } else {
        expect(b.journey!.go("put")).toBe(true); // back to before that: nothing of it stands any more
        expect([b.journey!.at, b.journey!.toSave(), b.journey!.missing("put").length > 0]).toEqual(["ready", null, true]);
      }
      at(store, "ask");
    }
  });
  it("a look at another way keeps what was kept, until that way is past its first step", () => {
    const store = box();
    toFile(store);
    const was = store.getItem(KEPT), { b } = visit(store);
    b.start("recover", "reader");
    ticksOf(b);
    expect(store.getItem(KEPT)).toBe(was);
    b.leave();
    expect([store.getItem(KEPT), b.keeps?.step]).toEqual([was, "file"]);
    b.start("recover", "reader");
    ticksOf(b);
    b.journey!.next();
    expect(b.keeps).toMatchObject({ route: "recover", step: "ready" });
    b.journey!.back(); // this way owns the store now, also from its first step
    b.leave();
    expect(b.keeps).toBeNull();
  });
  it("a wrong file on going on doesn't lead back to the steps about the card at the next reload", async () => {
    const store = box();
    toFile(store);
    at(store, "flash");
    const { b } = visit(store);
    await b.resume(b.keeps!, true, "It is another file");
    expect([b.journey!.at, b.keeps?.step, b.keeps?.put]).toEqual(["file", "flash", true]);
    known(b);
    await b.journey!.pick(new Uint8Array(9));
    expect(b.keeps).toMatchObject({ step: "flash", put: true });
    b.journey!.back(); // by the owner's own choice
    expect(b.keeps).toMatchObject({ step: "ready", put: false });
  });
  it("while files are written to a card with no unit there, the browser is to ask, and the page knows it", async () => {
    const { b } = visit(box());
    b.start("install", "reader");
    known(b);
    while (b.journey!.at !== "file") ticksOf(b), b.journey!.next();
    await b.journey!.pick(stock);
    b.journey!.next();
    const told: boolean[] = [], off = b.subscribe(() => told.push(b.running));
    let end: (() => void) | null = null;
    const slow = { name: "CARD", keys: async function* () { yield "System Volume Information"; await new Promise<void>((ok) => (end = ok)); }, getFileHandle: async () => { throw new Error("gone"); } };
    const p = b.journey!.putInFolder(slow);
    await until(() => end);
    expect([b.running, told.at(-1)]).toEqual([true, true]);
    end!();
    await p;
    expect([b.running, told.at(-1)]).toEqual([false, false]);
    off();
  });
  it("over USB too: that it is stopped and its card in is asked again", async () => {
    const store = box();
    store.setItem(KEPT, JSON.stringify({ for: "4.03-M6", way: "back-usb", step: "put", ticks: ["copied", "noted", "risk"] }));
    expect(visit(store).b.keeps!.put).toBe(false); // it is worked out, not believed
    store.setItem(KEPT, JSON.stringify({ for: "4.03-M6", way: "update-usb", step: "flash", ticks: ["stopped", "cardin", "noted", "risk", "copied"] }));
    const { b } = visit(store);
    await b.resume(b.keeps!, false, null);
    expect([b.journey!.at, b.journey!.ticked("stopped"), b.journey!.ticked("noted")]).toEqual(["fit", false, true]);
  });
  it("odd or old things in the store count as nothing, and a store that fails harms nothing", () => {
    for (const v of ["{", "[]", "7", JSON.stringify({ for: "4.03-M6", route: "install", via: "reader", step: "file", ticks: [] }), JSON.stringify({ for: "4.03-M4", way: "install-reader", step: "file", ticks: [] }), JSON.stringify({ for: "4.03-M6", way: "install-usb", step: "file", ticks: [] }), JSON.stringify({ for: "4.03-M6", way: "install-reader", step: "fit", ticks: [] }), JSON.stringify({ for: "4.03-M6", way: "constructor-name", step: "x", ticks: [] })]) {
      const store = box();
      store.setItem(KEPT, v);
      expect(visit(store).b.keeps, v).toBeNull();
    }
    const no = () => { throw new Error("full"); }, { b } = visit({ m: new Map(), getItem: no, setItem: no, removeItem: no });
    b.start("install", "reader");
    ticksOf(b);
    expect([b.journey!.next(), b.keeps]).toEqual([true, null]);
  });
  it("the demo's steps are never kept, and leave the own ones alone; leaving the own ones forgets them", () => {
    const store = box(), { b, app, changed } = visit(store);
    toFile(store);
    void b.resume(b.keeps!, false, null);
    app.demo = { card: new Map() };
    changed();
    expect([b.journey, b.said.includes("wait")]).toEqual([null, true]);
    const was = store.getItem(KEPT);
    b.start("install", "reader");
    ticksOf(b);
    b.journey!.next();
    b.leave();
    expect(store.getItem(KEPT)).toBe(was);
    expect([b.startOwn(), app.demo, b.journey, b.keeps !== null, b.said.includes("disconnected")]).toEqual([null, null, null, true, true]); // offered to go on, not begun anew
    void b.resume(b.keeps!, false, null);
    b.leave();
    expect(store.m.has(KEPT)).toBe(false);
  });
});

it("from the demo unit to the first step for one's own Pyramid: the demo goes, unless it is at work", async () => {
  const m = model({});
  m.startDemo({ instant: true });
  await until(() => m.unit?.info);
  const b = bench(m);
  b.start("back", "usb");
  let end: (() => void) | null = null;
  const job = m.card!.use("Something long", () => new Promise<void>((ok) => (end = ok)));
  await until(() => end);
  expect([b.startOwn(), m.unit?.kind]).toEqual(["Wait until this has ended: Something long.", "demo"]);
  end!();
  await job;
  expect(b.startOwn()).toBeNull();
  expect([m.demo, m.unit, m.tab, b.demo, b.journey?.route, b.journey?.at]).toEqual([null, null, "Firmware", false, "install", "fit"]);
  expect(b.said).toContain("own Pyramid");
});

it("a key that stays held is named wherever one is in the page", async () => {
  const m = model({});
  m.startDemo({ instant: true });
  await until(() => m.unit?.info);
  const k = m.unit!.keys, now = (panel: boolean) => heldKeys(k.state(), panel);
  k.down(keyCode("second"), { latch: true });
  await until(() => k.state().latched.size);
  expect([now(true), now(false)]).toEqual([["2ND"], ["2ND"]]);
  m.go("Card");
  expect(now(false)).toEqual(["2ND"]);
  k.releaseAll();
  await until(() => !now(false).length); // named until the unit has let go
});

it("a hidden tab says that the job goes on, and that it has ended", () => {
  const busy = new Busy(), ears = new Set<() => void>(), said: boolean[] = [];
  const doc = { title: "the page", visibilityState: "visible", addEventListener: (_: string, f: () => void) => void ears.add(f), removeEventListener: (_: string, f: () => void) => void ears.delete(f) };
  const to = (v: string) => ((doc.visibilityState = v), ears.forEach((f) => f()));
  const stop = hiddenJobs(busy, (on) => said.push(on), doc);
  to("hidden");
  expect([doc.title, said]).toEqual(["the page", []]); // no job: nothing to say
  const end = busy.begin("Backing up the card", { job: true });
  expect([doc.title, said]).toEqual([TITLES.working, [true]]);
  to("visible");
  expect(doc.title).toBe("the page");
  to("hidden");
  end();
  expect([doc.title, said]).toEqual([TITLES.ended, [true, false]]);
  to("visible");
  expect(doc.title).toBe("the page");
  stop();
  expect(ears.size).toBe(0);
});

it("the computer's keys: held once, let go when the window loses them, and out of the way of fields and the Tab key", () => {
  const ears = new Map<string, (e: unknown) => void>(), did: string[] = [], doc = { activeElement: null as unknown, body: {} };
  const win = { document: doc, addEventListener: (t: string, f: (e: unknown) => void) => ears.set(t, f), removeEventListener: (t: string) => ears.delete(t) } as unknown as Window;
  const stop = listen({ down: (k) => did.push(`+${k}`), up: (k) => did.push(`-${k}`), turn: (n) => did.push(`turn ${n}`) }, win);
  const key = (t: string, code: string, o = {}) => ears.get(t)?.({ code, key: code, preventDefault() {}, stopPropagation() {}, ...o });
  key("keydown", "ShiftLeft");
  key("keydown", "Digit3");
  key("keydown", "Digit3", { repeat: true });
  key("keyup", "Digit3");
  key("keydown", "KeyI");
  key("keydown", "ArrowLeft");
  key("keydown", "KeyR", { metaKey: true });
  ears.get("blur")?.({});
  expect(did).toEqual(["+second", "+pad3", "-pad3", "+pad16", "turn -1", "-second", "-pad16"]);
  did.length = 0;
  doc.activeElement = { tagName: "INPUT" };
  key("keydown", "Space");
  doc.activeElement = { tagName: "g" };
  key("keydown", "Tab");
  key("keydown", "Space"); // the drawn key that has the focus takes it
  expect(did).toEqual([]);
  ears.get("pointerdown")?.({});
  key("keydown", "Space");
  stop();
  expect(did).toEqual(["+play", "-play"]);
});

it("no label is gone before its part was done on a unit, and every row says how it was tried", () => {
  for (const t of Object.values<Trial>(TRIALS)) {
    expect(t.how.length, t.part).toBeGreaterThan(5);
    expect(labelOf(t.state) === null).toBe(t.state === "unit");
  }
});
