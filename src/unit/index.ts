/** The unit behind the page (contracts.ts, `Unit`), real or demo: who it is, its screen, lights and state read over and over, its keys.
 *
 *  Reading. One small job at a time, so that a key never waits long: a look at the lights (5 reads), the state (9), or an eighth of the
 *  screen (8). The lights come round about 20 times a second; the screen 2 or 3 times and at once after a key, or once a second while it
 *  plays; the state 4 times. None while the tab is hidden, while a long job has the unit, or with a firmware this page doesn't know.
 *  Nothing goes out before `connect`, and then only a ping until our firmware has answered. After a longer silence, too, which version it is
 *  comes before anything else: every job asks (`job`), an owed up as well, for in a version this page doesn't know no address is sure.
 *
 *  Keys. A key that may be down on the unit is let go: one whose down was not answered gets its up when the unit answers again, and so does
 *  one whose up never went out (the kit's `Keys`: owed). A missed answer to an up that WAS sent can't be mended from here, since no call is sent
 *  twice: the page says to press that key. */
import type { Features, Lamps, Memory, MemoryTimes, PanelState, Unit, UnitInfo } from "../contracts.js";
import { featuresOf, LostReply } from "../contracts.js";
import { Keys } from "jtx-panel-kit/core/keys";
import { Log } from "jtx-panel-kit/core/log";
import { Pixels } from "jtx-panel-kit/core/pixels";
import { tap, type Port } from "jtx-panel-kit/core/port";
import { NoAnswer, Refused, Session, type Exchange, type Phase, type RunOptions } from "jtx-panel-kit/core/session";
import { sleep } from "jtx-panel-kit/core/timer";
import { slideX, slideY } from "../fence.js";
import { keyCode, keyName, pressWord, releaseWord, turnCode, type Encoder } from "../keys.js";
import { INPUTS, isReceiving, PAGE, receiving, RECEIVING_LEN, STATE_AT } from "../librarian.js";
import * as at from "../map.js";
import { PING, UnitMemory } from "../memory.js";
import { RULES } from "../panel.js";
import { u16le } from "../protocol.js";
import { LampReader, type Look } from "./lamps.js";
import { describer, keyWords } from "./meaning.js";

export interface UnitOptions {
  kind: "demo" | "real";
  /** is the tab hidden? */ hidden?: () => boolean;
  /** no reading by itself, for tests */ still?: boolean;
  /** how long an ordinary answer may take, ms */ timeoutMs?: number;
  times?: Partial<MemoryTimes>;
  every?: Partial<Every>;
}
interface Every {
  /** ms between two looks at the lights */ lamps: number;
  state: number;
  screen: number;
  /** the screen while it plays */ playing: number;
  /** when nothing answers */ retry: number;
}
const EVERY: Every = { lamps: 35, state: 250, screen: 400, playing: 1000, retry: 1000 };
/** Silent for longer than this, it may have been switched off and on: ask again who it is, and forget every pointer. */
const AWAY = 2000;
/** A press as long as a finger's: a mode key held over 0.1 s does something else. */
const TAP = 50;
/** ms after a key until the unit has drawn what it did */
const REDRAWN = 40;
/** ms between two pictures given up half read */
const REDROP = 1000;
/** the screen in pieces, 16 columns each */
const PIECE = 128, PIECES = at.SCREEN_LEN / PIECE;
/** the most steps `turn` takes at once */
const STEPS = 128;
const MODES = ["LIVE", "STEP", "TRACK", "SEQ"] as const;
/** Up to the first 0; anything but plain characters as "?". */
const plain = (b: Uint8Array) => {
  const end = b.indexOf(0);
  return Array.from(b.subarray(0, end < 0 ? b.length : end), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : "?")).join("");
};
const range = (n: number, least: number, most: number) => (n >= least && n <= most ? n : null);
const MAYBE_HELD = "the unit did not say whether it let go. If it acts as if it were held, press it once on the unit";

