/** The Card tab's state: the card's projects, those from the computer that wait to go there, and the backup. */
import { projectsIn, projectsInZip, zipCard, zipProject, type Found } from "../card/index.js";
import { CardError, type CardService, type Project } from "../contracts.js";
import { DEMO_MARK } from "../demo/files.js";
import { saveFile, type Given } from "./save.js";
import { count, shown } from "./text.js";
import { clean, onePer, open, Work, why, type LocalFile, type Save } from "./work.js";

export interface OnCard {
  name: string;
  files: number;
  bytes: number;
}
export interface Waiting {
  /** as the owner wants to call it on the card */ name: string;
  files: Project;
}
/** A project on its way off the card: read, then its copy kept, and only then removed. */
export interface Leaving {
  p: OnCard;
  /** null: not read yet */ files: Project | null;
  /** the zip's name */ as: string;
  /** no core.pyr in it: the rest of a project whose removal was cut off before the page was loaded again */ rest: boolean;
  /** what became of the copy */ given: Given;
}
const LARGEST = 64_000_000;
type SaveParts = (name: string, bytes: Uint8Array | readonly Uint8Array<ArrayBuffer>[]) => void;
/** A project of the demo unit: a few lines, and no Pyramid could play it. */
export const isDemo = (p: Project) => new TextDecoder("latin1").decode((p.get("core.pyr") ?? new Uint8Array()).subarray(0, 400)).includes(DEMO_MARK);
/** As the card's file system sees it. */
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const fileName = (name: string) => name.replace(/[^A-Za-z0-9_ -]/g, "_");

export class Desk extends Work {
  private list: OnCard[] = [];
  /** from the computer */
  waiting: Waiting[] = [];
  asking: Leaving | null = null;
  /** a project whose name is taken on the card: said beside its name, where another can be typed */
  private taken: { w: Waiting; name: string; card: CardService | null } | null = null;

