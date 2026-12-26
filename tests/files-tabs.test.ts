/** The state behind the SysEx and Instruments tabs, on a card that is only a map. */
import { beforeEach, describe, expect, it } from "vitest";
import { CardError, featuresOf, type App, type CardPath, type CardService, type OpenCard } from "../src/contracts.js";
import { definitionFiles } from "../src/files/index.js";
import { Desk } from "../src/files/desk.js";
import { Editor } from "../src/files/editor.js";
import type { Given } from "../src/files/save.js";
import { isRead } from "../src/files/reader.js";
import { LARGEST_SYSEX, Shelf } from "../src/files/shelf.js";
import { Pace } from "../src/files/work.js";

const b = (s: string) => new TextEncoder().encode(s);
const eq = (x: Uint8Array | undefined, y: Uint8Array) => !!x && Buffer.compare(x, y) === 0;
class MapCard {
  files = new Map<string, Uint8Array>();
  folders = new Set<string>();
  did: string[] = [];
  fail: ((what: string) => void) | null = null;
  gate: Promise<void> | null = null;
  signal: AbortSignal | undefined;
  private step(what: string) {
    this.did.push(what);
    this.fail?.(what);
    if (this.signal?.aborted) throw new CardError("stopped", "Stopped");
  }
  private find = (p: string) => [...this.files.keys()].find((k) => k.toLowerCase() === p.toLowerCase());
  open: OpenCard = {
    list: async (f) => {
      this.step(`list ${f}`);
      const at = f === "/" ? "/" : `${f}/`;
      return [...(f === "/" ? [...this.folders].map((n) => ({ name: n.slice(1), size: 0, folder: true })) : []), ...[...this.files].filter(([p]) => p.startsWith(at) && !p.slice(at.length).includes("/")).map(([p, d]) => ({ name: p.slice(at.length), size: d.length, folder: false }))];
    },
    get: async (p) => (this.step(`get ${p}`), this.files.get(p) ?? new Uint8Array()),
    put: async (p, d) => {
      this.step(`put ${p}`);
      if (this.find(p)) throw new CardError("exists", "taken");
      this.files.set(p, d);
    },
    replace: async (p, d, was) => {
      this.step(`replace ${p}`);
      if (!eq(this.files.get(p), was)) throw new CardError("changed", "What is on the card is another file");
      this.files.set(p, d);
    },
    remove: async (p, was) => {
      this.step(`remove ${p}`);
      if (!eq(this.files.get(p), was)) throw new CardError("changed", "What is on the card is another file");
      this.files.delete(p);
    },
    rename: async () => undefined,
    used: async () => 0,
    nothingPast: async () => true,
    room: async () => true,
    low: async () => true,
    folder: async (p) => (this.step(`folder ${p}`), void this.folders.add(p)),
  };
  service = { use: async (_w, fn, o) => {
    this.signal = o?.signal;
    await this.gate;
    return fn(this.open);
  } } as CardService;
}
const local = (name: string, d: Uint8Array | string) => {
  const bytes = typeof d === "string" ? b(d) : d;
  return { name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer };
};
type Bare = { unit: { kind: string; info: { version: string; features: unknown } | null } | null; card: CardService | null };
const unit = (kind = "real", version = "4.03-M4") => ({ kind, session: { status: { phase: "ready" } }, info: { version, features: featuresOf(version) } });
let card: MapCard, app: Bare, saved: [string, string][], gives: Given;
const save = (n: string, d: Uint8Array) => void saved.push([n, new TextDecoder("latin1").decode(d)]);
beforeEach(() => {
  card = new MapCard();
  app = { unit: unit(), card: card.service };
  saved = [];
  gives = "given";
});
const DUMP = Uint8Array.from([0xf0, 0x41, 1, 2, 0xf7]);

