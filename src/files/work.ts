/** What the SysEx and Instruments tabs share: one card job at a time, its progress, its stop, and what to tell the visitor. It lives outside the
 *  views, so a job goes on, and nothing typed is lost, when the tab changes. */
import { CardError, type App, type CardFault, type CardJob, type CardProgress, type CardService, type OpenCard, type PanelState, type Unit } from "../contracts.js";
import { pageLine } from "../unit/meaning.js";
import { keepFile, type Keep } from "./save.js";
import { shown } from "./text.js";

export type Save = (name: string, bytes: Uint8Array) => void;
export interface LocalFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export const why = (e: unknown) => {
  const text = e instanceof Error && e.message ? e.message : "Something went wrong.";
  const left = e instanceof CardError && e.left.length ? ` Left on the card, perhaps unfinished: ${e.left.map(shown).join(", ")}.` : "";
  return `${text.slice(0, 400)}${/[.!?]$/.test(text) ? "" : "."}${left}`;
};

/** From what went so far; nothing in the first second. */
export function timeLeft(p: CardProgress, ms: number): string | null {
  if (!p.total || p.done <= 0 || p.done >= p.total || ms < 1000) return null;
  const s = Math.ceil((ms * (p.total - p.done)) / p.done / 1000);
  return s < 90 ? `about ${s} s left` : `about ${Math.round(s / 60)} minutes left`;
}

/** The time left of a job of several parts, each with a count of its own: every part is timed from its own beginning. */
export class Pace {
  private at = 0;
  private from = 0;
  private last: CardProgress | null = null;
  next(p: CardProgress, now = performance.now()): string | null {
    // another total, or a count that went back: a new part
    if (!this.last || p.total !== this.last.total || p.done < this.last.done) ((this.at = now), (this.from = p.done));
    this.last = p;
    return p.total ? timeLeft({ ...p, done: p.done - this.from, total: p.total - this.from }, now - this.at) : null;
  }
}

/** Notes that the visitor has put away with OK, by card. */
const seen = new WeakMap<CardService, string>();
interface Told {
  text: string;
  bad: boolean;
}

export class Work {
  busy: CardProgress | null = null;
  /** how long it still takes, in words, once that can be told */
  left: string | null = null;
  /** Stop was pressed, and the job hasn't ended yet */
  stopping = false;
  /** what the job is called, from its beginning to its end */
  began = "";
  private told: Told | null = null;
  /** which unit it was about */ private about: Unit | null = null;
  /** it was only refused, since the Pyramid played or had SAVE/LOAD open: true until it doesn't any more. `at`: its state as the page had it then */
  private refused: { by: "playing" | "projectScreen"; at: PanelState | null } | null = null;
  /** why the last job failed; null: it didn't */
  protected failed: CardError | null = null;
  /** the card that what we show was read from; null: not read */
  protected from: CardService | null = null;
  private stop: AbortController | null = null;
  private ears = new Set<() => void>();

