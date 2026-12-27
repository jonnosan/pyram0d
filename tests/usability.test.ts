/** What the page says of the card and when it stops saying it; names that aren't kept yet; what each button does. */
import { describe, expect, it, vi } from "vitest";
import { Log } from "jtx-panel-kit/core/log";
import { CardError, featuresOf, type App, type CardFault, type CardService, type PanelState } from "../src/contracts.js";
import { Desk } from "../src/files/desk.js";
import { Editor } from "../src/files/editor.js";
import { Shelf } from "../src/files/shelf.js";
import { KEYS } from "../src/keys.js";
import { computerKey, computerKeys, DOES, hintOf } from "../src/keyhelp.js";
import { askBeforeLeaving } from "../src/leaving.js";
import { NARROW, NARROW_REST, NARROW_TOP, WIDE } from "../src/panel.js";
import { describer } from "../src/unit/meaning.js";
import { listen } from "../src/views/keyboard.js";

const state = (o: Partial<PanelState> = {}) => ({ mode: "LIVE", playing: false, projectScreen: false, bpm: 120, track: 1, sequence: 1, project: "", sysex: 0, ...o }) as PanelState;
const world = (service: object) => {
  const log = new Log(describer(() => null));
  const app = {
    unit: { kind: "real", session: { status: { phase: "ready" } }, info: { version: "4.03-M6", features: featuresOf("4.03-M6") }, state: state() } as { state: PanelState } | null,
    card: { note: null, ...service } as unknown as CardService | null, log,
  };
  return { app, as: app as unknown as App, lines: () => log.entries.map((e) => e.text) };
};
const fails = (fault: CardFault, text: string, left: string[] = []) => async () => {
  throw new CardError(fault, text, left);
};
const PLAYS = "The Pyramid is playing: stop it first";
const song = new Map([["core.pyr", new Uint8Array(3)]]);