/** The panel's routine was called, and its answer was missed. Any other NoAnswer of `sent`: it was not called. */
class Unanswered extends NoAnswer {}

class LiveUnit implements Lent {
  readonly kind: "demo" | "real";
  readonly memory: Memory;
  readonly keys: Keys;
  readonly screen = new Pixels(at.SCREEN_W, at.SCREEN_H);
  info: UnitInfo | null = null;
  state: PanelState | null = null;
  private readonly lampReader = new LampReader();
  private readonly ears = { info: new Set<() => void>(), lamps: new Set<() => void>(), state: new Set<() => void>(), link: new Set<() => void>() };
  private readonly hidden: () => boolean;
  private readonly every: Every;
  private stateAt: number | null = null;
  private asking: Promise<UnitInfo> | null = null;
  private reading = false;
  private readonly end = new AbortController();
  private wake: AbortController | null = null;
  private due = { lamps: 0, state: 0, screen: 0 };
  /** when the picture being read is out of date, and when one was last dropped for that */
  private redrawn = Infinity;
  private dropped = 0;
  private phase: Phase;
  private quietSince: number | null = null;
  private offs: (() => void)[] = [];

  constructor(readonly session: Session, readonly log: Log, private readonly o: UnitOptions) {
    this.kind = o.kind;
    this.phase = session.status.phase;
    this.every = { ...EVERY, ...o.every };
    this.hidden = o.hidden ?? (() => typeof document !== "undefined" && document.visibilityState === "hidden");
    this.memory = new UnitMemory(this.session, o.times);
    this.keys = new Keys(
      this.session,
      {
        down: (x, code) => this.sent(x, pressWord(code)),
        up: async (x, code) => {
          try {
            await this.sent(x, releaseWord(code), true);
          } catch (e) {
            // not NoAnswer once it has gone out: `Keys` would send it again
            throw e instanceof Unanswered && this.here ? new Error(MAYBE_HELD) : e;
          }
        },
        step: (x, code) => this.sent(x, pressWord(code)),
        upAtOnce: (code) => this.atOnce(releaseWord(code)),
        name: (code) => keyWords(keyName(code) ?? `key ${code}`),
      },
      RULES,
    );
    this.offs.push(this.session.subscribe(() => this.linked()), () => this.keys.dispose());
    if (typeof window !== "undefined") {
      const gone = () => this.lastWords();
      const back = (e: PageTransitionEvent) => e.persisted && this.session.recheck();
      const look = () => (this.hidden() ? this.releaseAll() : this.soon());
      window.addEventListener("pagehide", gone);
      window.addEventListener("pageshow", back);
      document.addEventListener("visibilitychange", look);
      this.offs.push(() => window.removeEventListener("pagehide", gone), () => window.removeEventListener("pageshow", back), () => document.removeEventListener("visibilitychange", look));
    }
  }
  get lamps(): Lamps {
    return this.lampReader.lamps;
  }
  on(what: "info" | "lamps" | "state" | "link", fn: () => void) {
    this.ears[what].add(fn);
    return () => void this.ears[what].delete(fn);
  }
  private tell(what: "info" | "lamps" | "state" | "link") {
    for (const e of [...this.ears[what]]) e();
  }

