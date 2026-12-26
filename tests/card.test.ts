import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardError, type CardPath, type CardService, type OpenCard, type Project } from "../src/contracts.js";
import { HEAP, HELPER_CRC, PAST } from "../src/map.js";
import { crc32, decode } from "../src/protocol.js";
import { cardRig, CardUnit, CHANGES, finish, twice, type Called, type Fault } from "./card-unit.js";
import vectors from "./vectors/card.json";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

/** As in gen_card_vectors.py. */
const made = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 7 + seed) & 255);
const core = (n: number, seed: number) => Uint8Array.from([...new TextEncoder().encode("PYRAMID TEST\n"), ...made(n, seed)]);
const LONG = "a_track_name_longer_than_32_letters.mid";
const SONG: Project = new Map([["core.pyr", core(5000, 1)], ["track01.mid", made(600, 2)], ["CC_track01.mid", made(4096, 3)], ["empty.mid", new Uint8Array()]]);
const OTHER: Project = new Map([["core.pyr", core(40, 4)], [LONG, made(5, 5)]]);
const OLD = made(700, 6), NEW = made(4500, 7);
const put = (u: CardUnit, name: string, p: Project) => {
  u.add(`/PYRA_${name}`, null);
  for (const [f, d] of p) u.add(`/PYRA_${name}/${f}`, d);
};
const song = (lends?: number, version = "4.03-M4") => {
  const u = new CardUnit(version, lends);
  u.add("/PYRA_SONG", null).add("/PYRA_OTHER", null);
  for (const [n, p] of [["SONG", SONG], ["OTHER", OTHER]] as const) for (const [f, d] of p) u.add(`/PYRA_${n}/${f}`, d);
  return u;
};
const plain = (m: ReadonlyMap<string, Uint8Array>) => Object.fromEntries([...m].map(([k, d]) => [k, Buffer.from(d).toString("hex")]));
const under = (u: CardUnit, folder: string) => new Map([...u.files()].filter(([p]) => p.startsWith(`${folder}/`)).map(([p, d]) => [p.slice(folder.length + 1), d]));
const same = (a: Uint8Array | undefined, b: Uint8Array) => !!a && Buffer.compare(a, b) === 0;
const failed = async (p: Promise<unknown>): Promise<CardError> => {
  const e: unknown = await finish(p).then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(CardError);
  return e as CardError;
};

describe("the same messages as the Python", () => {
  const jobs: Record<string, { act: (c: CardService) => Promise<unknown>; files?: [string, Uint8Array][]; room?: number; fault?: string; version?: string }> = {
    projects: { act: (c) => c.projects() },
    getProject: { act: (c) => c.getProject("SONG") },
    putProject: { act: (c) => c.putProject("NEW ONE", SONG) },
    "putProject, name taken": { act: (c) => c.putProject("SONG", SONG), fault: "exists" },
    "putProject, card full": { act: (c) => c.putProject("NEW ONE", SONG), room: 5000, fault: "full" },
    removeProject: { act: (c) => c.removeProject("OTHER", OTHER) },
    get: { act: (c) => c.use("t", (f) => f.get("/synth.txt")), files: [["/synth.txt", OLD]] },
    put: { act: (c) => c.use("t", (f) => f.put("/synth.txt", NEW)) },
    replace: { act: (c) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD)), files: [["/synth.txt", OLD]] },
    "replace, done before": { act: (c) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD)), files: [["/synth.txt", NEW]] },
    "replace, stopped before the rename": { act: (c) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD)), files: [["/synth.new", NEW]] },
    "M6: put": { act: (c) => c.use("t", (f) => f.put("/synth.txt", NEW)), version: "4.03-M6" },
    "M6: removeProject": { act: (c) => c.removeProject("OTHER", OTHER), version: "4.03-M6" },
  };
  it("covers every vector", () => expect(Object.keys(jobs).sort()).toEqual(Object.keys(vectors).filter((k) => k !== "from").sort()));
  it.each(Object.keys(jobs))("%s", async (name) => {
    const j = jobs[name];
    const want = (vectors as unknown as Record<string, { sent: unknown[][] }>)[name];
    if (!j || !want) throw new Error(name);
    const u = song(0x20001000, j.version);
    for (const [p, d] of j.files ?? []) u.add(p, d);
    u.room = j.room ?? Infinity;
    const { card } = cardRig(u);
    if (j.fault) expect((await failed(j.act(card))).fault).toBe(j.fault);
    else await finish(j.act(card));
    const sent = u.heard.flatMap((m): unknown[][] => (m.op === "poke" ? [["poke", m.address, m.data.length, crc32(m.data)]] : m.op === "call" ? [["call", m.target, m.a0, m.a1]] : []));
    expect(sent.length).toBe(want.sent.length);
    expect(sent).toEqual(want.sent);
    expect(u.mistakes).toEqual([]);
  });
});

describe("a card that works", () => {
  it("projects: listed in the card's order, read, put under a new name, removed", async () => {
    const u = song().add("/PyraOs.bin", made(10, 9)).add("/PYRA_BROKEN", null).add("/PYRA_BROKEN/core.new", made(3, 1)), before = plain(u.files());
    const { card } = cardRig(u);
    const size = (p: Project) => [...p.values()].reduce((n, d) => n + d.length, 0);
    expect(await finish(card.projects())).toEqual([{ name: "SONG", files: 4, bytes: size(SONG) }, { name: "OTHER", files: 2, bytes: size(OTHER) }, { name: "BROKEN", files: 1, bytes: 3 }]);
    expect(card.note).toMatch(/PYRA_BROKEN.*core\.pyr/);
    const got = await finish(card.getProject("SONG"));
    expect(plain(got)).toEqual(plain(SONG));
    expect(card.note).toBeNull();
    const seen: number[] = [];
    await finish(card.putProject("SONG 2", got, { progress: (p) => seen.push(p.done / (p.total ?? 1)) }));
    expect(seen.at(-1)).toBe(1);
    expect(plain(under(u, "/PYRA_SONG 2"))).toEqual(plain(SONG));
    await finish(card.removeProject("SONG 2", got));
    expect(plain(u.files())).toEqual(before);
    expect(u.folders()).toEqual(["/PYRA_SONG", "/PYRA_OTHER", "/PYRA_BROKEN"]);
    expect([u.mistakes, u.lent, u.mounted]).toEqual([[], 0, false]);
  });
  it("a changed project is not removed: another byte, another file, a folder in it, one file less", async () => {
    for (const change of [
      (u: CardUnit) => (u.items.find((i) => i.path.endsWith("track01.mid"))?.chain?.data.fill(1, 599)),
      (u: CardUnit) => u.add("/PYRA_SONG/track02.mid", made(3, 3)),
      (u: CardUnit) => u.add("/PYRA_SONG/more", null),
      (u: CardUnit) => (u.items = u.items.filter((i) => !i.path.endsWith("empty.mid"))),
    ]) {
      const u = song();
      change(u);
      const before = plain(u.files());
      expect((await failed(cardRig(u).card.removeProject("SONG", SONG))).fault).toBe("changed");
      expect(plain(u.files())).toEqual(before);
    }
  });
  it("one job, several steps; the rest of OpenCard", async () => {
    const u = song().add("/a file.txt", OLD);
    const { card } = cardRig(u);
    let kept: import("../src/contracts.js").OpenCard | null = null;
    await finish(card.use("several", async (f) => {
      kept = f;
      await f.folder("/SYX");
      await f.folder("/syx");
      await f.put("/SYX/ORBIT USER.SYX", NEW);
      await f.put("/SYX/none.syx", new Uint8Array());
      expect(await f.list("/SYX")).toEqual([{ name: "ORBIT USER.SYX", size: 4500, folder: false }, { name: "none.syx", size: 0, folder: false }]);
      expect(same(await f.get("/syx/orbit user.syx"), NEW)).toBe(true);
      await f.rename("/SYX/none.syx", "/SYX/still none.syx");
      await f.remove("/SYX/still none.syx", new Uint8Array());
      for (const [p, fault] of [
        [f.put("/a file.txt", NEW), "exists"], [f.folder("/a file.txt"), "exists"],
      ] as const) await expect(p).rejects.toMatchObject({ fault });
    }).catch((e: unknown) => {
      // two at once is a mistake of the caller, and said so
      expect(String(e)).toMatch(/one thing at a time/);
    }));
    await finish(card.use("more", async (f) => {
      for (const [act, fault] of [
        [() => f.put("/a file.txt", NEW), "exists"], [() => f.folder("/A FILE.TXT"), "exists"], [() => f.get("/none.txt"), "missing"], [() => f.list("/none"), "missing"], [() => f.get("/SYX"), "missing"],
        [() => f.rename("/a file.txt", "/pyra_song"), "exists"], [() => f.rename("/none.txt", "/x.txt"), "missing"], [() => f.remove("/none.txt", OLD), "missing"], [() => f.remove("/a file.txt", NEW), "changed"],
        [() => f.remove("/SYX", OLD), "changed"], [() => f.replace("/none.txt", NEW, OLD), "missing"], [() => f.replace("/a file.txt", NEW, NEW.slice(0, 9)), "changed"],
      ] as const) await expect(act()).rejects.toMatchObject({ fault });
    }));
    expect(same(u.files().get("/a file.txt"), OLD)).toBe(true);
    expect(u.files().size).toBe(6 + 2);
    expect(u.mistakes).toEqual([]);
    await expect((async () => (kept as unknown as { list: (f: "/") => Promise<unknown> }).list("/"))()).rejects.toThrow(/inside/);
  });
  it("names that lead elsewhere are refused before anything is sent to the card", async () => {
    const u = song();
    const { card } = cardRig(u);
    await finish(card.use("names", async (f) => {
      const n = u.calls.length;
      for (const p of ["x", "/", "//x", "/..", "/../x", "/a/../b", "/a\\b", "/a:b", "/naïve.txt", "/x.", "/x ", "/ x", "/a?", "/a/b/", `/${"x".repeat(130)}`, "/a\0b", "/.hidden"]) await expect(f.put(p as CardPath, OLD)).rejects.toMatchObject({ fault: "bad-name" });
      expect(u.calls.length).toBe(n);
    }));
    for (const n of ["", "x".repeat(17), " a", "a/b", "..", "ä"]) expect((await failed(card.putProject(n, SONG))).fault).toBe("bad-name");
    const bad: [string, Uint8Array][][] = [
      [["core.pyr", made(9, 9)]], [["track01.mid", OLD]], [...SONG, ["../x", OLD]], [...SONG, ["TRACK01.MID", OLD]], [...SONG, ["core.new", OLD]], [...SONG, ["a b.mid", OLD]],
    ];
    for (const b of bad) expect((await failed(card.putProject("X", new Map(b)))).fault).toBe("bad-name");
    expect(u.folders().length).toBe(2);
  });
  it("the whole card, deep folders and names we can't send included, the computer's own folders not", async () => {
    const u = song().named("PYR").add("/SYX/deep/er/x.syx", OLD).add("/.Spotlight-V100/store.db", OLD).add("/fran\u00e7ais.txt", NEW, "FRANAI~1.TXT").add("/\u00e9t\u00e9", null, "TE~1").add("/\u00e9t\u00e9/a.txt", OLD);
    const got = new Map<string, Uint8Array>();
    const { card } = cardRig(u);
    expect((await finish(card.use("t", (f) => f.list("/")))).map((e) => e.name)).not.toContain("PYR");
    await finish(card.backUp((p, d) => void got.set(p, d)));
    const want = new Map([...u.files()].filter(([p]) => !p.startsWith("/.")).map(([p, d]) => [p.replace("fran\u00e7ais.txt", "FRANAI~1.TXT").replace("\u00e9t\u00e9", "TE~1"), d]));
    expect(plain(got)).toEqual(plain(want));
    expect(card.note).toMatch(/FRANAI~1\.TXT/);
    expect(u.mistakes).toEqual([]);
  });
});

