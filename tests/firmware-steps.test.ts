/** The way there and back as a visitor goes it, on the demo's files. */
import { beforeAll, describe, expect, it } from "vitest";
import { CardError, featuresOf, type Installer, type UnitInfo } from "../src/contracts.js";
import { demoPatch, demoPatcher, demoStock, Journey, LIMITS, newJourney, SHOWS, stepsOf, TRIED, TROUBLES, waysFor, type Route, type Via } from "../src/firmware/index.js";

const stock = demoStock();
let ours: Uint8Array;
beforeAll(async () => void (ours = await demoPatcher.build(stock, demoPatch)));
const tickAll = (j: Journey) => {
  for (const t of j.step.ticks ?? []) j.tick(t.id, true);
  if (j.step.oneOf) j.tick(j.step.oneOf[0]!.id, true);
};
const walkTo = async (j: Journey, id: string) => {
  while (j.at !== id) {
    tickAll(j);
    if (j.at === "file") await j.pick(stock);
    if (j.at === "put") j.via === "usb" ? await j.putOnCard() : (j.didSave(), j.look("PyraOs.bin", j.toSave()!.bytes));
    tickAll(j);
    if (j.at === "flash") j.say(j.wants);
    if (j.at === "ask") j.answered(j.wants === "ours" ? "4.03-M6" : null);
    if (!j.next()) throw new Error(`stuck at ${j.at}: ${j.missing(j.at)}`);
  }
};
const WAYS: [Route, Via][] = [["install", "reader"], ["update", "usb"], ["back", "reader"], ["back", "usb"], ["recover", "reader"]];
const good: Installer = { putOnCard: async () => {} };
const info = (version: string): UnitInfo => ({ version, features: featuresOf(version), hardware: 0x84 });

describe("the words", () => {
  it("answer every row", () => {
    const rows = new Set(WAYS.flatMap(([r, v]) => stepsOf(r, v)!.flatMap((s) => s.rows)));
    for (const r of ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "W4", "R1", "R2", "R3", "R4"]) expect(rows, r).toContain(r);
    for (const r of ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"]) expect(new Set(stepsOf("install", "reader")!.flatMap((s) => s.rows)), r).toContain(r);
  });
  it("say what an owner has to know", () => {
    const all = (r: Route, v: Via) => JSON.stringify(stepsOf(r, v));
    for (const w of ["card reader", "FAT32", "exactly PyraOs.bin", "big encoder", "off and on once more", "MISC", "SAVE SETTINGS", "RESET SETTINGS", "BACKUP folder", "MK2 and MK3", SHOWS.ours.name, "Nothing is uploaded"]) expect(all("install", "reader"), w).toContain(w);
    expect(all("back", "reader")).toContain("4 GB");
    expect(all("update", "usb")).toContain("hang until it is switched off");
    for (const [r, v] of WAYS) {
      expect(all(r, v), `${r} ${v}`).toMatch(/Every firmware update erases the saved SETTINGS.*tuning of the CV outputs/);
      expect(all(r, v), `${r} ${v}`).toMatch(/voltmeter/);
      if (r !== "recover") expect(stepsOf(r, v)!.flatMap((s) => s.ticks ?? []).some((t) => /I have noted my settings/.test(t.text)), `${r} ${v}`).toBe(true);
    }
    expect(LIMITS[0]!.text).toContain("don't press SAVE again");
    expect(LIMITS[1]!.text).toContain("load again and don't save");
  });
  it("carry the label on every way that our own unit has not gone", () => {
    for (const [r, v] of WAYS) expect(newJourney(r, v, false).label, r).toBe(r === "back" ? null : "UNTESTED ON A UNIT"); // as tried.ts has it
    expect(TRIED).toEqual({ install: "untested", update: "untested", back: "unit", recover: "untested" });
    for (const [r, v] of WAYS) expect(JSON.stringify(stepsOf(r, v)), r).toContain("at your own risk");
  });
  it("have each trouble once, with something to try", () => {
    expect(new Set(TROUBLES.map((t) => t.id)).size).toBe(TROUBLES.length);
    for (const t of TROUBLES) expect(t.try.length, t.id).toBeGreaterThan(0);
    expect(TROUBLES.filter((t) => t.start).length).toBeGreaterThan(3);
  });
});

describe("which ways", () => {
  const ways = (i: UnitInfo | null) => waysFor(i).map((w) => `${w.route} ${w.via}`);
  it("depends on what answers", () => {
    expect(ways(null)).toEqual(["install reader", "back reader", "recover reader"]);
    expect(ways(info("4.03-M3"))).toEqual(["update usb", "back usb", "back reader", "recover reader"]);
    for (const v of ["4.03-M4", "4.03-M5"]) expect(ways(info(v))).toEqual(["update usb", "back usb", "back reader", "recover reader"]);
    expect(ways(info("4.03-M6"))).toEqual(["back usb", "back reader", "recover reader"]); // it has the newest
    expect(ways(info("4.03-M9"))).toEqual(["back reader", "recover reader"]);
    for (const i of [null, info("4.03-M3"), info("4.03-M4"), info("4.03-M6"), info("x")]) for (const w of waysFor(i)) expect(stepsOf(w.route, w.via)).not.toBeNull();
    expect(() => newJourney("install", "usb", true)).toThrow();
    expect(() => newJourney("recover", "usb", true)).toThrow();
  });
});

