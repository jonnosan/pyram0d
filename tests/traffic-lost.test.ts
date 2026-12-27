/** Somebody at the unit begins something at the very moment when the page closes its pages, writes a name or throws a dump away, with an answer lost
 *  just before: then the page has to settle first, and what it knew of the unit is old. On the demo unit at its real speed, with the page's own times. */
import { afterEach, expect, it } from "vitest";
import { sleep } from "jtx-panel-kit/core/timer";
import { sysexFiles } from "../src/files/index.js";
import { Traffic } from "../src/files/traffic.js";
import { madeUpDump } from "../src/demo/pages.js";
import { PAGE, type Receiving } from "../src/librarian.js";
import * as at from "../src/map.js";
import { Model } from "../src/model.js";
import { decode } from "../src/protocol.js";

const models: Model[] = [];
const until = async (ok: () => unknown, ms = 20_000) => {
  for (const end = performance.now() + ms; !ok(); await sleep(2)) if (performance.now() > end) throw new Error(`not in time: ${ok}`);
};
afterEach(async () => {
  for (const m of models.splice(0)) await m.disconnect();
});
interface Pages {
  state: number;
  rx: Receiving;
  dump(input: 1 | 2, d: Uint8Array, now: number): void;
}
const LONG = madeUpDump(false), SHORT = LONG.slice(0, 408), STOP = 0xb3;
async function rig() {
  const m = new Model({ support: { ok: true }, locks: null, store: null } as unknown as ConstructorParameters<typeof Model>[0]);
  models.push(m);
  m.startDemo({ instant: false, firmware: "4.03-M6" });
  const d = m.demo!, u = m.unit!, t = new Traffic(m), pages = (d as unknown as { pages: Pages }).pages;
  await until(() => u.state);
  const dumps = () => [...d.card.keys()].filter((k) => /DUMP/.test(k));
  /** sees every message of the page before the unit does */
  const spy = (fn: (x: { op: string; target: number; address: number; a0: number }, pass: () => void) => void) => {
    const send = d.send.bind(d);
    d.send = (raw: Uint8Array) => {
      const x = decode(raw) as unknown as Parameters<typeof fn>[0] | null;
      if (x) fn(x, () => send(raw));
      else send(raw);
    };
  };
  const caught = async (input: 1 | 2) => {
    const run = t.listen(input);
    await until(() => t.got?.state === PAGE.listening);
    pages.dump(input, SHORT, performance.now());
    await until(() => t.got?.messages === 1);
    await sleep(700);
    await t.stop();
    await until(() => t.doing === "got");
    return run;
  };
  const saveLoad = async () => {
    d.hand("second", "down");
    d.hand("time", "press");
    d.hand("second", "up");
    await sleep(400);
  };
  return { d, u, t, pages, dumps, spy, caught, saveLoad };
}

for (const [input, slow, ended] of [[1, 0, false], [2, 0, false], [1, 200, true]] as const)
  it(`the answer to SAVE is lost, and a new dump at input ${input} begins while the page closes${ended ? " and ends, answers slow" : ""}: it stays whole`, async () => {
    const { d, u, t, pages, dumps, spy, caught } = await rig();
    void caught(input);
    await until(() => t.doing === "got");
    let began = false;
    spy((x, pass) => {
      if (x.op === "call" && x.target === u.memory.pages?.entries.save) {
        d.faults.loseEvery = 1;
        pass();
        return void setTimeout(() => (d.faults.loseEvery = 0), 40);
      }
      if (t.doing === "closing" && !began && x.op === "peek" && x.address === at.ADDON) {
        began = true;
        d.faults.slow = slow;
        d.hand("enc", "press");
        setTimeout(() => pages.dump(input, ended ? SHORT : LONG, performance.now()), 70);
        if (ended) setTimeout(() => d.hand("stop", "press"), 260);
      }
      pass();
    });
    await t.save();
    await until(() => began);
    await sleep(6000);
    expect(d.mistakes).toEqual([]);
    expect([pages.state, pages.rx.damage]).toEqual([ended ? PAGE.got : PAGE.listening, 0]);
    expect(pages.rx.bytes).toBe(ended ? SHORT.length : LONG.length);
    expect(t.doing).toBe(ended ? "got" : "listening");
    expect(dumps()).toHaveLength(1);
  }, 60_000);

it("a dump begins over USB between the page's look and the file's name: no byte of the name goes into it", async () => {
  const { d, u, t, pages, spy, saveLoad } = await rig();
  await saveLoad();
  pages.rx.input = 2;
  await sleep(300);
  let began = false, pokes = 0;
  const send = t.send.bind(t), b = d.card.get("/SYX/TUNINGS.SYX" as never) as unknown as Uint8Array;
  spy((x, pass) => {
    if (x.op === "poke") pokes++;
    pass();
    // its first look at the status; the next thing used to be the name
    if (t.doing === "opening" && !began && x.op === "peek" && x.address >= (u.memory.pages?.receiving ?? Infinity) && x.address < (u.memory.pages?.receiving ?? 0) + 64) {
      began = true;
      d.hand("pad2", "press");
      pages.dump(2, LONG, performance.now());
    }
  });
  void send({ name: "TUNINGS.SYX", size: b.length, report: sysexFiles.inspect(b) }, 1);
  await until(() => began);
  await sleep(3000);
  expect(d.mistakes).toEqual([]);
  expect(pokes).toBe(0);
  expect(t.doing).toBe("listening");
  expect(t.said?.text).toMatch(/was not sent/);
}, 60_000);