describe("refusals", () => {
  const none = async (u: CardUnit, fault: string) => {
    const { card } = cardRig(u);
    expect((await failed(card.projects())).fault).toBe(fault);
    expect(u.calls).toEqual([]);
  };
  it("playing, project screen, a firmware that can't: nothing is called", async () => {
    const a = song(), b = song();
    a.playing = 1;
    b.screen = 4;
    await none(a, "playing");
    await none(b, "project-screen");
    await none(new CardUnit("4.03-M2"), "no-features");
  });
  it.each(["4.03-M3", "4.03-M4", "4.03-M5", "4.03-M6"])("clock goes out though it is stopped: refused, whichever output, on %s; either of the two alone is no reason", async (version) => {
    for (const out of [0, 1, 2]) {
      const u = song(undefined, version);
      u.syncStop = 1;
      u.clocks[out] = 1;
      const e = await failed(cardRig(u).card.projects());
      expect([e.fault, u.calls]).toEqual(["playing", []]);
      expect(e.message).toMatch(/fall out of time during card work.*SETTINGS, MIDI OUT.*SYNC STOP to MUTE CLOCK/);
      u.syncStop = 0;
      expect(await cardRig(u).card.projects()).toBeTruthy();
      u.syncStop = 1;
      u.clocks = [0, 0, 0];
      expect(await cardRig(u).card.projects()).toBeTruthy();
    }
  });
  it("no card", async () => {
    const u = song();
    u.out = true;
    expect((await failed(cardRig(u).card.projects())).fault).toBe("no-card");
    expect([u.lent, u.mounted, u.mistakes]).toEqual([0, false, []]);
  });
  it("PLAY pressed in the middle of a project: stopped, and the unfinished folder goes", async () => {
    const u = song();
    u.before = (c) => void (c.routine === "write" && c.n > 150 && (u.playing = 1));
    const e = await failed(cardRig(u).card.putProject("X", SONG));
    expect([e.fault, e.left]).toEqual(["playing", []]);
    expect(u.folders()).not.toContain("/PYRA_X");
  });
  it("a unit that can't lend memory", async () => {
    const u = new CardUnit("4.03-M4", 0x1000f000);
    expect((await failed(cardRig(u).card.projects())).fault).toBe("no-memory");
    expect(u.heard.some((m) => m.op === "poke")).toBe(false);
  });
  it("stopped before it began: nothing is sent", async () => {
    const u = song();
    expect((await failed(cardRig(u).card.projects({ signal: AbortSignal.abort() }))).fault).toBe("stopped");
    expect(u.heard).toEqual([]);
  });
});

// ---------------------------------------------------------------- every step fails in turn

type Kind = Fault | "stop" | "card out" | "peek lost" | "poke spoilt";
interface Case {
  start: (version?: string) => CardUnit;
  act: (c: CardService, signal: AbortSignal) => Promise<unknown>;
  /** must hold after every single change of the card, whatever happens next: this is also the state a closed tab, a pulled lead or a unit switched
   *  off leaves */ always: (u: CardUnit) => void;
  /** it said it was done */ done: (u: CardUnit) => void;
  /** it failed, and the unit still answers: only what the error or the note names may be there besides what was */ clean: (u: CardUnit, said: string) => void;
  /** the owner starts the unit again and does what the page says */ again: (u: CardUnit) => Promise<unknown>;
}
const KINDS: Kind[] = ["request", "reply", "dead before", "dead after", "error", "error done", "half", "stop", "card out", "peek lost", "poke spoilt"];
async function everyStep(c: Case, kind: Kind, version?: string) {
  const tally = { runs: 0, done: 0, failed: 0 };
  for (let k = 1; ; k++) {
    const u = c.start(version), stop = new AbortController(), where = `${kind} at ${k}`;
    let hit = false;
    const only = (x: Called) => (kind === "half" ? x.routine === "rename" : kind === "error" || kind === "error done" ? x.routine !== null && !["unmount", "off", "init", "end"].includes(x.routine) : true);
    let n = 0;
    if (kind === "peek lost") u.losePeek = k * 7;
    else if (kind === "poke spoilt") u.spoilPoke = k;
    else
      u.fault = (x) => {
        if (hit || !only(x) || ++n < k) return undefined;
        hit = true;
        if (kind === "stop") return void stop.abort();
        if (kind === "card out") return void (u.out = true);
        return kind;
      };
    u.changed = () => c.always(u);
    const { card } = cardRig(u);
    const e: unknown = await finish(c.act(card, stop.signal)).then(() => null, (x: unknown) => x);
    if (kind === "peek lost") hit = u.heard.filter((m) => m.op === "peek").length >= k * 7;
    if (kind === "poke spoilt") hit = u.heard.filter((m) => m.op === "poke").length >= k;
    const said = `${e instanceof CardError ? `${e.message} ${e.left.join(" ")}` : ""} ${card.note ?? ""}`;
    expect(u.mistakes, where).toEqual([]);
    expect(twice(u.calls), where).toEqual([]);
    c.always(u);
    if (e === null) c.done(u);
    else {
      expect(e, where).toBeInstanceOf(CardError);
      if (kind === "stop") expect((e as CardError).fault, where).toBe("stopped");
      c.clean(u, `${where}: ${said}`);
    }
    if (kind === "peek lost" || kind === "poke spoilt") expect(e, where).toBeNull(); // asked again, sent again
    // memory comes back, or it is said
    if (u.lent) expect(said, where).toMatch(/7 KB/);
    if (!u.dead && !u.lent) expect(u.mounted, where).toBe(false);
    if (hit) {
      tally.runs++;
      tally[e === null ? "done" : "failed"]++;
      u.restart();
      u.changed = () => c.always(u);
      await finish(c.again(u));
      expect(u.mistakes, where).toEqual([]);
    } else break;
  }
  expect(tally.runs).toBeGreaterThan(kind === "half" ? 0 : 10);
  return tally;
}

