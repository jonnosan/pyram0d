/** The way somebody is on in the Firmware tab. It lives outside the view, so that ticks and files outlast a change of tab, and it hands the
 *  installer of the unit that is there now to the way: the demo's for the demo's files, the real one for real files. */
import { keepWalk } from "jtx-panel-kit/install/walk";
import type { App, CardPath, CardService } from "../contracts.js";
import { LIVE_FILE } from "../contracts.js";
import { onePer } from "../files/work.js";
import { askBeforeLeaving } from "../leaving.js";
import type { FolderLike } from "./cardfolder.js";
import { folderOf } from "./democard.js";
import { FITS, forgetKept, KEPT, readKept, tabStore, type Kept, type TabStore } from "./kept.js";
import { makeDemoInstaller, makeInstaller, newJourney } from "./index.js";
import type { Route, Via } from "./guide.js";
import type { Journey } from "./journey.js";

export class Bench {
  journey: Journey | null = null;
  /** it was begun for the demo unit */
  demo = false;
  /** why a way ended or began by itself */
  said = "";
  private card: CardService | null = null;
  private off: (() => void) | null = null;
  /** these steps are the ones that are kept: they got past their first, or go on from what was kept */
  private owns = false;
  private ears = new Set<() => void>();

  /** in the demo: the copy of its card on the computer, once there is one */
  private copy: Map<CardPath, Uint8Array> | null = null;
  /** in the demo: its card was formatted, and the rest isn't back on it yet */
  formatted = false;