  // ---------------------------------------------------------------- who it is
  connect(): Promise<UnitInfo> {
    if (!this.reading && !this.o.still) {
      this.reading = true;
      void this.read();
    }
    return this.identify();
  }
  private identify(): Promise<UnitInfo> {
    this.asking ??= this.session
      .run((x) => this.who(x))
      .then((i) => i as UnitInfo)
      .catch((e: unknown) => {
        throw e instanceof LostReply ? new NoAnswer() : e;
      })
      .finally(() => (this.asking = null));
    return this.asking;
  }
  /** Asks it, inside a job. */
  private async who(x: Exchange): Promise<UnitInfo> {
    this.memory.forget();
    this.stateAt = null;
    const version = plain(await this.memory.peek(x, at.VERSION_AT, at.VERSION_LEN));
    let features = featuresOf(version);
    let dump = false;
    if (features?.sendsSysex) {
      const l = await this.memory.librarian(x);
      features = { ...features, sendsSysex: !!l, catchesSysex: features.catchesSysex && l?.receiving != null };
      if (l?.receiving != null) {
        await this.memory.calm(x); // first, or the call below would wait for it after the look
        // While it catches a dump over USB, anything but a few questions would become a part of that dump
        const r = receiving(await this.memory.peek(x, l.receiving, RECEIVING_LEN));
        dump = INPUTS[r.input] === "USB" && isReceiving(r.state);
      }
    }
    // of a version this page doesn't know, no address is sure: nothing more is asked
    const hardware = features && !dump ? (await this.memory.call(x, at.HW_VERSION)) & 255 : 0;
    const din = !!features?.sendsSysex && (await this.memory.onDin(x));
    if (features) this.stateAt = await this.memory.pointer(x, "state", at.STATE_PTR);
    this.info = { version, features, hardware, din };
    this.quietSince = null;
    this.due = { lamps: 0, state: 0, screen: 0 };
    this.tell("info");
    this.soon();
    return this.info;
  }
  /** The session's status changed. */
  private linked() {
    const was = this.phase, now = this.session.status.phase;
    if (was !== now) {
      this.phase = now;
      if (now === "ready") {
        // away for a moment is a lost answer; for longer, it may be a restarted unit or another one
        if (this.quietSince !== null && performance.now() - this.quietSince > AWAY) this.unknown();
        this.quietSince = null;
        this.soon();
      } else {
        this.quietSince ??= performance.now();
        if (now === "unplugged" || now === "closed") this.unknown();
        if (now === "checking") this.soon();
      }
    }
    this.tell("link");
  }
  private unknown() {
    if (!this.info && !this.state) return;
    this.info = this.state = this.stateAt = null;
    this.memory.forget();
    this.lampReader.forget();
    for (const w of ["info", "lamps", "state"] as const) this.tell(w);
  }
  private get here() {
    return this.phase !== "unplugged" && this.phase !== "closed";
  }
  private get features(): Features | null {
    return this.info?.features ?? null;
  }
  /** What needs a panel that is known to be there. */
  private known(): void {
    if (this.features?.panel) return;
    throw new Refused(this.info ? `this page doesn't know the firmware ${this.info.version}` : "the unit hasn't answered yet");
  }
  /** Every job that reads or presses. It is asked twice who the unit is: a job may have waited while it was away. */
  private async job<T>(fn: (x: Exchange) => Promise<T>, o: RunOptions = {}): Promise<T | undefined> {
    this.known();
    return this.session.run((x) => (this.known(), fn(x)), o);
  }

