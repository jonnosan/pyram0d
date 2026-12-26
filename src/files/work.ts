/** What the SysEx and Instruments tabs share: one card job at a time, its progress, its stop, and what to tell the visitor. It lives outside the
 *  views, so a job goes on, and nothing typed is lost, when the tab changes. */
import { CardError, type App, type CardJob, type CardProgress, type CardService, type OpenCard } from "../contracts.js";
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

export class Work {
  busy: CardProgress | null = null;
  /** how long it still takes, in words, once that can be told */
  left: string | null = null;
  said: { text: string; bad: boolean } | null = null;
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
  say(text: string, bad = false) {
    this.said = text ? { text, bad } : null;
    this.tell();
  }
  /** Why nothing can be done with a card just now, or null. */
  get closed(): string | null {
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
    return this.app.card?.note ?? null;
  }
  /** Whether what is shown was read from the card that is there now. */
  get read() {
    return this.from !== null && this.from === this.app.card;
  }
  cancel() {
    this.stop?.abort();
  }
  /** One card job. false: it failed or was refused, and `said` tells why. */
  protected job(doing: string, fn: (card: OpenCard) => Promise<void>): Promise<boolean> {
    return this.service(doing, (card, o) => card.use(doing, fn, o));
  }
  /** The same with the service's own jobs (projects, the backup): one call of `fn`, one job. */
  protected async service(doing: string, fn: (card: CardService, o: CardJob) => Promise<void>): Promise<boolean> {
    if (this.busy) return false;
    const card = this.app.card, shut = this.closed;
    if (!card || shut) {
      this.say(shut ?? "There is no card.", true);
      return false;
    }
    this.stop = new AbortController();
    this.busy = { doing, done: 0, total: null };
    this.said = null;
    this.tell();
    try {
      const pace = new Pace();
      await fn(card, {
        signal: this.stop.signal,
        progress: (p) => {
          this.busy = p;
          this.left = pace.next(p);
          this.tell();
        },
      });
      return true;
    } catch (e) {
      this.said = e instanceof CardError && e.fault === "stopped" && !e.left.length ? { text: "Stopped.", bad: false } : { text: why(e), bad: true };
      return false;
    } finally {
      this.busy = this.left = null;
      this.stop = null;
      this.tell();
    }
  }
}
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
