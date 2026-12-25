/** Putting the file on over USB, against a card in memory that can fail at every step: before the thing is done, or after it with only the
 *  answer lost, for one call or for good. */
import { beforeAll, describe, expect, it } from "vitest";
import { CardError, LIVE_FILE, NEW_FILE, type CardPath, type CardService, type OpenCard } from "../src/contracts.js";
import { demoPatch, demoPatcher, demoStock, makeDemoInstaller, makeInstaller } from "../src/firmware/index.js";
import { keepName } from "../src/firmware/installer.js";

const KEEP = keepName(1);
const eq = (a?: Uint8Array, b?: Uint8Array) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));
type Fail = { at: number; done: boolean; dead: boolean };

/** Like the real one it stops at a step once the signal is aborted. */
class FakeCard {
  files = new Map<string, Uint8Array>();
  steps: string[] = [];
  fail: Fail | null = null;
  dead = false;
  much = 0;
  /** what the card's records say */ hasRoom = true;
  /** something lies past 4 GB */ astray = false;
  far = new Set<string>();
  /** called before each step */ watch: (step: string) => void = () => {};
  private key = (p: string) => [...this.files.keys()].find((k) => k.toLowerCase() === p.toLowerCase());

  service(): CardService {
    const use: CardService["use"] = async (_why, fn, o) => {
      const step = async <T>(name: string, act: () => T): Promise<T> => {
        if (o?.signal?.aborted) throw new CardError("stopped", "Stopped");
        if (this.dead) throw new CardError("lost", "The unit doesn't answer");
        this.watch(name);
        const n = this.steps.push(name) - 1, f = this.fail?.at === n ? this.fail : null;
        if (f && !f.done) return this.lose(f);
        const out = act();
        return f ? this.lose(f) : out;
      };
      const take = (p: string) => {
        const k = this.key(p);
        if (!k) throw new CardError("missing", `${p} isn't there`);
        return k;
      };
      const card: OpenCard = {
        list: () => step("list", () => [...this.files].map(([k, b]) => ({ name: k.slice(1), size: b.length, folder: false }))),
        get: (p) => step(`get ${p}`, () => new Uint8Array(this.files.get(take(p))!)),
        put: (p, b) => step(`put ${p}`, () => {
          if (this.key(p)) throw new CardError("exists", `${p} is there`);
          this.files.set(p, new Uint8Array(b));
        }),
        remove: (p, was) => step(`remove ${p}`, () => {
          const k = take(p);
          if (!eq(this.files.get(k), was)) throw new CardError("changed", "not that file");
          this.files.delete(k);
        }),
        rename: (a, b) => step(`rename ${a} ${b}`, () => {
          const k = take(a);
          if (this.key(b)) throw new CardError("exists", `${b} is there`);
          this.files.set(b, this.files.get(k)!);
          this.files.delete(k);
        }),
        used: async () => this.much,
        nothingPast: async () => !this.astray,
        room: async () => this.hasRoom,
        low: async (p) => !this.far.has(p),
        replace: () => Promise.reject(new Error("not used")),
        folder: () => Promise.reject(new Error("not used")),
      };
      return fn(card);
    };
    return { use } as CardService;
  }
  private lose(f: Fail): never {
    this.dead = f.dead;
    throw new CardError("lost", "no answer");
  }
}

let ours: Uint8Array;
const stock = demoStock(), old = Uint8Array.from({ length: 5000 }, (_, i) => i * 7);
beforeAll(async () => void (ours = await demoPatcher.build(stock, demoPatch)));
const cardWith = (files: Record<string, Uint8Array>) => {
  const c = new FakeCard();
  for (const [k, v] of Object.entries(files)) c.files.set(k, v);
  return c;
};
const put = (c: FakeCard, image = ours, keep: CardPath = KEEP, signal?: AbortSignal) => makeDemoInstaller(c.service()).putOnCard(image, keep, signal ? { signal } : {});
const fault = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof CardError ? e.fault : `${e}`));