  // ---------------------------------------------------------------- reading once
  private piece(i: number, x: Exchange) {
    return this.memory.peek(x, at.SCREEN + i * PIECE, PIECE);
  }
  private show(picture: Uint8Array) {
    const out = new Uint8Array(at.SCREEN_W * at.SCREEN_H);
    for (let y = 0, i = 0; y < at.SCREEN_H; y++) for (let x = 0; x < at.SCREEN_W; x++) out[i++] = ((picture[x * 8 + (y >> 3)] ?? 0) >> (y & 7)) & 1;
    this.screen.putAll(out);
  }
  async readScreen(): Promise<Pixels> {
    const picture = new Uint8Array(at.SCREEN_LEN);
    for (let i = 0; i < PIECES; i++) picture.set((await this.job((x) => this.piece(i, x))) as Uint8Array, i * PIECE);
    this.show(picture);
    return this.screen;
  }
  readLamps(): Promise<Lamps> {
    return this.look(false);
  }
  private async look(low: boolean): Promise<Lamps> {
    const l = await this.job(async (x) => {
      const block = await this.memory.peek(x, at.LAMPS, 16);
      // in STEP mode the pads' lights are too dim for single looks: the unit's own words say which steps are set
      let step: Look["step"];
      if (this.state?.mode === "STEP") {
        const how = await this.memory.peek(x, at.LAMPS + at.SRC.mode, at.SRC.playing - at.SRC.mode + 1);
        if (how[0] === 1) {
          const w = await this.memory.peek(x, at.LAMPS + at.SRC.position, 4);
          step = { set: u16le(w.subarray(2)), here: how[at.SRC.playing - at.SRC.mode] ? u16le(w) : 0 };
        }
      }
      const pin = async (a: number) => u16le(await this.memory.peek(x, a, 2));
      return { ...(step ? { step } : {}), latch: block.subarray(at.LATCH - at.LAMPS, at.LATCH - at.LAMPS + 3), pins: { a: await pin(at.PINS.a), b: await pin(at.PINS.b), d: await pin(at.PINS.d), e: await pin(at.PINS.e) } };
    }, { low });
    if (l && this.info && this.lampReader.add(l)) this.tell("lamps");
    return this.lamps;
  }
  readState(): Promise<PanelState> {
    return this.ask(false);
  }
  private async ask(low: boolean): Promise<PanelState> {
    const s = (await this.job(async (x) => {
      // a unit that has just started has no state yet: ask again for the way there
      this.stateAt ??= await this.memory.pointer(x, "state", at.STATE_PTR);
      const d = this.stateAt;
      if (d === null) throw new Error("The unit hasn't started up yet");
      const m = this.memory, S = at.STATE;
      const near = await m.peek(x, d + S.bpm, S.playing - S.bpm + 1);
      const screen = await m.peek(x, d + S.screen, 1);
      // these two point somewhere else each time another track or sequence is chosen
      const seq = await m.pointer(x, "sequence", d + S.sequencePtr), track = await m.pointer(x, "track", d + S.trackPtr);
      const name = plain(await m.peek(x, at.PROJECT, at.PROJECT_LEN));
      const pages = this.features?.sendsSysex ? m.pages : null;
      const bpm = u16le(near) / 10;
      const state: PanelState = {
        mode: MODES[near[S.mode - S.bpm] ?? 255] ?? null,
        playing: near[S.playing - S.bpm] !== 0,
        projectScreen: screen[0] === at.PROJECT_SCREEN,
        bpm: range(bpm, 1, 999),
        track: track === null ? null : range((await m.peek(x, track + at.TRACK_NUMBER, 1))[0] ?? 0, 1, 64),
        sequence: seq === null ? null : range((await m.peek(x, seq, 1))[0] ?? 0, 1, 32),
        project: /^0:\/+PYRA_([^/]*)/.exec(name)?.[1] ?? "",
        sysex: pages ? ((await m.peek(x, pages.sending + STATE_AT, 1))[0] ?? PAGE.none) : PAGE.none,
      };
      return state;
    }, { low })) as PanelState;
    const was = this.state;
    if (this.info && (!was || (Object.keys(s) as (keyof PanelState)[]).some((k) => s[k] !== was[k]))) {
      this.state = s;
      this.tell("state");
    }
    return s;
  }

