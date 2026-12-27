/** The way through the steps of guide.ts: the files, what a step waits for besides its ticks, and what the answers together mean. The order, the
 *  ticks and what outlasts a reload are the kit's (install/walk). No page and no MIDI in here: the view shows it and brings the files, the ticks
 *  and the unit's answer. The finished file is handed out only when everything before that step is done. */
import { Walk, type Kept } from "jtx-panel-kit/install/walk";
import { CardError, type CardJob, type CardProgress, type FirmwarePatch, type Installer, type Patcher, type UnitInfo } from "../contracts.js";
import type { Given } from "../files/save.js";
import { LIVE, putInFolder, type FolderLike, type OnCard } from "./cardfolder.js";
import { keepName } from "./installer.js";
import { FirmwareError } from "./patcher.js";
import { wayOf } from "./kept.js";
import { labelOf, OF_THE_CARD, ONLY_NOW, OURS, stepsOf, triedOf, type Route, type Step, type StepId, type TroubleId, type Via } from "./guide.js";

export type FileState =
  | { is: "none" }
  | { is: "checking" }
  | { is: "bad"; why: string }
  /** checked: Squarp's own, or ours made from it */ | { is: "ready"; what: "stock" | "ours"; length: number; sha256: string };
export type PutState =
  | { is: "no" }
  | { is: "running"; progress: CardProgress | null }
  | { is: "done" }
  | { is: "failed"; why: string; left: readonly string[]; stopped: boolean };
/** What the owner says the unit's own display shows. */
export type Shows = "ours" | "stock" | "older" | "ready-to-jump" | "no-file" | "write-error" | "dark";
export type Heard = { is: "not-asked" } | { is: "asking" } | { is: "silent" } | { is: "answers"; version: string };
export type LookedAt = { good: boolean; say: string } | null;
export interface Verdict {
  /** the firmware is on, or gone, as wanted */ done: boolean;
  say: string;
  /** rows of the table that fit, best first */ troubles: readonly TroubleId[];
}
export interface JourneyParts {
  patcher: Patcher;
  patch: FirmwarePatch;
  /** null while no unit with a card is connected */ installer?: Installer | null;
}

/** Which ways to offer. `info` is null when nothing answers. */
export function waysFor(info: UnitInfo | null): readonly { route: Route; via: Via }[] {
  const always = [{ route: "back", via: "reader" }, { route: "recover", via: "reader" }] as const;
  if (!info) return [{ route: "install", via: "reader" }, ...always];
  if (!info.features?.card) return always; // a version this page doesn't know: only the ways that ask nothing of it
  return [...(info.version === OURS ? [] : [{ route: "update", via: "usb" } as const]), { route: "back", via: "usb" }, ...always];
}

/** How the kit begins when the file that the Pyramid looks for went on damaged (install/cardfolder; held by a test). */
const SPOILED = `${LIVE} went onto the card damaged.`;

export class Journey {
  readonly walk: Walk<Step>;
  /** "UNTESTED ON A UNIT", on every step, until the table in guide.ts says otherwise */
  readonly label: string | null;
  file: FileState = { is: "none" };
  put: PutState = { is: "no" };
  shows: Shows | null = null;
  heard: Heard = { is: "not-asked" };
  /** the page's look at the file on the card, reader only */
  looked: LookedAt = null;
  /** what became of the finished file: written where the owner chose, or handed over as a download */
  saved: Exclude<Given, "no"> | null = null;
  /** the owner can't let the page look, and has looked at the name and the length */
  unseen = false;
  /** Why the browser didn't open its folder window, after files had gone on: said beside the good result, which still holds. */
  unopened = "";
  /** how putting the files on the card in this computer went */
  onCard: OnCard | { is: "no" } | { is: "running" } = { is: "no" };
  /** A PyraOs.bin that isn't right was left on the card, and nothing right has taken its place yet: said until it has, whatever comes after. */
  private spoiled = false;
  private folder: FolderLike | null = null;
  /** a unit was connected since the file went on */ private came = false;
  /** Squarp's own file, when ours was made from it: it goes on the card beside ours */
  private stock: Uint8Array | null = null;
  private image: Uint8Array | null = null;
  private turn = 0;
  private job: AbortController | null = null;