it("the page goes while it holds a key down on the unit: the key is let go", async () => {
  const gone = new EventTarget(), w = globalThis as unknown as { window?: unknown; document?: unknown };
  w.window = gone;
  w.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  try {
    const { d, t, spy, saveLoad } = await rig();
    await saveLoad();
    d.hand("pad1", "press");
    await until(() => t.doing === "open");
    const keys: number[] = [];
    spy((x, pass) => {
      if (x.op === "call" && x.target === at.PANEL) keys.push(x.a0);
      pass();
    });
    void t.close();
    await until(() => keys.length === 1);
    expect(keys[0]! & 0xff).toBe(STOP);
    gone.dispatchEvent(new Event("pagehide"));
      expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  } finally {
    for (const m of models.splice(0)) await m.disconnect();
    delete w.window;
    delete w.document;
  }
}, 60_000);

it("Close it, with a dump begun by hand at that moment: one following, and the dump stays", async () => {
  const { d, t, pages, saveLoad } = await rig();
  await saveLoad();
  d.hand("pad1", "press");
  await until(() => t.doing === "open");
  const inner = t as unknown as { follow(u: unknown): Promise<void>; meet(u: unknown): Promise<void>; unit: unknown }, follow = inner.follow.bind(t);
  let now = 0, most = 0;
  inner.follow = async (u) => {
    most = Math.max(most, ++now);
    await follow(u).finally(() => now--);
  };
  d.hand("stop", "press");
  d.hand("pad2", "press");
  void inner.meet(inner.unit);
  void t.close();
  await sleep(1500);
  expect([most, t.doing, pages.state]).toEqual([1, "listening", PAGE.listening]);
}, 60_000);

it("Throw away means the dump that was seen: another one, caught at the unit meanwhile, stays", async () => {
  const { d, t, pages, dumps, caught } = await rig();
  void caught(1);
  await until(() => t.doing === "got");
  const count = pages.rx.count;
  (t as unknown as { got: { count: number } }).got = { ...t.got!, count: count - 1 }; // what the page saw is one dump old
  await t.throwAway();
  await sleep(1000);
  expect(pages.state).toBe(PAGE.got);
  await t.throwAway();
  await until(() => pages.state !== PAGE.got);
  expect([dumps(), d.mistakes]).toEqual([[], []]);
}, 60_000);

it("a call that still waits for the card: nothing else goes out until it has begun, and its late answer isn't taken for the next one's", async () => {
  const { u, spy } = await rig();
  let waits = false, over = false;
  const out: string[] = [];
  const session = u.session;
  spy((x, pass) => {
    if (x.op === "peek" && x.address === at.WAITING[0]) out.push(over ? "free" : "waits");
    if (x.op === "call") {
      out.push(`${x.target === at.PANEL ? "key" : "call"} ${x.a0.toString(16)}`);
      if (!waits) { // the first one is held back in the unit: 1.5 s, past the page's patience
        waits = true;
        return void setTimeout(() => ((over = true), pass()), 1500);
      }
    }
    pass();
  });
  const { demo } = models[0]!, look = (demo as unknown as { look(a: number, n: number): Uint8Array | null }).look.bind(demo);
  (demo as unknown as { look(a: number, n: number): Uint8Array | null }).look = (a, n) => (a === at.WAITING[0] ? Uint8Array.of(waits && !over ? 1 : 0) : look(a, n));
  await u.press("live").catch(() => undefined);
  const keys = out.filter((o) => o.startsWith("key"));
  expect(keys).toHaveLength(2);
  expect(out.indexOf(keys[1]!)).toBeGreaterThan(out.indexOf("free"));
  await until(() => session.status.phase === "ready");
}, 60_000);

it("after a silence, a dump that begins over USB as the page asks who is there: none of its calls goes into it", async () => {
  const { d, u, pages, spy, saveLoad } = await rig();
  await saveLoad();
  pages.rx.input = 2;
  d.faults.silent = true;
  await sleep(2600);
  let began = false;
  spy((x, pass) => {
    pass();
    if (!began && x.op === "peek" && x.address === u.memory.pages?.receiving) {
      began = true;
      setTimeout(() => {
        d.hand("pad2", "press");
        pages.dump(2, LONG, performance.now());
      }, 30); // the call that follows at once is before it; one that waits first is not
    }
  });
  d.faults.silent = false;
  await until(() => began);
  await sleep(2500);
  expect(d.mistakes).toEqual([]);
}, 60_000);
