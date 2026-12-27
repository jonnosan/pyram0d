/** The page's card code against the real firmware's FatFs, in jtx-studio's emulator (tests/emulator/bridge.py). Needs local files that are in no
 *  public place: without PYRAMID_EMU (that emulator's folder) and PYRAOS_IMAGE (a 4.03-M6 file; M4 does too) it is skipped. Takes minutes. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Session } from "jtx-panel-kit/core/session";
import { cardService } from "../src/card/index.js";
import { CardError, type CardService, type Unit } from "../src/contracts.js";
import { FREE, HEAP_LEFT } from "../src/map.js";
import { PING, UnitMemory } from "../src/memory.js";
import { Bridge, there } from "./emulator/bridge.js";

const made = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 7 + seed) & 255);
const hex = (d: Uint8Array) => Buffer.from(d).toString("hex");
const song = new Map([["core.pyr", Uint8Array.from([...new TextEncoder().encode("PYRAMID TEST\n"), ...made(9000, 1)])], ["track01.mid", made(4096, 2)], ["CC_track01.mid", made(20_000, 3)], ["track02.mid", made(1, 4)], ["empty.mid", new Uint8Array()]]);
const small = new Map([["core.pyr", Uint8Array.from([...new TextEncoder().encode("PYRAMID TEST\n"), ...made(700, 1)])], ["track01.mid", made(600, 2)]]);
const OLD = made(700, 6), NEW = made(4500, 7);

describe.skipIf(!there)("the card code on the firmware itself", () => {
  const b = new Bridge();
  let card: CardService, memory: UnitMemory, session: Session, before: Record<string, string | null>, heap: number;
  const left = () => session.run((x) => memory.call(x, HEAP_LEFT));
  beforeAll(async () => {
    await b.start();
    session = new Session(b, PING, 5000);
    // short enough that a lost answer doesn't take minutes, long enough for the emulator's slowest routine
    memory = new UnitMemory(session, { call: 2000, card: 4000, mount: 60_000, quiet: 50 });
    card = cardService({ session, memory } as unknown as Unit);
    before = await b.card();
    heap = (await left()) ?? 0;
  }, 120_000);
  afterAll(() => b.close());
  const isAsBefore = async (more: Record<string, string | null> = {}) => {
    expect(await b.card()).toEqual({ ...before, ...more });
    expect(await left()).toBe(heap);
  };
  const lay = (name: string, p: ReadonlyMap<string, Uint8Array>) => Object.fromEntries([[`/PYRA_${name}`, null], ...[...p].map(([f, d]) => [`/PYRA_${name}/${f}`, hex(d)] as const)]);

  it("reads every project and the whole card as another reader does", async () => {
    const list = await card.projects();
    const folders = Object.keys(before).filter((k) => before[k] === null && /^\/PYRA_[^/]+$/.test(k));
    expect(list.map((p) => `/PYRA_${p.name}`).sort()).toEqual(folders.sort());
    const got: Record<string, string> = {};
    await card.backUp((p, d) => void (got[p] = hex(d)));
    const want = Object.entries(before).filter(([p, d]) => d !== null && !/^\/(\.Spotlight-V100|\.fseventsd|\.Trashes|\.TemporaryItems|System Volume Information)\//.test(p));
    expect(got).toEqual(Object.fromEntries(want));
    await isAsBefore();
  }, 600_000);
  it("a new project, refused a second time, and taken off again", async () => {
    await card.putProject("WEB TEST", song);
    await isAsBefore(lay("WEB TEST", song));
    await expect(card.putProject("WEB TEST", song)).rejects.toMatchObject({ fault: "exists" });
    expect([...(await card.getProject("WEB TEST"))].map(([n, d]) => [n, hex(d)])).toEqual(expect.arrayContaining([...song].map(([n, d]) => [n, hex(d)])));
    await card.removeProject("WEB TEST", song);
    await isAsBefore();
  }, 600_000);
  it("files: new, listed, replaced, renamed, removed; a new folder", async () => {
    await card.use("t", async (f) => {
      await f.folder("/SYXT");
      await f.folder("/syxt");
      await f.put("/SYXT/ORBIT USER.SYX", OLD);
      expect(await f.list("/SYXT")).toEqual([{ name: "ORBIT USER.SYX", size: 700, folder: false }]);
      await f.replace("/SYXT/ORBIT USER.SYX", NEW, OLD);
      await expect(f.put("/SYXT/orbit user.syx", OLD)).rejects.toMatchObject({ fault: "exists" });
      await expect(f.get("/SYXT/none.syx")).rejects.toMatchObject({ fault: "missing" });
      await f.rename("/SYXT/ORBIT USER.SYX", "/web test.txt");
    });
    await isAsBefore({ "/SYXT": null, "/web test.txt": hex(NEW) });
    await card.use("t", (f) => f.remove("/web test.txt", NEW));
    await isAsBefore({ "/SYXT": null });
    before = await b.card();
  }, 600_000);
  it.each(["request", "reply"] as const)("each changing routine loses its %s once", async (kind) => {
    const tally: Record<string, number> = {};
    for (let k = 1; ; k++) {
      let n = 0;
      b.lose = (r) => (["open", "close", "mkdir", "unlink", "rename", "write"].includes(r) && ++n === k ? kind : undefined);
      const e: unknown = await card.putProject("WEBX", small).then(() => null, (x: unknown) => x);
      const project = n;
      b.lose = () => undefined;
      const now = await b.card();
      if (e === null) expect(now).toEqual({ ...before, ...lay("WEBX", small) });
      else {
        expect(e).toBeInstanceOf(CardError);
        expect(now).toEqual(before); // it cleaned up after itself
      }
      tally[e === null ? "done" : "undone"] = (tally[e === null ? "done" : "undone"] ?? 0) + 1;
      if (e === null) await card.removeProject("WEBX", small);
      await isAsBefore();
      if (project < k) break;
    }
    // an answer lost is found out about and the job goes on; a routine that never ran isn't sent again
    if (kind === "reply") expect(tally).toEqual({ done: tally.done });
    else expect(tally.undone).toBeGreaterThan(10);
  }, 1_800_000);
  it.each(["request", "reply"] as const)("replacing a file, each changing routine loses its %s once", async (kind) => {
    for (let k = 1; ; k++) {
      await card.use("t", (f) => f.put("/webt.txt", OLD));
      let n = 0;
      b.lose = (r) => (["open", "close", "unlink", "rename", "write"].includes(r) && ++n === k ? kind : undefined);
      const e: unknown = await card.use("t", (f) => f.replace("/webt.txt", NEW, OLD)).then(() => null, (x: unknown) => x);
      const steps = n;
      b.lose = () => undefined;
      const now = await b.card();
      if (e === null) expect(now).toEqual({ ...before, "/webt.txt": hex(NEW) });
      else expect([hex(OLD), hex(NEW)]).toContain(now["/webt.txt"]);
      if (kind === "reply") expect(e).toBeNull();
      if (e) await card.use("t", (f) => f.replace("/webt.txt", NEW, OLD)); // again, as the page says
      await isAsBefore({ "/webt.txt": hex(NEW) });
      await card.use("t", (f) => f.remove("/webt.txt", NEW));
      if (steps < k) break;
    }
    await isAsBefore();
  }, 1_800_000);
  it("memory was given back as often as it was lent", () => expect(b.targets.filter((t) => t === FREE).length).toBeGreaterThan(10));
});