describe("Shelf", () => {
  const make = () => new Shelf(app as unknown as App, save, async (n, d) => (gives !== "no" && save(n, d), gives));
  it("lists the SYX folder and looks into a file once", async () => {
    card.folders.add("/SYX");
    card.files.set("/SYX/A.SYX", DUMP).set("/SYX/NOTES.TXT", b("x")).set("/B.SYX", DUMP);
    const s = make();
    expect(s.files).toBeNull();
    await s.refresh();
    expect(s.files?.map((f) => f.name)).toEqual(["A.SYX"]);
    const f = s.files?.[0];
    if (!f) throw new Error("no file");
    await s.look(f);
    expect(s.selected?.report?.maker).toBe("Roland (41)");
    await s.toComputer(f);
    expect(saved.map(([n]) => n)).toEqual(["A.SYX"]);
    expect(card.did.filter((x) => x.startsWith("get"))).toHaveLength(1);
  });
  it("shows an empty card without a SYX folder as empty", async () => {
    const s = make();
    await s.refresh();
    expect([s.files, s.said, card.did]).toEqual([[], null, ["list /"]]);
  });
  it("puts whole files on the card at once, and leaves the names that are taken", async () => {
    card.folders.add("/SYX");
    card.files.set("/SYX/OLD.SYX", b("keep me"));
    const s = make();
    await s.take([local("new one.syx", DUMP), local("old.syx", DUMP), local("cut.syx", DUMP.slice(0, 3)), local("text.syx", "hello")]);
    expect([...card.files.keys()]).toEqual(["/SYX/OLD.SYX", "/SYX/NEW ONE.SYX"]);
    expect(card.files.get("/SYX/OLD.SYX")).toEqual(b("keep me"));
    expect(s.here.map((f) => f.name)).toEqual(["OLD.SYX", "CUT.SYX"]);
    expect(s.said).toEqual({ bad: true, text: "1 file put on the card, read back the same. Already on the card, not touched: OLD.SYX. CUT.SYX is damaged: look at it before you put it on the card. text.syx holds no SysEx." });
    expect(s.files?.find((f) => f.name === "NEW ONE.SYX")?.report?.whole).toBe(true);
  });
  it("works without a unit, keeps two files of one name apart, and refuses a huge one unread", async () => {
    app.unit = null;
    app.card = null;
    const s = make();
    await s.take([local("a.syx", DUMP), local("a.syx", DUMP), { name: "big.syx", size: LARGEST_SYSEX + 1, arrayBuffer: () => Promise.reject(new Error("read")) }, { name: "gone.syx", size: 1, arrayBuffer: () => Promise.reject(new Error("gone")) }]);
    expect(s.here.map((f) => f.name)).toEqual(["A.SYX", "A 2.SYX"]);
    expect(s.said?.text).toMatch(/big.syx is too large.*gone.syx can't be read/);
    await s.put(s.here);
    expect(s.said?.text).toContain("Connect your Pyramid");
  });
  it("keeps what didn't get there when the card fails, and says what may be left", async () => {
    const s = make();
    card.fail = (w) => {
      if (w.includes("B.SYX")) throw new CardError("disk", "The card reports an error", ["/SYX/B.SYX"]);
    };
    await s.take([local("a.syx", DUMP), local("b.syx", DUMP), local("c.syx", DUMP)]);
    expect(s.here.map((f) => f.name)).toEqual(["B.SYX", "C.SYX"]);
    expect(s.said).toEqual({ bad: true, text: "1 file put on the card, read back the same. The card reports an error. Left on the card, perhaps unfinished: /SYX/B.SYX." });
    expect(s.busy).toBeNull();
  });
  it("stops when told to, takes one job at a time, and forgets another unit's card", async () => {
    let go = () => undefined as void;
    card.gate = new Promise((r) => (go = r));
    const s = make(), one = s.refresh();
    expect(s.busy?.doing).toBe("Reading the SYX folder");
    expect(await s.refresh()).toBe(false);
    s.cancel();
    go();
    await one;
    expect(s.said).toEqual({ text: "Stopped.", bad: false });
    await s.refresh();
    expect(s.files).toEqual([]);
    app.card = new MapCard().service;
    expect(s.files).toBeNull();
  });
  it("offers nothing on firmware it doesn't know, and warns before M4", () => {
    app.unit = unit("real", "4.03-M9");
    expect(make().closed).toContain("4.03-M9");
    app.unit = unit("real", "4.03-M3");
    expect([make().closed, make().careful?.slice(0, 17)]).toEqual([null, "Leave the card in"]);
    app.unit = unit();
    expect(make().careful).toBeNull();
  });
});

describe("Shelf: a file off the card", () => {
  const OTHER = Uint8Array.from([0xf0, 0x41, 9, 9, 0xf7]);
  const make = () => new Shelf(app as unknown as App, save, async (n, d) => (gives !== "no" && save(n, d), gives));
  const begin = async (name = "A.SYX") => {
    card.folders.add("/SYX");
    card.files.set("/SYX/A.SYX", DUMP).set("/SYX/B.SYX", OTHER).set("/SYX/EMPTY.SYX", new Uint8Array());
    const s = make();
    await s.refresh();
    const f = s.files?.find((x) => x.name === name);
    if (!f) throw new Error(name);
    return { s, f };
  };
  const removals = () => card.did.filter((x) => x.startsWith("remove"));
  it("asked first, read, a copy kept, and only then removed", async () => {
    const { s, f } = await begin();
    await s.look(f);
    await s.remove(); // nobody was asked
    s.ask(f);
    expect(s.asking).toEqual({ f, given: "no" });
    await s.copy();
    await s.remove(); // no copy yet
    gives = "no";
    await s.keepCopy();
    await s.remove(); // the owner changed their mind
    expect([removals(), card.files.has("/SYX/A.SYX")]).toEqual([[], true]);
    gives = "given";
    await s.keepCopy();
    expect([saved, s.asking?.given]).toEqual([[["A.SYX", new TextDecoder("latin1").decode(DUMP)]], "given"]);
    await s.remove();
    expect([...card.files.keys()]).toEqual(["/SYX/B.SYX", "/SYX/EMPTY.SYX"]);
    expect([s.files?.map((x) => x.name), s.asking, s.selected, s.said?.bad]).toEqual([["B.SYX", "EMPTY.SYX"], null, null, false]);
    expect(s.said?.text).toContain("A.SYX was removed from the card");
  });
  it("reads it first when nobody has looked into it; an empty file needs no copy", async () => {
    const { s, f } = await begin();
    s.ask(f);
    await s.keepCopy();
    expect([saved, s.asking?.given]).toEqual([[], "no"]);
    await s.copy();
    expect(card.did.at(-1)).toBe("get /SYX/A.SYX");
    s.ask(null);
    expect(s.asking).toBeNull();
    const empty = s.files?.find((x) => x.name === "EMPTY.SYX");
    s.ask(empty ?? null);
    await s.copy();
    await s.remove();
    expect([saved, card.files.has("/SYX/EMPTY.SYX")]).toEqual([[], false]);
  });
  it("another file under that name by now: nothing is removed, and the copy doesn't count any more", async () => {
    const { s, f } = await begin();
    s.ask(f);
    await s.copy();
    await s.keepCopy();
    card.files.set("/SYX/A.SYX", OTHER);
    await s.remove();
    expect([card.files.get("/SYX/A.SYX"), s.asking, f.bytes, s.said?.bad]).toEqual([OTHER, null, null, true]);
    expect(s.said?.text).toMatch(/another file\. Press Read again/);
  });
  it("stopped, playing, or no answer: the same copy still counts, and the same again ends it, also when the file had gone after all", async () => {
    for (const how of ["stopped", "playing", "lost", "lost after it went"] as const) {
      card = new MapCard();
      app.card = card.service;
      const { s, f } = await begin();
      s.ask(f);
      await s.copy();
      await s.keepCopy();
      const real = card.open.remove;
      card.open.remove = async (p, was) => {
        if (how === "lost after it went") await real(p, was);
        throw new CardError(how === "stopped" ? "stopped" : how === "playing" ? "playing" : "lost", "It ended", how.startsWith("lost") ? ["SYX/A.SYX"] : []);
      };
      await s.remove();
      expect([s.asking?.f === f, s.asking?.given, s.files?.includes(f)], how).toEqual([true, "given", true]);
      expect(s.said, how).toEqual(how === "stopped" ? { text: "Stopped.", bad: false } : { bad: true, text: expect.stringContaining("It ended") });
      card.open.remove = async (p, was) => {
        if (!card.files.has(p)) throw new CardError("missing", "It isn't on the card");
        return real(p, was);
      };
      await s.remove();
      expect([card.files.has("/SYX/A.SYX"), s.files?.includes(f), s.asking, s.said?.bad], how).toEqual([false, false, null, false]);
      expect(s.said?.text, how).toContain(how === "lost after it went" ? "was off the card already" : "was removed");
    }
  });
  it("another card, or the list read anew: nobody is asked about the old one any more", async () => {
    const { s, f } = await begin();
    s.ask(f);
    await s.copy();
    await s.keepCopy();
    await s.refresh();
    expect(s.asking).toBeNull();
    s.ask(s.files?.[0] ?? null);
    app.card = new MapCard().service;
    expect(s.asking).toBeNull();
    await s.remove();
    expect(removals()).toEqual([]);
  });
  it("a name that this page can't send: it says so and reads nothing; a long one that the Pyramid can't be told is no hindrance", async () => {
    const long = `${"L".repeat(80)}.SYX`;
    card.files.set("/SYX/FRAN\u00c7AIS.SYX", DUMP).set(`/SYX/${"X".repeat(130)}.SYX`, DUMP).set(`/SYX/${long}`, DUMP);
    const { s } = await begin();
    const n = card.did.length;
    for (const f of (s.files ?? []).filter((x) => /^(FRAN|X)/.test(x.name))) {
      s.ask(f);
      expect([s.asking, s.said?.bad]).toEqual([null, true]);
      expect(s.said?.text).toMatch(/can't use the name.*in a computer/);
    }
    expect(card.did.length).toBe(n);
    s.ask(s.files?.find((x) => x.name === long) ?? null);
    await s.copy();
    await s.keepCopy();
    await s.remove();
    expect(card.files.has(`/SYX/${long}`)).toBe(false);
  });
});

describe("Editor", () => {
  const make = () => new Editor(app as unknown as App, save, async (n, d) => (gives !== "no" && save(n, d), gives));
  const text = (name: string, out: string, channel: number, more = "") => `NAME:${name.padEnd(8)}\r\nOUT:${out}\r\nCHANNEL:${channel}\r\n${more}`;
  const on = (p: string) => new TextDecoder().decode(card.files.get(p));
  it("reads the card's root, changes a name and puts the file back, the old one saved first", async () => {
    const old = text("BASS", "B", 2, "7:VOLUME  \r\n");
    card.files.set("/bass.txt", b(old)).set("/readme.TXT", b("hello")).set("/x.y.txt", b(old)).set("/PyraOs.bin", b("no"));
    const e = make();
    await e.refresh();
    expect(e.files.map((f) => [f.name, f.definitions.length])).toEqual([["bass.txt", 1], ["readme.TXT", 0]]);
    expect([e.used, e.blocked]).toEqual([1, "The card has it like this already."]);
    e.rename("controls", 7, "LOUDNESS!!");
    e.rename("notes", 36, "B\u00c4SS");
    e.rename("controls", 8, "  ");
    expect(e.blocked).toBeNull();
    await e.put();
    expect(saved).toEqual([["bass (old).txt", old]]);
    expect(on("/bass.txt")).toBe(text("BASS", "B", 2, "7:LOUDNESS\r\nN36:BASS\r\n"));
    expect([e.selected?.file.changed, e.said?.bad]).toEqual([false, false]);
    // the page can't know what became of that download: the card has the old one still, under a name the Pyramid doesn't read
    expect([on("/bass.old"), isRead("bass.old")]).toEqual([old, false]);
    expect(e.said?.text).toContain("stays on the card as bass.old");
    e.rename("controls", 7, "THIRD");
    await e.put();
    expect([on("/bass.old"), on("/bass.o2")]).toEqual([old, text("BASS", "B", 2, "7:LOUDNESS\r\nN36:BASS\r\n")]);
    // back to the first and to the third again: no copy twice
    for (const n of ["LOUDNESS", "THIRD"]) {
      e.rename("controls", 7, n);
      await e.put();
    }
    expect([...card.files.keys()].filter((k) => k.startsWith("/bass")).sort()).toEqual(["/bass.o2", "/bass.o3", "/bass.old", "/bass.txt"]);
  });
  it("doesn't write a thing when the old file can't be set aside", async () => {
    const old = text("BASS", "B", 2);
    card.files.set("/bass.txt", b(old));
    const e = make();
    await e.refresh();
    e.edit({ channel: 3 });
    card.fail = (w) => {
      if (w === "put /bass.old") throw new CardError("full", "The card is full");
    };
    await e.put();
    expect([on("/bass.txt"), e.said?.bad]).toEqual([old, true]);
  });
  it("a change that was cut off after the old file had gone: doing the same again ends it", async () => {
    const old = text("BASS", "B", 2), e = make();
    card.files.set("/bass.txt", b(old));
    await e.refresh();
    e.edit({ channel: 3 });
    let tries = 0;
    // on the real card: bass.old and bass.new are there, bass.txt isn't, and the unit is gone
    card.open.replace = async (p, d, was) => {
      if (!tries++) {
        card.files.delete(p);
        card.files.set("/bass.new", d);
        throw new CardError("lost", "The Pyramid stopped answering. bass.new is the new one, whole: do the same again", ["bass.new"]);
      }
      expect([card.files.has(p), eq(card.files.get("/bass.new"), d), eq(was, b(old))]).toEqual([false, true, true]);
      card.files.delete("/bass.new");
      card.files.set(p, d);
    };
    await e.put();
    expect([e.said?.bad, e.selected?.file.changed]).toEqual([true, true]);
    expect(e.said?.text).toContain("is also on the card, as bass.old");
    await e.put();
    expect([e.said?.bad, on("/bass.txt")]).toEqual([false, text("BASS", "B", 3)]);
    expect([...card.files.keys()].sort()).toEqual(["/bass.old", "/bass.txt"]);
    expect(e.said?.text).toContain("stays on the card as bass.old");
  });
  it("stopped or failed after the old file was set aside: it is said that a copy is there", async () => {
    for (const how of ["stop", "playing"] as const) {
      card = new MapCard();
      app.card = card.service;
      card.files.set("/bass.txt", b(text("BASS", "B", 2)));
      const e = make();
      await e.refresh();
      e.edit({ channel: 3 });
      card.fail = (w) => {
        if (!w.startsWith("replace")) return;
        if (how === "stop") throw new CardError("stopped", "Stopped");
        throw new CardError("playing", "The Pyramid is playing: stop it first. bass.txt is as it was");
      };
      await e.put();
      expect(card.files.has("/bass.old")).toBe(true);
      expect(e.said).toEqual({ bad: how !== "stop", text: expect.stringMatching(/^(Stopped|The Pyramid is playing).*also on the card, as bass\.old, which the Pyramid doesn't read\.$/) });
    }
  });
  it("makes a new one on a free channel, called after its instrument, and never writes over a file", async () => {
    card.files.set("/new.txt", b(text("ONE", "A", 1)));
    const e = make();
    e.create();
    expect(e.blocked).toBe("Read the card first.");
    await e.refresh();
    e.create();
    expect(e.selected?.d).toMatchObject({ name: "NEW", out: "A", channel: 2 });
    expect(e.nameOf(e.selected!.file)).toBe("new2.txt");
    e.edit({ name: "PAD 1" });
    expect(e.nameOf(e.selected!.file)).toBe("pad 1.txt");
    await e.put();
    expect([...card.files.keys()]).toEqual(["/new.txt", "/pad 1.txt"]);
    expect(saved).toEqual([]);
    expect(e.selected?.file.was).not.toBeNull();
  });
  it("leaves a file alone that somebody changed meanwhile, and keeps the edit", async () => {
    card.files.set("/a.txt", b(text("A", "A", 1)));
    const e = make();
    await e.refresh();
    e.edit({ channel: 5 });
    card.files.set("/a.txt", b(text("OTHER", "A", 9)));
    await e.put();
    expect(e.said).toEqual({ bad: true, text: "a.txt on the card isn't the file you have here. Nothing was changed: read the card again." });
    expect(card.files.size).toBe(1);
    await e.refresh();
    expect(e.files.map((f) => [f.definitions[0]?.name, f.definitions[0]?.channel, !!f.was, f.changed])).toEqual([["OTHER", 9, true, false], ["A", 5, false, true]]);
  });
  it("keeps an edit over a new reading of the same file, and undoes it", async () => {
    card.files.set("/a.txt", b(text("A", "A", 1)));
    const e = make();
    await e.refresh();
    e.edit({ channel: 5 });
    await e.refresh();
    expect([e.files.length, e.selected?.d.channel, e.selected?.file.changed]).toEqual([1, 5, true]);
    e.undo();
    expect([e.selected?.d.channel, e.selected?.file.changed]).toEqual([1, false]);
  });
  it("counts the card's 16 places, and lets a file shrink on a card that is over", async () => {
    const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => text(`I${from + i}`, "A", i + 1)).join("");
    card.files.set("/a.txt", b(many(16, 0)));
    const e = make();
    await e.refresh();
    e.create();
    expect(e.blocked).toContain("That makes 17 instruments");
    card.files.set("/b.txt", b(many(3, 20)));
    await e.refresh();
    expect(e.used).toBe(19);
    e.select(e.files[1]!, 0);
    await e.remove();
    expect([e.selected?.file.definitions.length, e.blocked]).toEqual([2, null]);
    expect(e.problems.some((p) => p.level === "stops" && p.text.includes("16 places"))).toBe(true);
  });
  it("takes a file off the card only with a copy saved, and only the one it knows", async () => {
    const t = text("A", "A", 1);
    card.files.set("/a.txt", b(t));
    const e = make();
    await e.refresh();
    expect(e.removal).toContain("Keep a copy on your computer first");
    await e.remove(); // no copy yet
    gives = "no";
    await e.keepCopy(); // the visitor changed their mind
    expect(e.copied).toBe("no");
    await e.remove();
    expect([card.files.size, card.did.some((d) => d.startsWith("remove"))]).toEqual([1, false]);
    gives = "given";
    await e.keepCopy();
    expect(e.copied).toBe("given");
    card.files.set("/a.txt", b(`${t}1:X\r\n`));
    await e.remove();
    expect([card.files.size, e.files.length, e.said?.bad]).toEqual([1, 1, true]);
    card.files.set("/a.txt", b(t));
    await e.remove();
    expect([card.files.size, e.files.length, saved.at(-1)]).toEqual([0, 0, ["a (old).txt", t]]);
  });
  it("never puts the demo unit's files on a real card", async () => {
    app.unit = unit("demo");
    card.files.set("/a.txt", b(text("DEMO", "A", 1)));
    const e = make();
    await e.refresh();
    e.copy();
    const real = new MapCard();
    app = Object.assign(app, { unit: unit(), card: real.service });
    await e.refresh();
    expect(e.files.map((f) => f.demo)).toEqual([true]);
    e.edit({ name: "MINE" });
    await e.put();
    expect([e.said?.text, real.files.size]).toEqual(["This one comes from the demo unit. It can't go on a real card.", 0]);
  });
  it("opens files from the computer, bad ones too, and saves what the Pyramid reads", async () => {
    app.unit = null;
    const e = make();
    await e.openFiles([local("My.Synth.txt", "NAME: SYN\nOUT: USB\nCHANNEL: 3\n7:VOL\n"), local("x.txt", Uint8Array.from([0, 1, 2])), local("My.Synth.txt", text("TWO", "A", 1))]);
    expect(e.files.map((f) => f.name)).toEqual(["My_Synth.txt", "My_Synth2.txt"]);
    expect(e.said?.text).toBe("x.txt: This isn't a text file. It was not opened.");
    e.select(e.files[0]!, 0);
    e.toComputer();
    expect(saved).toEqual([["My_Synth.txt", text("SYN", "USB", 3, "7:VOL     \r\n")]]);
    e.edit({ name: " " });
    e.toComputer();
    expect(e.said?.text).toBe("An instrument has no name.");
  });
  it("doesn't change anything while the card is in use", async () => {
    card.files.set("/a.txt", b(text("A", "A", 1)));
    const e = make();
    await e.refresh();
    let go = () => undefined as void;
    card.gate = new Promise((r) => (go = r));
    e.edit({ channel: 2 });
    const job = e.put();
    e.edit({ channel: 3 });
    e.create();
    await e.remove();
    go();
    await job;
    expect([e.files.length, e.selected?.d.channel, definitionFiles.parse(card.files.get("/a.txt" as CardPath)!).definitions[0]?.channel]).toEqual([1, 2, 2]);
  });
});

describe("Desk", () => {
  const song = new Map([["core.pyr", b("x")], ["a.mid", b("yy")]]);
  it("takes a project off the card only after its copy was kept, or the owner has said that it is there", async () => {
    const did: string[] = [];
    const service = { projects: async () => [{ name: "SONG", files: 2, bytes: 3 }], getProject: async () => (did.push("get"), song), removeProject: async (_n: string, was: unknown) => void did.push(was === song ? "remove" : "remove something else") };
    app.card = service as unknown as CardService;
    const d = new Desk(app as unknown as App, save, async (n) => (saved.push([n, ""]), gives));
    await d.refresh();
    d.ask(d.projects![0]!);
    await d.remove();
    await d.keepCopy(); // nothing read yet
    expect([did, saved]).toEqual([[], []]);
    await d.copy();
    await d.remove();
    gives = "no"; // the save dialog was closed
    await d.keepCopy();
    await d.remove();
    expect([did, d.asking?.given, d.projects?.length]).toEqual([["get"], "no", 1]);
    gives = "given";
    await d.keepCopy();
    expect([did, d.asking?.given]).toEqual([["get"], "given"]); // still there: the second click removes
    await d.remove();
    expect([did, d.projects?.length, d.asking, saved.at(-1)?.[0]]).toEqual([["get", "remove"], 0, null, "SONG.zip"]);
    expect(d.said?.text).not.toContain("downloads");
  });
  it("a removal that was cut off goes on with the copy that was kept, and never asks for another of the same name", async () => {
    let there: Map<string, Uint8Array> = new Map(song), stop: string | null = "playing";
    const given: unknown[] = [];
    const service = {
      projects: async () => [{ name: "SONG", files: there.size, bytes: 3 }], getProject: async () => new Map(there),
      removeProject: async (_n: string, was: unknown) => {
        given.push(was);
        there.delete("core.pyr");
        if (stop) throw new CardError(stop as "playing", "Stopped in the middle. Your copy is whole; remove it again to go on", ["PYRA_SONG"]);
        there.clear();
      },
    };
    app.card = service as unknown as CardService;
    const make = () => new Desk(app as unknown as App, save, async (n) => (saved.push([n, ""]), gives));
    const d = make();
    await d.refresh();
    d.ask(d.projects![0]!);
    await d.copy();
    await d.keepCopy();
    const whole = d.asking?.files;
    await d.remove();
    expect([d.said?.bad, d.asking?.given, d.asking?.files === whole, d.asking?.as]).toEqual([true, "given", true, "SONG.zip"]);
    stop = null;
    await d.remove();
    expect([given.length, given[1] === whole, saved.map(([n]) => n), d.asking, d.projects?.length]).toEqual([2, true, ["SONG.zip"], null, 0]);
    // the page was loaded again meanwhile: what is left gets a name of its own
    there = new Map([["a.mid", b("yy")]]);
    const later = make();
    await later.refresh();
    later.ask(later.projects![0]!);
    await later.copy();
    await later.keepCopy();
    expect([later.asking?.rest, saved.at(-1)?.[0]]).toEqual([true, "SONG-leftovers.zip"]);
    // the card holds something else than what was copied: that copy is no good for going on
    stop = "changed";
    await later.remove();
    expect(later.asking).toBeNull();
  });
});

it("the time left of a job of several parts is each part's own", () => {
  const p = new Pace(), part = (doing: string, done: number, total: number) => ({ doing, done, total });
  p.next(part("Looking", 0, 100), 0);
  expect(p.next(part("Looking", 50, 100), 60_000)).toBe("about 60 s left");
  p.next(part("Writing", 0, 500), 100_000);
  expect(p.next(part("Writing", 100, 500), 110_000)).toBe("about 40 s left");
  // the next part has the same total: the count went back
  p.next(part("Reading", 5, 500), 200_000);
  expect(p.next(part("Reading", 104, 500), 210_000)).toBe("about 40 s left");
});
