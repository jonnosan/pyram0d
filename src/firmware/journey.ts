/** The way through the steps of guide.ts: what is done, what a step still waits for, and what the answers together mean. No page and no
 *  MIDI in here: the view shows it and brings the files, the ticks and the unit's answer. The finished file is handed out only when
 *  everything before that step is done. */
import { CardError, type CardJob, type CardProgress, type FirmwarePatch, type Installer, type Patcher, type UnitInfo } from "../contracts.js";
import type { Given } from "../files/save.js";
import { LIVE, putInFolder, type FolderLike, type OnCard } from "./cardfolder.js";
import { keepName } from "./installer.js";
import { FirmwareError } from "./patcher.js";
import type { Kept } from "./kept.js";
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

export class Journey {
  readonly steps: readonly Step[];
  /** "UNTESTED ON A UNIT", on every step, until the table in guide.ts says otherwise */
  readonly label: string | null;
  at: StepId;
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
  /** how putting the files on the card in this computer went */
  /** Why the browser didn't open its folder window, after files had gone on: said beside the good result, which still holds. */
  unopened = "";
  onCard: OnCard | { is: "no" } | { is: "running" } = { is: "no" };
  private folder: FolderLike | null = null;
  /** Squarp's own file, when ours was made from it: it goes on the card beside ours */
  private stock: Uint8Array | null = null;
  private ticks = new Set<string>();
  private image: Uint8Array | null = null;
  private turn = 0;
  /** the unit has changed since the owner spoke of the card */
  private other = false;
  /** After a reload: the owner has said that the file put on before it is still on the card, and the card in the Pyramid. What had to be true
   *  only until then isn't asked again, unless somebody goes back. */
  private stands = false;
  /** where to go on after a reload, once the file is there again */
  private goal: StepId | null = null;
  private job: AbortController | null = null;
  private ears = new Set<() => void>();

  constructor(readonly route: Route, readonly via: Via, private parts: JourneyParts) {
    const steps = stepsOf(route, via);
    if (!steps?.[0]) throw new RangeError(`no way "${route}" over ${via}`);
    this.steps = steps;
    this.at = steps[0].id;
    this.label = labelOf(triedOf(route, via));
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
  /** what is wanted on the unit at the end */
  get wants(): "ours" | "stock" {
    return this.route === "install" || this.route === "update" ? "ours" : "stock";
  }
  get step(): Step {
    return this.steps.find((s) => s.id === this.at)!;
  }
  get last() {
    return this.at === this.steps[this.steps.length - 1]?.id;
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
  otherCard() {
    this.other = true;
    this.askAgain();
    this.tell();
  }
  private askAgain() {
    const at = (id: StepId) => this.steps.findIndex((s) => s.id === id), ids = this.stands ? ONLY_NOW : OF_THE_CARD;
    if (!this.other || this.running || at(this.at) >= at("flash")) return;
    this.other = false;
    const asked = this.steps.find((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => ids.includes(t.id) && this.has(t.id)));
    for (const id of ids) this.ticks.delete(id);
    this.stands = false;
    if (asked && at(this.at) > at(asked.id)) this.at = asked.id;
  }

  // ---- over a reload of the page ----
  /** What may be kept: the way, the step and the ticks. Not the file, not what the page saw, and no tick for what is true only now. Null at the
   *  first step and at the last: nothing would be lost. */
  get kept(): Kept | null {
    // The owner has said that the card is as it was, and only the file is missing: a wrong one doesn't lead back to the steps about the card.
    const step = (this.stands && this.goal) || this.at, at = this.steps.findIndex((s) => s.id === step);
    if (!at || this.last) return null;
    return { route: this.route, via: this.via, step, put: at > this.steps.findIndex((s) => s.id === "put"), ticks: [...this.ticks].filter((t) => !ONLY_NOW.includes(t)) };
  }
  /** Goes on as far as what was kept allows. `still`: the owner has just said that the card is as it was (guide.ts, `STILL`). */
  restore(k: Kept, still: boolean) {
    this.ticks = new Set(k.ticks.filter((id) => !ONLY_NOW.includes(id) && this.steps.some((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => t.id === id))));
    this.stands = still && k.put;
    this.goal = k.step;
    this.land();
    this.tell();
  }
  /** To the step of before, or the first one before it that waits for something. */
  private land() {
    const to = this.steps.findIndex((s) => s.id === this.goal);
    this.at = this.steps.find((s, i) => i >= to || this.missing(s.id).length > 0)!.id;
  }

  // ---- what a step waits for ----
  private has(id: string) {
    return this.ticks.has(id) || (this.stands && ONLY_NOW.includes(id));
  }
  /** In words; empty: it is done. */
  missing(id: StepId): readonly string[] {
    const s = this.steps.find((x) => x.id === id);
    if (!s) throw new RangeError(`no step ${id} here`);
    const out = (s.ticks ?? []).filter((t) => !this.has(t.id)).map((t) => t.text);
    if (s.oneOf && !s.oneOf.some((t) => this.has(t.id))) out.push(s.oneOf.map((t) => t.text).join(", or: "));
    if (id === "file" && this.file.is !== "ready") out.push("Choose Squarp's PyraOs.bin 4.03");
    if (id === "put" && this.stands) return out;
    if (id === "put" && this.via === "reader" && !this.saved) out.push("Put the files on the card");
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
    const i = this.steps.findIndex((s) => s.id === id);
    return i >= 0 && this.steps.slice(0, i).every((s) => this.missing(s.id).length === 0);
  }
  go(id: StepId) {
    if (this.running || !this.open(id)) return false;
    this.at = id;
    this.goal = null;
    if (this.stands) this.other = true; // back to before the card was in the Pyramid: what was said of it is asked again
    this.askAgain();
    this.tell();
    return true;
  }
  next() {
    const s = this.steps[this.steps.findIndex((x) => x.id === this.at) + 1];
    return !!s && this.go(s.id);
  }
  back() {
    const s = this.steps[this.steps.findIndex((x) => x.id === this.at) - 1];
    return !!s && this.go(s.id);
  }

  // ---- what happens ----
  ticked(id: string) {
    return this.ticks.has(id);
  }
  tick(id: string, on: boolean) {
    if (this.running || !this.steps.some((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => t.id === id))) return;
    if (on) this.ticks.add(id);
    else this.ticks.delete(id);
    // two answers that exclude each other
    const pair = this.steps.find((s) => s.oneOf?.some((t) => t.id === id))?.oneOf;
    if (on) for (const t of pair ?? []) if (t.id !== id) this.ticks.delete(t.id);
    this.tell();
  }
  private forgetAfterFile() {
    this.saved = null;
    this.looked = null;
    this.unseen = false;
    this.put = { is: "no" };
    this.onCard = { is: "no" };
    this.folder = null;
    this.shows = null;
    this.heard = { is: "not-asked" };
    this.ticks.delete("cardback");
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
    if (this.goal && file.is === "ready") {
      this.land();
      this.goal = null;
    }
    this.tell();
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
    this.ticks.delete("cardback");
    this.newOnCard();
    this.onCard = { is: "running" };
    this.tell();
    const ours = this.wants === "ours";
    this.onCard = await putInFolder(dir, [{ name: LIVE, bytes: file.bytes }, ...(ours && this.stock ? [{ name: "PyraOs-stock.bin", bytes: this.stock }] : [])], ours ? "PyraOs-old.bin" : "PyraOs-pyram0d.bin", sure);
    if (this.onCard.is === "done") {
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