  // ---------------------------------------------------------------- reading over and over
  private async read() {
    const now = () => performance.now();
    let picture: { bytes: Uint8Array; next: number } | null = null;
    while (!this.end.signal.aborted) {
      let wait = 0;
      try {
        if (this.phase === "unplugged") wait = this.every.retry;
        else if (this.hidden() || this.session.busy.holds("polls")) {
          picture = null;
          wait = 200;
        } else if (!this.info) {
          // `connect` asks first; after that this does, until something answers
          await this.identify();
        } else if (!this.features) {
          // nothing to read, but is it still there?
          wait = this.every.retry;
          await this.session.run((x) => x(PING.message, PING.match), { low: true });
        } else {
          let did = false;
          if (now() >= this.due.lamps) {
            did = true;
            const from = now();
            await this.look(true);
            // on a slow way to the unit the lights take a quarter of the time at most, or the screen would hardly get on
            this.due.lamps = now() + Math.max(this.every.lamps, 3 * (now() - from)) * (0.7 + 0.6 * Math.random()); // never in step with how the lights are dimmed
          }
          if (now() >= this.redrawn) {
            this.redrawn = Infinity;
            // half old and half new is of no use: begin again, but not so often that none is ever finished
            if (picture?.next && now() - this.dropped > REDROP) {
              picture = null;
              this.due.screen = 0;
              this.dropped = now();
            }
          }
          if (now() >= this.due.state) {
            did = true;
            await this.ask(true);
            this.due.state = now() + this.every.state;
          } else if (picture || now() >= this.due.screen) {
            did = true;
            if (!picture) {
              picture = { bytes: new Uint8Array(at.SCREEN_LEN), next: 0 };
              this.due.screen = now() + (this.state?.playing ? this.every.playing : this.every.screen);
            }
            const { bytes, next } = picture;
            const got = await this.job((x) => this.piece(next, x), { low: true });
            if (got) bytes.set(got, next * PIECE);
            if (++picture.next === PIECES) {
              if (this.info) this.show(bytes);
              picture = null;
            }
          }
          if (!did) wait = Math.max(1, Math.min(this.due.lamps, this.due.state, this.due.screen) - now());
        }
      } catch (e) {
        picture = null;
        wait = e instanceof Refused && !this.info && this.phase === "ready" ? 0 : this.every.retry; // back again: ask who it is. Else slower, never off
      }
      if (wait > 0) {
        this.wake = new AbortController();
        await sleep(wait, AbortSignal.any([this.wake.signal, this.end.signal])).catch(() => undefined);
        this.wake = null;
      } else await Promise.resolve();
    }
  }
  /** Something happened: don't sleep on. */
  private soon() {
    this.wake?.abort();
  }