describe("the steps", () => {
  it("all lead to the end, there and back", async () => {
    for (const [r, v] of WAYS) {
      const j = newJourney(r, v, true);
      j.useInstaller(good);
      await walkTo(j, j.steps[j.steps.length - 1]!.id);
      expect(j.verdict().done, `${r} ${v}`).toBe(true);
    }
  });
  it("can't be passed over", () => {
    for (const [r, v] of WAYS) {
      const j = newJourney(r, v, true);
      expect(j.next()).toBe(false);
      for (const s of j.steps.slice(1)) expect(j.go(s.id), `${r} ${s.id}`).toBe(false);
    }
  });
  it("the finished file is given only when all before it is done, and is the checked one", async () => {
    const j = newJourney("install", "reader", true);
    await j.pick(stock); // the page may not even show this yet
    expect(j.toSave()).toBeNull();
    await walkTo(j, "put");
    const f = j.toSave()!;
    expect(f.name).toBe("PyraOs.bin");
    expect(Buffer.from(f.bytes).equals(Buffer.from(ours))).toBe(true);
    f.bytes.fill(0);
    expect(j.toSave()!.bytes[0]).toBe(ours[0]);
    j.tick("risk", false);
    expect(j.toSave()).toBeNull();
  });
  it("back isn't offered the file before the 4 GB question is answered", async () => {
    const j = newJourney("back", "reader", true);
    await j.pick(stock);
    j.tick("copied", true), j.tick("noted", true), j.tick("risk", true), j.tick("low", true);
    expect(j.toSave()).toBeNull();
    j.tick("under4gb", true);
    expect(Buffer.from(j.toSave()!.bytes).equals(Buffer.from(stock))).toBe(true);
  });
  it("a wrong file is refused with the reason, and what followed is forgotten", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "flash");
    await j.pick(Uint8Array.of(1));
    expect(j.file).toMatchObject({ is: "bad", why: expect.stringContaining("isn't PyraOS 4.03") });
    expect(j.toSave()).toBeNull();
    expect(j.open("flash")).toBe(false);
    await j.pick(ours); // ours, made before: good as it is
    expect(j.file).toMatchObject({ is: "ready", what: "ours" });
    const b = newJourney("back", "reader", true);
    await b.pick(ours);
    expect(b.file).toMatchObject({ is: "bad", why: expect.stringContaining("our own 4.03-M6") });
  });
  it("of two files chosen quickly, the second counts", async () => {
    const j = newJourney("install", "reader", true);
    const one = j.pick(stock), two = j.pick(Uint8Array.of(1));
    await Promise.all([one, two]);
    expect(j.file.is).toBe("bad");
  });
  it("looks at the file on the card: whole, and its name", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "put");
    j.didSave();
    tickAll(j);
    for (const [name, bytes, say] of [["PyraOs(1).bin", ours, "called PyraOs(1).bin"], ["PyraOs.bin", ours.subarray(0, 100), "isn't whole"], ["PyraOs.bin", new Uint8Array(ours.length + 1), "another file"]] as const) {
      j.look(name, bytes);
      expect(j.looked).toMatchObject({ good: false, say: expect.stringContaining(say) });
      expect(j.next()).toBe(false);
    }
    j.look("PyraOs.bin", ours);
    expect(j.next()).toBe(true);
  });
  it("isn't passed on the owner's tick alone: the page looks, or the owner says that it can't", async () => {
    const k = newJourney("install", "reader", true);
    await walkTo(k, "put");
    k.didSave();
    tickAll(k);
    const look = "Let the page look at the file on the card";
    expect([k.next(), k.missing("put"), k.saved]).toEqual([false, [look], "given"]);
    k.sawMyself(true);
    expect(k.missing("put")).toEqual([]);
    k.look("PyraOs (1).bin", ours); // what the page has seen counts for more
    expect(k.next()).toBe(false);
    k.didSave("saved"); // saved again: looked at anew
    expect([k.missing("put"), k.saved]).toEqual([[look], "saved"]);
    k.sawMyself(true);
    expect(k.next()).toBe(true);
  });
  it("with a card reader the owner says where the file will lie, before the file is given; over USB the page measures and asks nothing", () => {
    for (const [r, v] of WAYS) {
      const steps = stepsOf(r, v)!, put = steps.findIndex((s) => s.id === "put");
      const asked = steps.findIndex((s) => s.ticks?.some((t) => t.id === "low")), little = steps.findIndex((s) => s.ticks?.some((t) => t.id === "under4gb"));
      if (v === "usb") expect([asked, little], `${r} ${v}`).toEqual([-1, -1]);
      else {
        expect(asked >= 0 && asked < put, `${r} ${v}`).toBe(true);
        expect(steps[asked]!.text.join(" ")).toMatch(/power-on reads right only in the first 4 GB.*whatever firmware is on.*format it \(FAT32\)/);
        expect(little >= 0, r).toBe(r !== "install"); // Squarp's firmware needs all of it low
        if (little >= 0) expect([steps[little]!.mac, steps[little]!.windows].every((w) => w?.includes("Used"))).toBe(true);
      }
    }
  });
  it("one answer about the backup is needed, and the two exclude each other", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "backup");
    expect(j.next()).toBe(false);
    j.tick("low", true), j.tick("copied", true), j.tick("nothing", true);
    expect([j.ticked("copied"), j.ticked("nothing")]).toEqual([false, true]);
    expect(j.next()).toBe(true);
  });
});