describe("what is said about the card", () => {
  it("a refusal goes once the Pyramid is stopped, or SAVE/LOAD is left; until then it stays", async () => {
    for (const [fault, text, on] of [["playing", PLAYS, { playing: true }], ["project-screen", "SAVE/LOAD is open on the Pyramid: press LIVE on it to close it first", { projectScreen: true }]] as const) {
      const w = world({ projects: fails(fault, text) }), d = new Desk(w.as, vi.fn());
      await d.refresh(); // the page's own state is a moment old, and says nothing yet
      expect(d.said?.bad, fault).toBe(true);
      w.app.unit!.state = state(on);
      expect(d.said, fault).not.toBeNull();
      w.app.unit!.state = state({ bpm: 90 });
      expect(d.said, fault).toBeNull();
    }
  });
  it("it stays when something had been begun, or for a clock that is in the way of a Pyramid that is stopped", async () => {
    const w = world({ projects: async (o: { progress(p: object): void }) => (o.progress({ doing: "x", done: 1, total: 2 }), fails("playing", PLAYS)()) }), d = new Desk(w.as, vi.fn());
    await d.refresh();
    w.app.unit!.state = state();
    expect(d.said?.text).toContain("is playing");
    const c = world({ projects: fails("playing", "The Pyramid sends MIDI clock although it is stopped") }), e = new Desk(c.as, vi.fn());
    await e.refresh();
    c.app.unit!.state = state();
    expect(e.said?.text).toContain("MIDI clock");
  });
  it("it goes with the unit, and with OK, a note about the card too", async () => {
    const w = world({ projects: fails("disk", "The card reports an error"), note: "Look at the card." }), d = new Desk(w.as, vi.fn());
    await d.refresh();
    expect([d.said?.text, d.note]).toEqual(["The card reports an error.", "Look at the card."]);
    d.hush();
    expect([d.said, d.note]).toEqual([null, null]);
    await d.refresh();
    expect(d.note).toBe("Look at the card."); // the next job says it anew
    w.app.unit = null;
    expect(d.said).toBeNull();
  });
  it("playing, or with SAVE/LOAD open, the card's buttons are dimmed with the reason; a job asks the unit itself", async () => {
    const projects = vi.fn(async () => []), w = world({ projects }), d = new Desk(w.as, vi.fn());
    w.app.unit!.state = state({ playing: true });
    expect([d.closed, d.playing]).toEqual(["The Pyramid is playing. Stop it to use the card.", true]);
    w.app.unit!.state = state({ projectScreen: true });
    expect(d.closed).toBe("SAVE/LOAD is open on the Pyramid. Press LIVE on it to use the card.");
    // after a dump the page has left SAVE/LOAD itself, and its state is a moment old
    expect(await d.refresh()).toBe(true);
    w.app.unit!.state = state();
    expect(d.closed).toBeNull();
  });
  it("Stop answers at once, and only once", async () => {
    let end = () => undefined as void;
    const w = world({ projects: () => new Promise((_, no) => (end = () => no(new CardError("stopped", "Stopped")))) }), d = new Desk(w.as, vi.fn());
    const job = d.refresh();
    expect([d.began, d.stopping, d.waits]).toEqual(["Reading the list of projects", false, false]);
    d.cancel();
    expect(d.stopping).toBe(true);
    (w.app.unit as unknown as { session: { status: { phase: string } } }).session.status.phase = "silent";
    expect(d.waits).toBe(true);
    end();
    await job;
    expect([d.stopping, d.waits, d.said]).toEqual([false, false, { text: "Stopped.", bad: false }]);
  });
  it("a backup that isn't made says so, and that the card is as it was", async () => {
    for (const [fault, says] of [["lost", /^The Pyramid stopped answering, so no backup was made\. Nothing on the card was changed\. When/], ["stopped", /^Stopped, so no backup/], ["disk", /error\. No backup was made\.$/]] as const) {
      const w = world({ backUp: fails(fault, "The card reports an error") }), save = vi.fn(), d = new Desk(w.as, save);
      await d.backUp();
      expect([d.said?.text, save.mock.calls.length], fault).toEqual([expect.stringMatching(says), 0]);
    }
  });
  it("a project that didn't go on: what is on the card now, by the name that was typed", async () => {
    const put = async (e: () => Promise<never>) => {
      const w = world({ putProject: e }), d = new Desk(w.as, vi.fn());
      d.waiting = [{ name: "THIRD", files: song }];
      await d.put(d.waiting[0]!);
      return { d, w };
    };
    expect((await put(fails("stopped", "Stopped"))).d.said).toEqual({ text: "Stopped. Nothing of THIRD was left on the card.", bad: false });
    expect((await put(fails("full", "PYRA_THIRD: the card refuses: it is full, or the file is protected"))).d.said?.text).toBe("THIRD was not put on the card: the card is full, or protected. Nothing of it was left there.");
    // another reason, or something left: the card's own words
    expect((await put(fails("full", "The card's first folder is full"))).d.said?.text).toContain("first folder");
    expect((await put(fails("full", "The card is full", ["PYRA_THIRD"]))).d.said?.text).toContain("Left on the card, perhaps unfinished: PYRA_THIRD");
  });
  it("a name that is taken: said beside its name until another is typed, with both ways on, and nothing written over", async () => {
    const w = world({ putProject: fails("exists", "There is a project NIGHTBUS on the card already. Nothing was changed") }), d = new Desk(w.as, vi.fn());
    d.waiting = [{ name: "NIGHTBUS", files: song }, { name: "OTHER", files: song }];
    await d.put(d.waiting[0]!);
    expect([d.clash(d.waiting[0]!), d.clash(d.waiting[1]!), d.said]).toEqual([expect.stringMatching(/nothing was changed.*another name.*Remove….*keep a copy/), null, null]);
    d.rename(d.waiting[0]!, "NIGHTBUS2");
    expect(d.clash(d.waiting[0]!)).toBeNull();
  });
  it("and that goes when the name is free again: the project removed, or no longer there when the card is read", async () => {
    let on = [{ name: "Nightbus", files: 1, bytes: 3 }];
    const w = world({ projects: async () => on, putProject: fails("exists", "There is a project NIGHTBUS on the card already"), getProject: async () => song, removeProject: async () => undefined });
    const d = new Desk(w.as, vi.fn(), async () => "saved"), clash = async () => (await d.put(d.waiting[0]!), d.clash(d.waiting[0]!) !== null);
    d.waiting = [{ name: "NIGHTBUS", files: song }];
    await d.refresh();
    expect(await clash()).toBe(true);
    await d.refresh(); // still there
    expect(d.clash(d.waiting[0]!)).not.toBeNull();
    d.ask(d.projects![0]!);
    await d.copy();
    await d.keepCopy();
    await d.remove();
    expect([d.projects, d.clash(d.waiting[0]!)]).toEqual([[], null]);
    expect(await clash()).toBe(true); // the list is old, and the card knows better
    on = [];
    await d.refresh();
    expect(d.clash(d.waiting[0]!)).toBeNull();
  });
  it("a refusal and an error are lines of the log, once each, with no bytes", async () => {
    const w = world({ projects: fails("playing", PLAYS), putProject: fails("full", "PYRA_X: the card refuses: it is full, or the file is protected") }), d = new Desk(w.as, vi.fn());
    await d.refresh();
    d.say("all is well");
    expect(w.lines()).toEqual([`page: ${PLAYS}.`]);
    expect(w.app.log.entries[0]).toMatchObject({ size: 0 });
    await d.backUp();
    expect(w.lines().length).toBeGreaterThan(1);
  });
});

it("a dump just saved is the file chosen, with what the Pyramid said of it, and isn't read back", async () => {
  const got = vi.fn(), open = { list: async (f: string) => (f === "/" ? [{ name: "SYX", size: 0, folder: true }] : [{ name: "DUMP001.SYX", size: 9000, folder: false }]), get: got };
  const w = world({ use: async (_: string, fn: (c: object) => unknown) => fn(open) }), s = new Shelf(w.as, vi.fn());
  await s.arrived("DUMP001.SYX", 9000, "24 messages, 9,000 bytes");
  expect([s.selected?.name, s.selected?.caught, s.selected?.report, got.mock.calls.length]).toEqual(["DUMP001.SYX", "24 messages, 9,000 bytes", null, 0]);
});