  // ---------------------------------------------------------------- keys
  /** One word to the panel's own routine. A missed answer is the kit's NoAnswer, so that `Keys` knows the key may be down. `up`: one that is
   *  owed may be the first thing after a long silence, so it asks who is there. */
  private async sent(x: Exchange, w: { type: number; code: number }, up = false) {
    try {
      if (up && !this.info) await this.who(x);
      this.known();
      await this.memory.call(x, at.PANEL, w.type, w.code);
    } catch (e) {
      throw e instanceof LostReply ? new (e.target === at.PANEL ? Unanswered : NoAnswer)() : e;
    } finally {
      this.changed();
    }
  }
  /** The picture is about to change: read it as soon as it has. */
  private changed() {
    this.redrawn = Math.min(this.redrawn, performance.now() + REDRAWN);
    this.due.screen = Math.min(this.due.screen, performance.now() + REDRAWN);
    this.soon();
  }
  /** The page is going: out it goes, and nobody waits for the answer. */
  private atOnce(w: { type: number; code: number }) {
    if (this.session.status.phase !== "ready" || !this.features?.panel) return false; // not known yet, or not ours: no address is sure
    try {
      this.memory.atOnce(at.PANEL, w.type, w.code);
      return true;
    } catch {
      return false; // the port has gone
    }
  }
  /** Downs, then `then`, then every up, whatever failed: a job that leaves nothing held. */
  private async holding(x: Exchange, keys: readonly number[], then: () => Promise<void>) {
    const down: number[] = [];
    let failed: unknown;
    try {
      this.known();
      for (const k of keys) {
        this.down.add(k);
        down.push(k); // before it is sent: if the answer is missed, it may be down
        await this.sent(x, pressWord(k));
      }
      await then();
    } catch (e) {
      failed = e;
    }
    const left: string[] = [];
    for (const k of down.reverse())
      try {
        await this.sent(x, releaseWord(k), true);
      } catch {
        left.push(keyWords(keyName(k) ?? ""));
      } finally {
        this.down.delete(k);
      }
    if (left.length) throw new Error(`${left.join(", ")}: ${MAYBE_HELD}`);
    if (failed) throw failed;
  }
  /** what `holding` has down just now, for a page that goes */
  private readonly down = new Set<number>();
  private async do(fn: (x: Exchange) => Promise<void>, code: number) {
    await this.job(fn, { control: true, code });
  }
  press(key: string, o: { holdMs?: number; only?: (x: Exchange) => Promise<void> } = {}): Promise<void> {
    const code = keyCode(key), ms = Math.min(o.holdMs ?? TAP, RULES.holdMs ?? 30_000);
    return this.do(async (x) => {
      if (o.only) {
        await this.memory.calm(x); // first, or the key would wait for it after the look
        await o.only(x);
      }
      await this.holding(x, [code], () => sleep(ms));
    }, code);
  }
  chord(held: string, key: string): Promise<void> {
    const h = keyCode(held), k = keyCode(key);
    if (h === k) throw new RangeError("a key can't be held under itself");
    return this.do((x) => this.holding(x, [h, k], () => sleep(TAP)), k);
  }
  turn(encoder: Encoder, steps: number, o: { held?: string } = {}): Promise<void> {
    if (!Number.isInteger(steps) || Math.abs(steps) > STEPS) throw new RangeError(`${steps} steps: at most ${STEPS} at a time`);
    if (!steps) return Promise.resolve();
    const code = turnCode(encoder, steps > 0);
    return this.do((x) => this.holding(x, o.held ? [keyCode(o.held)] : [], async () => {
      for (let i = Math.abs(steps); i > 0; i--) await this.sent(x, pressWord(code));
    }), code);
  }
  async touch(x: number, y: number): Promise<void> {
    const words = [slideX(x), slideY(y)];
    // a finger moves faster than the unit answers: only the newest place goes out
    await this.job(async (ex) => {
      for (const w of words) await this.memory.call(ex, at.TOUCH, w);
      this.changed();
    }, { key: "touch", control: true });
  }
  releaseAll() {
    this.keys.releaseAll();
  }
  leave() {
    this.releaseAll();
    this.end.abort();
  }
  lastWords() {
    this.keys.releaseAtOnce();
    for (const k of this.down) this.atOnce(releaseWord(k));
  }
  gone() {
    this.end.abort();
    for (const off of this.offs.splice(0)) off();
    this.phase = "closed";
    this.unknown();
    this.tell("link");
  }
  async close(): Promise<void> {
    this.leave();
    // the ups are in the queue; whatever comes after them waits for them
    if (this.phase === "ready" && !this.session.busy.holds("job")) await this.session.run(async () => undefined).catch(() => undefined);
    this.gone();
    this.session.close();
  }
}

/** A unit on a session that somebody else ends (the kit's `Link`), and what is to be done then, in this order. */
export interface Lent extends Unit {
  /** no more reading, and every key's up into the queue */ leave(): void;
  /** nothing is waited for any more: what may still be down is let go of at once */ lastWords(): void;
  /** nothing of this unit listens any more; the session is closed next */ gone(): void;
}
/** The session every unit has: nothing but a ping until our firmware has answered. */
export const sessionOn = (port: Port, timeoutMs = 300) => new Session(port, PING, timeoutMs);
/** The log's words for what goes to and from the unit that is there just now, or none. */
export const unitLog = (unit: () => Unit | null) => new Log(describer(() => unit()?.memory?.heap ?? null, () => unit()?.memory?.pages ?? null));

/** `log`: it hears what passes the session's port already (`unitLog`). */
export const unitOver = (session: Session, log: Log, o: UnitOptions): Lent => new LiveUnit(session, log, o);
/** A unit with a session and a log of its own, on any port. */
export function makeUnit(port: Port, o: UnitOptions): Unit {
  let unit: Unit | null = null;
  const log = unitLog(() => unit);
  return (unit = new LiveUnit(sessionOn(tap(port, (dir, m) => log.add(dir, m)), o.timeoutMs), log, o));
}