  constructor(readonly route: Route, readonly via: Via, private parts: JourneyParts) {
    const steps = stepsOf(route, via);
    if (!steps?.[0]) throw new RangeError(`no way "${route}" over ${via}`);
    this.walk = new Walk<Step>(wayOf(route, via), steps, {
      lacks: (id, stands) => this.lacks(id as StepId, stands),
      onlyNow: ONLY_NOW,
      ofTheUnit: OF_THE_CARD,
      standsAfter: "put",
      until: "flash", // the unit comes and goes there
      running: () => this.running,
    });
    this.label = labelOf(triedOf(route, via));
  }
  subscribe(fn: () => void) {
    return this.walk.subscribe(fn);
  }
  private tell() {
    this.walk.tell();
  }
  get steps() {
    return this.walk.steps;
  }
  get at() {
    return this.walk.at as StepId;
  }
  /** what is wanted on the unit at the end */
  get wants(): "ours" | "stock" {
    return this.route === "install" || this.route === "update" ? "ours" : "stock";
  }
  get step(): Step {
    return this.walk.step;
  }
  get last() {
    return this.walk.last;
  }
  /** While this is true the tab should warn before it is closed and keep the screen awake. */
  get running() {
    return this.put.is === "running" || this.onCard.is === "running";
  }
  /** The unit was connected or went. */
  useInstaller(installer: Installer | null) {
    this.parts = { ...this.parts, installer };
    this.tell();
  }

  /** Another unit, or none: what the owner said about a card (guide.ts, `OF_THE_CARD`) was said of the one before, and is asked again. Not from
   *  the step on where it is flashed, since the unit comes and goes there: only when somebody goes back from it. */
  otherCard(installer: Installer | null = null) {
    this.walk.otherUnit();
    if (installer) this.came = true;
    this.askAgain();
  }
  /** Over USB the file went onto the card of the unit that was here then: with one that came since, it is put on again, which goes on from what is there.
   *  Not when it only goes: that may be the owner, switching it off to flash it. Nor from the flash step on, unless somebody goes back from there. Why a
   *  try failed stays said. */
  private askAgain() {
    if (!this.came || this.running || !this.beforeFlash || this.shows === this.wants) return; // it runs already: nothing is to be put on again
    this.came = false;
    if (this.via === "usb" && this.put.is === "done") this.put = { is: "no" };
  }
  private get beforeFlash() {
    const ids = this.steps.map((s) => s.id);
    return ids.indexOf(this.at) < ids.indexOf("flash");
  }
  /** What may be kept over a reload: the way, the step and the ticks. Not the file, not what the page saw, and no tick for what is true only now. */
  get kept(): Kept | null {
    return this.walk.kept;
  }
  /** Goes on as far as what was kept allows. `still`: the owner has just said that the card is as it was (guide.ts, `STILL`). */
  restore(k: Kept, still: boolean) {
    this.walk.restore(k, still);
  }

  // ---- what a step waits for ----
  /** In words; empty: it is done. */
  missing(id: StepId): readonly string[] {
    return this.walk.missing(id);
  }
  /** Besides its ticks. `stands`: after a reload the owner has said that the file put on before it is still on the card, and the card in the Pyramid. */
  private lacks(id: StepId, stands: boolean): readonly string[] {
    const out: string[] = [];
    if (id === "file" && this.file.is !== "ready") out.push("Choose Squarp's PyraOs.bin 4.03");
    if (id === "put" && stands) return out;
    if (id === "put" && this.via === "reader" && !this.saved) out.push("Put the files on the card");
    if (id === "put" && this.spoiled) out.push("The PyraOs.bin on the card is damaged: put it on again, or let the page look at it");
    if (id === "put" && this.via === "reader" && this.looked && !this.looked.good) out.push("The file on the card isn't right yet");
    if (id === "put" && this.via === "reader" && this.saved && !this.looked && !this.unseen) out.push("Let the page look at the file on the card");
    if (id === "put" && this.via === "usb" && this.put.is !== "done") out.push("Put the file on the card");
    if (id === "flash" && !this.shows) out.push("Say what it shows now");
    if (id === "flash" && this.shows && this.shows !== this.wants) out.push("INFO must show the new version");
    if (id === "ask" && !this.verdict().done) out.push(this.wants === "ours" ? "Ask the Pyramid" : "Say what the display shows");
    return out;
  }
  /** Every step before it is done. */
  open(id: StepId) {
    return this.walk.open(id);
  }
  go(id: StepId) {
    const went = this.walk.go(id);
    this.askAgain();
    return went;
  }
  next() {
    return this.walk.next();
  }
  back() {
    const went = this.walk.back();
    this.askAgain();
    return went;
  }

