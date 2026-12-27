/** The way there and back as a visitor goes it, on the demo's files. */
import { FakeFolder } from "jtx-panel-kit/testing/fakefolder";
import { readdirSync, readFileSync } from "node:fs";
import { keepWalk } from "jtx-panel-kit/install/walk";
import { beforeAll, describe, expect, it } from "vitest";
import { CardError, featuresOf, type Installer, type UnitInfo } from "../src/contracts.js";
import { putInFolder } from "../src/firmware/cardfolder.js";
import { folderOf } from "../src/firmware/democard.js";
import { STARTS } from "../src/firmware/guide.js";
import { forgetKept, KEPT, readKept } from "../src/firmware/kept.js";
import { demoPatch, demoPatcher, demoStock, Journey, LIMITS, newJourney, SHOWS, stepsOf, triedOf, TROUBLES, waysFor, type Route, type Via } from "../src/firmware/index.js";
import { TRIALS, type Trial } from "../src/tried.js";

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
    for (const [r, v] of WAYS) expect(newJourney(r, v, false).label, `${r} ${v}`).toBe("UNTESTED ON A UNIT"); // as tried.ts has it: also back over USB, since the card work under it was changed
    expect(new Set(WAYS.map(([r, v]) => triedOf(r, v)))).toEqual(new Set(["untested"]));
    // no way says that our own unit has gone it, but the one that it has
    const says = (r: Route, v: Via) => stepsOf(r, v)!.flatMap((s) => s.text).filter((t) => /We have taken our own Pyramid/.test(t));
    expect(says("back", "usb")).toEqual([expect.stringMatching(/from our 4\.03-M4 .*over USB as here; not yet from a later version/)]);
    expect(says("back", "reader")).toEqual([expect.stringMatching(/over USB only\. With a card reader, as here, .*not yet on a Pyramid/)]);
    for (const [r, v] of [["install", "reader"], ["update", "usb"], ["recover", "reader"]] as const) expect(says(r, v), r).toEqual([]);
    expect(JSON.stringify(stepsOf("install", "reader"))).toContain("we went back from it over USB");
    for (const [r, v] of WAYS) expect(JSON.stringify(stepsOf(r, v)), r).toContain("at your own risk");
  });
  it("have each trouble once, with something to try", () => {
    expect(new Set(TROUBLES.map((t) => t.id)).size).toBe(TROUBLES.length);
    for (const t of TROUBLES) expect(t.try.length, t.id).toBeGreaterThan(0);
    expect(TROUBLES.filter((t) => t.start).length).toBeGreaterThan(3);
    expect([...STARTS].sort()).toEqual(TROUBLES.filter((t) => t.start).map((t) => t.id).sort());
    expect(STARTS.slice(0, 2)).toEqual(["dark", "ready-to-jump"]);
  });
  it("USB goes on before the photos are taken, and is ON afterwards whatever they show", () => {
    const list = stepsOf("install", "reader")!.find((s) => s.id === "usb")!.list!, after = stepsOf("install", "reader")!.find((s) => s.id === "flash")!.list!;
    expect(list.findIndex((t) => t.includes("photos"))).toBeGreaterThan(list.findIndex((t) => t.includes("USB to ON")));
    expect(after.findIndex((t) => /MISC > USB to ON whatever they show/.test(t))).toBe(after.length - 2);
    expect(after[after.length - 1]).toMatch(/switch off and on once more/);
  });
});

