/** Where a file comes to lie, on the firmware itself with a made-up 16 GB card (tests/emulator/bridge.py): the records that src/card/place.ts reads,
 *  what the firmware then does, and the installer. With M3 the card's driver goes wrong past 4 GB as the real one does. Skipped as card-emulator is;
 *  the M3 half also without PYRAOS_M3. */
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Session } from "../kit/src/core/session.js";
import { cardService } from "../src/card/index.js";
import { LIVE_FILE, type CardError, type CardService, type Unit } from "../src/contracts.js";
import { keepName, makeInstallerWith } from "../src/firmware/installer.js";
import { DIR_FIRST, FILE_FIRST, FILE_NOW, FILE_SIZE, HEAP, PAST, VOLUME, VOLUME_LEN, VOLUME_PTR } from "../src/map.js";
import { PING, UnitMemory } from "../src/memory.js";
import { u32le } from "../src/protocol.js";
import { Bridge, IMAGE, M3, there } from "./emulator/bridge.js";

const made = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 7 + seed) & 255);
const hex = (d: Uint8Array) => Buffer.from(d).toString("hex");
const NEW = made(70_000, 7); // three clusters
// The card as bridge.py lays it out: 8192 sectors before it, 32 before the tables, two of them, 32 KB a cluster.
const PER = 64, SECTORS = 16 * 2 ** 21, FAT_AT = 8192 + 32, FAT_LONG = Math.floor(((Math.floor(SECTORS / PER) + 2) * 4) / 512) + 1, DATA = FAT_AT + 2 * FAT_LONG;
const EDGE = 2 + Math.floor((PAST - DATA) / PER);
const card16 = (next: number, wrap: boolean) => ({ gb: 16, per: PER, next, taken: [], files: { "PYRAOS.BIN": 700 }, wrap });