  // ---- what happens ----
  ticked(id: string) {
    return this.walk.ticked(id);
  }
  tick(id: string, on: boolean) {
    if (id === "fresh" && on && !this.ticked(id) && !this.running && this.beforeFlash) { // formatted: what was put on it is gone
      this.spoiled = false;
      this.forgetCard();
    }
    this.walk.tick(id, on);
  }
  /** What was put on a card in this computer, and what the page saw of it. */
  private forgetCard() {
    this.saved = this.looked = null;
    this.unseen = false;
    this.onCard = { is: "no" };
    this.folder = null;
    this.walk.untick("cardback");
  }
  /** Said beside whatever the card's line says now, unless that says it itself. */
  get warning() {
    return this.spoiled && this.onCard.is !== "running" && !(this.onCard.is === "bad" && this.onCard.text.startsWith(SPOILED)) ? "The PyraOs.bin that is on the card is damaged. Don't put the card in the Pyramid like this: choose the card again, or save the file by hand and let the page look at it." : "";
  }
  /** Squarp's own file is at hand, to go on the card as the way back. */
  get hasStock() {
    return !!this.stock;
  }
  private forgetAfterFile() {
    this.forgetCard();
    this.put = { is: "no" };
    this.shows = null;
    this.heard = { is: "not-asked" };
  }
  /** The file the owner chose. Squarp's is checked, and ours made from it; ours itself is good too when ours is wanted. */
  async pick(bytes: Uint8Array) {
    if (this.running) return;
    const turn = ++this.turn;
    this.image = this.stock = null;
    this.forgetAfterFile();
    this.file = { is: "checking" };
    this.tell();
    let file: FileState, image: Uint8Array | null = null, stock: Uint8Array | null = null;
    try {
      const given = new Uint8Array(bytes), { patcher, patch } = this.parts;
      const kind = await patcher.identify(given);
      if (kind.is === "other") file = { is: "bad", why: kind.why };
      else if (kind.is === "ours" && (this.wants === "stock" || kind.version !== patch.version)) file = { is: "bad", why: `This is our own ${kind.version}. Choose Squarp's PyraOs.bin 4.03, as you downloaded it.` };
      else {
        image = kind.is === "stock" && this.wants === "ours" ? await patcher.build(given, patch) : given;
        if (kind.is === "stock" && this.wants === "ours") stock = given;
        file = { is: "ready", what: this.wants, length: image.length, sha256: (this.wants === "ours" ? patch.result : patch.stock).sha256 };
      }
    } catch (e) {
      image = null;
      file = { is: "bad", why: e instanceof Error ? e.message : String(e) };
    }
    if (turn !== this.turn) return; // another file was chosen meanwhile
    this.image = image;
    this.stock = stock;
    this.file = file;
    this.tell();
    if (file.is === "ready") this.walk.goOn(); // after a reload: to where the owner was
  }
  /** A file that wasn't opened, and why. */
  cantTake(why: string) {
    if (this.running) return;
    this.turn++;
    this.image = this.stock = null;
    this.forgetAfterFile();
    this.file = { is: "bad", why };
    this.tell();
  }
  /** The checked file, to be saved to the card with a card reader. Null while something before it is missing. */
  toSave(): { name: "PyraOs.bin"; bytes: Uint8Array } | null {
    return this.via === "reader" && this.image && this.open("put") ? { name: "PyraOs.bin", bytes: new Uint8Array(this.image) } : null;
  }
  /** Squarp's own file, to go beside ours by hand. Null when only one file is to go on, or when ours was chosen and not made here. */
  stockToSave(): { name: "PyraOs-stock.bin"; bytes: Uint8Array } | null {
    return this.stock && this.toSave() && { name: "PyraOs-stock.bin", bytes: new Uint8Array(this.stock) };
  }
  /** The card in this computer, as the folder the owner chose: PyraOs.bin goes on it, and Squarp's file beside ours. `sure`: it is the card,
   *  the owner says (after `onCard` asked). */
  async putInFolder(dir: FolderLike | null = this.folder, sure = false) {
    const file = this.toSave();
    if (!file || !dir || this.running) return;
    this.folder = dir;
    this.saved = this.looked = null;
    this.unseen = false;
    this.walk.untick("cardback");
    this.newOnCard();
    this.onCard = { is: "running" };
    this.tell();
    const ours = this.wants === "ours";
    this.onCard = await putInFolder(dir, [{ name: LIVE, bytes: file.bytes }, ...(ours && this.stock ? [{ name: "PyraOs-stock.bin", bytes: this.stock }] : [])], ours ? "PyraOs-old.bin" : "PyraOs-pyram0d.bin", sure);
    if (this.onCard.is === "bad" && this.onCard.text.startsWith(SPOILED)) this.spoiled = true;
    if (this.onCard.is === "done") {
      this.spoiled = false;
      this.saved = "saved";
      this.looked = { good: true, say: this.onCard.text };
    }
    this.tell();
  }
  /** What the display said belongs to the file before this one. */
  private newOnCard() {
    this.unopened = "";
    this.shows = null;
    this.heard = { is: "not-asked" };
  }
  /** No folder was chosen, or the owner didn't allow it: the browser doesn't say which. Files that went on before are still there, and stay said. */
  noCard() {
    if (this.running) return;
    if (this.onCard.is === "done") {
      this.unopened = "";
      return this.tell();
    }
    this.onCard = { is: "bad", text: "No card was chosen, or the browser wasn't allowed to write to it. Nothing was written." };
    this.tell();
  }
  /** The browser gave no folder, and not because the owner changed their mind. */
  noFolder(why: string) {
    if (this.running) return;
    if (this.onCard.is === "done") this.unopened = `The browser didn't open it this time: ${why}. What was put on before is still on the card.`;
    else this.onCard = { is: "bad", text: `The browser didn't open it: ${why}. Try again, or put the files on by hand.` };
    this.tell();
  }
  /** The browser has taken it. */
  didSave(how: Exclude<Given, "no"> = "given") {
    if (this.running || !this.toSave()) return;
    this.newOnCard();
    this.saved = how;
    this.onCard = { is: "no" };
    this.looked = null;
    this.unseen = false;
    this.tell();
  }
  /** The place that the owner chose for it, the card itself perhaps, didn't take it: what was there before is no longer sure either. */
  couldntSave(why: string) {
    if (this.running || !this.toSave()) return;
    this.newOnCard();
    this.saved = null;
    this.onCard = { is: "no" };
    this.looked = { good: false, say: why };
    this.unseen = false;
    this.tell();
  }
  /** Where the page can't open the card: the owner looks at the name and the length. After a look that found something wrong it doesn't count. */
  sawMyself(on: boolean) {
    if (this.running) return;
    this.unseen = on;
    this.tell();
  }
  /** The owner chose the file on the card once more: is it the right one, under the right name? */
  look(name: string, bytes: Uint8Array) {
    const image = this.image;
    if (!image || this.running) return;
    const same = (a: Uint8Array) => bytes.length === a.length && bytes.every((v, i) => v === a[i]);
    const whole = same(image);
    this.looked = !whole && this.stock && same(this.stock)
      ? { good: false, say: /stock/i.test(name) ? "This is Squarp's own file, your way back. Choose PyraOs.bin on the card." : "This is Squarp's own file, not the finished one: both are called PyraOs.bin. In Downloads take the newest, perhaps PyraOs (1).bin, and call it PyraOs.bin on the card." }
      : !whole ? { good: false, say: bytes.length < image.length ? "The file on the card isn't whole, or is another one. Save it again, and eject the card before you pull it out." : "This is another file. Save the finished one again." }
      : name !== "PyraOs.bin" ? { good: false, say: `It is the right file, but it is called ${name}. Rename it to PyraOs.bin.` }
      : { good: true, say: "It is the right file, whole, and has the right name. Make sure that it isn't in a folder. Where on the card it lies the page can't see from here: that it is in the first 4 GB is your word." };
    if (this.looked.good && this.spoiled) { // put right by hand: what was said of the damaged one is over
      this.spoiled = false;
      this.onCard = { is: "no" };
    }
    if (whole && this.open("put")) this.saved ??= "saved";
    this.tell();
  }
  /** The file on the card couldn't be opened, and why. */
  cantLook(why: string) {
    if (!this.image || this.running) return;
    this.looked = { good: false, say: why };
    this.tell();
  }
  /** Over USB. Goes on after a stop; the unit's program isn't touched. */
  async putOnCard(o: Pick<CardJob, "signal"> = {}) {
    if (this.running || this.via !== "usb" || !this.image || !this.open("put")) return;
    const { installer } = this.parts;
    if (!installer) return void ((this.put = { is: "failed", why: "Connect the Pyramid first.", left: [], stopped: false }), this.tell());
    const job = (this.job = new AbortController());
    const stop = () => job.abort();
    if (o.signal?.aborted) stop();
    o.signal?.addEventListener("abort", stop);
    this.put = { is: "running", progress: null };
    this.shows = null;
    this.heard = { is: "not-asked" };
    this.tell();
    const progress = (p: CardProgress) => {
      if (this.job !== job) return;
      this.put = { is: "running", progress: p };
      this.tell();
    };
    try {
      for (let n = 1; ; n++) {
        try {
          await installer.putOnCard(this.image, keepName(n), { progress, signal: job.signal });
          break;
        } catch (e) {
          // the name for the old file is taken: nothing was changed, so try the next one
          if (!(e instanceof CardError && e.fault === "exists" && e.left.length === 0) || n >= 9) throw e;
        }
      }
      this.put = { is: "done" };
      this.came = false;
    } catch (e) {
      this.put = { is: "failed", why: e instanceof CardError || e instanceof FirmwareError ? e.message : `It stopped: ${e instanceof Error ? e.message : String(e)}. Start again: it goes on from what is on the card.`, left: e instanceof CardError ? e.left : [], stopped: e instanceof CardError && e.fault === "stopped" };
    } finally {
      this.job = null;
      o.signal?.removeEventListener("abort", stop);
    }
    this.tell();
  }
  /** Stops before the last step; that one ends by itself. */
  stop() {
    this.job?.abort();
  }
  say(shows: Shows | null) {
    if (this.running || !this.open("flash")) return;
    this.shows = shows;
    this.tell();
  }
  asking() {
    this.heard = { is: "asking" };
    this.tell();
  }
  /** What the unit said when it was asked: its version, or null when nothing answered. */
  answered(version: string | null) {
    this.heard = version === null ? { is: "silent" } : { is: "answers", version };
    this.tell();
  }

