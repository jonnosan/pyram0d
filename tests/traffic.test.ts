/** Sending and catching from the page's side, on the demo unit: every way it can end, answers that get lost, somebody at the unit itself, a page that
 *  was loaded again in the middle, a lead that comes out. After each: no message of the page in a dump, no CALL sent twice, the unit's display put back. */
import { afterEach, describe, expect, it } from "vitest";
import { sleep } from "../kit/src/core/timer.js";
import type { Demo, Unit } from "../src/contracts.js";
import { sysexFiles } from "../src/files/index.js";
import { Shelf, shelf } from "../src/files/shelf.js";
import { isTraffic, Traffic } from "../src/files/traffic.js";
import { PAGE } from "../src/librarian.js";
import * as at from "../src/map.js";
import { KEEPS, Model, type ModelOptions } from "../src/model.js";
import { decode, type Message } from "../src/protocol.js";

const FAST = { look: 5, wait: 3, open: 1500, soon: 300, after: 30, lost: 400 };
const models: Model[] = [];
const until = async (ok: () => unknown, ms = 4000) => {
  for (const end = performance.now() + ms; !ok(); await sleep(3)) if (performance.now() > end) throw new Error(`not in time: ${ok}`);
};
interface Rig {
  m: Model;
  t: Traffic;
  d: Demo;
  u: Unit;
  heard: Message[];
  /** the calls of the SysEx pages' entries, by name */ calls(): string[];
  up(): boolean;
}
async function rig(firmware: "4.03-M4" | "4.03-M5" | "4.03-M6" = "4.03-M6", before: (d: Demo) => void = () => undefined, o: ModelOptions = {}): Promise<Rig> {
  const m = new Model({ support: { ok: true }, locks: null, store: null, ...o });
  models.push(m);
  m.startDemo({ instant: true, firmware });
  const d = m.demo!, u = m.unit!, heard: Message[] = [];
  before(d);
  const send = d.send.bind(d);
  d.send = (raw, when) => (heard.push(decode(raw)!), send(raw, when));
  const t = new Traffic(m, FAST);
  await until(() => u.state);
  const calls = () => heard.flatMap((x) => (x.op === "call" ? Object.entries(u.memory.pages?.entries ?? {}).filter(([, a]) => a === x.target).map(([n]) => `${n}${x.a0 || ""}`) : []));
  return { m, t, d, u, heard, calls, up: () => (d as unknown as { m: { page: unknown }; pages: { up: boolean } }).m.page !== null || (d as unknown as { pages: { up: boolean } }).pages.up };
}
const file = (d: Demo, name: string) => {
  const b = d.card.get(`/SYX/${name}`)!;
  return { name, size: b.length, report: sysexFiles.inspect(b) };
};
const busy = (r: Rig) => r.u.session.busy.holds("job");
/** Nothing left behind: on the unit, on the page. */
const clean = (r: Rig) => {
  expect(r.d.mistakes).toEqual([]);
  expect([r.t.doing, busy(r), r.up()]).toEqual(["", null, false]);
};
/** The answers to calls of one entry never arrive, `times` of them. */
function lose(r: Rig, entry: string, times = 1, request = false) {
  const send = r.d.send.bind(r.d);
  r.d.send = (raw, when) => {
    const x = decode(raw), target = (r.u.memory.pages?.entries as Record<string, number>)[entry];
    if (x?.op !== "call" || x.target !== target || times-- <= 0) return send(raw, when);
    if (request) return void r.heard.push(x);
    const was = r.d.faults.loseEvery;
    r.d.faults.loseEvery = 1;
    send(raw, when);
    setTimeout(() => (r.d.faults.loseEvery = was), 30);
  };
}
afterEach(async () => {
  for (const m of models.splice(0)) await m.disconnect();
});