const small: Project = new Map([["core.pyr", core(600, 1)], ["track01.mid", made(520, 2)], ["empty.mid", new Uint8Array()]]);
const others = (u: CardUnit) => {
  if (plain(under(u, "/PYRA_OTHER"))[LONG] !== plain(OTHER)[LONG] || !same(u.files().get("/PYRA_OTHER/core.pyr"), OTHER.get("core.pyr") ?? NEW)) throw new Error("another project was touched");
};
const base = (version?: string) => {
  const u = new CardUnit(version);
  put(u, "OTHER", OTHER);
  return u;
};
const inside = (u: CardUnit, folder: string) => plain(under(u, folder));
/** A folder of that name with a core.pyr, but not whole: the unit would open it. */
const halfProject = (u: CardUnit) => {
  const f = under(u, "/PYRA_X"), c = f.get("core.pyr");
  return !!c && [...small].some(([n, d]) => !same(f.get(n), d));
};
const cases: Record<string, Case> = {
  "a new project": {
    start: base,
    act: (c, signal) => c.putProject("X", small, { signal }),
    always: (u) => {
      others(u);
      if (halfProject(u)) throw new Error("a project with a part missing");
    },
    done: (u) => expect(inside(u, "/PYRA_X")).toEqual(plain(small)),
    clean: (u, said) => {
      if (u.folders().includes("/PYRA_X")) expect(said).toContain("PYRA_X");
    },
    again: async (u) => {
      const { card } = cardRig(u);
      // what the page can do about a leftover: read it, take it off, and put the project on
      if (u.folders().includes("/PYRA_X") && !u.files().has("/PYRA_X/core.pyr")) await card.removeProject("X", await card.getProject("X"));
      const e: unknown = await card.putProject("X", small).then(() => null, (x: unknown) => x);
      if (e) expect((e as CardError).fault).toBe("exists");
      expect(inside(u, "/PYRA_X")).toEqual(plain(small));
    },
  },
  "removing a project": {
    start: (v) => (((u) => (put(u, "X", small), u))(base(v))),
    act: (c, signal) => c.removeProject("X", small, { signal }),
    always: (u) => {
      others(u);
      if (halfProject(u)) throw new Error("a project with a part missing");
    },
    done: (u) => expect(u.folders()).not.toContain("/PYRA_X"),
    clean: (u, said) => {
      if (u.folders().includes("/PYRA_X") && Object.keys(inside(u, "/PYRA_X")).length < small.size) expect(said).toContain("PYRA_X");
    },
    again: async (u) => {
      if (u.folders().includes("/PYRA_X")) await cardRig(u).card.removeProject("X", small);
      expect(u.folders()).not.toContain("/PYRA_X");
    },
  },
  "a new file": {
    start: base,
    act: (c, signal) => c.use("t", (f) => f.put("/synth.txt", NEW), { signal }),
    always: others,
    done: (u) => expect(same(u.files().get("/synth.txt"), NEW)).toBe(true),
    clean: (u, said) => {
      if (u.files().has("/synth.txt")) expect(said).toContain("synth.txt");
    },
    again: async (u) => {
      const left = u.files().get("/synth.txt"), { card } = cardRig(u);
      await card.use("t", async (f) => {
        if (left && !same(left, NEW)) await f.remove("/synth.txt", await f.get("/synth.txt"));
        if (!same(left, NEW)) await f.put("/synth.txt", NEW);
      });
      expect(same(u.files().get("/synth.txt"), NEW)).toBe(true);
    },
  },
  "replacing a file": {
    start: (v) => base(v).add("/synth.txt", OLD),
    act: (c, signal) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD), { signal }),
    always: (u) => {
      others(u);
      const f = u.files();
      if (!same(f.get("/synth.txt"), OLD) && !same(f.get("/synth.txt"), NEW) && !same(f.get("/synth.new"), NEW)) throw new Error("no whole file left");
    },
    done: (u) => expect(same(u.files().get("/synth.txt"), NEW)).toBe(true),
    clean: (u, said) => {
      if (u.files().has("/synth.new")) expect(said).toContain("synth.new");
      if (!u.dead && !u.out) expect(u.files().has("/synth.txt"), said).toBe(true);
    },
    again: async (u) => {
      const twin = u.items.filter((i) => i.chain && i.chain === u.items.find((j) => j.path === "/synth.txt")?.chain).length > 1;
      await cardRig(u).card.use("t", (f) => f.replace("/synth.txt", NEW, OLD));
      expect(same(u.files().get("/synth.txt"), NEW)).toBe(true);
      expect(u.files().has("/synth.new")).toBe(twin);
    },
  },
  "removing a file": {
    start: (v) => base(v).add("/SYX/B.SYX", NEW).add("/SYX/A.SYX", OLD),
    act: (c, signal) => c.use("t", (f) => f.remove("/SYX/A.SYX", OLD), { signal }),
    always: (u) => {
      others(u);
      const f = u.files();
      if (!same(f.get("/SYX/B.SYX"), NEW) || (f.has("/SYX/A.SYX") && !same(f.get("/SYX/A.SYX"), OLD))) throw new Error("something else was touched");
    },
    done: (u) => expect(u.files().has("/SYX/A.SYX")).toBe(false),
    clean: (u, said) => {
      if (!u.files().has("/SYX/A.SYX")) expect(said).toContain("SYX/A.SYX");
    },
    again: async (u) => {
      const e: unknown = await cardRig(u).card.use("t", (f) => f.remove("/SYX/A.SYX", OLD)).then(() => null, (x: unknown) => x);
      if (e) expect((e as CardError).fault).toBe("missing");
      expect(u.files().has("/SYX/A.SYX")).toBe(false);
    },
  },
};
describe.each(Object.keys(cases))("failing at every step: %s", (name) => {
  it.each(KINDS.filter((k) => k !== "half" || (name === "a new project" || name === "replacing a file")))("%s", async (kind) => {
    const c = cases[name];
    if (!c) throw new Error(name);
    for (const version of ["4.03-M4", "4.03-M6"]) {
      const t = await everyStep(c, kind, version);
      if (kind === "dead before") expect(t.done).toBeLessThan(8); // only the farewells
    }
  }, 60_000);
});

describe("several things go wrong in one job", () => {
  /** xorshift: the same runs every time */
  const dice = (seed: number) => () => ((seed ^= seed << 13), (seed ^= seed >>> 17), (seed ^= seed << 5), (seed >>> 0) / 2 ** 32);
  it.each(Object.keys(cases))("%s", async (name) => {
    const c = cases[name];
    if (!c) throw new Error(name);
    const ends = { done: 0, failed: 0 };
    for (let run = 1; run <= 60; run++) {
      const u = c.start(), next = dice(run * 7919), rate = [0.004, 0.02, 0.08][run % 3] ?? 0;
      const kinds: Fault[] = ["request", "reply", "error", "error done", "half", "dead before", "dead after"];
      u.fault = (x) => {
        if (next() > rate) return undefined;
        const f = kinds[Math.floor(next() * (next() < 0.1 ? 7 : 5))];
        return (f === "half" && x.routine !== "rename") || (f?.startsWith("error") && x.routine === null) ? "reply" : f;
      };
      u.changed = () => c.always(u);
      const { card } = cardRig(u);
      const e: unknown = await finish(c.act(card, new AbortController().signal)).then(() => null, (x: unknown) => x);
      const said = `${e instanceof CardError ? `${e.message} ${e.left.join(" ")}` : ""} ${card.note ?? ""}`;
      const bad = u.mistakes.filter((m) => !/still mounted/.test(m)); // three farewells lost in a row
      expect(bad, `run ${run}`).toEqual([]);
      expect(twice(u.calls), `run ${run}`).toEqual([]);
      c.always(u);
      ends[e === null ? "done" : "failed"]++;
      if (e === null) c.done(u);
      else {
        expect(e).toBeInstanceOf(CardError);
        u.dead = true; // with many faults it may give up on a unit that still answers now and then
        c.clean(u, `run ${run}: ${said}`);
      }
      if (u.lent) expect(said, `run ${run}`).toMatch(/7 KB/);
    }
    expect(ends.done).toBeGreaterThan(5);
    expect(ends.failed).toBeGreaterThan(5);
  }, 60_000);
});

