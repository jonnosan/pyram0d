/** The page's sending and catching against the real 4.03-M6 in the emulator: what the page takes for granted about the firmware's pages. Needs local
 *  files that are in no public place: PYRAMID_SYSEX (the folder of that emulator), its Python in PYRAMID_PYTHON, and PYRAOS_M6. Without them it is
 *  skipped. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Port } from "jtx-panel-kit/core/port";
import { cardService } from "../src/card/index.js";
import type { App, Unit } from "../src/contracts.js";
import { sysexFiles } from "../src/files/index.js";
import { Traffic } from "../src/files/traffic.js";
import { madeUpDump } from "../src/demo/pages.js";
import { BLOCK_LEN } from "../src/map.js";
import { PAGE } from "../src/librarian.js";
import { decode, type Message } from "../src/protocol.js";
import { makeUnit } from "../src/unit/index.js";

const { PYRAMID_SYSEX: folder = "", PYRAMID_PYTHON: python = "", PYRAOS_M6: image = "" } = process.env;
const there = [folder, python, image].every((f) => f && existsSync(f));

class Firmware implements Port {
  name = "4.03-M6, emulated";
  readonly heard: Message[] = [];
  private child!: ChildProcessWithoutNullStreams;
  private ears = new Set<(m: Uint8Array) => void>();
  private waiting: ((l: string) => void)[] = [];
  private said = "";
  async start() {
    this.child = spawn(python, [join(import.meta.dirname, "emulator/sysex_bridge.py")], { env: { ...process.env } });
    this.child.stderr.on("data", (d: Buffer) => (this.said += d.toString()));
    const ready = new Promise<string>((ok) => this.waiting.push(ok));
    createInterface({ input: this.child.stdout }).on("line", (l) => {
      if (!l.startsWith("f0")) return this.waiting.shift()?.(l);
      for (const e of [...this.ears]) e(Uint8Array.from(Buffer.from(l, "hex")));
    });
    this.child.on("exit", (c) => this.waiting.splice(0).forEach((w) => w(`"it ended with ${c}: ${this.said.slice(-900)}"`)));
    expect(await ready).toBe("ready");
  }
  async do<T = unknown>(line: string): Promise<T> {
    const l = new Promise<string>((ok) => this.waiting.push(ok));
    this.child.stdin.write(`${line}\n`);
    const v = JSON.parse(await l) as T;
    if (typeof v === "string" && v.startsWith("it ended")) throw new Error(v);
    return v;
  }
  send(m: Uint8Array) {
    this.heard.push(decode(m)!);
    this.child.stdin.write(`${Buffer.from(m).toString("hex")}\n`);
  }
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  close() {
    this.child.stdin.end();
  }
}
const SLOW = { look: 1, wait: 1, open: 90_000, soon: 60_000, after: 1500, lost: 120_000 };
const until = async (ok: () => unknown) => {
  for (const end = performance.now() + 200_000; !ok(); await new Promise((r) => setTimeout(r, 5))) if (performance.now() > end) throw new Error(`not in time: ${ok}`);
};

describe.skipIf(!there)("the page and the real 4.03-M6", () => {
  const f = new Firmware();
  let u: Unit, t: Traffic, free = 0;
  const state = () => f.do<{ page: number; project: boolean; free: number }>("state");
  const card = () => f.do<Record<string, string>>("card");
  /** nothing runs in there while nobody asks: the page's own pauses have to pass there too */
  const still = async () => {
    await f.do("run 800");
    const s = await state();
    expect([s.page, s.project, t.doing]).toEqual([PAGE.none, false, ""]);
    free ||= s.free;
    expect(s.free).toBe(free);
  };
  beforeAll(async () => {
    await f.start();
    u = makeUnit(f, { kind: "real", still: true, timeoutMs: 60_000, times: { call: 60_000, quiet: 1 }, hidden: () => false });
    const app = { unit: u, card: null, demo: null, subscribe: () => () => undefined } as unknown as App;
    t = new Traffic(app, SLOW);
    expect(await u.connect()).toMatchObject({ version: "4.03-M6", features: { sendsSysex: true, catchesSysex: true } });
    await u.readState();
  }, 300_000);
  afterAll(() => f.close());
  const file = async (name: string) => {
    const bytes = Uint8Array.from(Buffer.from((await card())[name]!, "hex"));
    return { name, size: bytes.length, report: sysexFiles.inspect(bytes) };
  };

  it("a file goes out of MIDI A, byte for byte, and everything is shut after it", async () => {
    await t.send(await file("SHORT.SYX"), 1);
    expect(t.said).toMatchObject({ bad: false, text: expect.stringContaining("SHORT.SYX was sent out of MIDI A") });
    await f.do("run 50");
    expect(await f.do("sent A")).toBe((await card())["SHORT.SYX"]);
    await still();
  }, 300_000);
  it("stopped in the middle, on B: cut with an F7, and said", async () => {
    const run = t.send(await file("LONG.SYX"), 2);
    await until(() => (t.sent?.messages ?? 0) > 1);
    await t.stop();
    await run;
    expect(t.said?.text).toMatch(/^Stopped: \d+ of \d+ messages went out whole/);
    await f.do("run 50");
    const out = Buffer.from(await f.do<string>("sent B"), "hex"), whole = Buffer.from((await card())["LONG.SYX"]!, "hex");
    expect(out.length).toBeLessThan(whole.length);
    expect(out.at(-1)).toBe(0xf7);
    expect(out.subarray(0, -1).equals(whole.subarray(0, out.length - 1))).toBe(true);
    await still();
  }, 300_000);
  const dump = Buffer.from(madeUpDump(false).subarray(0, 408 * 6));
  it("a dump at MIDI IN: saved by the page, the file is the dump", async () => {
    const run = t.listen(1);
    await until(() => t.got?.state === PAGE.listening);
    await f.do(`in ${dump.toString("hex")}`);
    await until(() => t.got?.bytes === dump.length);
    await t.stop();
    await until(() => t.doing === "got");
    await t.save();
    await until(() => t.said);
    expect(t.said?.text).toContain("Saved on the card as DUMP001.SYX: 6 messages, 2,448 bytes");
    await run;
    expect((await card())["DUMP001.SYX"]).toBe(dump.toString("hex"));
    await still();
  }, 300_000);
  it("over USB, with the page asking all the while: none of its questions is in the file", async () => {
    const run = t.listen(2);
    await until(() => t.got?.state === PAGE.listening);
    const n = f.heard.length;
    await f.do(`usb ${dump.toString("hex")}`);
    for (let i = 0; i < 10; i++) await u.readLamps();
    await until(() => t.got?.bytes === dump.length);
    await t.stop();
    await until(() => t.doing === "got");
    expect(f.heard.slice(n).filter((m) => m.op !== "peek")).toHaveLength(1); // STOP
    // a new connection, with the dump unsaved: the unit is known again without a call that it couldn't answer
    expect((await u.connect()).hardware).toBe(0);
    await t.save();
    await run;
    expect(t.said?.text).toContain("DUMP002.SYX");
    expect((await card())["DUMP002.SYX"]).toBe(dump.toString("hex"));
    await still();
  }, 300_000);
  it("cut in the middle: .BAD, and a second one thrown away", async () => {
    const bad = Buffer.concat([dump.subarray(0, 500), dump.subarray(408, 816)]);
    let run = t.listen(1);
    await until(() => t.got?.state === PAGE.listening);
    await f.do(`in ${bad.toString("hex")}`);
    await until(() => t.got?.bytes === bad.length);
    await t.stop();
    await until(() => t.doing === "got");
    expect(t.got?.damage).toBe(4);
    await t.save();
    await run;
    expect(t.said).toMatchObject({ bad: true, text: expect.stringContaining("Saved as DUMP003.BAD") });
    run = t.listen(1);
    await until(() => t.got?.state === PAGE.listening);
    await f.do(`in ${dump.toString("hex")}`);
    await until(() => t.got?.bytes);
    await f.do("key STOP"); // by hand, on the unit
    await until(() => t.doing === "got");
    await t.throwAway();
    await run;
    expect(t.said?.text).toMatch(/thrown away/);
    expect(Object.keys(await card()).sort()).toEqual(["DUMP001.SYX", "DUMP002.SYX", "DUMP003.BAD", "LONG.SYX", "SHORT.SYX"]);
    await still();
  }, 300_000);
  it("pad 2 pressed on the unit just as the page's SEND goes out: that dump stays, and can be saved", async () => {
    const send = f.send.bind(f), times = (t as unknown as { times: typeof SLOW }).times, was = { ...times };
    Object.assign(times, { soon: 2500, wait: 60 }); // as in the page: a second STOP comes after the time in which it does nothing
    let first = true;
    f.send = (m) => {
      const x = decode(m);
      if (first && x?.op === "call" && x.target === u.memory.pages?.entries.send) {
        first = false;
        for (const l of ["key P2", "run 100", `in ${dump.toString("hex")}`, "run 900"]) void f.do(l);
      }
      send(m);
    };
    await t.send(await file("SHORT.SYX"), 1);
    f.send = send;
    Object.assign(times, was);
    expect(t.said?.text).toMatch(/SHORT\.SYX was not sent: somebody began/);
    expect([t.doing, t.found]).toEqual(["listening", "there"]);
    await until(() => t.got?.bytes === dump.length);
    await f.do("run 800");
    await t.stop();
    await until(() => t.doing === "got");
    await t.save();
    await until(() => t.doing === "");
    expect(t.said?.text).toContain("Saved on the card as DUMP");
    expect(Object.values(await card()).filter((x) => x === dump.toString("hex"))).toHaveLength(3);
    await still();
  }, 300_000);
  it("the page's card work beside all of the unit's own: the SYX folder listed, a file put on and removed; SAVE/LOAD opened in the middle ends it", async () => {
    const work = cardService(u), before = await card(), some = Uint8Array.from(dump.subarray(0, 700));
    expect((await work.use("t", (c) => c.list("/SYX"))).map((e) => e.name).sort()).toEqual(Object.keys(before).sort());
    await still();
    await work.use("t", (c) => c.put("/SYX/WEB.SYX", some));
    expect(await card()).toEqual({ ...before, "WEB.SYX": Buffer.from(some).toString("hex") });
    await work.use("t", (c) => c.remove("/SYX/WEB.SYX", some));
    expect(await card()).toEqual(before);
    await still();
    const e: unknown = await work.use("t", async (c) => {
      await c.list("/SYX");
      await f.do("key 2ND+TIME");
      await f.do("run 600");
      await c.remove("/SYX/SHORT.SYX", Uint8Array.from(Buffer.from(before["SHORT.SYX"]!, "hex")));
    }).then(() => null, (x: unknown) => x);
    expect(e).toMatchObject({ fault: expect.stringMatching(/^(busy|project-screen)$/) });
    expect((await state()).project).toBe(true);
    await u.press("live");
    expect(await card()).toEqual(before);
    await still();
  }, 300_000);
  it("SAVE/LOAD opened as a job starts and as it ends: no routine of ours runs in the middle of the unit's own mounting, and its page gets the card", async () => {
    const work = cardService(u), before = await card(), send = f.send.bind(f);
    const list = () => work.use("t", (c) => c.list("/SYX")).then(() => null, (x: unknown) => x);
    const from = f.heard.length;
    expect(await list()).toBeNull();
    const all = f.heard.slice(from), first = all.findIndex((m) => m.op === "poke" && m.data.length === BLOCK_LEN && m.data.every((b) => !b)), last = all.length;
    expect(first).toBeGreaterThan(20);
    await f.do("clash");
    await f.do("init 60"); // in front of the unit's unmounting: a gap that the number of the mounting doesn't show
    const ends: string[] = [];
    for (const at of [...Array.from({ length: 9 }, (_, i) => first - 4 + 2 * i), ...Array.from({ length: 8 }, (_, i) => last - 15 + 2 * i)]) {
      let n = 0, met = Promise.resolve<unknown>(null);
      f.send = (m) => {
        if (n++ === at) met = f.do("open");
        send(m);
      };
      const e = await list(), where = `at message ${at} of ${last}`;
      f.send = send;
      await met;
      await f.do("run 600");
      expect(n, where).toBeGreaterThan(at);
      expect(await f.do("clash"), where).toEqual([1, []]);
      if (e) expect(e, where).toMatchObject({ fault: expect.stringMatching(/^(busy|project-screen)$/), left: [] });
      expect((await state()).project, where).toBe(true);
      ends.push(`${at < last / 2 ? "start" : "end"}: ${e ? "refused" : "done"}`);
      await u.press("live");
      await still();
      expect((await f.do<[number, string[]]>("clash"))[1], where).toEqual([]);
      expect(await card(), where).toEqual(before);
    }
    await f.do("init 0");
    expect(ends).toEqual(expect.arrayContaining(["start: refused", "end: done"]));
  }, 600_000);
});
