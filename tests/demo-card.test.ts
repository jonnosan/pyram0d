/** The card part on the demo unit, unchanged: every job a visitor can start, and the switchable faults. */
import { afterEach, describe, expect, it } from "vitest";
import { cardService } from "../src/card/index.js";
import { CardError, type CardPath, type DemoOptions, type Unit } from "../src/contracts.js";
import { makeDemo } from "../src/demo/index.js";
import { PANEL } from "../src/map.js";
import { decode, type Message } from "../src/protocol.js";
import { makeUnit } from "../src/unit/index.js";

const units: Unit[] = [];
afterEach(async () => {
  for (const u of units.splice(0)) await u.close();
});
async function rig(o: DemoOptions = {}) {
  const demo = makeDemo({ instant: true, ...o });
  const unit = makeUnit(demo, { kind: "demo", still: true, hidden: () => false, timeoutMs: 80, times: { call: 100, card: 200, mount: 300, quiet: 5 } });
  units.push(unit);
  await unit.connect();
  return { demo, unit, card: cardService(unit) };
}
const files = (m: ReadonlyMap<string, Uint8Array>) => [...m].map(([n, d]) => [n, Buffer.from(d).toString("hex")]).sort();
/** the demo unit has done what a key asked of its card: even with no delays, some of its steps wait for the browser's timers */
const settled = () => new Promise((ok) => setTimeout(ok, 5));
const fault = (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof CardError ? e.fault : String(e)));

