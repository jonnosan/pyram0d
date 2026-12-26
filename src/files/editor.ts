/** The Instruments tab's state: the definition files of the card's root, and new ones that aren't there yet. */
import { CardError, type CardPath, type Definition, type OpenCard, type Problem } from "../contracts.js";
import { askBeforeLeaving } from "../leaving.js";
import { definitionFiles, faults, LARGEST } from "./definitions.js";
import { isRead, PLACES, unitReads } from "./reader.js";
import { saveFile, type Given } from "./save.js";
import { ascii, same, shown, stem } from "./text.js";
import { onePer, open, Work, type LocalFile } from "./work.js";

export interface DefFile {
  /** On the card, or opened from the computer. A new one is called after its instrument (`nameOf`). */
  name: string | null;
  /** as it is on the card; null: not there */
  was: Uint8Array | null;
  definitions: readonly Definition[];
  rest: readonly string[];
  /** about the file as it was read */
  problems: readonly Problem[];
  changed: boolean;
  /** instruments in it on the card */ places: number;
  /** came from the demo unit's card: never goes on a real one */
  demo: boolean;
}
const equal = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const root = (name: string) => `/${name}` as CardPath;

export class Editor extends Work {
  files: DefFile[] = [];
  private sel: { file: DefFile; at: number } | null = null;
  /** a file on its way off the card, and what became of its copy */
  leaving: { file: DefFile; given: Given } | null = null;

  /** files as they were given to the browser to keep, or came from the computer: an edit makes another one of them */
  private readonly kept = new WeakSet<DefFile>();
  /** Would a closed tab take names with it that are nowhere else? */
  get unsaved() {
    return this.files.some((f) => f.changed && !this.kept.has(f));
  }
  get selected() {
    const s = this.sel;
    const d = s && this.files.includes(s.file) ? s.file.definitions[s.at] : undefined;
    return s && d ? { ...s, d } : null;
  }
  select(file: DefFile, at: number) {
    this.sel = { file, at };
    this.leaving = null;
    this.tell();
  }
  nameOf(f: DefFile): string {
    if (f.name) return f.name;
    const base = (stem(f.definitions[0]?.name ?? "", 12) || "instrument").toLowerCase();
    let n = 1, name = `${base}.txt`;
    while (this.files.some((o) => o !== f && equal(o.name ?? "", name))) name = `${base}${++n}.txt`;
    return name;
  }
  get onCard() {
    return this.files.filter((f) => f.was);
  }
  /** Places used on the card as it is now. */
  get used() {
    return this.files.reduce((n, f) => n + f.places, 0);
  }
  /** About all of them together, with the instrument each is about. */
  get problems(): { text: string; level: Problem["level"]; file?: DefFile; at?: number }[] {
    const flat = this.files.flatMap((file) => file.definitions.map((_, at) => ({ file, at })));
    return definitionFiles.check(this.files.map((f) => ({ file: this.nameOf(f), definitions: f.definitions }))).map((p) => ({ text: p.text, level: p.level, ...(p.at === undefined ? {} : flat[p.at]) }));
  }

  // ---- editing
  private swap(old: DefFile, now: DefFile) {
    this.files = this.files.map((f) => (f === old ? now : f));
    if (this.sel?.file === old) this.sel = { file: now, at: Math.min(this.sel.at, Math.max(0, now.definitions.length - 1)) };
    this.tell();
  }
  edit(change: Partial<Definition>) {
    const s = this.selected;
    if (!s || this.busy) return;
    this.said = null; // it was about the file as it was
    this.swap(s.file, { ...s.file, changed: true, definitions: s.file.definitions.map((d, i) => (i === s.at ? { ...d, ...change } : d)) });
  }
  /** "" takes the name away. */
  rename(what: "controls" | "notes", number: number, name: string) {
    const s = this.selected;
    if (!s) return;
    const m = new Map(s.d[what]);
    const text = ascii(name).slice(0, what === "notes" ? 4 : 8);
    if (text.trim()) m.set(number, text);
    else m.delete(number);
    this.edit({ [what]: m });
  }
  private add(f: DefFile) {
    this.files = [...this.files, f];
    this.sel = { file: f, at: 0 };
    this.tell();
  }
  /** The first channel of that output with no instrument. */
  private freeChannel(out: Definition["out"]) {
    const taken = new Set(this.files.flatMap((f) => f.definitions).filter((d) => d.out === out).map((d) => d.channel));
    for (let n = 1; n <= 16; n++) if (!taken.has(n)) return n;
    return 1;
  }
  create() {
    if (this.busy) return;
    this.add({ name: null, was: null, rest: [], problems: [], changed: true, places: 0, demo: false, definitions: [{ name: "NEW", out: "A", channel: this.freeChannel("A"), controls: new Map(), notes: new Map() }] });
  }
  copy() {
    const s = this.selected;
    if (!s || this.busy) return;
    this.add({ name: null, was: null, rest: [], problems: [], changed: true, places: 0, demo: s.file.demo, definitions: [{ ...s.d, channel: this.freeChannel(s.d.out) }] });
  }
  /** Back to what the card holds. */
  undo() {
    const f = this.selected?.file;
    if (f?.was && f.name && !this.busy) this.swap(f, this.fromCard(f.name, f.was, f.demo));
  }
  async openFiles(files: readonly LocalFile[]) {
    const bad: string[] = [];
    for (const f of files) {
      const bytes = await open(f, LARGEST);
      if (typeof bytes === "string") {
        bad.push(bytes);
        continue;
      }
      const p = definitionFiles.parse(bytes);
      if (!p.definitions.length) {
        bad.push(`${shown(f.name)}: ${p.problems[0]?.text ?? "nothing in it."}`);
        continue;
      }
      const base = stem(f.name) || "instrument";
      let n = 1, name = `${base}.txt`;
      while (this.files.some((o) => equal(this.nameOf(o), name))) name = `${base}${++n}.txt`;
      const file: DefFile = { name, was: null, ...p, changed: true, places: 0, demo: false };
      this.kept.add(file);
      this.add(file);
    }
    this.say(bad.slice(0, 5).join(" "), bad.length > 0);
  }
  toComputer() {
    const f = this.selected?.file;
    if (!f) return;
    try {
      this.save(this.nameOf(f), definitionFiles.format(f.definitions, f.rest));
      this.kept.add(f);
      this.tell();
    } catch (e) {
      this.say((e as Error).message, true);
    }
  }