describe("the lead pulled, at every step", () => {
  it.each([["the port goes", false], ["the browser refuses to send", true]] as const)("%s", async (_name, throws) => {
    for (let k = 1, on = true; on; k += 3) {
      const u = base().add("/synth.txt", OLD), { card, session } = cardRig(u), send = u.send.bind(u);
      on = false;
      u.before = (c) => {
        if (c.n !== k) return;
        on = true;
        if (!throws) return session.unplugged();
        u.send = () => { throw new DOMException("closed", "InvalidStateError"); };
      };
      const e: unknown = await finish(card.use("t", (f) => f.replace("/synth.txt", NEW, OLD))).then(() => null, (x: unknown) => x);
      const f = u.files();
      expect([f.get("/synth.txt"), f.get("/synth.new")].some((d) => same(d, OLD) || same(d, NEW))).toBe(true);
      if (e) expect(e).toMatchObject({ name: "CardError", fault: "lost" });
      if (u.lent && k > 2) expect(card.note).toMatch(/7 KB/);
      if (e && f.has("/synth.new")) expect(`${String(e)} ${card.note}`).toContain("synth.new");
      u.send = send;
    }
  });
});

describe("what is left from before", () => {
  it("somebody's own file beside: not used, not touched", async () => {
    const mine = made(9000, 77), u = base().add("/synth.txt", OLD).add("/synth.new", mine);
    const { card } = cardRig(u);
    await finish(card.use("t", (f) => f.replace("/synth.txt", NEW, OLD)));
    expect(same(u.files().get("/synth.txt"), NEW)).toBe(true);
    expect(same(u.files().get("/synth.new"), mine)).toBe(true);
    expect(card.note).toMatch(/synth\.new.*left alone/);
  });
  it("one file under two names after a cut rename is never taken away", async () => {
    // the old file's twin is the beginning of the new one: it looks like an unfinished copy of ours
    const longer = new Uint8Array([...OLD, 1, 2, 3]), u = base().add("/synth.txt", OLD);
    const live = u.items.at(-1);
    if (!live) throw new Error();
    u.items.push({ ...live, path: "/synth.new", short: "synth.new" });
    const stop = new AbortController(), { card } = cardRig(u);
    u.before = (c) => void (c.routine === "write" && stop.abort());
    await failed(card.use("t", (f) => f.replace("/synth.txt", longer, OLD), { signal: stop.signal }));
    expect(same(u.files().get("/synth.txt"), OLD)).toBe(true);
  });
  it.each(["stop", "PLAY"])("%s between the old file's going and the new one's name waits until it is done", async (what) => {
    const u = base().add("/synth.txt", OLD), stop = new AbortController();
    u.before = (c) => {
      if (c.routine !== "unlink") return;
      if (what === "stop") stop.abort();
      else u.playing = 1;
    };
    await finish(cardRig(u).card.use("t", (f) => f.replace("/synth.txt", NEW, OLD), { signal: stop.signal }));
    expect(same(u.files().get("/synth.txt"), NEW)).toBe(true);
    expect(u.files().has("/synth.new")).toBe(false);
  });
  it("a job stopped by a dead line, the unit switched on again: old memory is never given back", async () => {
    const u = song(), r = cardRig(u);
    u.fault = (c) => (c.n === 40 ? "dead before" : undefined);
    expect((await failed(r.card.projects())).fault).toBe("lost");
    expect(r.card.note).toMatch(/7 KB/);
    u.restart();
    const from = u.calls.length;
    await finish(r.card.projects());
    expect(u.calls.slice(from).filter((c) => c.target === u.lends + HELPER_CRC).length).toBeGreaterThan(0);
    expect(u.mistakes).toEqual([]);
    expect(r.card.note).toBeNull();
  });
  it("the changes the tests know of are the ones the page can make", () => expect(CHANGES).toEqual(["write", "unlink", "mkdir", "rename"]));
});

describe("switched off and on in the middle, with the port open all the while", () => {
  const jobs: Record<string, (c: CardService) => Promise<unknown>> = {
    put: (c) => c.use("t", (f) => f.put("/a.txt", NEW)),
    replace: (c) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD)),
    "a new project": (c) => c.putProject("X", small),
    "removing a project": (c) => c.removeProject("OTHER", OTHER),
    // a caller that goes on after an error, as the installer does
    "going on after an error": (c) => c.use("t", async (f) => {
      for (let i = 0; i < 4; i++) await f.put(`/b${i}.txt`, NEW).catch(() => undefined);
      await f.list("/");
    }),
  };
  it.each(Object.keys(jobs))("%s: nothing is called or written in memory that isn't lent any more", async (name) => {
    const act = jobs[name];
    if (!act) throw new Error(name);
    let hit = 0;
    for (let k = 3; k < 400; k += 5) for (const off of [400, 5000, 40_000]) {
      const u = base().add("/synth.txt", OLD), { card } = cardRig(u);
      let seen = false;
      u.before = (c) => {
        if (c.n !== k) return;
        seen = true;
        u.dead = true;
        setTimeout(() => u.restart(), off);
      };
      const e: unknown = await finish(act(card)).then(() => null, (x: unknown) => x);
      if (!seen) continue;
      hit++;
      const where = `call ${k}, off for ${off} ms`;
      expect(u.mistakes, where).toEqual([]);
      if (e) expect(e, where).toMatchObject({ fault: "lost" });
    }
    expect(hit).toBeGreaterThan(20);
  }, 60_000);
  it("while a file goes over in pieces, and while the computer sleeps", async () => {
    for (const what of ["poke", "sleep"] as const) {
      const u = base(), { card } = cardRig(u), send = u.send.bind(u);
      let pokes = 0;
      if (what === "poke") u.send = (m) => {
        if (decode(m)?.op === "poke" && ++pokes === 40) {
          u.dead = true;
          setTimeout(() => u.restart(), 700);
        }
        send(m);
      };
      const e = await failed(card.use("t", async (f) => {
        if (what === "sleep") {
          await f.list("/");
          u.restart();
          vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
        }
        await f.put("/a.txt", NEW);
      }));
      vi.restoreAllMocks();
      expect([e.fault, u.mistakes]).toEqual(["lost", []]);
      expect(e.message).toContain(what === "sleep" ? "switched off and on" : "");
      expect(card.note ?? "").not.toMatch(/7 KB/);
    }
  });
  it.each([...Object.keys(jobs), "a backup"])("the computer sleeps and the unit is restarted meanwhile, at every message: %s", async (name) => {
    const act = jobs[name] ?? ((c: CardService) => c.backUp(() => undefined));
    let runs = 0;
    // the message's answer is lost; or it still came, and the sleep falls between it and the next message
    for (const answered of [false, true]) for (let k = 1, on = true; on; k += k < 60 ? 1 : 7) {
      const u = base().add("/synth.txt", OLD), { card } = cardRig(u), send = u.send.bind(u);
      let n = 0, late = 0;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => 1e12 + late);
      on = false;
      u.send = (m) => {
        if (++n !== k) return send(m);
        on = true;
        const sleep = () => (u.restart(), (late = 3_600_000));
        if (!answered) return sleep();
        send(m); // its answer is a microtask away: the sleep comes right after that
        queueMicrotask(() => queueMicrotask(sleep));
      };
      const e: unknown = await finish(act(card)).then(() => null, (x: unknown) => x);
      clock.mockRestore();
      if (!on) break;
      runs++;
      const where = `message ${k}, ${answered ? "answered" : "answer lost"}`;
      expect(u.mistakes, where).toEqual([]);
      if (e) expect(e, where).toMatchObject({ name: "CardError", fault: "lost" });
    }
    expect(runs).toBeGreaterThan(100);
  }, 60_000);
  it("... and also in the middle of finding out: the proof begins anew", async () => {
    let restarted = 0, went = 0;
    for (const slept of [false, true]) for (let after = 1; after <= 24; after++) for (const answered of [false, true]) {
      const u = base(), { card } = cardRig(u), send = u.send.bind(u);
      let late = 0, n = 0, from = Infinity;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => 1e12 + late);
      u.fault = (c) => (c.n === 40 ? ((from = n), "reply") : undefined); // the doubt
      u.send = (m) => {
        if (++n !== from + after) return send(m);
        // a sleep, with the unit restarted meanwhile or not
        const sleep = () => (slept || (u.restart(), restarted++), (late = 3_600_000));
        if (answered || slept) send(m);
        if (!answered && !slept) return sleep();
        queueMicrotask(() => queueMicrotask(sleep));
      };
      const e: unknown = await finish(card.use("t", (f) => f.put("/a.txt", NEW))).then(() => null, (x: unknown) => x);
      clock.mockRestore();
      expect(u.mistakes, `${after} after the doubt`).toEqual([]);
      if (slept) expect(e).toBeNull(); // only a sleep: found to be the same unit, and the job goes on
      else expect(e).toMatchObject({ fault: "lost" });
      went++;
    }
    expect([went, restarted]).toEqual([96, 48]);
  }, 60_000);
});