  constructor(protected readonly app: App, protected readonly save: Save, protected readonly keep: Keep = keepFile) {}

  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  protected tell() {
    for (const e of [...this.ears]) e();
  }
  /** What there is to say: how the last thing went. It goes when it stops being so: another unit, or none; or the state that it was refused for. */
  get said(): Told | null {
    const s = this.app.unit?.state, r = this.refused;
    if (this.about !== (this.app.unit ?? null) || (r && s && s !== r.at && !s[r.by])) this.said = null;
    return this.told;
  }
  set said(t: Told | null) {
    const was = this.told;
    this.told = t;
    this.about = this.app.unit ?? null;
    this.refused = null;
    // a longer version of what was said already is no new line in the log
    if (t?.bad && this.app.log && !(was?.bad && t.text.includes(was.text))) pageLine(this.app.log, t.text);
  }
  say(text: string, bad = false) {
    this.said = text ? { text, bad } : null;
    this.tell();
  }
  /** OK: it was read. */
  hush() {
    const { card } = this.app;
    if (card?.note) seen.set(card, card.note);
    this.say("");
  }
  /** Why nothing can be done with a card just now, or null. */
  get closed(): string | null {
    return this.barred ?? (this.busy ? null : this.inUse);
  }
  /** The Pyramid doesn't lend its card then. By the state as it was read last, a moment ago: good enough to dim a button, and to say why. A job
   *  isn't refused for it: that one looks at the unit itself (card/files.ts, `idle`). */
  private get inUse(): string | null {
    const s = this.app.unit?.state;
    return s?.playing ? "The Pyramid is playing. Stop it to use the card." : s?.projectScreen ? "SAVE/LOAD is open on the Pyramid. Press LIVE on it to use the card." : null;
  }
  /** a job runs, and the Pyramid has fallen silent in it */
  get waits() {
    return this.busy !== null && !!this.app.unit && this.app.unit.session.status.phase !== "ready";
  }
  get playing() {
    return !!this.app.unit?.state?.playing;
  }
  private get barred(): string | null {
    const u = this.app.unit;
    if (!u) return "Connect your Pyramid, or start the demo, to use its card.";
    if (!u.info || (!this.busy && u.session.status.phase !== "ready")) return "The Pyramid isn't answering.";
    if (!u.info.features?.card || !this.app.card) return `This page can't use the card with firmware ${shown(u.info.version)}.`;
    const job = this.busy ? null : u.session.busy?.holds("job");
    if (job) return `Wait until this has ended: ${job}.`;
    return null;
  }
  /** Before the first card job with firmware that can't stand a missing card. */
  get careful(): string | null {
    const f = this.app.unit?.info?.features;
    return f?.card && !f.safeCard ? "Leave the card in while this page uses it: with this firmware the Pyramid hangs without it, until it is switched off." : null;
  }
  /** What the card's last job left behind, if it is still to be told. */
  get note(): string | null {
    const { card } = this.app;
    return card?.note && seen.get(card) !== card.note ? card.note : null;
  }
  /** Whether what is shown was read from the card that is there now. */
  get read() {
    return this.from !== null && this.from === this.app.card;
  }
  cancel() {
    if (!this.stop || this.stopping) return;
    this.stopping = true;
    this.stop.abort();
    this.tell();
  }
  /** One card job. false: it failed or was refused, and `said` tells why. `stopped`: what to say when it was stopped and nothing of it is left. */
  protected job(doing: string, fn: (card: OpenCard) => Promise<void>, stopped?: string): Promise<boolean> {
    return this.service(doing, (card, o) => card.use(doing, fn, o), stopped);
  }
  /** The same with the service's own jobs (projects, the backup): one call of `fn`, one job. */
  protected async service(doing: string, fn: (card: CardService, o: CardJob) => Promise<void>, stopped = "Stopped."): Promise<boolean> {
    if (this.busy) return false;
    const card = this.app.card, shut = this.barred;
    if (!card || shut) {
      this.say(shut ?? "There is no card.", true);
      return false;
    }
    this.stop = new AbortController();
    this.busy = { doing, done: 0, total: null };
    this.began = doing;
    this.said = null;
    this.failed = null;
    seen.delete(card);
    let under = false;
    this.tell();
    try {
      const pace = new Pace();
      await fn(card, {
        signal: this.stop.signal,
        progress: (p) => {
          under = true;
          this.busy = p;
          this.left = pace.next(p);
          this.tell();
        },
      });
      return true;
    } catch (e) {
      this.failed = e instanceof CardError ? e : null;
      this.said = clean(this.failed, "stopped") ? { text: stopped, bad: false } : { text: why(e), bad: true };
      // Nothing was begun, so nothing is lost when these words go. (The clock that is in the way counts as "playing" too: that one has other words.)
      const by = !under && /is playing/.test(why(e)) ? "playing" : !under && clean(this.failed, "project-screen") ? "projectScreen" : null;
      if (by) this.refused = { by, at: this.app.unit?.state ?? null };
      return false;
    } finally {
      this.busy = this.left = null;
      this.stop = null;
      this.stopping = false;
      this.tell();
    }
  }
}
/** It ended with this fault, and nothing of it is left on the card. */
export const clean = (e: CardError | null, fault: CardFault) => e?.fault === fault && !e.left.length;
/** One of each for a page. */
export function onePer<T>(make: (app: App) => T): (app: App) => T {
  const all = new WeakMap<App, T>();
  return (app) => {
    let it = all.get(app);
    if (!it) all.set(app, (it = make(app)));
    return it;
  };
}
/** A file from the visitor's computer, unless it is too large or can't be read. */
export async function open(f: LocalFile, largest: number): Promise<Uint8Array | string> {
  if (f.size > largest) return `${shown(f.name)} is too large (${Math.round(f.size / 1000)} KB). It was not opened.`;
  try {
    return new Uint8Array(await f.arrayBuffer());
  } catch {
    return `${shown(f.name)} can't be read.`;
  }
}