  // ---- the card
  private fromCard(name: string, was: Uint8Array, demo: boolean): DefFile {
    const p = definitionFiles.parse(was);
    return { name, was, ...p, changed: false, places: p.definitions.length, demo };
  }
  /** Reads every file the Pyramid would. What was changed here is kept: beside the card's file if that one is another by now. */
  refresh() {
    const demo = this.app.unit?.kind === "demo", card = this.app.card;
    return this.job("Reading the instrument files", async (c) => {
      const found: DefFile[] = [];
      for (const e of await c.list("/")) {
        if (e.folder || !isRead(e.name)) continue;
        if (e.size > LARGEST) found.push({ name: e.name, was: new Uint8Array(0), definitions: [], rest: [], changed: false, places: 0, demo, problems: [{ level: "stops", text: "This is too large for a definition file. It was not opened." }] });
        else found.push(this.fromCard(e.name, await c.get(root(e.name)), demo));
      }
      const chosen = this.selected;
      const mine: DefFile[] = [];
      for (const f of this.files) {
        if (!f.changed) continue;
        const i = found.findIndex((o) => f.was && f.name && equal(o.name ?? "", f.name) && o.demo === f.demo && same(o.was ?? new Uint8Array(0), f.was));
        if (i >= 0) found[i] = f;
        else {
          const its = f.was ? { ...f, name: null, was: null, places: 0 } : f;
          if (this.kept.has(f)) this.kept.add(its);
          mine.push(its);
        }
      }
      this.files = [...found, ...mine];
      this.from = card;
      const again = chosen && this.files.find((f) => f === chosen.file || (f.name !== null && f.name === chosen.file.name));
      this.sel = again ? { file: again, at: Math.min(chosen.at, Math.max(0, again.definitions.length - 1)) } : null;
      const first = this.files.find((f) => f.definitions.length);
      if (!this.selected && first) this.sel = { file: first, at: 0 };
    });
  }
  /** Why the selected instrument's file can't go on the card now, or null. */
  get blocked(): string | null {
    const f = this.selected?.file;
    if (!f) return "Choose an instrument first.";
    if (this.busy) return "The card is in use.";
    if (this.closed) return this.closed;
    if (f.demo && this.app.unit?.kind !== "demo") return "This one comes from the demo unit. It can't go on a real card.";
    if (!this.read) return "Read the card first.";
    const bad = f.definitions.flatMap(faults)[0];
    if (bad) return bad;
    if (!f.changed) return "The card has it like this already.";
    const name = this.nameOf(f);
    if (!isRead(name)) return `The Pyramid doesn't read ${shown(name)}: a name ends in .txt and has no other dot.`;
    if (!f.was && this.onCard.some((o) => equal(o.name ?? "", name))) return `${shown(name)} is on the card already.`;
    const after = this.used - f.places + f.definitions.length;
    if (after > PLACES && after > this.used) return `That makes ${after} instruments, and the Pyramid has ${PLACES} places.`;
    if (!f.was && this.onCard.length >= PLACES) return `The Pyramid reads ${PLACES} files, and there are ${this.onCard.length} on the card.`;
    return null;
  }
  /** The old file under a name the Pyramid doesn't read, before the new one takes its place: `bass.old`, then `.o2` and so on. "": there is
   *  none to set aside, since a change was cut off after it had gone: `replace` then finishes that one, or refuses. */
  private async setAside(c: OpenCard, name: string, was: Uint8Array): Promise<string> {
    const all = await c.list("/"), there = (n: string) => all.find((e) => equal(e.name, n));
    const live = there(name), base = name.slice(0, name.indexOf(".")), named = (n: number) => `${base}.${n === 1 ? "old" : `o${n}`}`;
    if (!live) {
      for (let n = 1, e; (e = there(named(n))); n++) if (!e.folder && e.size === was.length && same(await c.get(root(named(n))), was)) return named(n);
      return "";
    }
    if ( live.size !== was.length || !same(await c.get(root(name)), was)) throw new CardError("changed", `${shown(name)} on the card isn't the file you have here. Nothing was changed: read the card again`);
    for (let n = 1; n < 100; n++) {
      const as = named(n), e = there(as);
      if (!e) return (await c.put(root(as), was), as);
      if (!e.folder && e.size === was.length && same(await c.get(root(as)), was)) return as;
    }
    throw new CardError("exists", `There are 99 older copies of ${shown(name)} on the card. Take some off in a computer first. Nothing was changed`);
  }
  async put() {
    const s = this.selected, stop = this.blocked;
    if (!s || stop) return this.say(stop ?? "", true);
    const f = s.file, name = this.nameOf(f), was = f.was;
    const bytes = definitionFiles.format(f.definitions, f.rest);
    const read = unitReads([bytes]);
    if (read.length !== Math.min(PLACES, f.definitions.length) || read.some((r, i) => r.out !== f.definitions[i]?.out || r.channel !== f.definitions[i]?.channel)) return this.say("This file wouldn't be read as it is shown. Nothing was written.", true);
    if (was) this.save(`${stem(name)} (old).txt`, was);
    let old = "";
    const ok = await this.job(`Putting ${shown(name)} on the card`, async (c) => {
      if (!was) return c.put(root(name), bytes);
      old = await this.setAside(c, name, was);
      await c.replace(root(name), bytes, was);
    }, was ? "Stopped." : `Stopped. Nothing of ${shown(name)} was left on the card.`);
    if (ok) {
      this.swap(f, this.fromCard(name, bytes, f.demo));
      this.say(`${shown(name)} is on the card, read back the same. Switch the Pyramid off and on to see the names.${old ? ` The old file stays on the card as ${shown(old)}, which the Pyramid doesn't read, and was given to the browser too.` : was ? " The old file was given to the browser." : ""}`);
    } else if (old) this.say(`${this.said?.text ?? ""} The file as it was is also on the card, as ${shown(old)}, which the Pyramid doesn't read.`.trim(), this.said?.bad);
  }
  /** What `remove` will do, to ask first. */
  get removal(): string | null {
    const s = this.selected;
    if (!s) return null;
    if (s.file.definitions.length > 1) return `Take ${shown(s.d.name)} out of ${shown(this.nameOf(s.file))}? The card changes only when you put the file on it.`;
    return s.file.was ? `Take ${shown(this.nameOf(s.file))} off the card? Keep a copy on your computer first.` : `Drop ${shown(s.d.name)}? It isn't on the card.`;
  }
  /** Straight from a click, so that the browser may ask for a place. */
  async keepCopy() {
    const f = this.selected?.file;
    if (!f?.was || !f.name) return;
    const given = await this.keep(`${stem(f.name)} (old).txt`, f.was);
    if (given !== "no" && this.selected?.file === f) this.leaving = { file: f, given };
    this.tell();
  }
  /** What became of the copy of the selected instrument's file; null: it isn't needed, since that isn't on the card or only shrinks. */
  get copied(): Given | null {
    const s = this.selected;
    if (!s?.file.was || s.file.definitions.length > 1) return null;
    return this.leaving?.file === s.file ? this.leaving.given : "no";
  }
  async remove() {
    const s = this.selected;
    if (!s || this.busy) return;
    const { file: f, at } = s;
    if (f.definitions.length > 1) return void this.swap(f, { ...f, changed: true, definitions: f.definitions.filter((_, i) => i !== at) });
    if (f.was && f.name) {
      const name = f.name, was = f.was;
      if (!this.read) return this.say("Read the card first.", true);
      if (this.closed) return this.say(this.closed, true);
      if (this.copied === "no") return;
      if (!(await this.job(`Taking ${shown(name)} off the card`, (c) => c.remove(root(name), was)))) return;
      this.say(`${shown(name)} is off the card. Its copy is ${stem(name)} (old).txt.`);
    }
    this.files = this.files.filter((o) => o !== f);
    this.tell();
  }
}
export const editor = onePer((app) => {
  const e = new Editor(app, saveFile);
  askBeforeLeaving(e, () => e.unsaved);
  return e;
});