describe("somebody presses PLAY", () => {
  const long = () => {
    const u = song();
    for (let i = 0; i < 300; i++) u.add(`/SYX/F${i}.SYX`, OLD);
    return u;
  };
  /** PLAY at the nth readdir; how many more there were while it played. */
  const during = (u: CardUnit, nth: number, r = "readdir") => {
    const seen = { n: 0, after: 0 };
    u.before = (c) => {
      if (c.routine !== r) return;
      if (++seen.n === nth) u.playing = 1;
      else if (u.playing) seen.after++;
    };
    return seen;
  };
  it("in a long folder: the list stops within a few entries", async () => {
    for (const act of [(c: CardService) => c.use("t", (f) => f.list("/SYX")), (c: CardService) => c.backUp(() => undefined), (c: CardService) => c.use("t", (f) => f.used())]) {
      const u = long(), seen = during(u, 20);
      expect((await failed(act(cardRig(u).card))).fault).toBe("playing");
      expect(seen.after).toBeLessThan(5);
      expect(u.mistakes).toEqual([]);
    }
  });
  it("in the removal of a project: the rest stays, that is said, and it goes the next time", async () => {
    const many: Project = new Map([["core.pyr", core(40, 1)], ...Array.from({ length: 64 }, (_, i): [string, Uint8Array] => [`track${i}.mid`, made(20, i)])]);
    const u = base(), seen = during(u, 3, "unlink"), { card } = cardRig(u);
    put(u, "X", many);
    const e = await failed(card.removeProject("X", many));
    expect([e.fault, e.left, seen.after]).toEqual(["playing", ["PYRA_X"], 0]);
    expect(e.message).toContain("remove it again");
    expect(u.files().has("/PYRA_X/core.pyr")).toBe(false);
    u.playing = 0;
    u.before = () => undefined;
    await finish(card.removeProject("X", await finish(card.getProject("X"))));
    expect(u.folders()).toEqual(["/PYRA_OTHER"]);
  });
});

it("a close that got lost is asked for again before the file is taken away", async () => {
  const u = base(), stop = new AbortController();
  let writes = 0, closes = 0;
  u.fault = (c) => {
    if (c.routine === "write" && ++writes === 3) stop.abort();
    return c.routine === "close" && ++closes === 1 ? "request" : undefined;
  };
  const e = await failed(cardRig(u).card.use("t", (f) => f.put("/a.txt", NEW), { signal: stop.signal }));
  expect(e.message).toContain("taken off the card again");
  const did = u.calls.map((c) => c.routine), gone = did.indexOf("unlink");
  expect(did.lastIndexOf("close")).toBeLessThan(gone);
  expect(did.filter((r) => r === "close").length).toBe(2);
});

describe("what was there before is told from what this made", () => {
  it.each(["request", "reply"] as const)("a name that is taken, and the %s of the call that finds it out is lost", async (kind) => {
    for (const what of ["file", "project"] as const) {
      let lost = 0;
      for (let k = 1, on = true; on; k++) {
        const u = song().add("/SYX/B.SYX", OLD), { card } = cardRig(u), before = plain(u.files());
        on = false;
        u.fault = (c) => (c.n === k ? ((on = true), kind) : undefined);
        const e = await failed(what === "file" ? card.use("t", (f) => f.put("/SYX/B.SYX", NEW)) : card.putProject("SONG", SONG));
        expect(plain(u.files())).toEqual(before);
        expect([e.left, `${e.message} ${card.note ?? ""}`], `call ${k}`).toEqual([[], expect.not.stringMatching(/empty/)]);
        if (e.fault === "lost" && /was on the card before/.test(e.message)) lost++;
        // an answer lost is found out about, or a CRC asked for again: from the borrowed memory on it always ends with what the card said
        if (kind === "reply" && k > 2) expect(e.fault, `call ${k}`).toBe("exists");
      }
      if (kind === "request") expect(lost, what).toBeGreaterThan(0);
    }
  });
  it("a file that went, with the unit restarted or a disk error right after: that is said", async () => {
    const u = base().add("/a.txt", OLD), { card } = cardRig(u);
    u.fault = (c) => (c.routine === "unlink" ? (setTimeout(() => u.restart(), 700), "dead after") : undefined);
    const e = await failed(card.use("t", (f) => f.remove("/a.txt", OLD)));
    expect([e.fault, e.left, u.files().has("/a.txt")]).toEqual(["lost", ["a.txt"], false]);
    expect(e.message).toMatch(/a\.txt may be gone from the card\. Your copy is whole/);
    const w = base().add("/a.txt", OLD), r = cardRig(w);
    w.fault = (c) => (c.routine === "unlink" ? "error done" : undefined);
    await finish(r.card.use("t", (f) => f.remove("/a.txt", OLD)));
    expect(r.card.note).toMatch(/a\.txt is off the card, but.*error/);
    const s = base().add("/a.txt", OLD);
    s.fault = (c) => (c.routine === "unlink" ? "error" : undefined);
    expect((await failed(cardRig(s).card.use("t", (f) => f.remove("/a.txt", OLD)))).message).toMatch(/a\.txt is still on the card/);
  });
});

