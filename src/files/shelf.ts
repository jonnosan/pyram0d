/** The SysEx tab's state: the files of the card's SYX folder, and those from the computer that wait to go there. Sending and
 *  catching are traffic.ts. */
import { usable } from "../card/index.js";
import { CardError, SYSEX_FOLDER, type CardPath, type OpenCard, type SysexReport } from "../contracts.js";
import { saveFile, type Given } from "./save.js";
import { sysexFiles } from "./sysex.js";
import { count, shown } from "./text.js";
import { onePer, open, Work, type LocalFile } from "./work.js";

export const LARGEST_SYSEX = 4_000_000;
export interface Kept {
  name: string;
  size: number;
  /** null: not looked into yet */ bytes: Uint8Array | null;
  report: SysexReport | null;
  /** a dump that the Pyramid has just saved: what it said itself about it, until somebody looks inside */ caught?: string;
}
/** A file on its way off the card: read, then its copy kept, and only then removed. */
export interface Going {
  f: Kept;
  /** what became of the copy */ given: Given;
}
const at = (name: string) => `${SYSEX_FOLDER}/${name}` as CardPath;
const equal = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class Shelf extends Work {
  private kept: Kept[] = [];
  /** from the computer, not on the card */
  here: Kept[] = [];
  private chosen: Kept | null = null;
  private going: Going | null = null;

  /** null: the card hasn't been read. */
  get files(): readonly Kept[] | null {
    return this.read ? this.kept : null;
  }
  get selected() {
    return this.chosen && (this.here.includes(this.chosen) || this.files?.includes(this.chosen)) ? this.chosen : null;
  }
  private async fill(c: OpenCard, known: readonly Kept[] = []) {
    const card = this.app.card, old = [...known, ...(this.read ? this.kept : [])];
    const found = (await c.list("/")).some((e) => e.folder && equal(`/${e.name}`, SYSEX_FOLDER)) ? await c.list(SYSEX_FOLDER) : [];
    this.kept = found.filter((e) => !e.folder && !e.name.startsWith(".") && /\.(syx|bad)$/i.test(e.name))
      .map((e) => old.find((o) => o.name === e.name && o.size === e.size) ?? { name: e.name, size: e.size, bytes: null, report: null });
    this.from = card;
  }
  refresh() {
    this.from = null; // what was looked into may have changed
    return this.job("Reading the SYX folder", (c) => this.fill(c));
  }
  /** The Pyramid has just saved a dump, and it is the one chosen now. If the card can't be read, the list takes the name on its word. Not read
   *  back here: a large one takes a minute over USB, and somebody may want to catch the next. */
  async arrived(name: string, size: number, caught: string) {
    const ok = await this.job("Reading the SYX folder", (c) => this.fill(c));
    if (this.read && !this.kept.some((k) => equal(k.name, name))) this.kept = [...this.kept, { name, size, bytes: null, report: null }];
    const f = this.files?.find((k) => equal(k.name, name));
    if (f) {
      f.caught = caught;
      this.chosen = f;
      this.tell();
    }
    if (ok) return;
    this.say(`${name} is on the card, but this list couldn't be read again: ${this.said?.text ?? ""}`, true);
  }
  private async fetch(f: Kept): Promise<boolean> {
    if (f.bytes) return true;
    let bytes: Uint8Array = new Uint8Array(0);
    if (!(await this.job(`Reading ${shown(f.name)}`, async (c) => void (bytes = await c.get(at(f.name)))))) return false;
    // not before the job is over: who sees what is in it may go on at once
    f.report = sysexFiles.inspect(bytes);
    f.bytes = bytes;
    this.tell();
    return true;
  }
  async look(f: Kept) {
    this.chosen = f;
    this.tell();
    if (f.size > LARGEST_SYSEX) return this.say(`${shown(f.name)} is too large to look into.`, true);
    await this.fetch(f);
  }
  async toComputer(f: Kept) {
    if (await this.fetch(f)) if (f.bytes) this.save(f.name, f.bytes);
  }
  /** Files chosen or dropped. Whole ones go on the card at once if it can be used; the rest wait, with the reason. */
  async take(files: readonly LocalFile[]) {
    const bad: string[] = [], good: Kept[] = [];
    this.said = null;
    for (const f of files) {
      const bytes = await open(f, LARGEST_SYSEX);
      if (typeof bytes === "string") {
        bad.push(bytes);
        continue;
      }
      const report = sysexFiles.inspect(bytes);
      if (!report.messages.length) {
        bad.push(`${shown(f.name)} holds no SysEx.`);
        continue;
      }
      const k: Kept = { name: this.free(sysexFiles.cardName(f.name)), size: bytes.length, bytes, report };
      this.here = [...this.here, k];
      this.chosen = k;
      if (report.whole) good.push(k);
      else bad.push(`${k.name} is damaged: look at it before you put it on the card.`);
    }
    this.tell();
    if (good.length && !this.closed && !this.busy) await this.put(good);
    const before = (this.said as Shelf["said"])?.text;
    if (bad.length) this.say([before, ...bad.slice(0, 5), bad.length > 5 ? `And ${bad.length - 5} more.` : ""].filter(Boolean).join(" "), true);
  }
  /** Not taken by another file that waits here. The card has the last word, in `put`. */
  private free(name: string) {
    const base = name.replace(/\.SYX$/, "");
    let n = 1, out = name;
    while (this.here.some((k) => equal(k.name, out))) out = `${base} ${++n}.SYX`;
    return out;
  }
  async put(files: readonly Kept[]) {
    let done = 0;
    const taken: string[] = [];
    const ok = await this.job(files.length === 1 ? `Putting ${files[0]?.name ?? ""} on the card` : `Putting ${files.length} files on the card`, async (c) => {
      await c.folder(SYSEX_FOLDER);
      for (const f of files) {
        if (!f.bytes) continue;
        try {
          await c.put(at(f.name), f.bytes);
        } catch (e) {
          if (!(e instanceof CardError) || e.fault !== "exists") throw e;
          taken.push(f.name);
          continue;
        }
        done++;
        this.here = this.here.filter((k) => k !== f);
        if (this.read) this.kept = [...this.kept, f];
      }
      await this.fill(c, files.filter((f) => !taken.includes(f.name)));
    }, files.length === 1 ? `Stopped. Nothing of ${files[0]?.name ?? ""} was left on the card.` : "Stopped. The files still marked 'on this computer' are not on the card.");
    const text = [done ? `${count(done, "file")} put on the card, read back the same.` : "", taken.length ? `Already on the card, not touched: ${taken.slice(0, 5).join(", ")}.` : ""].filter(Boolean).join(" ");
    if (ok) this.say(text, taken.length > 0);
    else if (text) this.say(`${text} ${this.said?.text ?? ""}`, this.said?.bad ?? true);
  }
  /** The file that the owner was asked about. None any more once the card's list is another one. */
  get asking(): Going | null {
    return this.going && this.files?.includes(this.going.f) ? this.going : null;
  }
  ask(f: Kept | null) {
    this.said = null;
    this.going = null;
    if (f && !usable(at(f.name))) return this.say(`This page can't use the name ${shown(f.name)}, so it can't read the file or remove it. Do that with the card in a computer.`, true);
    this.going = f && { f, given: "no" };
    this.tell();
  }
  /** Read it, for the copy. */
  async copy() {
    const a = this.asking;
    if (!a || !(await this.fetch(a.f))) return;
    // an empty file has nothing to keep
    if (this.going === a && !a.f.bytes?.length) this.going = { ...a, given: "saved" };
    this.tell();
  }
  /** Straight from a click, so that the browser may ask for a place. */
  async keepCopy() {
    const a = this.asking;
    if (!a?.f.bytes) return;
    const given = await this.keep(a.f.name, a.f.bytes);
    if (this.going === a && given !== "no") this.going = { ...a, given };
    this.tell();
  }
  /** Only after its copy was kept, or the owner has said that it is there; and only if the card still holds the same bytes. After a stop, or an
   *  answer that never came, the same again goes on: the copy that was kept stays the one it goes by. */
  async remove() {
    const a = this.asking, was = a?.f.bytes;
    if (!a || !was || a.given === "no") return;
    const { f } = a;
    let before = false, other = false;
    const ok = await this.job(`Removing ${shown(f.name)}`, async (c) => {
      try {
        await c.remove(at(f.name), was);
      } catch (e) {
        if (!(e instanceof CardError)) throw e;
        if (e.fault === "missing") return void (before = true); // by an earlier try whose answer was lost, or by somebody else
        other = e.fault === "changed";
        throw e;
      }
    });
    if (other) {
      // what was looked into is another file by now, and so is what was kept
      this.going = null;
      f.bytes = f.report = null;
      return this.say(`${this.said?.text ?? ""} Press Read again, then look at it once more.`, true);
    }
    if (!ok) return;
    this.going = null;
    this.kept = this.kept.filter((k) => k !== f);
    const copy = was.length ? ` Its copy is ${shown(f.name)}, or the name you gave it.` : "";
    this.say(`${shown(f.name)} ${before ? "was off the card already" : "was removed from the card"}.${copy}`);
  }
  drop(f: Kept) {
    this.here = this.here.filter((k) => k !== f);
    this.tell();
  }
}
export const shelf = onePer((app) => new Shelf(app, saveFile));