  constructor(private readonly app: App, private readonly store: TabStore | null = tabStore()) {
    app.subscribe(() => this.follow());
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
  /** Files are being written to a card. */
  get running() {
    return !!this.journey?.running;
  }
  private get isDemo() {
    return this.app.demo !== null || this.app.demoOnly;
  }
  /** Another unit: files of the demo never meet a real one, nor the other way round. */
  private follow() {
    const j = this.journey;
    if (j && this.demo !== this.isDemo) {
      this.end();
      this.said = this.demo ? "The steps for the demo unit ended with it." : this.keeps ? "The steps for your own Pyramid wait while the demo is there. Disconnect it to go on with them." : "The steps for your own Pyramid ended when the demo began.";
    }
    if (this.app.card !== this.card) {
      this.card = this.app.card;
      this.journey?.otherCard(this.installer); // what the owner said was about the card and the unit of before
      this.journey?.useInstaller(this.installer);
    }
    this.tell();
  }
  private get installer() {
    return this.card && (this.demo ? makeDemoInstaller : makeInstaller)(this.card);
  }
  /** How far the steps for the own Pyramid were before the page was loaded again, or the demo begun. */
  get keeps(): Kept | null {
    return readKept(this.store);
  }
  forget() {
    forgetKept(this.store);
    this.tell();
  }
  /** Goes on where it was. `still`: the owner has just said so of the card (guide.ts, `STILL`). The file, or why it couldn't be opened. */
  async resume(k: Kept, still: boolean, file: Uint8Array | string | null) {
    this.start(k.route, k.via, true);
    const j = this.journey;
    if (!j) return;
    j.restore(k, still);
    if (typeof file === "string") j.cantTake(file);
    else if (file) await j.pick(file);
  }
  /** The first step for the owner's own Pyramid, from wherever somebody is: the demo unit goes. Or the reason why not just now. */
  startOwn(): string | null {
    const job = this.app.unit?.session.busy.holds("job");
    if (job || this.journey?.running) return `Wait until this has ended: ${job ?? "putting the files on the card"}.`;
    const was = this.app.demo !== null;
    if (was) {
      this.end();
      void this.app.disconnect();
    }
    if (!this.keeps) this.start("install", "reader");
    if (was) this.said = "The demo unit was disconnected: these steps are for your own Pyramid.";
    this.app.go("Firmware");
    return null;
  }
  /** `own`: it goes on from what was kept. Otherwise somebody may only be looking, and what was kept of another way stays until this one is past its
   *  first step (the kit's `keepWalk`). */
  start(route: Route, via: Via, own = false) {
    if (this.journey?.running) return;
    this.end();
    this.said = "";
    this.copy = null;
    this.formatted = false;
    this.demo = this.isDemo;
    this.card = this.app.card;
    const j = newJourney(route, via, this.demo);
    j.useInstaller(this.installer);
    this.owns = own;
    const stop = this.demo ? null : keepWalk(j.walk, this.store, KEPT, FITS, own), off = j.subscribe(() => {
      if (j.kept) this.owns = true;
      this.tell();
    });
    this.off = () => (stop?.(), off());
    this.journey = j;
    this.tell();
  }
  /** The visitor is done with it: nothing of it is kept. What was kept of another way, before this one was only looked at, is. */
  leave() {
    if (!this.journey || this.journey.running) return;
    const own = !this.demo && this.owns;
    this.end();
    if (own) this.forget();
  }
  private end() {
    if (this.journey?.running) return;
    this.off?.();
    this.off = this.journey = null;
    this.said = "";
    this.tell();
  }

  // ---- the demo's card in a card reader ----
  private get demoCopy() {
    const d = this.app.demo;
    return (this.copy ??= new Map(d?.card));
  }
  /** What somebody could choose when the browser asks for the card: the card, a folder on it, and the copy of it on this computer. */
  demoFolders(): readonly { id: "card" | "folder" | "copy"; what: string; dir: FolderLike }[] {
    const d = this.app.demo;
    if (!d) return [];
    const on = [...d.card.keys()].map((p) => p.split("/")[1] ?? "").find((n) => n.startsWith("PYRA_"));
    return [
      { id: "card", what: "The card, NO NAME", dir: folderOf("NO NAME", d.card) },
      ...(on ? [{ id: "folder" as const, what: `The folder ${on} on it`, dir: folderOf(on, new Map()) }] : []),
      { id: "copy", what: "The copy of the card on this computer", dir: folderOf("Pyramid copy", this.demoCopy) },
    ];
  }
  demoPutIn(dir: FolderLike) {
    this.app.demo?.switchOff(); // its card is in the computer
    void this.journey?.putInFolder(dir);
  }
  demoFormat() {
    const d = this.app.demo;
    if (!d) return;
    d.switchOff();
    void this.demoCopy;
    d.card.clear();
    this.formatted = true;
    this.tell();
  }
  /** All but the PyraOs.bin of before, as the step says. */
  demoCopyBack() {
    const d = this.app.demo;
    if (!d) return;
    for (const [p, b] of this.demoCopy) if (p !== LIVE_FILE && !d.card.has(p)) d.card.set(p, b);
    this.formatted = false;
    this.tell();
  }
  /** By hand: what the step tells an owner to do. */
  demoPut(name: string) {
    const d = this.app.demo, j = this.journey, file = j?.toSave(), stock = j?.stockToSave();
    if (!d || !j || !file) return;
    void this.demoCopy;
    d.switchOff();
    const old = d.card.get(LIVE_FILE), keep: CardPath = j.wants === "ours" ? "/PyraOs-old.bin" : "/PyraOs-pyram0d.bin";
    if (old && !d.card.has(keep)) d.card.set(keep, old);
    for (const p of [LIVE_FILE, "/PyraOs (1).bin"] as CardPath[]) d.card.delete(p);
    d.card.set(`/${name}`, file.bytes);
    if (stock) d.card.set(`/${stock.name}`, stock.bytes);
    j.didSave("saved");
    j.look(name, file.bytes);
  }
  async ask() {
    const j = this.journey;
    if (!j) return;
    j.asking();
    const version = await this.app.ask();
    if (this.journey === j) j.answered(version);
  }
}
export const bench = onePer((app) => {
  const b = new Bench(app);
  askBeforeLeaving(b, () => b.running); // with a card reader no unit is there, whose job would have the browser ask
  return b;
});