describe("past the first 4 GB of the card", () => {
  const acts: ((c: CardService) => Promise<unknown>)[] = [
    (c) => c.putProject("NEW", small), (c) => c.removeProject("OTHER", OTHER), (c) => c.use("t", (f) => f.put("/a.txt", NEW)), (c) => c.use("t", (f) => f.replace("/synth.txt", NEW, OLD)),
    (c) => c.use("t", (f) => f.remove("/synth.txt", OLD)), (c) => c.use("t", (f) => f.rename("/synth.txt", "/b.txt")), (c) => c.use("t", (f) => f.folder("/SYX")), (c) => c.use("t", (f) => f.put("/PYRA_OTHER/x.mid", NEW)),
    // finishes a change that was cut off: only a name is new
    (c) => c.use("t", async (f) => (await f.put("/c.new", OLD), await f.rename("/c.new", "/c.txt"))),
  ];
  const PER = 64, DATA = 16_384, EDGE = 2 + (PAST - DATA) / PER; // the first cluster that is past them
  const large = { per: PER, data: DATA, entries: 520_000 };
  const unit = (version: string, l: Parameters<CardUnit["laidOut"]>[0], grows = true) => {
    const u = new CardUnit(version).add("/synth.txt", OLD);
    put(u, "OTHER", OTHER);
    u.laidOut({ ...large, ...l });
    u.grows = grows;
    return u;
  };
  it("M3: nobody is asked; the card's own records decide, and most cards are written as they are", async () => {
    for (const l of [{ entries: 30_000 }, { entries: EDGE }, {}, { next: 0xffffffff }, { next: EDGE - 60 }, { next: 40, taken: [[50, 100_000]] as const }, { next: 40, taken: [[EDGE, EDGE + 9000]] as const }])
      for (const act of acts) {
        const u = unit("4.03-M3", l), { card } = cardRig(u);
        await finish(act(card));
        expect([u.mistakes, u.past, u.lent]).toEqual([[], 0, 0]);
      }
  });
  it("M3: where a new file would go past them, nothing is changed, and the owner is told what to do", async () => {
    for (const l of [{ next: EDGE - 2 }, { next: EDGE + 100 }, { next: 519_000 }, { next: 40, taken: [[41, EDGE + 5]] as const }, { next: 40, taken: [[EDGE - 3, EDGE - 2]] as const }, { next: 40, per: 64, data: PAST + 8 }])
      for (const [i, act] of acts.entries()) {
        if (i === 1 || i === 4) continue; // removing takes no room
        const u = unit("4.03-M3", l), before = plain(u.files()), folders = u.folders(), { card } = cardRig(u);
        const e = await failed(act(card));
        expect([e.fault, e.left]).toEqual(["large-card", []]);
        expect(e.message).toMatch(/first 4 GB.*format the card there/s);
        expect([u.calls.some((c) => CHANGES.some((r) => r === c.routine)), u.folders(), u.lent]).toEqual([false, folders, 0]);
        expect(plain(u.files())).toEqual(before);
        if (!("data" in l)) expect(u.mistakes).toEqual([]);
        // M4 writes there as anywhere
        if (!("data" in l)) await finish(act(cardRig(unit("4.03-M4", l)).card));
      }
  });
  it("M3 on 400 cards laid out anyhow: it never writes or reads there", async () => {
    let seed = 7;
    const dice = (n: number) => ((seed ^= seed << 13), (seed ^= seed >>> 17), (seed ^= seed << 5), (seed >>> 0) % n);
    const ends = { done: 0, refused: 0 };
    for (let run = 0; run < 400; run++) {
      const per = [1, 2, 8, 64][dice(4)] ?? 8, edge = 2 + Math.floor((PAST - DATA) / per), near = () => edge - 80 + dice(120);
      const taken = Array.from({ length: dice(4) }, () => { const a = near(); return [a, a + 1 + dice(30)] as const; });
      const u = unit("4.03-M3", { per, entries: edge + 200 + dice(1000), next: dice(3) ? near() : dice(edge), taken }), { card } = cardRig(u);
      const act = acts[dice(acts.length)] ?? acts[0]!;
      const e: unknown = await finish(act(card)).then(() => null, (x: unknown) => x);
      expect(u.mistakes, `run ${run}`).toEqual([]);
      if (e) expect(e, `run ${run}`).toMatchObject({ fault: "large-card" });
      ends[e ? "refused" : "done"]++;
    }
    expect(ends.done).toBeGreaterThan(60);
    expect(ends.refused).toBeGreaterThan(60);
  }, 60_000);
  it("M3 reads nothing that lies there: it would be other bytes, taken for the file", async () => {
    const u = unit("4.03-M3", { next: EDGE + 100 });
    u.grows = false;
    u.add("/far.txt", NEW).add("/FAR", null).add("/FAR/a.txt", OLD);
    const { card } = cardRig(u);
    for (const act of [() => card.use("t", (f) => f.get("/far.txt")), () => card.use("t", (f) => f.list("/FAR")), () => card.backUp(() => undefined), () => card.use("t", (f) => f.remove("/far.txt", NEW))]) {
      const e = await failed(act());
      expect([e.fault, u.mistakes]).toEqual(["large-card", []]);
      expect(e.message).toMatch(/lies past the first 4 GB/);
    }
    expect(same(await finish(card.use("t", (f) => f.get("/synth.txt"))), OLD)).toBe(true);
  });
  it("tells for any firmware whether all of a file lies in the first 4 GB, by each of its clusters", async () => {
    const say = async (l: Parameters<CardUnit["laidOut"]>[0], size = 100_000, version = "4.03-M4") => {
      const u = new CardUnit(version).laidOut({ ...large, ...l }).add("/PyraOs.bin", made(size, 3));
      return finish(cardRig(u).card.use("t", (f) => f.low("/PyraOs.bin")));
    };
    expect(await say({ entries: 30_000 })).toBe(true);
    for (const v of ["4.03-M3", "4.03-M4"]) {
      expect(await say({ next: 50 }, 100_000, v)).toBe(true);
      expect(await say({ next: EDGE - 5 }, 100_000, v)).toBe(true); // its four clusters are the last ones before the edge
      expect(await say({ next: EDGE - 4 }, 100_000, v)).toBe(false); // the last of them is past it
      expect(await say({ next: EDGE + 7 }, 100_000, v)).toBe(false);
      expect(await say({ next: 50, taken: [[53, EDGE]] }, 100_000, v)).toBe(false); // begins low, ends high
      expect(await say({ next: 50 }, 0, v)).toBe(true);
    }
  });
  it("a table that leads back into itself: a file is followed as far as its length goes, a folder as far as one can be, and Stop counts", async () => {
    const stuck = (version: string, l: Parameters<CardUnit["laidOut"]>[0] = {}) => {
      const u = unit(version, { next: 100, ...l }).add("/big.txt", made(70_000, 3)).add("/ROUND", null);
      for (const p of ["/big.txt", "/ROUND"]) u.link(u.firstOf(p) ?? 0, u.firstOf(p) ?? 0);
      return u;
    };
    for (const v of ["4.03-M3", "4.03-M4"]) {
      const u = stuck(v), { card } = cardRig(u);
      expect(same(await finish(card.use("t", (f) => f.get("/big.txt"))), made(70_000, 3))).toBe(true);
      const n = u.heard.length;
      expect(await finish(card.use("t", (f) => f.low("/big.txt")))).toBe(true);
      expect(u.heard.length - n).toBeLessThan(600);
    }
    const u = stuck("4.03-M3"), n = u.heard.length;
    expect(await failed(cardRig(u).card.use("t", (f) => f.list("/ROUND")))).toMatchObject({ fault: "large-card", message: expect.stringContaining("can't be followed") });
    expect(u.heard.length - n).toBeLessThan(1000);
    const w = stuck("4.03-M3", { per: 1, entries: PAST }), stop = new AbortController(), send = w.send.bind(w);
    let sent = 0;
    w.send = (m) => (++sent === 400 && stop.abort(), send(m));
    expect((await failed(cardRig(w).card.use("t", (f) => f.list("/ROUND"), { signal: stop.signal }))).fault).toBe("stopped");
    expect(sent).toBeLessThan(700);
  }, 60_000);
  it("nothing past them: a folder, a file or a piece of one that is up there is seen, by M3 and M4, and Stop counts meanwhile", async () => {
    const seen = (u: CardUnit, signal?: AbortSignal) => finish(cardRig(u).card.use("t", (f) => f.nothingPast(), signal ? { signal } : {}));
    for (const v of ["4.03-M3", "4.03-M4"]) {
      expect(await seen(unit(v, {}))).toBe(true);
      expect(await seen(unit(v, { entries: 30_000 }))).toBe(true);
      expect(await seen(unit(v, { next: EDGE + 100 }).add("/BACKUP", null).laidOut({ next: 50 }))).toBe(false);
      expect(await seen(unit(v, { next: EDGE - 2 }).add("/a.bin", made(70_000, 1)).laidOut({ next: 50 }))).toBe(false); // begins before them, ends past them
      expect(await seen(unit(v, { next: 519_998 }).add("/a", OLD).laidOut({ next: 50 }))).toBe(false); // the very last one
    }
    const u = unit("4.03-M4", {}), stop = new AbortController(), send = u.send.bind(u);
    let sent = 0;
    u.send = (m) => (++sent === 400 && stop.abort(), send(m));
    await expect(seen(u, stop.signal)).rejects.toMatchObject({ fault: "stopped" });
    expect(sent).toBeLessThan(900);
  }, 60_000);
  it("adds up every file, the computers' own too", async () => {
    const u = song().add("/.Trashes/501/big.mov", OLD).add("/\u00e9t\u00e9", null, "TE~1").add("/\u00e9t\u00e9/a.txt", OLD);
    const all = [...u.files().values()].reduce((n, d) => n + d.length, 0);
    expect(await finish(cardRig(u).card.use("t", (f) => f.used()))).toBe(all);
  });
});

describe("a FAT16 card, whose first folder can't grow", () => {
  const full = (free: number, v = "4.03-M4") => new CardUnit(v).add("/synth.txt", OLD).fat16(free);
  it("refuses new names there before anything is changed, says why, and never loses a file on the way", async () => {
    const acts: [string, number, (f: OpenCard) => Promise<unknown>][] = [
      ["put", 2, (f) => f.put("/a.txt", NEW)], ["folder", 2, (f) => f.folder("/SYX")], ["rename", 3, (f) => f.rename("/synth.txt", "/a name of 14 l.txt")],
      ["replace", 4, (f) => f.replace("/synth.txt", NEW, OLD)],
    ];
    for (const v of ["4.03-M3", "4.03-M4"]) for (const [what, need, act] of acts) for (const free of [0, 1, 2, 3, 4, 5]) {
      const u = full(free, v), before = plain(u.files()), { card } = cardRig(u), where = `${what}, ${free} free`;
      if (free >= need) await finish(card.use("t", act));
      else {
        const e = await failed(card.use("t", act));
        expect([e.fault, e.left], where).toEqual(["full", []]);
        expect(e.message, where).toMatch(/first folder is full.*Nothing was changed/);
        expect([plain(u.files()), u.folders()], where).toEqual([before, []]);
      }
      expect(u.mistakes, where).toEqual([]);
    }
    const u = full(1), e = await failed(cardRig(u).card.putProject("NEW", small));
    expect([e.fault, u.folders()]).toEqual(["full", []]);
    // in a folder there is room, and one that is there already needs none
    const w = new CardUnit().add("/synth.txt", OLD).add("/SYX", null).fat16(0);
    await finish(cardRig(w).card.use("t", async (f) => (await f.folder("/SYX"), await f.put("/SYX/a.syx", NEW))));
    expect(same(w.files().get("/SYX/a.syx"), NEW)).toBe(true);
  });
  it("the names have to fit side by side", async () => {
    const u = full(0);
    u.slots = u.slots?.map((s, i) => (i > 100 && i % 2 ? null : s)) ?? null; // two hundred free, none beside another
    expect((await failed(cardRig(u).card.use("t", (f) => f.put("/a.txt", NEW)))).fault).toBe("full");
  });
});