  /** The display and the answer together: only both show that ours is on. */
  verdict(): Verdict {
    const no = (say: string, ...troubles: TroubleId[]): Verdict => ({ done: false, say, troubles });
    const { shows, heard } = this;
    if (shows === "ready-to-jump" || shows === "dark") return no("It doesn't start. It can be put right in the same way: what takes the new file at power-on runs before it.", shows, "still-old");
    if (shows === "no-file" || shows === "write-error") return no("The update didn't go in. The way to try again is still there.", shows, "still-old");
    if (!shows) return no("Look in SETTINGS > INFO first.");
    const answer = heard.is === "answers" ? heard.version : null;
    if (this.wants === "stock") {
      if (shows !== "stock") return no("Our firmware is still on it: the update didn't start.", "still-old", "no-file");
      if (answer !== null) return no(`The page still gets an answer from our ${answer}. Is that the Pyramid you mean? Switch it off and on, and ask again.`, "still-old");
      return { done: true, say: "Squarp's 4.03 is back on.", troubles: [] };
    }
    if (shows !== "ours") return no(answer === OURS ? `The page gets an answer from ${OURS}, but INFO shows another firmware. Are there two Pyramids?` : "It isn't on: the old firmware is still there, and works as before.", "still-old", "no-file", "ready-to-jump");
    if (heard.is === "not-asked" || heard.is === "asking") return no("INFO is right. Now let the page ask.");
    if (answer === null) return no("It is on, but the page can't reach it yet.", "off-on");
    if (answer !== OURS) return no(`The page gets an answer from ${answer}, not ${OURS}. Look in SETTINGS > INFO again, and at which Pyramid is connected.`, "still-old");
    return { done: true, say: `It is on: the Pyramid says ${OURS} by itself and to this page.`, troubles: [] };
  }
}