describe("formatting a card erases what is on it", () => {
  /** Tells somebody to format, or how to. Not: "If you formatted the card", "I have formatted it". */
  const TELLS = /\bformat (it|this|that|the|a|an|your|one)\b|\bto format\b|\bpress Erase\b|\bfreshly formatted\b/i, COPY = /\bcop(y|ied)\b/i;
  const lacks = (t: string) => { const at = t.search(TELLS); return at >= 0 && !COPY.test(t.slice(0, at)); };
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  /** what the table of what was tried reports, and doesn't tell anybody to do */
  const reports = Object.values<Trial>(TRIALS).map((t) => t.how);
  const without = (t: string) => reports.reduce((s, h) => s.replaceAll(h, ""), t);
  it("the look finds what it is for", () => {
    for (const t of ["Format the card as FAT32, or try another one.", "To format: open Disk Utility", "with it on a freshly formatted card", "format a larger card first, then copy"]) expect(lacks(t), t).toBe(true);
    for (const t of ["Copy the card, format it (FAT32)", "If you formatted the card, copy the rest back now", "I have formatted it, and nothing is on it yet"]) expect(lacks(t), t).toBe(false);
  });
  it("every step, trouble and limit that tells somebody to do it names the copy before", () => {
    const words = [
      ...WAYS.flatMap(([r, v]) => stepsOf(r, v)!.flatMap((s) => [...s.text, ...(s.list ?? []), ...(s.byHand ?? []), s.handText ?? "", s.mac ?? "", s.windows ?? "", ...(s.more?.text ?? [])])),
      ...TROUBLES.flatMap((t) => t.try), ...LIMITS.map((l) => l.text),
    ];
    expect(words.filter((t) => TELLS.test(t)).length).toBeGreaterThan(10);
    expect(words.filter(lacks)).toEqual([]);
    expect(stepsOf("recover", "reader")![0]!.text.join(" ")).toMatch(/Copy the card before you format it: that erases your projects/);
  });
  it("and so does every line of the page's source, of INSTALL.md and of the README", () => {
    const src = readdirSync(new URL("../src", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/${f}`);
    expect(src).toContain("src/views/Help.tsx");
    for (const f of [...src, "INSTALL.md", "README.md", "index.html"]) for (const line of without(read(f)).split("\n")) if (!/^\s*(\/\/|\/?\*)/.test(line)) expect(lacks(line), `${f}: ${line.slice(0, 200)}`).toBe(false);
  });
  it("on Windows a card over 32 GB has a way on that needs no tool", () => {
    const w = stepsOf("install", "reader")!.find((s) => s.id === "ready")!.windows!;
    expect(w).toMatch(/more than 32 GB Windows may not offer FAT32.*another card, of 4 GB or less/);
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
    j.tick("copied", true), j.tick("noted", true), j.tick("risk", true), j.tick("fresh", true);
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
  it("Squarp's own file on the card is called that, and not half of ours", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "put");
    j.look("PyraOs.bin", stock);
    expect(j.looked).toMatchObject({ good: false, say: expect.stringMatching(/Squarp's own file, not the finished one.*PyraOs \(1\)\.bin/) });
    j.look("PyraOs-stock.bin", stock);
    expect(j.looked).toMatchObject({ good: false, say: expect.stringContaining("your way back") });
    expect(j.next()).toBe(false);
  });
  it("by hand both files are given out; Squarp's only where ours was made from it", async () => {
    const j = newJourney("install", "reader", true);
    await j.pick(stock);
    expect(j.stockToSave()).toBeNull(); // what comes before isn't done
    await walkTo(j, "put");
    expect(j.stockToSave()!.name).toBe("PyraOs-stock.bin");
    expect(Buffer.from(j.stockToSave()!.bytes).equals(Buffer.from(stock))).toBe(true);
    await j.pick(ours);
    expect([j.toSave()?.name, j.stockToSave()]).toEqual(["PyraOs.bin", null]);
    const b = newJourney("back", "reader", true);
    await walkTo(b, "put");
    expect([b.toSave()?.name, b.stockToSave()]).toEqual(["PyraOs.bin", null]);
  });
  it("files that are on the card stay said when the card is chosen again and then not", async () => {
    const j = newJourney("install", "reader", true), noise = new Map([["/System Volume Information", new Uint8Array(1)]] as [`/${string}`, Uint8Array][]);
    await walkTo(j, "put");
    j.noCard();
    expect(j.onCard).toMatchObject({ is: "bad", text: expect.stringContaining("Nothing was written") });
    await j.putInFolder(folderOf("CARD", noise));
    const was = j.onCard;
    expect(was.is).toBe("done");
    j.noCard();
    j.noFolder("it is busy");
    expect([j.onCard, j.looked?.good, j.saved]).toEqual([was, true, "saved"]);
    j.noFolder("is busy"); // a real failure is still said, beside the good result
    expect([j.onCard, j.unopened]).toEqual([was, expect.stringContaining("is busy")]);
    j.noCard();
    expect([j.onCard, j.unopened]).toEqual([was, ""]);
  });
  it("a file that wasn't opened is refused with its own reason, and an answer still on its way doesn't come after it", async () => {
    const j = newJourney("install", "reader", true), late = j.pick(stock);
    j.cantTake("This file has 4,100 KB");
    await late;
    expect(j.file).toEqual({ is: "bad", why: "This file has 4,100 KB" });
    await walkTo(j, "put");
    j.cantLook("too large");
    expect([j.looked, j.next()]).toEqual([{ good: false, say: "too large" }, false]);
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
  it("a file that couldn't be written where the owner chose counts for nothing, also when one was saved before", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "flash");
    j.say("ours");
    j.go("put");
    j.couldntSave("it may be cut short");
    expect([j.saved, j.looked, j.shows, j.unseen, j.next()]).toEqual([null, { good: false, say: "it may be cut short" }, null, false, false]);
    j.didSave("saved");
    j.look("PyraOs.bin", ours);
    expect(j.next()).toBe(true);
  });
  it("a damaged PyraOs.bin on the card stays said, whatever is tried after it, until a right one has taken its place", async () => {
    const j = newJourney("install", "reader", true), d = new FakeFolder("CARD", {});
    await walkTo(j, "put");
    d.spoil = "PyraOs.bin";
    await j.putInFolder(d, true);
    expect([j.onCard, j.warning]).toEqual([{ is: "bad", text: expect.stringMatching(/^PyraOs\.bin went onto the card damaged/) }, ""]); // it says it itself
    j.noCard();
    expect([j.warning, j.next()]).toEqual([expect.stringMatching(/is damaged\. Don't put the card in the Pyramid/), false]);
    j.noFolder("SecurityError");
    expect(j.warning).not.toBe("");
    await j.putInFolder(new FakeFolder("PYRA_A", {}));
    expect([j.onCard.is, j.warning]).toEqual(["bad", expect.stringContaining("damaged")]);
    j.didSave(); // by hand then, and only the owner's word for it: a damaged file can have the right length
    j.sawMyself(true);
    j.tick("cardback", true);
    expect([j.next(), j.missing("put").join()]).toEqual([false, expect.stringContaining("is damaged")]);
    j.look("PyraOs.bin", ours); // copied over by hand, and seen to be right
    expect([j.onCard.is, j.warning, j.looked?.good, j.next()]).toEqual(["no", "", true, true]);
    j.back();
    d.spoil = "PyraOs.bin";
    d.on.clear();
    await j.putInFolder(d, true);
    d.spoil = "";
    await j.putInFolder(d, true);
    expect([j.onCard.is, j.warning]).toEqual(["done", ""]);
  });
  it("a card formatted after the files went on has to get them again, and so has the card of another unit over USB", async () => {
    const j = newJourney("install", "reader", true);
    await walkTo(j, "flash");
    j.go("ready");
    j.tick("fresh", true);
    expect([j.saved, j.missing("put").length > 0]).toEqual([null, true]);
    const u = newJourney("update", "usb", true);
    u.useInstaller(good);
    await walkTo(u, "put");
    await u.putOnCard();
    expect(u.missing("put")).toEqual([]);
    u.otherCard(null); // switched off, perhaps to flash it: it can go on
    expect(u.missing("put")).toEqual([]);
    u.otherCard(good);
    expect(u.missing("put")).toEqual(["Put the file on the card"]);
    await u.putOnCard();
    expect([u.next(), u.at]).toEqual([true, "flash"]);
    u.otherCard(good); // from here it comes and goes by itself
    expect(u.missing("put")).toEqual([]);
    u.say("ours"); // the display says that it runs: nothing is to be put on again
    u.back();
    expect([u.at, u.missing("put")]).toEqual(["put", []]);
    u.go("flash");
    u.say("older");
    u.back(); // but whoever goes back puts it on again: it may be another one
    expect([u.at, u.missing("put")]).toEqual(["put", ["Put the file on the card"]]);
  });
  it("why putting it on failed stays said when the unit is connected again", async () => {
    const u = newJourney("update", "usb", true), why = "It is under two names now. Don't switch on with the encoder held";
    u.useInstaller({ ...good, putOnCard: async () => { throw new CardError("lost", why, []); } } as Installer);
    await walkTo(u, "file");
    await u.pick(demoStock());
    u.next();
    await u.putOnCard();
    expect(u.put).toMatchObject({ is: "failed", why });
    u.otherCard(null);
    u.otherCard(good);
    expect([u.put, u.next()]).toEqual([expect.objectContaining({ is: "failed", why }), false]);
  });
  it("another unit while files go onto a card: what was said of the card is asked again before the step is left", async () => {
    const j = newJourney("install", "reader", true), noise = new Map([["/System Volume Information", new Uint8Array(1)]] as [`/${string}`, Uint8Array][]);
    await walkTo(j, "put");
    const writing = j.putInFolder(folderOf("CARD", noise));
    j.otherCard();
    expect([j.running, j.at, j.ticked("small")]).toEqual([true, "put", true]);
    await writing;
    j.tick("cardback", true);
    expect([j.next(), j.at, j.ticked("small"), j.onCard.is]).toEqual([false, "ready", false, "done"]); // the files that are on stay said
    j.tick("small", true);
    expect([j.next(), j.next(), j.next(), j.at]).toEqual([true, true, true, "flash"]);
  });
  it("with a card reader the owner says where the file will lie, before the file is given; over USB the page measures and asks nothing", () => {
    for (const [r, v] of WAYS) {
      const steps = stepsOf(r, v)!, put = steps.findIndex((s) => s.id === "put");
      const asked = steps.findIndex((s) => s.oneOf?.map((t) => t.id).join() === "small,fresh"), little = steps.findIndex((s) => s.ticks?.some((t) => t.id === "under4gb"));
      if (v === "usb") expect([asked, little], `${r} ${v}`).toEqual([-1, -1]);
      else {
        expect(asked >= 0 && asked < put, `${r} ${v}`).toBe(true);
        // formatting erases the card: whoever works from the top has been asked for a copy in a step before
        const copied = steps.findIndex((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => t.id === "copied"));
        expect(copied >= 0 && copied < asked, `${r} ${v}`).toBe(true);
        expect(steps.slice(0, asked).some((s) => /format it \(FAT32\)/.test(JSON.stringify(s))), `${r} ${v}`).toBe(false);
        expect([steps[asked]!.mac, steps[asked]!.windows].every((w) => w?.includes("to format it"))).toBe(true);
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
    j.tick("copied", true), j.tick("nothing", true);
    expect([j.ticked("copied"), j.ticked("nothing")]).toEqual([false, true]);
    expect(j.next()).toBe(true);
  });
});

describe("what is kept over a reload", () => {
  const box = () => {
    const m = new Map<string, string>();
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };
  it("at every step of every way: the way, the step, and whether the file was on by then; never the file", async () => {
    for (const [r, v] of WAYS) {
      const store = box(), j = newJourney(r, v, true), ids = j.steps.map((s) => s.id);
      j.useInstaller(good);
      keepWalk(j.walk, store, KEPT, "4.03-M6");
      for (const id of ids.slice(1)) {
        await walkTo(j, id);
        const last = id === ids[ids.length - 1], k = readKept(store);
        if (last) expect(k, `${r} ${v}`).toBeNull();
        else expect(k, `${r} ${v} ${id}`).toMatchObject({ route: r, via: v, step: id, put: ids.indexOf(id) > ids.indexOf("put") });
        if (!last) expect(Object.keys(JSON.parse(store.getItem(KEPT)!) as object).sort()).toEqual(["for", "step", "ticks", "way"]);
      }
    }
  });
  it("this page and the one before it, one after the other in one tab, leave each other's alone", async () => {
    const store = box(), before = JSON.stringify({ for: "4.03-M6", route: "install", via: "reader", step: "flash", put: true, ticks: ["is403", "reader", "risk"] });
    store.setItem("pyram0d.steps", before); // its name and its shape
    expect(readKept(store)).toBeNull();
    const j = newJourney("back", "reader", true);
    keepWalk(j.walk, store, KEPT, "4.03-M6");
    await walkTo(j, "file");
    expect(readKept(store)).toMatchObject({ way: "back-reader", step: "file" });
    forgetKept(store);
    expect([...store.m]).toEqual([["pyram0d.steps", before]]);
    store.setItem(KEPT, before); // and its shape under our name counts as nothing
    expect(readKept(store)).toBeNull();
  });
});

describe("the demo's card as a folder", () => {
  const name = "NO NAME", files = [{ name: "PyraOs.bin", bytes: Uint8Array.of(1, 2) }, { name: "PyraOs-stock.bin", bytes: Uint8Array.of(3) }] as const;
  it("goes through the same code as a real one, with the same questions", async () => {
    const card = new Map([["/PYRAOS.BIN", Uint8Array.of(9)], ["/PYRA_A/core.pyr", Uint8Array.of(8)]] as [`/${string}`, Uint8Array][]);
    expect(await putInFolder(folderOf(name, card), files, "PyraOs-old.bin")).toMatchObject({ is: "ask", text: expect.stringContaining("In it: PYRAOS.BIN, PYRA_A.") });
    expect((await putInFolder(folderOf(name, card), files, "PyraOs-old.bin", true)).is).toBe("done");
    expect(Object.fromEntries([...card].map(([k, v]) => [k, [...v]]))).toEqual({ "/PYRAOS.BIN": [1, 2], "/PYRA_A/core.pyr": [8], "/PyraOs-old.bin": [9], "/PyraOs-stock.bin": [3] });
    expect((await putInFolder(folderOf("PYRA_A", new Map()), files, "x.bin")).text).toContain("a folder on the card");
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
    expect(await asked("install", "ours", null)).toMatchObject({ done: false, troubles: ["off-on"] });
    expect(TROUBLES.find((t) => t.id === "off-on")!.try.join(" ")).toContain("another port"); // one list with every cause, not two that say half of it twice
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