describe("putting the file on over USB", () => {
  it("writes under another name, then renames twice, and reads it again", async () => {
    const c = cardWith({ [LIVE_FILE]: old, "/song.txt": old });
    await put(c);
    expect(c.steps).toEqual(["list", "put /PyraOs.new", "rename /PyraOs.bin /PyraOs-old.bin", "rename /PyraOs.new /PyraOs.bin", "list", "get /PyraOs.bin"]);
    expect([...c.files.keys()].sort()).toEqual([KEEP, LIVE_FILE, "/song.txt"].sort());
    expect(eq(c.files.get(LIVE_FILE), ours) && eq(c.files.get(KEEP), old)).toBe(true);
  });
  it("a second time does nothing; on a card without the file there is nothing to keep", async () => {
    const c = cardWith({});
    await put(c);
    expect([...c.files.keys()]).toEqual([LIVE_FILE]);
    c.steps = [];
    await put(c);
    expect(c.steps).toEqual(["list", "get /PyraOs.bin"]);
  });
  it("going back, it adds up the card first, and doesn't go on above the limit", async () => {
    const c = cardWith({ [LIVE_FILE]: old });
    c.much = 4_100_000_000;
    const e = (await put(c, stock).catch((x: unknown) => x)) as CardError;
    expect([e.fault, c.steps, c.files.size]).toEqual(["large-card", [], 1]);
    expect(e.message).toContain("4.1 GB");
    c.much = 1000;
    c.astray = true;
    const a = (await put(c, stock).catch((x: unknown) => x)) as CardError;
    expect([a.fault, c.steps, c.files.size]).toEqual(["large-card", [], 1]);
    expect(a.message).toMatch(/lies past its first 4 GB.*Nothing was changed.*less than 3 GB/s);
    expect(a.message).not.toMatch(/rest can follow/);
    await put(c, ours); // for ours it is only the place that counts
    expect(eq(c.files.get(LIVE_FILE), ours)).toBe(true);
  });
  it("without room in the first 4 GB nothing is changed, not even what an earlier try left", async () => {
    for (const more of [{}, { [NEW_FILE]: ours.subarray(0, 900) }]) {
      const c = cardWith({ [LIVE_FILE]: old, ...more });
      c.hasRoom = false;
      expect(await fault(put(c))).toBe("large-card");
      expect(c.steps.filter((s) => !/^(list|get)/.test(s))).toEqual([]);
    }
  });
  it("isn't done when the file in place lies past them", async () => {
    const c = cardWith({ [LIVE_FILE]: old });
    c.far.add(LIVE_FILE);
    const e = (await put(c).catch((x: unknown) => x)) as CardError;
    expect([e.fault, eq(c.files.get(LIVE_FILE), ours)]).toEqual(["large-card", true]);
    expect(e.message).toMatch(/Don't switch on with the encoder held/);
  });
  it("goes back to the original in the same way", async () => {
    const c = cardWith({ [LIVE_FILE]: ours });
    await put(c, stock);
    expect(eq(c.files.get(LIVE_FILE), stock) && eq(c.files.get(KEEP), ours)).toBe(true);
  });
  it("knows its files whatever the letters", async () => {
    const c = cardWith({ "/PYRAOS.BIN": old, "/pyraos-OLD.bin": old });
    expect(await fault(put(c))).toBe("exists");
    expect(c.steps).toEqual(["list"]);
    await put(c, ours, keepName(2));
    expect(eq(c.files.get(LIVE_FILE), ours) && eq(c.files.get("/PyraOs-old2.bin"), old)).toBe(true);
  });
  it("refuses a file it doesn't know and a bad name before the card is opened", async () => {
    const c = cardWith({ [LIVE_FILE]: old });
    await expect(put(c, old)).rejects.toThrow("isn't a firmware file");
    await expect(makeInstaller(c.service()).putOnCard(ours, KEEP)).rejects.toThrow("isn't a firmware file"); // the demo's files on a real unit
    for (const k of ["/pyraos.BIN", "/PyraOs.new", "/a/b.bin", "/..", "/x y.bin", "/é.bin"]) expect(await fault(put(c, ours, k as CardPath))).toBe("bad-name");
    expect(c.steps).toEqual([]);
  });
  it("replaces what an earlier try left, but not if it may be the same file as PyraOs.bin", async () => {
    const c = cardWith({ [LIVE_FILE]: old, [NEW_FILE]: ours.subarray(0, 900) });
    await put(c);
    expect(eq(c.files.get(LIVE_FILE), ours) && !c.files.has(NEW_FILE)).toBe(true);
    const twice = cardWith({ [LIVE_FILE]: old, [NEW_FILE]: old });
    expect(await fault(put(twice))).toBe("changed");
    expect(twice.files.size).toBe(2);
  });
  it("without PyraOs.bin and with another half-done change, it asks for the first file", async () => {
    const c = cardWith({ [NEW_FILE]: ours, [KEEP]: old });
    expect(await fault(put(c, stock))).toBe("changed");
    expect(c.files.size).toBe(2);
    await put(c);
    expect(eq(c.files.get(LIVE_FILE), ours)).toBe(true);
  });

  it("whatever step fails, a whole file is there, and a second try ends well", async () => {
    const starts: Record<string, Uint8Array>[] = [{ [LIVE_FILE]: old }, { [LIVE_FILE]: old, [NEW_FILE]: ours.subarray(0, 77) }, { [LIVE_FILE]: old, [NEW_FILE]: ours }, { [NEW_FILE]: ours, [KEEP]: old }];
    let tried = 0;
    for (const files of starts) {
      const plain = cardWith(files);
      await put(plain);
      for (let at = 0; at < plain.steps.length; at++) for (const done of [false, true]) for (const dead of [false, true]) {
        const c = cardWith(files), what = `step ${at} ${plain.steps[at]}, done ${done}, dead ${dead}`;
        c.fail = { at, done, dead };
        const whole = () => [LIVE_FILE, NEW_FILE, KEEP].some((n) => eq(c.files.get(n), old) || eq(c.files.get(n), ours));
        c.watch = () => expect(whole(), what).toBe(true);
        const f = await fault(put(c));
        expect(whole(), what).toBe(true);
        const live = c.files.get(LIVE_FILE);
        if (live) expect(eq(live, old) || eq(live, ours), what).toBe(true);
        if (f === null) expect(eq(live, ours), what).toBe(true);
        // PyraOs.bin is missing only if the unit fell silent between the two renames
        if (!c.dead && files[LIVE_FILE]) expect(live, what).toBeDefined();
        c.dead = false;
        c.fail = null;
        const again = await fault(put(c));
        expect(again === "exists" ? await fault(put(c, ours, keepName(2))) : again, what).toBe(null);
        expect(eq(c.files.get(LIVE_FILE), ours) && [...c.files.values()].some((b) => eq(b, old)) && !c.files.has(NEW_FILE), what).toBe(true);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(80);
  });

  it("can be stopped before the renames, never between them", async () => {
    for (const at of ["list", "put /PyraOs.new", "rename /PyraOs.bin /PyraOs-old.bin", "rename /PyraOs.new /PyraOs.bin"]) {
      const c = cardWith({ [LIVE_FILE]: old }), a = new AbortController();
      c.watch = (s) => s === at && a.abort();
      const f = await fault(put(c, ours, KEEP, a.signal));
      const late = at.startsWith("rename");
      expect(f, at).toBe(late ? null : "stopped");
      expect(eq(c.files.get(LIVE_FILE), late ? ours : old), at).toBe(true);
    }
    const c = cardWith({ [LIVE_FILE]: old }), a = new AbortController();
    a.abort();
    expect(await fault(put(c, ours, KEEP, a.signal))).toBe("stopped");
    expect(c.steps).toEqual([]);
  });
  it("says so when the file doesn't read back right", async () => {
    const c = cardWith({ [LIVE_FILE]: old });
    c.watch = (s) => s === "get /PyraOs.bin" && void c.files.set(LIVE_FILE, ours.map((v, i) => (i === 9 ? v ^ 1 : v)));
    const e = (await put(c).catch((x: unknown) => x)) as CardError;
    expect(e.fault).toBe("not-whole");
    expect(e.message).toContain("don't switch on with the encoder held");
  });
});