  /** null: the card hasn't been read. */
  get projects(): readonly OnCard[] | null {
    return this.read ? this.list : null;
  }
  async refresh() {
    const card = this.app.card;
    return this.service("Reading the list of projects", async (c, o) => {
      this.list = await c.projects(o);
      this.from = card;
      const t = this.taken;
      if (t?.card === card && !this.list.some((p) => sameName(p.name, t.name))) this.taken = null;
    });
  }
  /** How this copy of the page names a file: one from the demo unit says so. */
  private called(name: string) {
    return `${this.app.unit?.kind === "demo" ? "demo-" : ""}${fileName(name)}`;
  }
  /** What is left of a project never gets the name that its whole copy has. */
  private zipName(name: string, files: Project) {
    return `${this.called(name)}${files.size && !files.has("core.pyr") ? "-leftovers" : ""}.zip`;
  }
  async toComputer(p: OnCard) {
    await this.service(`Reading ${shown(p.name)}`, async (c, o) => {
      const files = await c.getProject(p.name, o);
      this.save(this.zipName(p.name, files), zipProject(p.name, files));
      this.said = { text: `${shown(p.name)} was given to the browser as a zip, ${count(files.size, "file")}.`, bad: false };
    });
  }
  async backUp() {
    const day = new Date(), two = (n: number) => String(n).padStart(2, "0");
    const ok = await this.service("Backing up the card", async (c, o) => {
      const parts = await zipCard(c, o, day);
      const name = `${this.called("pyramid-card")}-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.zip`;
      (this.save as SaveParts)(name, parts);
      this.said = { text: `The whole card was given to the browser as ${name}. Look that it is there before you rely on it.`, bad: false };
    }, "Stopped, so no backup was made. Nothing on the card was changed.");
    const e = this.failed;
    if (ok || !e || e.fault === "stopped") return;
    this.say(e.fault === "lost" ? "The Pyramid stopped answering, so no backup was made. Nothing on the card was changed. When it answers again, back up once more."
      : `${why(e)} No backup was made.`, true);
  }
  ask(p: OnCard | null) {
    this.asking = p && { p, files: null, as: `${this.called(p.name)}.zip`, given: "no", rest: false };
    this.tell();
  }
  /** Read it, for the copy. */
  async copy() {
    const a = this.asking;
    if (!a) return;
    await this.service(`Reading ${shown(a.p.name)}`, async (c, o) => {
      const files = await c.getProject(a.p.name, o);
      // an empty folder has nothing to keep
      if (this.asking === a) this.asking = { ...a, files, as: this.zipName(a.p.name, files), rest: files.size > 0 && !files.has("core.pyr"), given: files.size ? "no" : "saved" };
    });
  }
  /** Straight from a click, so that the browser may ask for a place. */
  async keepCopy() {
    const a = this.asking;
    if (!a?.files) return;
    const given = await this.keep(a.as, zipProject(a.p.name, a.files));
    if (this.asking === a && given !== "no") this.asking = { ...a, given };
    this.tell();
  }
  /** Only after its copy was kept, or the owner has said that it is there; and only if the card still holds the same. */
  async remove() {
    const a = this.asking;
    if (!a?.files || a.given === "no") return;
    const { p, files } = a;
    this.asking = null;
    const ok = await this.service(`Removing ${shown(p.name)}`, async (c, o) => {
      try {
        await c.removeProject(p.name, files, o);
      } catch (e) {
        // The copy that was kept stays the one it goes by, so that trying again goes on, whatever is left of the project on the card. Only when the
        // card holds something else is it read anew.
        this.asking = e instanceof CardError && (e.fault === "changed" || e.fault === "missing") ? null : a;
        throw e;
      }
      this.list = this.list.filter((x) => x.name !== p.name);
      if (this.taken && sameName(this.taken.name, p.name)) this.taken = null; // the name is free now
    }, `Stopped. ${shown(p.name)} is still on the card.`);
    if (ok) this.say(`${shown(p.name)} was removed from the card.${files.size ? ` Its copy is ${a.as}.` : ""}`);
  }
  /** Zips, or the files of one project. */
  async take(files: readonly LocalFile[]) {
    const bad: string[] = [], loose = new Map<string, Uint8Array>(), found: Found[] = [];
    for (const f of files) {
      const bytes = await open(f, LARGEST);
      if (typeof bytes === "string") {
        bad.push(bytes);
        continue;
      }
      if (!/\.zip$/i.test(f.name)) {
        loose.set(f.name, bytes);
        continue;
      }
      try {
        const z = await projectsInZip(bytes);
        // the unit's own BACKUP folder holds older copies under the same names
        found.push(...z.projects);
        if (!z.projects.length) bad.push(`${shown(f.name)} holds no project.`);
      } catch (e) {
        bad.push(`${shown(f.name)}: ${why(e)}`);
      }
    }
    if (loose.size) {
      const l = projectsIn(loose);
      found.push(...l.projects);
      if (!l.projects.length) bad.push("These files are no project: it needs its core.pyr. Choose all of its files together, or a zip.");
    }
    for (const p of found) this.waiting = [...this.waiting, { name: p.name.slice(0, 16), files: p.files }];
    this.say(bad.slice(0, 5).join(" "), bad.length > 0);
  }
  rename(w: Waiting, name: string) {
    this.waiting = this.waiting.map((x) => (x === w ? { ...w, name: name.replace(/[^A-Za-z0-9_ ]/g, "").slice(0, 16) } : x));
    this.tell();
  }
  /** Why this one can't have the name it has, or null. */
  clash(w: Waiting): string | null {
    const t = this.taken;
    if (t?.w !== w || t.card !== this.app.card) return null;
    return `There is a project ${t.name} on the card already, so nothing was changed. Type another name for this one here. Or, to have it in the place of the old one, first take that off${this.read ? " with Remove…" : ": read the card, then Remove…"} (you keep a copy).`;
  }
  drop(w: Waiting) {
    this.waiting = this.waiting.filter((x) => x !== w);
    this.tell();
  }
  async put(w: Waiting) {
    if (this.app.unit?.kind !== "demo" && isDemo(w.files)) return this.say("This project comes from the demo unit and isn't a real one: it can't go on a Pyramid.", true);
    const name = w.name.trim();
    this.taken = null;
    if (!name) return this.say("Give the project a name first.", true);
    const ok = await this.service(`Writing ${name}`, async (c, o) => {
      await c.putProject(name, w.files, o);
      this.waiting = this.waiting.filter((x) => x !== w);
      if (this.read) this.list = [...this.list, { name, files: w.files.size, bytes: [...w.files.values()].reduce((n, d) => n + d.length, 0) }];
    }, `Stopped. Nothing of ${name} was left on the card.`);
    const e = this.failed;
    if (clean(e, "exists")) {
      this.taken = { w, name, card: this.app.card };
      return this.say("");
    }
    // the card's own answer names a folder and a file that nobody typed
    if (clean(e, "full") && /the card (refuses|is full)/.test(e?.message ?? "")) return this.say(`${name} was not put on the card: the card is full, or protected. Nothing of it was left there.`, true);
    if (ok) this.say(`${name} is on the card, read back the same. LOAD on the Pyramid shows it.`);
  }
}
export const desk = onePer((app) => new Desk(app, saveFile as Save));