describe("names that are nowhere else", () => {
  it("unsaved from the first change until they are on the computer or on the card", async () => {
    const w = world({}), e = new Editor(w.as, vi.fn());
    expect(e.unsaved).toBe(false);
    e.create();
    expect(e.unsaved).toBe(true);
    e.toComputer();
    expect(e.unsaved).toBe(false);
    e.rename("controls", 7, "LOUD");
    expect(e.unsaved).toBe(true);
    await e.remove();
    expect([e.files.length, e.unsaved]).toEqual([0, false]);
    const text = new TextEncoder().encode("NAME:SYN     \r\nOUT:USB\r\nCHANNEL:3\r\n");
    await e.openFiles([{ name: "a.txt", size: text.length, arrayBuffer: async () => text.slice().buffer }]);
    expect([e.files.length, e.unsaved]).toEqual([1, false]); // it lies on the computer
    e.edit({ channel: 4 });
    expect(e.unsaved).toBe(true);
  });
  it("what was said about a file goes with the next change of it", () => {
    const e = new Editor(world({}).as, vi.fn());
    e.create();
    e.say("new.txt is on the card");
    e.edit({ channel: 9 });
    expect(e.said).toBeNull();
  });
  it("the browser asks by a listener of its own, which the end of a job doesn't take away", () => {
    const on = new Set<unknown>(), win = { addEventListener: (_: string, f: unknown) => void on.add(f), removeEventListener: (_: string, f: unknown) => void on.delete(f) };
    let lose = false, look = () => undefined as void;
    const it = (n = 0) => ({ subscribe: (f: () => void) => ((look = f), () => void n) });
    const one = askBeforeLeaving(it(), () => lose, win);
    expect(on.size).toBe(0);
    lose = true;
    look();
    look();
    expect(on.size).toBe(1);
    const e = { preventDefault: vi.fn(), returnValue: undefined };
    (([...on][0]) as (x: object) => void)(e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    askBeforeLeaving(it(), () => true, win)(); // another's begins and ends
    expect(on.size).toBe(1);
    one();
    expect(on.size).toBe(0);
  });
});

describe("the panel's words", () => {
  it("every control has one row, and every key a tooltip with its computer key", () => {
    const ids = DOES.flatMap((d) => d.ids);
    expect([...ids].sort()).toEqual([...KEYS.keys(), "touch"].sort());
    for (const c of WIDE.controls) if (c.kind === "key") expect(c.hint, c.id).toBe(hintOf(c.id));
    expect(hintOf("play")).toMatch(/^Play, and pause\..*Computer key: Space$/);
    expect([computerKey("second"), computerKey("pad1"), computerKey("pad9"), computerKey("live")]).toEqual(["Shift", "1", "Q", ""]);
    expect(computerKeys(DOES.find((d) => d.ids[0] === "pad1")!)).toBe("1 to 8, Q to I");
  });
  it("the narrow panel is cut in two between two rows: nothing is lost, and nothing lies across the cut", () => {
    for (const what of ["controls", "texts", "shapes"] as const) expect(NARROW_TOP[what].length + NARROW_REST[what].length).toBe(NARROW[what].length);
    expect(NARROW_TOP.controls.map((c) => c.id)).toEqual(["screen", "enc"]);
    const cut = NARROW_REST.view[1];
    for (const c of NARROW_REST.controls) expect(c.y - (c.kind === "key" ? c.h / 2 : c.kind === "encoder" ? c.r : 0), c.id).toBeGreaterThanOrEqual(cut);
    const at = (id: string) => NARROW.controls.find((c) => c.id === id)!.y;
    expect(at("touch")).toBeGreaterThan(at("pad16"));
    expect(NARROW.controls.find((c) => c.id === "touch")).not.toHaveProperty("untested");
  });
  it("the arrows and Enter are for the encoder that was clicked, and for DATA at any other time", () => {
    const ears = new Map<string, (e: object) => void>(), encoder = { tagName: "g", closest: () => ({}) }, key = { tagName: "g", closest: () => null };
    const doc = { activeElement: null as object | null, body: {} };
    const win = { document: doc, addEventListener: (t: string, f: (e: object) => void) => ears.set(t, f), removeEventListener() {} };
    const did: string[] = [];
    listen({ down: (k) => did.push(k), up() {}, turn: (n) => did.push(`${n}`) }, win as unknown as Window);
    const press = (code: string) => {
      const e = { code, key: code, preventDefault: vi.fn(), stopPropagation() {} };
      ears.get("keydown")!(e);
      ears.get("keyup")!(e);
      return e.preventDefault.mock.calls.length > 0;
    };
    press("ArrowUp");
    doc.activeElement = key;
    press("ArrowDown");
    press("Enter");
    expect(did.splice(0)).toEqual(["1", "-1", "enc"]);
    doc.activeElement = encoder;
    expect([press("ArrowUp"), press("Enter")]).toEqual([false, false]); // left to the drawn encoder
    press("Space");
    expect(did).toEqual(["play"]);
  });
});
