/** The SysEx tab's state: the files of the card's SYX folder, and those from the computer that wait to go there. Nothing here sends SysEx. */
import { CardError, SYSEX_FOLDER, type CardPath, type OpenCard, type SysexReport } from "../contracts.js";
import { saveFile } from "./save.js";
import { sysexFiles } from "./sysex.js";
import { count, shown } from "./text.js";
import { onePer, open, Work, type LocalFile } from "./work.js";

export const LARGEST_SYSEX = 4_000_000;
export interface Kept {
  name: string;
  size: number;
  /** null: not looked into yet */ bytes: Uint8Array | null;
  report: SysexReport | null;
}
const at = (name: string) => `${SYSEX_FOLDER}/${name}` as CardPath;
const equal = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class Shelf extends Work {
  private kept: Kept[] = [];
  /** from the computer, not on the card */
  here: Kept[] = [];
  private chosen: Kept | null = null;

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
    this.kept = found.filter((e) => !e.folder && !e.name.startsWith(".") && /\.syx$/i.test(e.name))
      .map((e) => old.find((o) => o.name === e.name && o.size === e.size) ?? { name: e.name, size: e.size, bytes: null, report: null });
    this.from = card;
  }
  refresh() {
    this.from = null; // what was looked into may have changed
    return this.job("Reading the SYX folder", (c) => this.fill(c));
  }
  private async fetch(f: Kept): Promise<boolean> {
    if (f.bytes) return true;
    return this.job(`Reading ${shown(f.name)}`, async (c) => {
      const bytes = await c.get(at(f.name));
      f.report = sysexFiles.inspect(bytes);
      f.bytes = bytes;
    });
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
    });
    const text = [done ? `${count(done, "file")} put on the card, read back the same.` : "", taken.length ? `Already on the card, not touched: ${taken.slice(0, 5).join(", ")}.` : ""].filter(Boolean).join(" ");
    if (ok) this.say(text, taken.length > 0);
    else if (text) this.say(`${text} ${this.said?.text ?? ""}`, true);
  }
  drop(f: Kept) {
    this.here = this.here.filter((k) => k !== f);
    this.tell();
  }
}
export const shelf = onePer((app) => new Shelf(app, saveFile));