describe("what is offered", () => {
  it("M6 both, M5 sending, M4 neither; and by the unit's own list, not the version alone", async () => {
    for (const [v, want] of [["4.03-M4", [false, false]], ["4.03-M5", [true, false]], ["4.03-M6", [true, true]]] as const) {
      const r = await rig(v), f = r.u.info!.features!;
      expect([f.sendsSysex, f.catchesSysex], v).toEqual(want);
      if (!f.catchesSysex) await r.t.listen(1);
      if (!f.sendsSysex) await r.t.send(file(r.d, "TUNING.SYX"), 1);
      expect(r.calls()).toEqual([]);
      expect(r.heard.filter((x) => x.op === "peek" && x.address === at.HEAD).length > 0, v).toBe(want[0]);
      clean(r);
    }
    const r = await rig("4.03-M6", (d) => ((d as unknown as { pages: { sends: boolean } }).pages.sends = false)); // says M6, has no such list
    expect(r.u.info!.features).toMatchObject({ card: true, sendsSysex: false, catchesSysex: false });
  });
});

describe("connected by MIDI leads, where MIDI IN and MIDI A are the page's own", () => {
  const din = (d: Demo) => void (d.faults.din = true);
  const again = async (r: Rig) => {
    r.u.memory.forget();
    (r.u as unknown as { unknown(): void }).unknown();
    await r.u.session.run((x) => (r.u as unknown as { who(x: unknown): Promise<unknown> }).who(x));
  };
  it("it knows, whatever was asked there before, and over USB it knows that too", async () => {
    const r = await rig();
    expect(r.u.info!.din).toBe(false);
    din(r.d);
    await again(r);
    expect(r.u.info!.din).toBe(true);
    r.d.faults.din = false; // what MIDI IN was asked last is still there
    await again(r);
    expect(r.u.info!.din).toBe(false);
    clean(r);
  });
  it("MIDI A and MIDI IN are refused before anything is opened or asked for, MIDI B and USB go", async () => {
    const r = await rig("4.03-M6", din);
    await r.t.send(file(r.d, "TUNING.SYX"), 1);
    expect(r.t.said).toMatchObject({ bad: true, text: expect.stringMatching(/^MIDI A is taken/) });
    await r.t.listen(1);
    expect(r.t.said).toMatchObject({ bad: true, text: expect.stringMatching(/^MIDI IN is taken/) });
    expect(r.calls()).toEqual([]);
    clean(r);
    await r.t.send(file(r.d, "TUNING.SYX"), 2);
    expect(r.t.said).toMatchObject({ bad: false });
    expect(r.calls()).toEqual(["send2"]);
    clean(r);
  });
});

