/** The card in the computer, as a folder: the kit's code with the Pyramid's names (src/firmware/cardfolder.ts), on the kit's made-up folder, which
 *  can fail at every touch. */
import { Err, FakeFolder as Folder } from "jtx-panel-kit/testing/fakefolder";
import { describe, expect, it } from "vitest";
import { putInFolder } from "../src/firmware/cardfolder.js";
import { demoStock, newJourney } from "../src/firmware/index.js";

const bytes = (n: number, k: number) => Uint8Array.from({ length: n }, (_, i) => (i * k + k) & 255);
const OURS = bytes(900, 7), STOCK = bytes(800, 3), OTHER = bytes(700, 11);
const files = [{ name: "PyraOs.bin", bytes: OURS }, { name: "PyraOs-stock.bin", bytes: STOCK }] as const;
const same = (a: Uint8Array | undefined, b: Uint8Array) => !!a && Buffer.from(a).equals(Buffer.from(b));

describe("the files on a card in this computer", () => {
  it("a formatted card: PyraOs.bin first, then Squarp's; what a computer leaves on a card doesn't count", async () => {
    const d = new Folder("NO NAME", { ".Spotlight-V100": OTHER, "System Volume Information": OTHER });
    expect(await putInFolder(d, files, "PyraOs-old.bin")).toEqual({ is: "done", text: "PyraOs.bin and PyraOs-stock.bin are on NO NAME, and read back right. If you formatted the card, copy your own files back now, all but the PyraOs.bin in your copy. Then eject it before you pull it out: only then is all of it on the card." });
    expect(d.order).toEqual(["PyraOs.bin", "PyraOs-stock.bin"]);
    expect([same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-stock.bin"), STOCK), d.on.size]).toEqual([true, true, 4]);
    // again: nothing is written twice
    d.order = [];
    expect((await putInFolder(d, files, "PyraOs-old.bin")).is).toBe("done");
    expect(d.order).toEqual([]);
  });
  it("Squarp's file there as PYRAOS.BIN: it is kept as PyraOs-stock.bin before ours takes its place", async () => {
    const d = new Folder("CARD", { "PYRAOS.BIN": STOCK, PYRA_SONG: OTHER });
    const r = await putInFolder(d, files, "PyraOs-old.bin", true);
    expect(r).toEqual({ is: "done", text: "PyraOs.bin and PyraOs-stock.bin are on CARD, and read back right. Now eject it before you pull it out: only then is all of it on the card." }); // nothing to copy back
    expect([d.order, same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-stock.bin"), STOCK)]).toEqual([["PyraOs-stock.bin", "PyraOs.bin"], true, true]);
  });
  it("something else under any of the names is kept, and never written over", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER, "PyraOs-stock.bin": bytes(5, 1), "PyraOs-old.bin": bytes(6, 1) });
    const r = await putInFolder(d, files, "PyraOs-old.bin", true);
    expect(r).toMatchObject({ is: "done", text: expect.stringContaining("PyraOs.bin and PyraOs-stock2.bin are on CARD, and read back right. The PyraOs.bin that was there is kept as PyraOs-old2.bin.") });
    expect([same(d.get("PyraOs-old2.bin"), OTHER), d.get("PyraOs-stock.bin")!.length, d.get("PyraOs-old.bin")!.length, same(d.get("PyraOs-stock2.bin"), STOCK)]).toEqual([true, 5, 6, true]);
  });
  it("what may be a folder on the computer, a copy of the card or an empty one: asks, and writes nothing; a folder on the card is refused", async () => {
    for (const [at, say] of [[{ "PyraOs.bin": STOCK, PYRA_A: OTHER, PYRA_B: OTHER, "x.txt": OTHER }, /Is my copy the card itself, and not .* copy.*In it: PyraOs\.bin, PYRA_A, PYRA_B and 1 more/], [{}, /It is empty/]] as const) {
      const d = new Folder("my copy", at);
      expect(await putInFolder(d, files, "x.bin")).toMatchObject({ is: "ask", text: expect.stringMatching(say) });
      expect(d.order).toEqual([]);
      expect((await putInFolder(d, files, "x.bin", true)).is).toBe("done");
    }
    for (const n of ["PYRA_SONG", "BACKUP", "SYX"]) {
      const f = new Folder(n, { "core.pyr": OTHER });
      expect([(await putInFolder(f, files, "x.bin", true)).is, f.order]).toEqual(["bad", []]);
    }
  });
  it("a card that is gone for one moment: its PyraOs.bin isn't taken for missing", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER }), get = d.getFileHandle.bind(d);
    let once = true;
    d.getFileHandle = async (n, o) => {
      if (once) throw ((once = false), new Err("NotFoundError"));
      return get(n, o);
    };
    expect([(await putInFolder(d, files, "PyraOs-old.bin", true)).is, d.order]).toEqual(["bad", []]);
    expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is).toBe("done");
    expect(same(d.get("PyraOs-old.bin"), OTHER)).toBe(true);
  });
  it("the card pulled at any moment: said, nothing lost, never a half PyraOs.bin called good; choosing it again ends it", async () => {
    for (const start of [{}, { "PyraOs.bin": STOCK }, { "PyraOs.bin": OTHER, "PyraOs-stock.bin": STOCK }] as Record<string, Uint8Array>[]) {
      const whole = new Folder("CARD", { ...start });
      await putInFolder(whole, files, "PyraOs-old.bin", true);
      for (let n = 0; n < whole.touches; n++) for (const why of ["NotFoundError", "NotAllowedError", "QuotaExceededError"]) {
        const d = new Folder("CARD", { ...start });
        d.fail = n;
        d.why = why;
        const r = await putInFolder(d, files, "PyraOs-old.bin", true), what = `${Object.keys(start)} ${n} ${why}: ${r.text}`;
        expect(r.is, what).toBe("bad");
        const was = start["PyraOs.bin"];
        if (was) expect([...d.on.values()].some((b) => same(b, was)), what).toBe(true);
        d.fail = -1;
        expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is, what).toBe("done");
        expect(same(d.get("PyraOs.bin"), OURS) && [...d.on.values()].some((b) => same(b, STOCK)), what).toBe(true);
        if (was) expect([...d.on.values()].some((b) => same(b, was)), what).toBe(true);
        expect([...d.on.keys()].sort(), what).toEqual([...whole.on.keys()].sort()); // and nothing left lying about
      }
    }
  });
  it("a file that doesn't read back right is not called good", async () => {
    const d = new Folder();
    d.spoil = "PyraOs.bin";
    expect(await putInFolder(d, files, "x.bin", true)).toMatchObject({ is: "bad", text: expect.stringMatching(/PyraOs\.bin went onto the card damaged\. Don't put the card in the unit like this/) });
  });
  it("... and what we spoiled is written over the next time, not kept as if it were the owner's file; the owner's is", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER });
    d.spoil = "PyraOs.bin";
    expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is).toBe("bad");
    d.spoil = "";
    expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is).toBe("done");
    expect([...d.on.keys()].sort()).toEqual(["PyraOs-old.bin", "PyraOs-stock.bin", "PyraOs.bin"]);
    expect([same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-old.bin"), OTHER)]).toEqual([true, true]);
  });
  it("another card while it writes: that one's PyraOs.bin isn't touched", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER }), get = d.getFileHandle.bind(d), theirs = bytes(600, 5);
    d.getFileHandle = async (n, o) => {
      if (n === "PyraOs-stock.bin" && o?.create) d.on = new Map([["PyraOs.bin", theirs]]);
      return get(n, o);
    };
    expect(await putInFolder(d, files, "PyraOs-old.bin", true)).toMatchObject({ is: "bad", text: expect.stringContaining("The card has changed meanwhile. Its PyraOs.bin wasn't touched.") });
    expect(same(d.get("PyraOs.bin"), theirs)).toBe(true);
  });
  it("a full card: how much must be free", async () => {
    const d = new Folder("CARD", { x: OTHER });
    d.fail = 4;
    d.why = "QuotaExceededError";
    expect(await putInFolder(d, files, "x.bin", true)).toEqual({ is: "bad", text: "The card is full: 2 MB must be free." });
  });
  it("in the steps: both files, then Next; going back puts only Squarp's on and keeps ours", async () => {
    const card = new Folder("CARD");
    for (const route of ["install", "back"] as const) {
      const j = newJourney(route, "reader", true);
      for (const s of j.steps) {
        for (const t of [...(s.ticks ?? []), ...(s.oneOf ?? []).slice(0, 1)]) j.tick(t.id, true);
        if (s.id === "file") await j.pick(demoStock());
        if (s.id === "put") break;
      }
      while (j.next());
      expect([j.at, j.missing("put")[0]]).toEqual(["put", expect.any(String)]);
      await j.putInFolder(card);
      expect([j.onCard.is, j.next()]).toEqual(["ask", false]);
      const writing = j.putInFolder(undefined, true);
      j.didSave(); // nothing by hand counts while it writes
      j.look("PyraOs.bin", new Uint8Array(1));
      j.sawMyself(true);
      expect([j.running, j.saved, j.looked, j.unseen, j.next()]).toEqual([true, null, null, false, false]);
      await writing;
      expect(j.onCard.is).toBe("done");
      j.tick("cardback", true);
      expect(j.next()).toBe(true);
    }
    expect([...card.on.keys()].sort()).toEqual(["PyraOs-pyram0d.bin", "PyraOs-stock.bin", "PyraOs.bin"]);
    expect(same(card.get("PyraOs.bin"), demoStock())).toBe(true);
  });
});
