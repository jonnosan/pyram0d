/** The installer on the page's own card code, down to the messages: a card that behaves as the unit's does when a routine fails, loses its
 *  answer, or leaves a rename half done. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardError, LIVE_FILE, NEW_FILE } from "../src/contracts.js";
import { keepName, makeInstallerWith } from "../src/firmware/installer.js";
import { PAST } from "../src/map.js";
import { cardRig, CardUnit, finish, twice, type Called, type Fault } from "./card-unit.js";

const image = Uint8Array.from({ length: 2600 }, (_, i) => (i * 31) ^ (i >> 5)), old = Uint8Array.from({ length: 2100 }, (_, i) => i * 7);
const install = makeInstallerWith({ identify: async () => ({ is: "stock" }), build: () => Promise.reject(new Error("not used")) });
const eq = (a?: Uint8Array, b?: Uint8Array) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));
const run = (u: CardUnit, n = 1) => finish(install(cardRig(u).card).putOnCard(image, keepName(n)).then(() => null, (e: unknown) => e));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("on the page's own card code", () => {
  it("swaps the file, touches nothing else, repeats no change", async () => {
    const u = new CardUnit().add(LIVE_FILE, old).add("/PYRA_A/core.pyr", old);
    expect(await run(u)).toBeNull();
    const f = u.files();
    expect([...f.keys()].sort()).toEqual(["/PYRA_A/core.pyr", keepName(1), LIVE_FILE].sort());
    expect(eq(f.get(LIVE_FILE), image) && eq(f.get(keepName(1)), old) && eq(f.get("/PYRA_A/core.pyr"), old)).toBe(true);
    expect([u.mistakes, twice(u.calls), u.lent]).toEqual([[], [], 0]);
  });

  it("whatever call goes wrong, a whole file is there and later tries end well", async () => {
    const plain = new CardUnit().add(LIVE_FILE, old);
    await run(plain);
    const faults: Fault[] = ["request", "reply", "dead before", "dead after", "error", "error done", "half"];
    let runs = 0;
    const others = new Set<string>();
    for (const c of plain.calls) for (const f of faults) {
      if (f === "half" && c.routine !== "rename") continue;
      if ((f === "error" || f === "error done") && !c.routine) continue;
      const u = new CardUnit().add(LIVE_FILE, old), what = `call ${c.n} ${c.routine ?? "-"} ${c.paths.join(" ")}: ${f}`;
      u.fault = (x: Called) => (x.n === c.n ? f : undefined);
      const whole = () => [...u.files().values()].some((b) => eq(b, old) || eq(b, image));
      u.changed = () => expect(whole(), what).toBe(true);
      const e = await run(u);
      const live = u.files().get(LIVE_FILE);
      if (live) expect(eq(live, old) || eq(live, image), what).toBe(true);
      else expect(u.dead, what).toBe(true); // missing only if the unit fell silent between the renames
      if (e === null) expect(eq(live, image), what).toBe(true);
      else expect(e, what).toBeInstanceOf(CardError);
      expect(twice(u.calls), what).toEqual([]);
      u.restart();
      let again: unknown = e;
      for (let n = 1; n < 4 && again !== null; n++) again = await run(u, n);
      expect(again, what).toBeNull();
      const now = u.files();
      expect(eq(now.get(LIVE_FILE), image) && [...now.values()].some((b) => eq(b, old)), what).toBe(true);
      for (const m of u.mistakes) others.add(`${what}: ${m}`);
      runs++;
    }
    expect(runs).toBeGreaterThan(200);
    // the card code's own closing steps, tested with it: the unit refusing to unmount
    expect([...others].filter((m) => !/^call \d+ unmount : error: .*still mounted$/.test(m))).toEqual([]);
  }, 60_000);

  describe("where the file comes to lie", () => {
    const PER = 2, DATA = 16_384, EDGE = 2 + (PAST - DATA) / PER; // 1 KB a cluster: the image takes three
    const laid = (version: string, next: number, taken: [number, number][] = []) => new CardUnit(version).add(LIVE_FILE, old).laidOut({ per: PER, data: DATA, entries: EDGE + 50_000, next, taken });
    const stock = makeInstallerWith({ identify: async () => ({ is: "ours", version: "4.03-M4" }), build: () => Promise.reject(new Error("not used")) });
    const put = (u: CardUnit, n = 1, by = stock) => finish(by(cardRig(u).card).putOnCard(image, keepName(n)).then(() => null, (e: unknown) => e as CardError));
    it("on a large card with almost nothing on it that was full once: refused before anything is changed, by M3 and by M4", async () => {
      for (const v of ["4.03-M3", "4.03-M4"]) for (const next of [EDGE + 5, EDGE - 2, 200_000_000 % EDGE]) {
        const u = laid(v, next), e = await put(u), low = next < EDGE - 100;
        if (low) expect([e, eq(u.files().get(LIVE_FILE), image)]).toEqual([null, true]);
        else {
          expect(e).toMatchObject({ fault: "large-card", left: [] });
          expect(e?.message).toMatch(/first 4 GB.*Nothing was changed.*format the card there/s);
          expect([u.files().size, eq(u.files().get(LIVE_FILE), old)]).toEqual([1, true]);
        }
        expect([u.mistakes, u.past, u.lent]).toEqual([[], 0, 0]);
      }
    });
    it("the right file that is there already, but too far up, isn't called good: a new one goes on beside it", async () => {
      const u = laid("4.03-M4", EDGE + 5);
      u.items = [];
      u.add(LIVE_FILE, image);
      expect((await put(u))?.message).toMatch(/Nothing was changed/);
      u.laidOut({ next: 100 });
      expect(await put(u)).toBeNull();
      expect([(u.firstOf(LIVE_FILE) ?? EDGE) < EDGE, (u.firstOf(keepName(1)) ?? 0) >= EDGE]).toEqual([true, true]);
      expect(eq(u.files().get(LIVE_FILE), image)).toBe(true);
    });
    it("a new one of an earlier try too far up, or put there by a unit that did otherwise than its records say", async () => {
      const u = laid("4.03-M4", EDGE + 5).add(NEW_FILE, image).laidOut({ next: 100 });
      expect(await put(u)).toBeNull();
      expect((u.firstOf(LIVE_FILE) ?? EDGE) < EDGE).toBe(true);
      // it is moved up under the page's hands: seen, taken off again, and the old one stays
      const w = laid("4.03-M4", 100);
      w.before = (c) => void (c.routine === "open" && c.paths[0] === NEW_FILE && !w.files().has(NEW_FILE) && w.laidOut({ next: EDGE + 5 }));
      const e = await put(w);
      expect([e?.fault, [...w.files().keys()]]).toEqual(["large-card", [LIVE_FILE]]);
      expect(e?.message).toMatch(/taken off again/);
      // a change that was cut between its renames is ended first, and then it says that this one can't be used
      const cut = laid("4.03-M4", EDGE + 5);
      cut.items = [];
      cut.add(NEW_FILE, image).add(keepName(1), old);
      const f = await put(cut);
      expect([f?.fault, eq(cut.files().get(LIVE_FILE), image)]).toEqual(["large-card", true]);
      expect(f?.message).toMatch(/Don't switch on with the encoder held/);
    });
    it("with M3 and the edge near: refused with PyraOs.bin as it was, or put on; never stopped between the renames", async () => {
      const ends = { done: 0, refused: 0 };
      for (const fresh of [false, true]) for (let next = EDGE - 45; next <= EDGE + 1; next++) {
        const u = laid("4.03-M3", 100);
        if (fresh) u.add(NEW_FILE, image);
        u.laidOut({ next });
        u.grows = true;
        const e = await put(u), live = u.files().get(LIVE_FILE), what = `next ${next - EDGE}, ${fresh}`;
        expect([u.mistakes, u.past], what).toEqual([[], 0]);
        if (e) expect([e.fault, eq(live, old)], what).toEqual(["large-card", true]);
        else expect([eq(live, image), (u.firstOf(LIVE_FILE) ?? EDGE) + 2 < EDGE], what).toEqual([true, true]);
        ends[e ? "refused" : "done"]++;
      }
      expect(ends.done).toBeGreaterThan(20);
      expect(ends.refused).toBeGreaterThan(10);
    });
    it("back to Squarp's: not while anything lies past them, however little is on the card, by M3 and by M4", async () => {
      const far = (add: (u: CardUnit) => unknown, v = "4.03-M4") => {
        const u = laid(v, 100);
        u.laidOut({ entries: EDGE + 5000, next: EDGE + 50 });
        add(u);
        return u.laidOut({ next: 100 });
      };
      for (const add of [(u: CardUnit) => u.add("/BACKUP", null), (u: CardUnit) => u.add("/PYRA_A/core.pyr", old), (u: CardUnit) => u.laidOut({ next: EDGE - 2 }).add("/a.bin", image)]) {
        const u = far(add), e = await put(u, 1, install);
        expect(e).toMatchObject({ fault: "large-card", left: [] });
        expect(e?.message).toMatch(/lies past its first 4 GB.*Nothing was changed.*format the card there/s);
        expect([eq(u.files().get(LIVE_FILE), old), u.files().has(NEW_FILE)]).toEqual([true, false]);
        if (!u.files().has("/a.bin")) expect(await put(far(add))).toBeNull(); // ours reads and writes right there
      }
      for (const v of ["4.03-M3", "4.03-M4"]) {
        const u = far(() => undefined, v);
        expect(await put(u, 1, install)).toBeNull();
        expect([eq(u.files().get(LIVE_FILE), image), u.mistakes, u.past]).toEqual([true, [], 0]);
      }
    }, 60_000);
    it("whatever call goes wrong on such a card with M3, it never says that it is done with a file too far up", async () => {
      const plain = laid("4.03-M3", EDGE - 20);
      await put(plain);
      for (const c of plain.calls) for (const f of ["request", "reply", "dead after"] as Fault[]) {
        const u = laid("4.03-M3", EDGE - 20);
        u.fault = (x: Called) => (x.n === c.n ? f : undefined);
        const e = await put(u), what = `call ${c.n} ${c.routine ?? "-"}: ${f}`;
        expect([u.mistakes, u.past], what).toEqual([[], 0]);
        if (e === null) expect((u.firstOf(LIVE_FILE) ?? EDGE) + 2 < EDGE, what).toBe(true);
      }
    }, 60_000);
  });

  it("a FAT16 card whose first folder is nearly full: refused before anything is changed, or put on; there is always a PyraOs.bin", async () => {
    for (const live of ["/PyraOs.bin", "/PYRAOS.BIN"] as const) for (let free = 0; free <= 9; free++) for (const fresh of [false, true]) {
      const u = new CardUnit().add(live, old), what = `${live}, ${free} free, ${fresh ? "the new one there" : ""}`;
      if (fresh) u.add(NEW_FILE, image);
      u.fat16(free);
      const e = (await run(u)) as CardError | null, now = u.files();
      if (free < (fresh ? 5 : 7)) {
        expect(e, what).toMatchObject({ fault: "full", message: expect.stringMatching(fresh ? /first folder is full.*new file is beside it/ : /first folder is full.*Nothing was changed/) });
        expect([now.size, eq(now.get(live), old)], what).toEqual([fresh ? 2 : 1, true]);
      } else expect([e, eq(now.get(LIVE_FILE), image), eq(now.get(keepName(1)), old), now.size], what).toEqual([null, true, true, 2]);
    }
  });
  it("... and an unfinished PyraOs.new from an earlier try doesn't make it full", async () => {
    for (const live of ["/PyraOs.bin", "/PYRAOS.BIN"] as const) for (let free = 0; free <= 9; free++) {
      const u = new CardUnit().add(live, old).add(NEW_FILE, image.slice(0, 100)), what = `${live}, ${free} free beside the leftover`;
      u.fat16(free);
      const e = (await run(u)) as CardError | null, now = u.files();
      if (free < 5) {
        expect(e, what).toMatchObject({ fault: "full" });
        expect(eq(now.get(live), old), what).toBe(true);
      } else expect([e, eq(now.get(LIVE_FILE), image), eq(now.get(keepName(1)), old), now.size], what).toEqual([null, true, true, 2]);
    }
  });
  it("... and if the new file then lands in the gap that the old one's name needs, it says that the new file is there, and the next try goes on", async () => {
    const u = new CardUnit().add(LIVE_FILE, old).add(NEW_FILE, image.slice(0, 100)).fat16(0);
    const end = "###...###LL#NN##..###..####"; // L: PyraOs.bin, N: the leftover, .: free
    const own = (k: number) => (u.slots as string[]).filter((s) => s !== "somebody's")[k] as string, [L, N] = [own(0), own(2)];
    const tail = [...end].map((c) => (c === "L" ? L : c === "N" ? N : c === "." ? null : "somebody's"));
    u.slots = [...Array<string>(512 - tail.length).fill("somebody's"), ...tail];
    const e = (await run(u)) as CardError, now = u.files();
    expect(e).toMatchObject({ fault: "full", left: ["PyraOs.new"], message: expect.stringMatching(/PyraOs\.bin is as it was; the new file is beside it as PyraOs\.new/) });
    expect(e.message).not.toMatch(/Nothing was changed/);
    expect([eq(now.get(LIVE_FILE), old), eq(now.get(NEW_FILE), image)]).toEqual([true, true]);
    u.slots = u.slots.map((s, i) => (i >= 480 && i < 483 ? null : s));
    u.restart();
    expect([await run(u), eq(u.files().get(LIVE_FILE), image)]).toEqual([null, true]);
  });
  it("PLAY between the two renames: waits, and goes on when it is stopped", async () => {
    const u = new CardUnit().add(LIVE_FILE, old), said: string[] = [];
    u.changed = () => {
      if (u.playing || u.files().has(LIVE_FILE)) return;
      u.playing = 1;
      setTimeout(() => (u.playing = 0), 5500);
    };
    await finish(install(cardRig(u).card).putOnCard(image, keepName(1), { progress: (p) => said.push(p.doing) }));
    expect(said.filter((s) => s.startsWith("Waiting")).length).toBeGreaterThan(3);
    expect(eq(u.files().get(LIVE_FILE), image)).toBe(true);
  });
  it("SAVE/LOAD opened between the two renames (4.03-M6): the card is the unit's then, so it ends as soon as that is left, says what to do, and the next try ends it", async () => {
    const u = new CardUnit("4.03-M6").add(LIVE_FILE, old), said: string[] = [];
    let was = 0;
    u.changed = () => {
      if (was || u.files().has(LIVE_FILE)) return;
      u.opens(true);
      was = performance.now();
      setTimeout(() => u.opens(false), 5500);
    };
    const e: unknown = await finish(install(cardRig(u).card).putOnCard(image, keepName(1), { progress: (p) => said.push(p.doing) })).then(() => null, (x: unknown) => x);
    expect(e).toMatchObject({ fault: "lost", left: ["PyraOs.new", keepName(1).slice(1)], message: expect.stringMatching(/Start again.*SAVE\/LOAD was opened/) });
    expect(performance.now() - was).toBeLessThan(15_000);
    expect([u.mistakes, u.lent, eq(u.files().get(NEW_FILE), image), eq(u.files().get(keepName(1)), old)]).toEqual([[], 0, true, true]);
    u.changed = () => undefined;
    expect([await run(u), eq(u.files().get(LIVE_FILE), image)]).toEqual([null, true]);
  });
  it("... and says what to do if it never is; the next try ends it", async () => {
    const u = new CardUnit().add(LIVE_FILE, old);
    u.changed = () => void (u.files().has(LIVE_FILE) || (u.playing = 1));
    const e = (await run(u)) as CardError;
    expect(e.fault).toBe("lost");
    expect(e.message).toMatch(/Start again.*rename PyraOs\.new.*playing/);
    expect(eq(u.files().get(NEW_FILE), image)).toBe(true);
    u.restart();
    expect(await run(u)).toBeNull();
  });
});