describe("over USB", () => {
  const at = async (installer: Installer | null) => {
    const j = newJourney("update", "usb", true);
    j.useInstaller(installer);
    await walkTo(j, "put");
    return j;
  };
  it("sends our file, shows progress, and holds the page meanwhile", async () => {
    let end = () => {}, got: Uint8Array | null = null;
    const j = await at({ putOnCard: (b, keep, o) => new Promise((ok) => ((got = b), expect(keep).toBe("/PyraOs-old.bin"), o?.progress?.({ doing: "Writing", done: 1, total: 2 }), (end = ok))) });
    const p = j.putOnCard();
    expect(j.running).toBe(true);
    expect(j.put).toMatchObject({ is: "running", progress: { done: 1 } });
    expect(Buffer.from(got!).equals(Buffer.from(ours))).toBe(true);
    expect(j.next() || j.back()).toBe(false);
    await j.pick(Uint8Array.of(1)); // refused while it runs
    expect(j.file.is).toBe("ready");
    end();
    await p;
    expect(j.put.is).toBe("done");
    expect(j.next()).toBe(true);
    expect(j.toSave()).toBeNull();
  });
  it("takes the next name when the old file's is taken, and gives up on other faults", async () => {
    const names: string[] = [];
    const j = await at({ putOnCard: async (_b, keep) => void (names.push(keep), await (names.length < 3 ? Promise.reject(new CardError("exists", "taken")) : null)) });
    await j.putOnCard();
    expect(names).toEqual(["/PyraOs-old.bin", "/PyraOs-old2.bin", "/PyraOs-old3.bin"]);
    let n = 0;
    const k = await at({ putOnCard: async () => { n++; throw new CardError("lost", "gone", ["PyraOs.new"]); } });
    await k.putOnCard();
    expect(n).toBe(1);
    expect(k.put).toEqual({ is: "failed", why: "gone", left: ["PyraOs.new"], stopped: false });
    expect(k.next()).toBe(false);
  });
  it("can be stopped, and needs a unit", async () => {
    const j = await at({ putOnCard: (_b, _k, o) => new Promise((_ok, no) => o!.signal!.addEventListener("abort", () => no(new CardError("stopped", "Stopped")))) });
    const p = j.putOnCard();
    j.stop();
    await p;
    expect(j.put).toMatchObject({ is: "failed", stopped: true });
    const k = await at(null);
    await k.putOnCard();
    expect(k.put).toMatchObject({ is: "failed", why: "Connect the Pyramid first." });
  });
});

describe("did it take", () => {
  const asked = async (route: Route, shows: Parameters<Journey["say"]>[0], version: string | null | undefined) => {
    const j = newJourney(route, "reader", true);
    await walkTo(j, "flash");
    j.say(shows);
    if (version !== undefined) j.answered(version);
    return j.verdict();
  };
  it("needs the display and the answer, both", async () => {
    expect((await asked("install", "ours", "4.03-M6")).done).toBe(true);
    expect((await asked("install", "ours", undefined)).done).toBe(false);
    expect(await asked("install", "ours", null)).toMatchObject({ done: false, troubles: ["off-on", "no-answer"] });
    for (const v of ["4.03-M3", "4.03-M4", "4.03-M5"]) expect(await asked("install", "ours", v), v).toMatchObject({ done: false, troubles: ["still-old"] });
    expect((await asked("install", "older", "4.03-M6")).say).toContain("two Pyramids");
    expect((await asked("install", "stock", null)).troubles[0]).toBe("still-old");
    expect((await asked("install", null, "4.03-M6")).done).toBe(false);
  });
  it("going back: the display is enough, an answer is a sign that it isn't gone", async () => {
    expect((await asked("back", "stock", undefined)).done).toBe(true);
    expect((await asked("back", "stock", null)).done).toBe(true);
    expect((await asked("back", "stock", "4.03-M4")).done).toBe(false);
    expect((await asked("back", "ours", null)).done).toBe(false);
  });
  it("what the start-up shows leads to its row", async () => {
    for (const s of ["ready-to-jump", "no-file", "write-error", "dark"] as const) {
      const v = await asked("recover", s, undefined);
      expect(v.done).toBe(false);
      expect(v.troubles[0]).toBe(s);
      expect(v.say.includes("didn't go in"), s).toBe(s === "no-file" || s === "write-error"); // a program that is on and doesn't start looks the same as none
      for (const t of v.troubles) expect(TROUBLES.some((x) => x.id === t)).toBe(true);
    }
  });
});