// ---------------------------------------------------------------- 4.03-M5 and later: a guard against the unit's own card work

describe("the page's card work and the unit's own (4.03-M5 and later)", () => {
  const helperOf = (u: CardUnit) => u.heard.reduce((n, m) => n + (m.op === "poke" && m.address < u.lends + HEAP.file ? m.data.length : 0), 0);
  it("the helper goes by the firmware's version", async () => {
    for (const [v, n] of [["4.03-M3", 106], ["4.03-M4", 106], ["4.03-M5", 508], ["4.03-M6", 508]] as const) {
      const u = song(undefined, v);
      await finish(cardRig(u).card.projects());
      expect([helperOf(u), u.mistakes, u.lent], v).toEqual([n, [], 0]);
    }
  });
  it.each([0, 1, 2])("clock switched on in the middle ends the job, and what it had begun goes (output %i)", async (out) => {
    const u = base("4.03-M6");
    u.before = (c) => void (c.routine === "write" && ((u.syncStop = 1), (u.clocks[out] = 1)));
    const e = await failed(cardRig(u).card.use("t", (f) => f.put("/synth.txt", NEW)));
    expect([e.fault, e.left, u.files().has("/synth.txt"), u.lent, u.mounted, u.mistakes]).toEqual(["playing", [], false, 0, false, []]);
  });
  const begun = (u: CardUnit) => u.calls.filter((c) => c.routine === "begin").length;
  it.each([[1, 2], [2, 3], [3, 4], [4, 4], [1e6, 4]])("the card's first reads fail %i times: %i tries, each after a short pause, then the old words", async (bad, tries) => {
    for (const v of ["4.03-M5", "4.03-M6"]) {
      const u = song(undefined, v), at: number[] = [];
      u.badMounts = bad;
      u.before = (c) => void (c.routine === "begin" && at.push(performance.now()));
      const { card } = cardRig(u);
      if (bad < 4) expect(await finish(card.projects())).toHaveLength(2);
      else expect(await failed(card.projects())).toMatchObject({ fault: "no-card", message: "There is no card in the Pyramid, or it can't be read", left: [] });
      expect([begun(u), u.mounted, u.lent, u.mistakes, card.note]).toEqual([tries, false, 0, [], null]);
      const gaps = at.slice(1).map((t, i) => t - (at[i] ?? 0));
      expect([Math.min(...gaps) >= 99, Math.max(...gaps) < 500]).toEqual([true, true]);
    }
  });
  it("only a start that said it failed is tried again: not a refusal, not one whose fate isn't known, and not after Stop, PLAY, a clock or SAVE/LOAD", async () => {
    const then: Record<string, [string, (u: CardUnit, stop: AbortController) => void]> = {
      "SAVE/LOAD": ["project-screen", (u) => u.opens(true)], PLAY: ["playing", (u) => (u.playing = 1)], clock: ["playing", (u) => ((u.syncStop = 1), (u.clocks[0] = 1))], Stop: ["stopped", (_, stop) => stop.abort()],
    };
    for (const [what, [fault, does]] of Object.entries(then)) {
      const u = song(undefined, "4.03-M6"), stop = new AbortController();
      u.badMounts = 1e6;
      u.before = (c) => void (c.routine === "begin" && setTimeout(() => does(u, stop), 20));
      const e = await failed(cardRig(u).card.projects({ signal: stop.signal }));
      expect([e.fault, begun(u), u.lent, u.mistakes], what).toEqual([fault, 1, 0, []]);
    }
    const u = song(undefined, "4.03-M6");
    u.badMounts = 1e6;
    u.fault = (c) => (c.routine === "begin" ? "request" : undefined);
    expect([(await failed(cardRig(u).card.projects())).fault, begun(u), u.lent]).toEqual(["lost", 1, 0]);
    // SAVE/LOAD opened before the first look and closed again: refused once, and that is the end
    const w = song(undefined, "4.03-M6");
    w.before = (c) => void (c.routine === "begin" && w.opens(true));
    expect([(await failed(cardRig(w).card.projects())).fault, begun(w), w.lent, w.mistakes]).toEqual(["busy", 1, 0, []]);
  });
  it("a failed start whose answer got lost: the unit is asked what it said, and then it is tried again like any other", async () => {
    const u = song(undefined, "4.03-M6");
    let n = 0;
    u.badMounts = 1;
    u.fault = (c) => (c.routine === "begin" && !n++ ? "reply" : undefined);
    expect(await finish(cardRig(u).card.projects())).toHaveLength(2);
    expect([begun(u), u.lent, u.mistakes]).toEqual([2, 0, []]);
  });
  it("M3 and M4 are asked once, as before", async () => {
    const u = song(undefined, "4.03-M4");
    u.badMounts = 1;
    expect([(await failed(cardRig(u).card.projects())).fault, u.calls.filter((c) => c.routine === "mount").length, u.lent]).toEqual(["no-card", 1, 0]);
  });
  it("the unit at its card itself: asked again until it is done", async () => {
    const u = base("4.03-M6");
    let n = 0;
    u.before = (c) => void (c.routine && !u.busy && ++n % 4 === 0 && (u.busy = 3));
    await finish(cardRig(u).card.use("t", (f) => f.put("/synth.txt", NEW)));
    expect([same(u.files().get("/synth.txt"), NEW), u.mistakes, u.lent]).toEqual([true, [], 0]);
    expect(n).toBeGreaterThan(25);
  });
  it("... and if it never is: it says so, Stop works meanwhile, and the memory goes back", async () => {
    const u = base("4.03-M6").add("/synth.txt", OLD);
    u.before = (c) => void (c.routine === "read" && (u.busy = 1e6));
    const { card } = cardRig(u), e = await failed(card.use("t", (f) => f.get("/synth.txt")));
    expect([e.fault, e.left, u.lent]).toEqual(["busy", [], 0]);
    expect(e.message).toMatch(/busy with its card.*try again/);
    u.busy = 0;
    const stop = new AbortController();
    u.before = (c) => {
      if (c.routine === "read") ((u.busy = 1e6), setTimeout(() => (stop.abort(), (u.busy = 0)), 700));
    };
    expect((await failed(card.use("t", (f) => f.get("/synth.txt"), { signal: stop.signal }))).fault).toBe("stopped");
    expect(u.lent).toBe(0);
  });
  // The screen says that SAVE/LOAD is up only when the unit has mounted the card anew for it; and it may be closed again before the page looks.
  it.each(Object.keys(cases))("SAVE/LOAD opened at any call, and left open or closed again: %s; nothing of ours is called from then on, and what may be left is said", async (name) => {
    const c = cases[name];
    if (!c) throw new Error(name);
    for (const closed of [false, true]) {
      let runs = 0, ended = 0;
      for (let k = 1, on = true; on; k++) {
        const u = c.start("4.03-M6"), { card } = cardRig(u), where = `${closed ? "closed again" : "open"} at ${k}`;
        on = false;
        u.before = (x) => {
          if (x.n !== k) return;
          on = true;
          u.opens(true);
          if (closed) u.opens(false);
        };
        u.changed = () => c.always(u);
        const e: unknown = await finish(c.act(card, new AbortController().signal)).then(() => null, (x: unknown) => x);
        if (!on) break;
        runs++;
        expect(u.mistakes, where).toEqual([]);
        expect(u.lent, where).toBe(0);
        const said = `${e instanceof CardError ? `${e.message} ${e.left.join(" ")}` : ""} ${card.note ?? ""}`;
        if (e === null) c.done(u);
        else {
          ended++;
          expect(e, where).toBeInstanceOf(CardError);
          expect(["busy", "project-screen", "changed", "not-whole", "lost"], where).toContain((e as CardError).fault);
          u.dead = true; // the unit has the card now: the page couldn't put anything right
          c.clean(u, `${where}: ${said}`);
          u.restart();
          u.changed = () => c.always(u);
          await finish(c.again(u));
        }
      }
      expect(runs).toBeGreaterThan(40);
      expect(ended).toBeGreaterThan(30);
    }
  }, 60_000);

  // The real unit mounts the card in steps, between the page's messages, and says that SAVE/LOAD is up only after the last.
  const opened = async (version: string, at: number, pace: number, closed: boolean) => {
    const u = base(version), { card } = cardRig(u), send = u.send.bind(u);
    let n = 0;
    u.send = (m) => {
      if (++n === at) {
        u.opens(true, pace);
        if (closed) u.opens(false, pace);
      }
      send(m);
    };
    const e: unknown = await finish(card.use("t", (f) => f.put("/a.txt", OLD))).then(() => null, (x: unknown) => x);
    return { u, card, e, hit: n >= at };
  };
  it.each([["4.03-M6", 1, false], ["4.03-M6", 1, true], ["4.03-M6", 3, false], ["4.03-M6", 8, true], ["4.03-M6", 40, false], ["4.03-M5", 2, false]] as const)("SAVE/LOAD opened at any message of a job, start and end too, mounted a step at a time (%s, %i messages a step, closed again: %s): nothing of ours in the middle of that, and the page gets its card", async (version, pace, closed) => {
    const refused = new Set<string>();
    let whole = 0, named = 0, none = 0;
    for (let at = 1; ; at++) {
      const { u, card, e, hit } = await opened(version, at, pace, closed), where = `at message ${at}`;
      if (!hit) break;
      u.settled();
      for (const r of u.refused) refused.add(r);
      expect(u.mistakes, where).toEqual([]);
      expect([u.lent, u.mounted, u.screen], where).toEqual(closed ? [0, false, 0] : [0, true, 4]);
      const there = u.files().get("/a.txt");
      expect(card.note, where).toEqual(e && there ? expect.stringMatching(/^Look at these on the card: a\.txt\.$/) : null);
      if (e === null) (expect(same(there, OLD), where).toBe(true), whole++);
      else {
        expect(e, where).toMatchObject({ fault: expect.stringMatching(/^(busy|project-screen)$/) });
        expect((e as CardError).left, where).toEqual(there ? ["a.txt"] : []);
        there ? named++ : none++;
      }
      if (!closed) u.opens(false);
      await finish(card.projects());
      expect(u.mistakes, where).toEqual([]);
    }
    expect([whole > 0, named > 10, none > 10]).toEqual([true, true, true]);
    // met at each of the unit's steps, by the start, by the end, and between them
    const steps = closed ? 7 : 5;
    for (const r of ["begin", "open", "write", "end"]) for (let left = 1; left <= steps; left++) if (pace === 1) expect(refused, r).toContain(`${r}, ${left} left`);
    for (const r of ["begin", "end"]) expect([...refused].some((x) => x.startsWith(r)), r).toBe(true);
  }, 120_000);
  it("... which the helper of M4 and earlier doesn't see: there SAVE/LOAD has to stay shut", async () => {
    const met = new Set<string>();
    for (let at = 1; ; at += 3) {
      const { u, hit } = await opened("4.03-M4", at, 1, false);
      if (!hit) break;
      for (const m of u.mistakes) met.add(m);
    }
    expect([...met]).toEqual(expect.arrayContaining(["init while the card is the unit's own", "mount while the card is the unit's own", "write while the card is the unit's own"]));
  }, 60_000);
  it("the start is one call and the end is one, and the helper's own word is written once, before the first", async () => {
    for (const v of ["4.03-M5", "4.03-M6"]) {
      const u = base(v);
      await finish(cardRig(u).card.use("t", (f) => f.put("/a.txt", OLD)));
      const r = u.calls.flatMap((c) => c.routine ?? []);
      expect([r[0], r.at(-1)]).toEqual(["begin", "end"]);
      expect(r.filter((x) => ["begin", "end", "unmount", "off", "init", "check", "mount"].includes(x))).toEqual(["begin", "end"]);
      const block = u.lends + HEAP.block, to = u.heard.flatMap((m) => (m.op === "poke" && m.address === block ? [m.data.length] : []));
      expect([to[0], new Set(to.slice(1))]).toEqual([32, new Set([28])]);
      expect(u.mistakes).toEqual([]);
    }
  });
  it("no card at the start: said, let go of, and the memory goes back", async () => {
    const u = base("4.03-M6");
    u.out = true;
    const e = await failed(cardRig(u).card.projects());
    expect([e.fault, u.calls.flatMap((c) => c.routine ?? []), u.lent, u.mistakes]).toEqual(["no-card", ["begin", "begin", "begin", "begin", "end"], 0, []]);
  });
  it("the answer to the start or the end lost: neither is called again on a guess, and nothing stays mounted", async () => {
    for (const r of ["begin", "end"] as const) for (const f of ["request", "reply"] as const) {
      const u = base("4.03-M6");
      let n = 0;
      u.fault = (c) => (c.routine === r && !n++ ? f : undefined);
      const { card } = cardRig(u), e: unknown = await finish(card.use("t", (x) => x.put("/a.txt", OLD))).then(() => null, (x: unknown) => x), where = `${r}: ${f}`;
      if (r === "begin" && f === "request") expect(e, where).toMatchObject({ fault: "lost", left: [] });
      else expect([e, same(u.files().get("/a.txt"), OLD)], where).toEqual([null, true]);
      expect([u.mounted, u.lent, u.mistakes, card.note], where).toEqual([false, 0, [], null]);
    }
  });
});