describe("sending", () => {
  it("a whole file: SAVE/LOAD opens, the count runs, the words, and all is shut again", async () => {
    const r = await rig(), seen = new Set<string>();
    r.t.subscribe(() => seen.add(r.t.now.replace(/[\d,]+/g, "n")));
    await r.t.send(file(r.d, "TUNINGS.SYX"), 2);
    expect(r.t.said).toEqual({ text: "TUNINGS.SYX was sent out of MIDI B: 20 messages, 8,160 bytes.", bad: false, after: "send" });
    expect([...seen].join("|")).toMatch(/Sending TUNINGS\.SYX out of MIDI B: message n of n n of n bytes/);
    expect(r.calls()).toEqual(["send2"]);
    clean(r);
    // the card can be used straight after
    await shelf(r.m).refresh();
    expect(shelf(r.m).files?.map((f) => f.name)).toContain("TUNINGS.SYX");
  });
  it("Stop, by the page and at the unit: what went out is said", async () => {
    for (const how of ["page", "unit"]) {
      const r = await rig(), run = r.t.send(file(r.d, "TUNINGS.SYX"), 1);
      await until(() => (r.t.sent?.messages ?? 0) > 2);
      if (how === "page") await r.t.stop();
      else r.d.hand("stop", "press");
      await run;
      expect(r.t.said).toMatchObject({ bad: true, text: expect.stringMatching(/^Stopped: \d+ of 20 messages went out whole/) });
      clean(r);
    }
  });
  it("failures in words: no card, a file that is gone, a damaged one, playing", async () => {
    const gone = await rig(), f = file(gone.d, "TUNING.SYX");
    gone.d.card.delete("/SYX/TUNING.SYX");
    await gone.t.send(f, 1);
    expect(gone.t.said?.text).toMatch(/not sent: the file isn't on the card any more.*Nothing went out/);
    clean(gone);
    const out = await rig();
    out.d.faults.cardOut = true;
    await out.t.send(f, 1);
    expect(out.t.said?.text).toMatch(/SAVE\/LOAD didn't open.*card/);
    expect([out.calls(), out.t.doing]).toEqual([[], ""]);
    const bad = await rig();
    await bad.t.send(file(bad.d, "CUTSHORT.SYX"), 1);
    expect([bad.t.said?.text, bad.calls()]).toEqual(["The file is damaged. Only whole files are sent.", []]);
    const plays = await rig();
    plays.d.hand("play", "press");
    await until(() => plays.u.state?.playing);
    await plays.t.send(f, 1);
    expect([plays.t.said?.text, plays.calls()]).toEqual(["Stop the Pyramid first.", []]);
  });
  it("an answer that gets lost: SEND goes out once, whatever became of it", async () => {
    const r = await rig();
    lose(r, "send");
    await r.t.send(file(r.d, "TUNINGS.SYX"), 1);
    expect([r.calls(), r.t.said?.bad]).toEqual([["send1"], false]);
    clean(r);
    const n = await rig();
    lose(n, "send", 1, true); // the question itself was lost
    await n.t.send(file(n.d, "TUNINGS.SYX"), 1);
    expect(n.calls()).toEqual(["send1"]);
    expect(n.t.said?.text).toMatch(/didn't say whether it sends/);
    clean(n);
  }, 20_000);
  it("one answer in seven lost: it still ends well", async () => {
    const r = await rig();
    r.d.faults.loseEvery = 7;
    await r.t.send(file(r.d, "TUNINGS.SYX"), 1);
    r.d.faults.loseEvery = 0;
    expect(r.calls().filter((c) => c === "send1").length).toBeLessThan(2);
    expect(r.t.said?.text).toMatch(/was sent out of MIDI A|stopped answering|didn't say|didn't open on the Pyramid|Let go of every button/);
    expect(r.t.doing).toBe("");
    expect(r.d.mistakes).toEqual([]);
  }, 20_000);
});

describe("catching", () => {
  const caught = async (r: Rig, at: 1 | 2 = 1, damaged = false) => {
    const run = r.t.listen(at);
    await until(() => r.t.doing === "listening" && r.t.got?.state === PAGE.listening);
    expect(r.d.dump({ at, damaged })).toBe(true);
    await until(() => (r.t.got?.messages ?? 0) >= 23);
    await sleep(20);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    return run;
  };
  it("a dump at MIDI IN: counted, saved, in the list, and all is shut again", async () => {
    const r = await rig(), run = caught(r);
    await until(() => r.t.doing === "got");
    expect(r.t.got).toMatchObject({ messages: 24, bytes: 9792, damage: 0 });
    expect([...r.d.card.keys()].some((k) => /DUMP/.test(k))).toBe(false);
    await r.t.save();
    await (await run);
    expect(r.t.said).toMatchObject({ bad: false, text: expect.stringContaining("Saved on the card as DUMP001.SYX: 24 messages, 9,792 bytes") });
    clean(r);
    expect(shelf(r.m).files?.map((f) => f.name)).toContain("DUMP001.SYX");
    expect(sysexFiles.inspect(r.d.card.get("/SYX/DUMP001.SYX")!)).toMatchObject({ whole: true });
    expect(r.calls()).toEqual(["listen1", "listenStop", "save"]);
    // and out again
    await r.t.send(file(r.d, "DUMP001.SYX"), 1);
    expect(r.t.said?.text).toContain("DUMP001.SYX was sent");
    clean(r);
  });
  it("over USB nothing of the page gets into the dump: keys are refused meanwhile, the panel is still read", async () => {
    const r = await rig(), run = r.t.listen(2);
    await until(() => r.t.got?.state === PAGE.listening && r.u.session.busy.holds("controls"));
    r.d.dump({ at: 2 });
    await until(() => r.t.got?.bytes);
    await expect(r.u.press("live")).rejects.toThrow(/listening for a dump/);
    await expect(r.u.touch(1, 1)).rejects.toThrow();
    await r.u.readScreen();
    await until(() => (r.t.got?.messages ?? 0) === 24);
    expect(r.t.got!.asides).toBeGreaterThan(0);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    await r.t.save();
    await run;
    expect(r.t.said?.text).toContain("DUMP001.SYX");
    clean(r);
  });
  it("a damaged one: said while it comes, saved as .BAD, never sent", async () => {
    const r = await rig(), run = caught(r, 1, true);
    await until(() => r.t.doing === "got");
    expect(r.t.got?.damage).toBe(4);
    await r.t.save();
    await (await run);
    expect(r.t.said).toMatchObject({ bad: true, text: expect.stringMatching(/Saved as DUMP001\.BAD.*cut off.*never sends/) });
    clean(r);
    expect(shelf(r.m).files?.map((f) => f.name)).toContain("DUMP001.BAD");
    await r.t.send(file(r.d, "DUMP001.BAD"), 1);
    expect(r.calls()).not.toContain("send1");
  });
  it("a full card, then no card, then room: the dump stays, and the third try saves it", async () => {
    const r = await rig(), run = caught(r);
    await until(() => r.t.doing === "got");
    r.d.faults.cardRoom = 100;
    await r.t.save();
    await until(() => r.t.said?.text.includes("the card is full"));
    expect([r.t.doing, r.t.waiting]).toEqual(["got", false]);
    r.d.faults.cardOut = true;
    await r.t.save();
    await until(() => r.t.said?.text.includes("there is no card"));
    r.d.faults.cardOut = false;
    r.d.faults.cardRoom = 1e6;
    await r.t.save();
    await (await run);
    expect(r.t.said).toMatchObject({ bad: false });
    expect(r.calls().filter((c) => c === "save")).toHaveLength(3);
    clean(r);
  });
  it("thrown away; and nothing came at all", async () => {
    const r = await rig(), run = caught(r);
    await until(() => r.t.doing === "got");
    await r.t.throwAway();
    await (await run);
    expect(r.t.said?.text).toBe("The dump was thrown away. Nothing was saved.");
    clean(r);
    const none = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    await r.t.stop();
    await none;
    expect(r.t.said?.text).toBe("Stopped. Nothing had come in.");
    clean(r);
  });
  it("lost answers to LISTEN, STOP and SAVE: each goes out once, and the status says the rest", async () => {
    const r = await rig();
    for (const e of ["listen", "listenStop", "save"]) lose(r, e);
    const run = caught(r);
    await until(() => r.t.doing === "got", 8000);
    await sleep(60);
    await r.t.save();
    await (await run);
    expect(r.calls()).toEqual(["listen1", "listenStop", "save"]);
    expect(r.t.said?.text).toContain("Saved on the card as DUMP001.SYX");
    expect(r.d.mistakes).toEqual([]);
  }, 20_000);
  it("somebody at the unit does it all with its own keys, and the page says what became of it", async () => {
    const r = await rig(), run = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.hand("play", "press"); // swallowed
    r.d.dump();
    await until(() => r.t.got?.messages === 24);
    r.d.hand("stop", "press");
    await until(() => r.t.doing === "got");
    r.d.hand("enc", "press");
    await run;
    expect(r.t.said?.text).toContain("Saved on the card as DUMP001.SYX");
    expect(r.u.state?.playing).toBe(false);
    clean(r);
  });
});

describe("accidents", () => {
  /** pad 2 on the unit: it listens, and a dump comes in */
  const byHand = async (r: Rig, stop = true) => {
    r.d.hand("second", "down"), r.d.hand("time", "press"), r.d.hand("second", "up");
    r.d.hand("pad2", "press");
    await sleep(10);
    r.d.dump();
    await sleep(120);
    if (stop) r.d.hand("stop", "press");
  };
  it("a page that comes when a dump waits says so, and can save it or throw it away", async () => {
    for (const how of ["save", "throwAway"] as const) {
      const a = await rig();
      await byHand(a);
      // the same unit, a new page
      const b = new Traffic(a.m, FAST);
      await until(() => b.doing === "got");
      expect([b.found, b.got?.messages, isTraffic(busy(a)!)]).toEqual(["there", 24, true]);
      await b[how]();
      await until(() => b.doing === "");
      expect(b.said?.text).toContain(how === "save" ? "Saved on the card as DUMP001.SYX" : "thrown away");
      expect(a.up()).toBe(false); // the page had a hand in it: so it also puts the display back
      expect(a.d.mistakes).toEqual([]);
    }
  });
  it("with an unsaved dump that came over USB the unit is known again without a call it couldn't answer", async () => {
    const r = await rig();
    const run = r.t.listen(2);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.dump({ at: 2 });
    await until(() => r.t.got?.bytes);
    const n = r.heard.length;
    await r.u.connect(); // as at a new connection, in the middle of it
    expect(r.heard.slice(n).filter((x) => x.op !== "peek")).toEqual([]);
    expect(r.u.info).toMatchObject({ version: "4.03-M6", hardware: 0 });
    await r.t.stop();
    await until(() => r.t.doing === "got");
    await r.t.throwAway();
    await run;
    clean(r);
  });
  it("somebody opens the page on the unit and leaves it: the page says so and can close it", async () => {
    const r = await rig();
    r.d.hand("second", "down"), r.d.hand("time", "press"), r.d.hand("second", "up");
    r.d.hand("pad1", "press");
    await until(() => r.t.doing === "open");
    expect([r.t.found, busy(r)]).toEqual(["there", null]);
    await r.t.close();
    clean(r);
  });
  it("silent for long, then back: it goes on from what the unit says", async () => {
    const r = await rig(), run = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.dump();
    r.d.faults.silent = true;
    await run;
    expect([r.t.doing, busy(r), r.t.said?.bad]).toEqual(["", null, true]);
    expect(r.t.said?.text).toMatch(/stopped answering/);
    r.d.faults.silent = false;
    await until(() => r.t.doing === "listening", 8000);
    expect([r.t.got?.messages, r.t.found]).toEqual([24, "back"]); // this page did begin it
    await r.t.stop();
    await until(() => r.t.doing === "got");
    await r.t.throwAway();
    await until(() => r.t.doing === "");
    clean(r);
  }, 20_000);
  it("somebody presses pad 2 just as SEND or LISTEN is asked for: that dump stays, and can be saved", async () => {
    for (const which of ["send", "listen"] as const) {
      const r = await rig(), send = r.d.send.bind(r.d);
      let first = true;
      r.d.send = (raw, when) => {
        const x = decode(raw);
        if (first && x?.op === "call" && x.target === r.u.memory.pages?.entries[which]) {
          first = false;
          r.d.hand("pad2", "press");
          setTimeout(() => r.d.dump(), 10);
        }
        send(raw, when);
      };
      await (which === "send" ? r.t.send(file(r.d, "TUNINGS.SYX"), 1) : r.t.listen(1));
      expect([r.t.doing, r.t.found, r.up()], which).toEqual(["listening", "there", true]);
      expect(r.t.said?.text).toBe(`${which === "send" ? "TUNINGS.SYX was not sent" : "This page doesn't listen"}: somebody began something else on the Pyramid itself.`);
      await until(() => r.t.got?.messages === 24);
      await sleep(150); // longer than the pause in which a second STOP does nothing
      expect(r.t.got?.state).toBe(PAGE.listening);
      await r.t.stop();
      await until(() => r.t.doing === "got");
      await r.t.save();
      await until(() => r.t.doing === "");
      expect(r.t.said?.text).toContain("Saved on the card as DUMP001.SYX: 24 messages");
      await until(() => !busy(r)); // the list is read again
      clean(r);
    }
  }, 20_000);
  it("somebody clicks for another dump while the page closes the one before: nothing is thrown away", async () => {
    const r = await rig(), run = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.dump();
    await until(() => r.t.got?.messages === 24);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    let again = false;
    r.t.subscribe(() => {
      if (r.t.doing !== "closing" || again) return;
      again = true;
      r.d.hand("enc", "press");
      setTimeout(() => r.d.dump(), 5);
    });
    await r.t.save();
    await run;
    expect([r.t.doing, r.t.found]).toEqual(["listening", "there"]);
    expect(r.t.said?.text).toContain("DUMP001.SYX");
    await until(() => r.t.got?.messages === 24);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    await r.t.save();
    await until(() => r.t.doing === "");
    expect([...r.d.card.keys()].filter((k) => /DUMP/.test(k))).toEqual(["/SYX/DUMP001.SYX", "/SYX/DUMP002.SYX"]);
    await until(() => !busy(r));
    clean(r);
  }, 20_000);
  it("a click while the unit is silent: said that it didn't arrive, nothing thrown away, and the next one works", async () => {
    for (const which of ["stop", "save", "throwAway"] as const) {
      const r = await rig("4.03-M6", undefined, {});
      (r.t as unknown as { times: { lost: number } }).times.lost = 6000;
      const run = r.t.listen(1);
      await until(() => r.t.got?.state === PAGE.listening);
      r.d.dump();
      await until(() => r.t.got?.messages === 24);
      if (which !== "stop") {
        await r.t.stop();
        await until(() => r.t.doing === "got");
      }
      const calls = r.calls().length;
      r.d.faults.silent = true;
      await sleep(2600); // so long that the page asks anew who it is
      const click = r.t[which]();
      setTimeout(() => (r.d.faults.silent = false), 50);
      await click;
      await until(() => r.u.info);
      if (r.calls().length === calls) { // it never went out
        expect(r.t.said?.text, which).toMatch(/click didn't reach it/);
        expect([r.t.waiting, r.t.doing]).toEqual([false, which === "stop" ? "listening" : "got"]);
        await r.t[which]();
      }
      expect(r.calls().length, which).toBe(calls + 1);
      if (which === "stop") {
        await until(() => r.t.doing === "got");
        await r.t.throwAway();
      }
      await run;
      expect(r.t.said?.text).toMatch(which === "save" ? /DUMP001\.SYX/ : /^The dump was thrown away\. /);
      clean(r);
    }
  }, 40_000);
  it("a dump that doesn't fit ends by itself, and nobody is told to repeat it", async () => {
    const r = await rig(), run = r.t.listen(1), one = file(r.d, "TUNINGS.SYX").size;
    await until(() => r.t.got?.state === PAGE.listening);
    const large = new Uint8Array(one * 15), whole = r.d.card.get("/SYX/TUNINGS.SYX")!;
    for (let i = 0; i < 15; i++) large.set(whole, i * one);
    (r.d as unknown as { pages: { dump(at: number, b: Uint8Array, t: number): boolean } }).pages.dump(1, large, performance.now());
    await until(() => r.t.doing === "got");
    expect(r.t.got!.damage & 16).toBe(16);
    await r.t.save();
    await run;
    expect(r.t.said?.text).toMatch(/DUMP001\.BAD.*larger than what fits.*in parts/);
    expect(r.t.said?.text).not.toMatch(/repeat the dump/);
    clean(r);
  }, 20_000);
  it("the log says how it ended, not only that the unit will try", async () => {
    const r = await rig(), run = r.t.listen(1), lines = () => r.u.log.entries.map((e) => e.text);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.dump();
    await until(() => r.t.got?.messages === 24);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    r.d.faults.cardRoom = 100;
    await r.t.save();
    await until(() => r.t.said?.text.includes("full"));
    r.d.faults.cardOut = true;
    await r.t.save();
    await until(() => r.t.said?.text.includes("no card"));
    r.d.faults.cardOut = false;
    r.d.faults.cardRoom = 1e6;
    await r.t.save();
    await run;
    expect(lines()).toContain("it will: save the dump on the card");
    expect(lines().filter((l) => /^the dump was/.test(l))).toEqual(["the dump was not saved: the card is full", "the dump was not saved: there is no card in the Pyramid", "the dump was saved as DUMP001.SYX"]);
    expect(lines().join()).not.toContain("done: save");
    await r.t.send(file(r.d, "TUNINGS.SYX"), 1);
    expect(lines()).toContain("it will: send that file out of MIDI A");
    expect(lines().filter((l) => /^the file was sent out/.test(l))).toHaveLength(1);
  }, 20_000);
  it("switched off with the dump in it: the page says that it is gone", async () => {
    const r = await rig(), run = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    r.d.dump();
    await until(() => r.t.got?.bytes);
    r.d.switchOff();
    await run;
    await sleep(2100); // long enough for the page to ask anew who it is
    r.d.switchOn();
    await until(() => r.t.said?.text.includes("switched off and on"), 8000);
    await until(() => !r.t.doing, 500); // the words come first; then it shuts what it showed
    expect(r.t.said?.text).toContain("switched off and on");
    clean(r);
  }, 20_000);
  it("no card work and no second job meanwhile; and it isn't remembered as card work that was cut off", async () => {
    const kept = new Map<string, string>();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    const r = await rig("4.03-M6", undefined, { store }), run = r.t.listen(1);
    await until(() => r.t.got?.state === PAGE.listening);
    await shelf(r.m).refresh();
    expect(shelf(r.m).said?.text).toMatch(/Wait until this has ended: The Pyramid is listening/);
    await r.t.send(file(r.d, "TUNING.SYX"), 1);
    expect(r.calls()).toEqual(["listen1"]);
    expect(kept.has(KEEPS.job)).toBe(false);
    await r.t.stop();
    await run;
    clean(r);
  });
});

describe("taking a file off the card while the Pyramid is at SysEx itself", () => {
  /** A file whose copy is kept already: only the last click is missing. */
  const ready = async (r: Rig, name = "TUNINGS.SYX") => {
    const s = new Shelf(r.m, () => undefined, async () => "given");
    await s.refresh();
    s.ask(s.files?.find((f) => f.name === name) ?? null);
    await s.copy();
    await s.keepCopy();
    expect(s.asking?.given).toBe("given");
    return s;
  };
  const there = (r: Rig) => r.d.card.has("/SYX/TUNINGS.SYX");
  it("it is being sent, a dump is listened for, or one isn't saved yet: refused, with the reason; afterwards the same click does it", async () => {
    const r = await rig(), s = await ready(r);
    const refused = async (why: RegExp) => {
      expect(s.closed).toMatch(why);
      await s.remove();
      expect([there(r), s.said?.bad, s.asking?.given]).toEqual([true, true, "given"]);
      expect(s.said?.text).toMatch(why);
    };
    const run = r.t.send(file(r.d, "TUNINGS.SYX"), 1);
    await refused(/Opening|sending/);
    await until(() => (r.t.sent?.messages ?? 0) > 1);
    await refused(/sending a SysEx file/);
    await run;
    expect(r.t.said).toMatchObject({ bad: false });
    const listens = r.t.listen(1);
    await until(() => r.t.doing === "listening");
    await refused(/listening for a dump/);
    r.d.dump();
    await until(() => (r.t.got?.messages ?? 0) > 2);
    await r.t.stop();
    await until(() => r.t.doing === "got");
    await refused(/isn't saved yet/);
    await r.t.throwAway();
    await listens;
    clean(r);
    await s.remove();
    expect([there(r), s.said?.bad]).toEqual([false, false]);
    clean(r);
  });
  it("the Pyramid's own SysEx page is up: refused, and what to do is said", async () => {
    const r = await rig(), s = await ready(r);
    r.d.hand("second", "down"), r.d.hand("time", "press"), r.d.hand("second", "up");
    r.d.hand("pad1", "press");
    await s.remove();
    expect([there(r), s.said]).toEqual([true, { bad: true, text: expect.stringMatching(/SAVE\/LOAD is open on the Pyramid: press LIVE on it/) }]);
    expect(r.d.mistakes).toEqual([]);
    r.d.hand("stop", "press"), r.d.hand("live", "press");
    await until(() => !r.up());
    await s.remove();
    expect([there(r), s.said?.bad]).toEqual([false, false]);
  });
  it("switched off and on in the middle: nothing is removed on a guess, and the page says how it stands", async () => {
    const r = await rig(), s = await ready(r), send = r.d.send.bind(r.d);
    let n = 0;
    r.d.send = (raw, when) => {
      if (++n === 58) (r.d.switchOff(), setTimeout(() => r.d.switchOn(), 2000)); // a question; it takes a while to start
      send(raw, when);
    };
    await s.remove();
    expect([there(r), s.said, r.d.mistakes]).toEqual([true, { bad: true, text: expect.stringMatching(/switched off and on|stopped answering/) }, []]);
    r.d.send = send;
    await until(() => r.u.info && !s.closed);
    await s.remove();
    expect([there(r), s.said?.bad, r.d.mistakes]).toEqual([false, false, []]);
  }, 30_000);
});