describe.skipIf(!there).each([["4.03-M6", IMAGE, false], ["4.03-M3", M3, true]] as const)("where a file comes to lie, on %s itself", (version, image, wrap) => {
  const run = image !== "" && existsSync(image);
  const b = new Bridge(image, card16(50, wrap));
  let card: CardService, memory: UnitMemory, session: Session;
  beforeAll(async () => {
    if (!run) return;
    await b.start();
    session = new Session(b, PING, 5000);
    memory = new UnitMemory(session, { call: 2000, card: 4000, mount: 60_000, quiet: 50 });
    card = cardService({ session, memory } as unknown as Unit);
  }, 120_000);
  afterAll(() => run && b.close());
  const low = (path: "/PyraOs.bin" | "/a.txt") => card.use("t", (f) => f.low(path));
  const put = () => card.use("t", (f) => f.put("/a.txt", NEW)).then(() => null, (e: unknown) => e as CardError);

  it.runIf(run)("the records are where map.ts says, field by field", async () => {
    await b.another({ next: 5000 });
    const got = await session.job("t", async (x) => {
      const h = (await memory.borrow(x)).address, at = (o: number) => h + o;
      const text = (o: number, s: string) => memory.poke(x, at(o), new TextEncoder().encode(`${s}\0`));
      const word = async (o: number) => u32le(await memory.fetch(x, at(o), 4));
      await memory.poke(x, at(HEAP.file), new Uint8Array(HEAP.info - HEAP.file));
      for (const [r, ...a] of [["unmount", 0], ["off"], ["init"], ["check", 0]] as const) await memory.run(x, r, a);
      expect(await memory.pointer(x, "volume", VOLUME_PTR)).toBeNull(); // nothing mounted
      expect(await memory.run(x, "mount", [0])).toBe(0);
      const p = await memory.pointer(x, "volume", VOLUME_PTR);
      const v = async () => memory.fetch(x, p ?? 0, VOLUME_LEN);
      const before = await v();
      await text(HEAP.path, "0:/PyraOs.bin");
      expect(await memory.run(x, "open", [at(HEAP.file), at(HEAP.path), 1])).toBe(0);
      const first = await word(HEAP.file + FILE_FIRST), size = await word(HEAP.file + FILE_SIZE);
      await memory.run(x, "close", [at(HEAP.file)]);
      await text(HEAP.path, "0:/");
      expect(await memory.run(x, "opendir", [at(HEAP.dir), at(HEAP.path)])).toBe(0);
      const root = await word(HEAP.dir + DIR_FIRST);
      await text(HEAP.path, "0:/D");
      expect(await memory.run(x, "mkdir", [at(HEAP.path)])).toBe(0);
      expect(await memory.run(x, "opendir", [at(HEAP.dir), at(HEAP.path)])).toBe(0);
      const folder = await word(HEAP.dir + DIR_FIRST);
      await text(HEAP.path, "0:/N");
      expect(await memory.run(x, "open", [at(HEAP.file), at(HEAP.path), 6])).toBe(0);
      const now: number[] = [await word(HEAP.file + FILE_FIRST)];
      for (let i = 0; i <= PER; i++) {
        await memory.run(x, "write", [at(HEAP.file), at(HEAP.data), 512, at(HEAP.count)]);
        if (i === 0 || i === PER) now.push(await word(HEAP.file + FILE_FIRST), await word(HEAP.file + FILE_NOW));
      }
      expect(await memory.run(x, "close", [at(HEAP.file)])).toBe(0);
      expect(await memory.run(x, "sector", [0, at(HEAP.data), FAT_AT + (5001 >> 7), 1])).toBe(0);
      const table = await memory.fetch(x, at(HEAP.data) + (5001 & 127) * 4, 16);
      const after = await v();
      await memory.run(x, "unmount", [0]);
      await memory.run(x, "off");
      await memory.giveBack(x);
      return { before, after, first, size, root, folder, now, table: [0, 4, 8, 12].map((i) => u32le(table, i)) };
    });
    const at = (v: Uint8Array, o: number) => u32le(v, o);
    expect([got.before[VOLUME.type], got.before[VOLUME.per]]).toEqual([3, PER]);
    expect([VOLUME.next, VOLUME.entries, VOLUME.fat, VOLUME.root, VOLUME.data].map((o) => at(got.before, o))).toEqual([5000, 2 + Math.floor((SECTORS - DATA + 8192) / PER), FAT_AT, 2, DATA]);
    expect(got.size).toBe(700);
    expect([got.first, got.root, got.folder, at(got.after, VOLUME.next)]).toEqual([3, 0, 5001, 5003]);
    expect(got.now).toEqual([0, 5002, 5002, 5002, 5003]);
    expect(got.table).toEqual([0x0fffffff, 5003, 0x0fffffff, 0]);
  }, 300_000);

  it.runIf(run)("a new file: low, and said to be; or not at all with M3, and seen to be too far up with M6", async () => {
    for (const [next, taken, fits] of [[50, [], true], [EDGE - 40, [], true], [EDGE - 2, [], false], [EDGE + 50, [], false], [50, [[51, EDGE + 9 - 51]], false], [50, [[EDGE - 2, 3]], false], [0xffffffff, [], true]] as const) {
      await b.another({ next, taken });
      const before = await b.card(), e = await put(), what = `next ${next}`;
      const now = await b.card(), past = await b.past();
      if (fits) {
        expect([e, now["/a.txt"] === hex(NEW), past], what).toEqual([null, true, [0, 0]]);
        expect(await low("/a.txt"), what).toBe(true);
      } else if (version === "4.03-M3") {
        expect(e, what).toMatchObject({ fault: "large-card", left: [] });
        expect([now, past], what).toEqual([before, [0, 0]]); // nothing was written, there or at the start of the card
      } else {
        expect([e, now["/a.txt"] === hex(NEW)], what).toEqual([null, true]);
        if (past[1] > 0) expect(await low("/a.txt"), what).toBe(false);
      }
      expect(await low("/PyraOs.bin"), what).toBe(true);
    }
  }, 600_000);

  it.runIf(run)("the installer: put on where it can be read at power-on, or refused with the card as it was", async () => {
    const image = made(40_000, 5), install = makeInstallerWith({ identify: async () => ({ is: "ours", version: "4.03-M6" }), build: () => Promise.reject(new Error("not used")) })(card);
    for (const next of [60, EDGE - 1, EDGE + 1, EDGE + 131_072]) {
      await b.another({ next });
      const before = await b.card(), e: unknown = await install.putOnCard(image, keepName(1)).then(() => null, (x: unknown) => x), now = await b.card();
      if (next < EDGE - 100) expect([e, now["/PyraOs.bin"] === hex(image), Object.keys(now).length]).toEqual([null, true, 2]);
      else {
        expect(e).toMatchObject({ fault: "large-card", message: expect.stringContaining("Nothing was changed") });
        expect(now).toEqual(before);
      }
      expect(await b.past()).toEqual([0, 0]);
    }
    expect(LIVE_FILE).toBe("/PyraOs.bin");
  }, 600_000);

  it.runIf(run && version === "4.03-M6")("back to Squarp's: not while a folder lies past them, however little there is; and it is done when none does", async () => {
    const image = made(40_000, 5), install = makeInstallerWith({ identify: async () => ({ is: "stock" }), build: () => Promise.reject(new Error("not used")) })(card);
    await b.another({ next: EDGE + 50 });
    await card.use("t", (f) => f.folder("/BACKUP"));
    await b.next(50);
    const before = await b.card(), e: unknown = await install.putOnCard(image, keepName(1)).then(() => null, (x: unknown) => x);
    expect(Object.keys(before)).toContain("/BACKUP");
    expect(e).toMatchObject({ fault: "large-card", message: expect.stringMatching(/lies past its first 4 GB.*Nothing was changed/) });
    expect(await b.card()).toEqual(before);
    await b.another({ next: 50 });
    await install.putOnCard(image, keepName(1));
    expect((await b.card())["/PyraOs.bin"]).toBe(hex(image));
  }, 1_200_000);

  it.runIf(run)("a FAT16 card whose first folder is nearly full: refused with the card as it was, or put on", async () => {
    const image = made(9000, 5), install = makeInstallerWith({ identify: async () => ({ is: "ours", version: "4.03-M6" }), build: () => Promise.reject(new Error("not used")) })(card);
    for (const free of [0, 2, 4, 6, 7, 12]) {
      await b.another({ fat16: free });
      const before = await b.card(), e: unknown = await install.putOnCard(image, keepName(1)).then(() => null, (x: unknown) => x), now = await b.card(), what = `${free} free`;
      if (free < 7) {
        expect(e, what).toMatchObject({ fault: "full", message: expect.stringMatching(/first folder is full.*Nothing was changed/) });
        expect(now, what).toEqual(before);
      } else expect([e, now["/PyraOs.bin"] === hex(image), now["/PyraOs-old.bin"] === before["/PYRAOS.BIN"]], what).toEqual([null, true, true]);
    }
    // the other changes look first too
    await b.another({ fat16: 1 });
    await expect(card.use("t", (f) => f.put("/a.txt", NEW))).rejects.toMatchObject({ fault: "full" });
    await expect(card.use("t", (f) => f.rename("/PYRAOS.BIN", "/PyraOs-old.bin"))).rejects.toMatchObject({ fault: "full" });
  }, 1_200_000);
});