describe("the card part on the demo unit", () => {
  it("lists, copies, puts and removes projects, and the card is as it was", async () => {
    const { demo, card } = await rig();
    const before = files(demo.card);
    const list = await card.projects();
    expect(list.map((p) => p.name)).toEqual(["NIGHTBUS", "SLOW TIDE", "COPPER"]);
    const song = await card.getProject("SLOW TIDE");
    expect(song.get("core.pyr")).toEqual(demo.card.get("/PYRA_SLOW TIDE/core.pyr"));
    await card.putProject("COPY", song);
    expect(files(await card.getProject("COPY"))).toEqual(files(song));
    expect(await fault(card.putProject("COPY", song))).toBe("exists");
    await card.removeProject("COPY", song);
    expect(files(demo.card)).toEqual(before);
    expect(demo.mistakes).toEqual([]);
  });
  it("backs up every file, also a project's old copy that SAVE on the unit made", async () => {
    const { demo, card } = await rig();
    const keys = ["second:down", "time", "second:up", "enc+", "enc+", "enc+", "enc", "enc", "second:down", "time", "second:up", "enc"];
    for (const k of keys) demo.hand(k.split(":")[0] ?? "", (k.split(":")[1] ?? "press") as "press");
    expect(demo.card.has("/BACKUP/PYRA_NIGHTBUS/core.pyr")).toBe(true);
    const got = new Map<string, Uint8Array>();
    await card.backUp((p, d) => void got.set(p, d));
    expect(files(got)).toEqual(files(demo.card));
  });
  it("refuses while it plays or its project screen is open", async () => {
    const { demo, card } = await rig();
    demo.hand("play", "press");
    expect(await fault(card.projects())).toBe("playing");
    demo.hand("stop", "press");
    demo.hand("second", "down");
    demo.hand("time", "press");
    demo.hand("second", "up");
    expect(await fault(card.projects())).toBe("project-screen");
    expect(demo.mistakes).toEqual([]);
  });
  it("faults: damaged blocks, lost reads, a full card, a bad sector, the card pulled", async () => {
    const { demo, card } = await rig();
    const song = await card.getProject("NIGHTBUS");
    const before = files(demo.card);
    demo.faults.spoilNextWrite = true;
    await card.putProject("SPOILT", song);
    expect(files(await card.getProject("SPOILT"))).toEqual(files(song));
    await card.removeProject("SPOILT", song);
    demo.faults.cardRoom = 200;
    expect(["full", "disk"]).toContain(await fault(card.putProject("FULL", song)));
    demo.faults.cardRoom = 1e6;
    expect(files(demo.card)).toEqual(before);
    demo.faults.badSector = 12;
    expect(await fault(card.putProject("BAD", song))).toBe("disk");
    expect(demo.card.get("/PYRA_NIGHTBUS/core.pyr" as CardPath)).toEqual(song.get("core.pyr"));
    demo.faults.cardOut = true;
    expect(await fault(card.projects())).toBe("no-card");
    demo.faults.cardOut = false;
    expect((await card.projects()).length).toBeGreaterThanOrEqual(3);
    expect(demo.mistakes).toEqual([]);
  });
  it("SAVE/LOAD opened at the unit in the middle, left open or closed again; and the unit busy with its card for a while", async () => {
    for (const closed of [false, true]) {
      const { demo, card } = await rig(), before = files(demo.card);
      const open = () => (demo.hand("second", "down"), demo.hand("time", "press"), demo.hand("second", "up"));
      let n = 0;
      const e: unknown = await card.use("t", (f) => f.put("/a.txt", new Uint8Array(20_000).fill(7)), {
        progress: () => {
          if (++n !== 3) return;
          open();
          if (closed) demo.hand("live", "press");
        },
      }).then(() => null, (x: unknown) => x);
      expect(e).toMatchObject({ fault: closed ? "busy" : expect.stringMatching(/^(busy|project-screen)$/), left: ["a.txt"] });
      expect(demo.mistakes).toEqual([]);
      if (!closed) demo.hand("live", "press");
      await settled();
      // what it had begun is there, and named: the page can take it off now
      await card.use("t", async (f) => f.remove("/a.txt", await f.get("/a.txt")));
      expect([files(demo.card), demo.mistakes]).toEqual([before, []]);
    }
    const { demo, card } = await rig();
    demo.faults.cardBusy = 4;
    expect((await card.projects()).length).toBe(3);
    expect([demo.faults.cardBusy, demo.mistakes]).toEqual([0, []]);
  });
  it("a card whose first reads fail: tried four times in all (4.03-M5 and later)", async () => {
    const { demo, card } = await rig();
    demo.faults.badMounts = 3;
    expect((await card.projects()).length).toBe(3);
    demo.faults.badMounts = 4;
    expect(await fault(card.projects())).toBe("no-card");
    expect([demo.faults.badMounts, (await card.projects()).length, demo.mistakes]).toEqual([0, 3, []]);
  });
  it("SETTINGS, MIDI OUT: clock on for A and SYNC STOP on SEND CLOCK, and card work is refused; back on MUTE CLOCK it works", async () => {
    for (const firmware of ["4.03-M4", "4.03-M6"] as const) {
      const { demo, card } = await rig({ firmware });
      const keys = (...k: string[]) => k.forEach((x) => demo.hand(x.split(":")[0] ?? "", (x.split(":")[1] ?? "press") as "press"));
      const setting = (row: number, turn: "enc+" | "enc-") => keys("second:down", "fx", "second:up", "enc+", "enc", ...Array<string>(row).fill("enc+"), "enc", turn, "enc", "live");
      setting(1, "enc+");
      expect((await card.projects()).length).toBe(3);
      setting(5, "enc+");
      expect(await fault(card.projects())).toBe("playing");
      setting(5, "enc-");
      expect((await card.projects()).length).toBe(3);
      expect(demo.mistakes).toEqual([]);
    }
  });
  it("SAVE/LOAD opened at any message of a job, the start and the end too: the demo unit mounts the card a step at a time, and nothing of the page comes in between", async () => {
    let ended = 0, whole = 0;
    for (let at = 1; ; at++) {
      const { demo, card } = await rig(), before = files(demo.card), send = demo.send.bind(demo);
      let n = 0;
      demo.send = (m, t) => {
        if (++n === at) (demo.hand("second", "down"), demo.hand("time", "press"), demo.hand("second", "up"));
        send(m, t);
      };
      const e: unknown = await card.use("t", (f) => f.put("/a.txt", new Uint8Array(700).fill(7))).then(() => null, (x: unknown) => x), where = `at message ${at}`;
      if (n < at) break;
      expect(demo.mistakes, where).toEqual([]);
      expect(card.note ?? "", where).not.toMatch(/7 KB/);
      if (e === null) whole++;
      else {
        ended++;
        expect(e, where).toMatchObject({ fault: expect.stringMatching(/^(busy|project-screen)$/), left: demo.card.has("/a.txt") ? ["a.txt"] : [] });
      }
      demo.hand("live", "press");
      await settled();
      if (demo.card.has("/a.txt")) await card.use("t", async (f) => f.remove("/a.txt", await f.get("/a.txt")));
      expect([files(demo.card), demo.mistakes], where).toEqual([before, []]);
    }
    expect([ended > 50, whole > 0]).toEqual([true, true]);
  }, 60_000);
  it("the helper for 4.03-M5 and later is never called on an older one: the demo unit would hang", async () => {
    for (const firmware of ["4.03-M3", "4.03-M4", "4.03-M5"] as const) {
      const { demo, unit, card } = await rig({ firmware });
      expect((await card.projects()).length).toBe(3);
      expect(demo.mistakes).toEqual([]);
      if (firmware === "4.03-M5") continue;
      await unit.session.run((x) => unit.memory.borrow(x, true).then((h) => unit.memory.crc(x, h.address, 8))).catch(() => undefined);
      expect(demo.mistakes.join()).toMatch(/later was called on an older one/);
    }
  }, 30_000);
  it("a gap at any message while the memory is being borrowed: the job may fail, the keys work at once, and nothing is freed on a guess", async () => {
    let failed = 0, noted = 0;
    for (let n = 1; n <= 24; n++) {
      const { demo, unit, card } = await rig();
      const send = demo.send.bind(demo), out: Message[] = [];
      let k = 0;
      demo.send = (m, t) => {
        const d = decode(m);
        if (d) out.push(d);
        if (++k === n) {
          demo.faults.silent = true;
          setTimeout(() => (demo.faults.silent = false), 200);
        }
        send(m, t);
      };
      const e = await fault(card.projects());
      await new Promise((ok) => setTimeout(ok, 220));
      const from = out.length;
      for (let i = 0; i < 2; i++) await unit.press("play").catch(() => undefined);
      const words = out.slice(from).filter((m) => m.op === "call" && m.target === PANEL);
      expect(words, `gap at ${n}: ${e}`).toHaveLength(4);
      if (e !== "none") failed++;
      const lost = /7 KB/.test(card.note ?? "");
      if (lost) noted++;
      demo.hand("stop", "press");
      expect(await fault(card.projects()), `gap at ${n}`).toBe("none");
      // 7 KB are gone until it is switched off only where that was said
      expect(demo.mistakes.filter((m) => !(lost && /borrowed twice/.test(m))), `gap at ${n}`).toEqual([]);
    }
    expect(failed).toBeGreaterThan(8);
    expect(noted).toBeGreaterThan(5); // what may still be lent is said
  }, 60_000);
  it("switched off and on in a job, at its real pace and with the port open all the while: nothing goes to memory that isn't lent", async () => {
    await Promise.all([300, 700, 1500].flatMap((at) => [200, 1500, 4000].map(async (off) => {
      const demo = makeDemo();
      const unit = makeUnit(demo, { kind: "demo", still: true, hidden: () => false });
      units.push(unit);
      await unit.connect();
      setTimeout(() => demo.switchOff(), at);
      setTimeout(() => demo.switchOn(), at + off);
      const e: unknown = await cardService(unit).use("t", (f) => f.put("/a.txt", new Uint8Array(60_000).fill(7))).then(() => null, (x: unknown) => x);
      expect(e, `${at} ${off}`).toMatchObject({ fault: "lost" });
      expect(demo.mistakes, `${at} ${off}`).toEqual([]);
      expect(await cardService(unit).projects()).toHaveLength(3); // and the next job is good
    })));
  }, 60_000);
});