describe("a stall in a card job", () => {
  /** Nothing gets through for `ms`; then what was sent is answered, in its order (a busy unit), or is gone for good (a network). */
  const stalled = async (ms: number, gone: boolean, at: number, version: string) => {
    const u = base(version), { card } = cardRig(u), send = u.send.bind(u);
    let n = 0, till = 0, waits: Uint8Array[] | null = null;
    u.send = (m) => {
      if (++n === at) {
        waits = [];
        till = performance.now() + ms;
        setTimeout(() => {
          const w = waits ?? [];
          waits = null;
          if (!gone) w.forEach(send);
        }, ms);
      }
      if (waits) waits.push(m);
      else send(m);
    };
    const e: unknown = await finish(card.use("t", (f) => f.put("/synth.txt", NEW))).then(() => null, (x: unknown) => x);
    return { u, e, hit: n >= at, till, card };
  };
  it.each(["4.03-M4", "4.03-M6"])("of up to 2.5 s, at any message once the helper is in: the job goes on (%s)", async (version) => {
    // before: pings, the version, the state, borrowing
    const plain = base(version);
    await finish(cardRig(plain).card.use("t", (f) => f.put("/synth.txt", NEW)));
    const first = 1 + plain.heard.findIndex((m) => m.op === "poke" && m.address === plain.lends + HEAP.file);
    expect(first).toBeLessThan(50);
    let hits = 0;
    for (const ms of [700, 1500, 2500]) for (let k = first; ; k += 7) {
      const r = await stalled(ms, false, k, version), where = `${ms} ms at ${k}`;
      if (!r.hit) break;
      hits++;
      expect(r.e, where).toBeNull();
      expect([same(r.u.files().get("/synth.txt"), NEW), r.u.mistakes, twice(r.u.calls)], where).toEqual([true, [], []]);
      if (r.u.lent) expect(r.card.note, where).toMatch(/7 KB/); // the very last message: the memory given back
    }
    expect(hits).toBeGreaterThan(100);
  }, 60_000);
  it("longer, or with all that was sent meanwhile lost: the job may end, and then as cleanly as ever", async () => {
    let ended = 0;
    for (const [ms, gone] of [[700, true], [8000, false]] as const) for (let k = 30; ; k += 11) {
      const r = await stalled(ms, gone, k, "4.03-M6"), where = `${ms} ms at ${k}`;
      if (!r.hit) break;
      expect([r.u.mistakes, twice(r.u.calls)], where).toEqual([[], []]);
      if (r.e === null) expect(same(r.u.files().get("/synth.txt"), NEW), where).toBe(true);
      else {
        ended++;
        expect(r.e, where).toMatchObject({ fault: "lost" });
        if (r.u.files().has("/synth.txt")) expect(`${String(r.e)}`, where).toContain("synth.txt");
      }
      if (r.u.lent) expect(r.card.note, where).toMatch(/7 KB/);
    }
    expect(ended).toBeGreaterThan(0);
  }, 60_000);
});
