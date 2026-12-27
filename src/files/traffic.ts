/** Sending a file from the card and catching a dump, by the Pyramid's own two SysEx pages (librarian.ts). The unit does all of it and goes on without
 *  this page; the page asks for it, follows the unit's status, and says what it sees. So it is also right when somebody works at the unit itself,
 *  or when the page was loaded again in the middle.
 *
 *  - Nothing is asked for twice: a missed answer to SEND, LISTEN, SAVE and the rest is followed by a look at the status, which says what became of it.
 *    Only after an answer that says "not now" is the same thing asked again.
 *  - While the unit listens at USB everything that comes there may be a part of the dump. So then only questions go out, and the pages' own entries:
 *    no keys (they are refused), no card work, no borrowed memory. The panel goes on being read.
 *  - What this page opened it closes again: the SysEx page by STOP, SAVE/LOAD by LIVE. Where it can't, it says so, and what to press. */
import { NoAnswer, Refused, type Exchange } from "../../kit/src/core/session.js";
import { sleep } from "../../kit/src/core/timer.js";
import { Fenced } from "../fence.js";
import { LostReply, type App, type SysexReport, type Unit } from "../contracts.js";
import {
  amount, badAdvice, canName, damageWords, INPUTS, isListening, isReceiving, isSending, MOST, NAME_AT, NAME_MOST, NOW_AT, NOW_LEN, notSavedWords, OUTPUTS, PAGE, receiving, RECEIVING_LEN, refusal, sending, sentWords,
  type Entry, type Input, type Output, type Receiving, type Sending,
} from "../librarian.js";
import { PROJECT_SCREEN, STATE, STATE_PTR } from "../map.js";
import { shelf } from "./shelf.js";
import { shown } from "./text.js";
import { pageLine } from "../unit/meaning.js";
import { onePer } from "./work.js";

/** What the unit does just now, as far as this tab is concerned. "open": its page is up and nothing runs. */
export type Doing = "" | "opening" | "sending" | "listening" | "got" | "saving" | "open" | "closing";
/** For the header, and for the question when the tab is closed. The model knows them by this: none of them leaves half a file on the card that the page would have to mend. */
export const TRAFFIC: Readonly<Record<Exclude<Doing, "" | "open">, string>> = {
  opening: "Opening the Pyramid's SysEx page", sending: "The Pyramid is sending a SysEx file", listening: "The Pyramid is listening for a dump", got: "A dump in the Pyramid isn't saved yet",
  saving: "The Pyramid is saving a dump", closing: "Closing the Pyramid's SysEx page",
};
export const isTraffic = (why: string) => Object.values(TRAFFIC).includes(why);

export interface TrafficTimes {
  /** between two looks at the status */ look: number;
  /** ... while something small is waited for */ wait: number;
  /** how long SAVE/LOAD may take to come up: it reads the card */ open: number;
  /** ... and a page to go, or SAVE to begin */ soon: number;
  /** after the end of a dump the input is still the page's own for half a second */ after: number;
  /** silent for so long: the page stops waiting, the unit does not */ lost: number;
}
const TIMES: TrafficTimes = { look: 200, wait: 60, open: 6000, soon: 2500, after: 700, lost: 6000 };

/** Connected by MIDI leads, the page and the Pyramid talk over MIDI IN and MIDI A. */
export const A_TAKEN = "MIDI A is taken: the Pyramid answers this page there. Send out of MIDI B, or connect the Pyramid over USB.";
export const IN_TAKEN = "MIDI IN is taken: this page talks to the Pyramid there. Connect the Pyramid over USB to catch a dump at MIDI IN.";
/** Something the visitor should read, not a fault of ours. */
class Say extends Error {}
/** SEND or LISTEN was refused: nothing of this page's runs on the unit. */
class No extends Say {}
/** It needs the socket that this page is connected by. Nothing was opened or asked for. */
class OwnSocket extends Say {}
/** Something runs on the unit that isn't the page's to end. */
class Taken extends Error {}
/** What the key was for has happened already. */
class Done extends Error {}
const GONE = "The Pyramid stopped answering.";
const HANDS = "If the Pyramid still shows its SysEx page or SAVE/LOAD, press STOP on it, then LIVE.";

/** Why a file isn't offered for sending, or null. */
export function whyNotSend(f: { name: string; size: number; report: SysexReport | null }): string | null {
  const r = f.report;
  if (/\.bad$/i.test(f.name)) return "This dump came in damaged, so neither the Pyramid nor this page sends it. Save it to the computer if you want to look at it.";
  if (!r) return "Click the file first: the page looks inside before it is sent.";
  if (!r.whole) return "The file is damaged. Only whole files are sent.";
  if (r.firmware) return "It looks like a firmware update. Some units need exact pauses in one, and a bad send can leave a unit dead: use the maker's own way.";
  if (r.ours) return "It has messages that our own firmware obeys (F0 7D). It isn't sent, so that no Pyramid is changed by accident.";
  if (f.size > MOST) return `It is larger than ${MOST.toLocaleString("en")} bytes, the most the Pyramid can send.`;
  if (!canName(f.name)) return `The Pyramid can't take this file name from here: at most ${NAME_MOST} plain letters. Give the file a shorter name.`;
  return null;
}

export class Traffic {
  doing: Doing = "";
  /** the file that goes out */ file = "";
  sent: Sending | null = null;
  got: Receiving | null = null;
  said: { text: string; bad: boolean; after: "send" | "listen" } | null = null;
  /** "there": it was going on already when this page met the unit, or was begun at the unit itself. "back": begun here, and met again after a silence */
  found: "" | "there" | "back" = "";
  private times: TrafficTimes;
  private readonly ears = new Set<() => void>();
  private unit: Unit | null = null;
  /** sets one following apart from the next */
  private turn = 0;
  private following = false;
  private ends: { doing: Doing; usb: boolean; off: (() => void)[] } = { doing: "", usb: false, off: [] };
  private saveAsked = 0;
  private saving = false;
  private dropped = false;
  /** the visitor worked it from here: then this page also closes what is open on the unit */
  private mine = false;
  /** job number of the file that goes out; -1: whichever */
  private job = -1;
  /** what was going on when the unit fell silent: at its next answer the page goes on from there */
  private broken: { doing: "sending" | "listening"; job: number; count: number; file: string; ours: boolean } | null = null;
  private asking = false;

  constructor(private readonly app: App, times: Partial<TrafficTimes> = {}) {
    this.times = { ...TIMES, ...times };
    app.subscribe(() => this.look());
    this.look();
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
  private say(text: string, bad: boolean, after: "send" | "listen") {
    this.said = text ? { text, bad, after } : null;
    if (bad && this.app.log) pageLine(this.app.log, text);
    this.tell();
  }
  /** SAVE was asked for, and the unit hasn't begun yet */
  get waiting() {
    return this.saveAsked > 0;
  }
  hush() {
    this.said = null;
    this.tell();
  }

  // ---------------------------------------------------------------- what can be done
  private get features() {
    return this.app.unit?.info?.features ?? null;
  }
  /** Why the Pyramid can't begin either just now, or null. */
  get shut(): string | null {
    const u = this.app.unit;
    if (!u) return "Connect your Pyramid, or start the demo.";
    if (!u.info || u.session.status.phase !== "ready") return "The Pyramid isn't answering.";
    if (this.doing && this.doing !== "open") return "The Pyramid is busy with SysEx.";
    const job = u.session.busy.holds("job");
    if (job) return `Wait: ${job}.`;
    if (u.state?.playing) return "Stop the Pyramid first.";
    return null;
  }

  // ---------------------------------------------------------------- the unit, seen from outside
  /** Is there something going on that this page doesn't follow yet? */
  private look() {
    const u = this.app.unit;
    if (u !== this.unit) {
      this.unit = u;
      this.drop();
      this.broken = null;
      this.said = null;
      this.tell();
    }
    if (!u?.info?.features?.sendsSysex || !u.state || u.session.status.phase !== "ready") return;
    if (this.asking || this.following || (this.doing !== "" && this.doing !== "open")) return;
    if (this.broken || u.state.sysex || this.doing === "open") void this.meet(u);
  }
  /** What the panel's reading says may be old, in a hidden tab above all: the unit is asked itself. */
  private async meet(u: Unit) {
    const turn = this.turn;
    this.asking = true;
    try {
      const [s, r] = await this.status(u);
      if (this.turn !== turn || this.unit !== u) return;
      const { broken } = this;
      this.broken = null;
      const now = isReceiving(s.state) ? "listening" : isSending(s.state) ? "sending" : null;
      if (!now && !broken) {
        if (s.state && this.doing !== "open") this.mine = false;
        this.found = s.state === PAGE.none ? "" : this.found || "there";
        if (this.doing !== (s.state ? "open" : "")) this.set(s.state ? "open" : "");
        return;
      }
      const same = broken && (now ?? broken.doing) === broken.doing && (broken.doing === "sending" ? s.job === broken.job : r?.count === broken.count);
      this.found = same && broken.ours ? "back" : "there";
      this.mine = false;
      this.said = null;
      this.job = broken?.doing === "sending" ? broken.job : -1;
      this.file = broken?.file ?? "";
      if (!this.file && now === "sending") {
        const name = await this.read(u, (x) => u.memory.peek(x, (u.memory.pages?.sending ?? 0) + NAME_AT, 32));
        if (this.turn !== turn) return;
        this.file = shown(String.fromCharCode(...name).replace(/\0.*$/s, ""));
      }
      this.sent = s;
      this.got = r;
      this.set(now ?? broken?.doing ?? "", !!r && INPUTS[r.input] === "USB");
      if (!this.following) void this.follow(u);
    } catch (e) {
      if (!(e instanceof NoAnswer || e instanceof LostReply)) throw e; // it is asked again when it answers
    } finally {
      this.asking = false;
    }
  }
  /** Lets go of everything here; the unit is left as it is. */
  private drop() {
    this.turn++;
    this.following = false;
    this.found = "";
    this.mine = this.saving = this.dropped = false;
    this.saveAsked = 0;
    this.sent = this.got = null;
    this.file = "";
    this.job = -1;
    this.set("");
  }

  /** What is going on, and with it what the rest of the page may do meanwhile. */
  private set(doing: Doing, usb = this.ends.usb) {
    this.doing = doing;
    if (doing === "" || doing === "open" || doing === "closing") usb = false;
    const busy = this.unit?.session.busy;
    if (this.ends.doing !== doing || this.ends.usb !== usb) {
      const old = this.ends.off;
      this.ends = { doing, usb, off: [] };
      if (busy && doing && doing !== "open") this.ends.off.push(busy.begin(TRAFFIC[doing], { controls: usb, polls: false, job: true }));
      for (const off of old) off();
    }
    this.tell();
  }

  /** Looks at the unit until nothing runs any more. */
  private async follow(u: Unit) {
    const turn = this.turn;
    this.following = true;
    let heard = performance.now();
    try {
      while (this.turn === turn && this.unit === u) {
        const busy = this.doing;
        try {
          if (!u.info) throw new NoAnswer();
          const [sent, got] = await this.status(u);
          if (this.turn !== turn) return;
          heard = performance.now();
          if (this.see(sent, got)) break;
        } catch (e) {
          if (this.turn !== turn) return;
          if (!(e instanceof NoAnswer || e instanceof LostReply)) throw e;
          // Over USB it answers nothing while it is inside a message, and a slow card can hold an answer up
          const phase = u.session.status.phase;
          if (phase === "unplugged" || phase === "closed" || performance.now() - heard > this.times.lost) {
            const after = busy === "sending" ? "send" : "listen", { job, file } = this, count = this.got?.count ?? 0, ours = this.found !== "there";
            this.drop();
            this.broken = { doing: busy === "sending" ? "sending" : "listening", job, count, file, ours };
            return this.say(busy === "sending" ? `${GONE} It may go on sending by itself. When it answers again, this page says how it stands.`
              : `${GONE} If it is still on, it still listens, or has the dump. When it answers again, this page says how it stands.`, true, after);
          }
        }
        await sleep(this.saving || this.saveAsked ? this.times.wait : this.times.look);
      }
    } finally {
      if (this.turn === turn) this.following = false;
    }
    if (this.turn === turn) await this.ended(u);
  }
  private async status(u: Unit): Promise<[Sending, Receiving | null]> {
    return (await u.session.run(async (x) => {
      const p = u.memory.pages ?? (await u.memory.librarian(x));
      if (!p) throw new NoAnswer();
      const s = sending(await u.memory.peek(x, p.sending + NOW_AT, NOW_LEN));
      const r = p.receiving !== null && this.doing !== "sending" ? receiving(await u.memory.peek(x, p.receiving, RECEIVING_LEN)) : null;
      return [s, r];
    })) as [Sending, Receiving | null];
  }

  /** One look: what it means after the one before. True: nothing runs any more. */
  private see(s: Sending, r: Receiving | null): boolean {
    if (this.doing === "sending") {
      if (isReceiving(s.state)) { // somebody has gone on at the unit
        [this.job, this.file, this.sent, this.found, this.mine] = [-1, "", null, "there", false];
        this.set("listening");
        return false;
      }
      this.sent = s;
      if (isSending(s.state) && (this.job < 0 || s.job === this.job)) return (this.tell(), false);
      if (this.job > 0 && s.job === 0) return (this.say(`The Pyramid was switched off and on: ${this.file} did not go out whole.`, true, "send"), true);
      if (this.job >= 0 && s.job !== this.job) {
        this.say(`Another file was sent from the Pyramid itself, so this page can't say how ${this.file} ended.`, true, "send");
        if (!isSending(s.state)) return true;
        [this.job, this.file, this.found, this.mine] = [s.job, "", "there", false];
        return false;
      }
      const w = sentWords(s, this.file || "The file");
      this.say(w.text, w.bad, "send");
      return true;
    }
    if (!r) return false;
    const was = this.got;
    this.got = r;
    const usb = INPUTS[r.input] === "USB", state = r.state;
    if (state === PAGE.saving) {
      this.saving = true;
      this.saveAsked = 0;
      this.set("saving", usb);
      return false;
    }
    if (isListening(state)) return (this.set("listening", usb), false);
    if (state === PAGE.got) {
      // SAVE has said yes and the unit hasn't begun yet: what stands there is of the try before
      if (this.saveAsked && performance.now() - this.saveAsked < this.times.soon) return false;
      const failed = this.saving || this.saveAsked > 0;
      this.saving = false;
      this.saveAsked = 0;
      this.set("got", usb);
      if (failed || (r.error && !was?.error)) this.say(notSavedWords(r), true, "listen");
      return false;
    }
    this.saveAsked = 0;
    const file = /\.(SYX|BAD)$/.test(r.name) ? r.name : "";
    if (state === PAGE.sorry) this.say("The Pyramid hasn't enough free memory to catch a dump just now. Load a smaller project, and listen again.", true, "listen");
    else if (r.bytes === 0 && r.count === 0) this.say("The Pyramid was switched off and on. What it had caught and not saved is gone.", true, "listen");
    else if (file && (state === PAGE.saved || this.saving || this.doing === "saving" || !this.dropped)) this.wasSaved(r, file);
    else if (r.bytes === 0) this.say("Stopped. Nothing had come in.", false, "listen");
    else this.say(this.dropped ? "The dump was thrown away. Nothing was saved." : "The dump was thrown away on the Pyramid itself. Nothing was saved.", false, "listen");
    return true;
  }
  private arrived: { name: string; size: number; caught: string } | null = null;
  private wasSaved(r: Receiving, name: string) {
    const bad = damageWords(r.damage);
    this.arrived = { name, size: r.bytes, caught: `${amount(r.messages, r.bytes)}${bad ? `, damaged: ${bad}` : ""}` };
    this.say(bad ? `Saved as ${name}, ${amount(r.messages, r.bytes)}, but it came in damaged: ${bad}. A name that ends in .BAD says so, and the Pyramid never sends such a file. ${badAdvice(r.damage, true)}`
      : `Saved on the card as ${name}: ${amount(r.messages, r.bytes)}. The Pyramid read it back and found it the same.`, !!bad, "listen");
  }

  /** Nothing runs any more: puts the unit's display back, if this page had a hand in it, and brings the list up to date. */
  private async ended(u: Unit) {
    const { arrived, mine } = this, usb = !!this.got && INPUTS[this.got.input] === "USB" && !this.sent;
    this.arrived = null;
    this.sent = null;
    this.job = -1;
    this.saving = this.dropped = false;
    if (mine) await this.leave(u, usb);
    else await this.letGo(u); // its page may still be up
    if (arrived && this.unit === u) await shelf(this.app).arrived(arrived.name, arrived.size, arrived.caught);
  }

  // ---------------------------------------------------------------- the display
  private read<T>(u: Unit, fn: (x: Exchange) => Promise<T>) {
    return u.session.run(fn) as Promise<T>;
  }
  /** The two bytes that say whether SAVE/LOAD is up, and on its first page. */
  private async screen(u: Unit) {
    return this.read(u, async (x) => {
      const at = await u.memory.pointer(x, "state", STATE_PTR);
      if (at === null) throw new Say("The Pyramid hasn't started up yet.");
      const one = async (o: number) => (await u.memory.peek(x, at + o, 1))[0] ?? 0;
      return { up: (await one(STATE.screen)) === PROJECT_SCREEN, first: (await one(STATE.projectPage)) === 0, playing: (await one(STATE.playing)) !== 0 };
    });
  }
  private async until<T>(u: Unit, ms: number, look: () => Promise<T | undefined | false>): Promise<T | null> {
    const end = performance.now() + ms;
    for (;;) {
      const v = await look().catch((e: unknown) => {
        if (e instanceof NoAnswer && u.session.status.phase !== "unplugged" && u.session.status.phase !== "closed") return false as const; // one lost answer: look again
        throw e;
      });
      if (v) return v;
      if (performance.now() > end) return null;
      await sleep(this.times.wait);
    }
  }
  /** Keys of the panel. If the unit didn't say that it took them, what it shows next says so. */
  private async keys(pressed: Promise<void>) {
    try {
      await pressed;
    } catch (e) {
      if (e instanceof Refused || e instanceof Taken) throw e;
    }
  }
  /** SAVE/LOAD must be up: only then is the card there for the unit's own pages. */
  private async open(u: Unit) {
    const s = await this.screen(u);
    if (s.playing) throw new Say("The Pyramid is playing: stop it first.");
    if (s.up && !s.first) throw new Say("SAVE/LOAD on the Pyramid shows a list or a question. Press LIVE on it, and try again.");
    if (s.up) return;
    u.releaseAll();
    this.mine = true;
    await this.keys(u.chord("second", "time"));
    if (!(await this.until(u, this.times.open, async () => (await this.screen(u)).up))) throw new Say("SAVE/LOAD didn't open on the Pyramid. Is there a card in it? Press LIVE on it, and try again.");
  }
  /** Which page is up, if nothing runs. */
  private async idle(u: Unit, x: Exchange): Promise<number> {
    const p = u.memory.pages ?? (await u.memory.librarian(x));
    if (!p) throw new NoAnswer();
    const { state } = sending(await u.memory.peek(x, p.sending + NOW_AT, NOW_LEN));
    if (isSending(state) || isReceiving(state)) throw new Taken();
    return state;
  }
  /** Presses nothing more, and shows what the unit does now. True: something runs there, and this page follows it. */
  private async letGo(u: Unit): Promise<boolean> {
    const { said, turn } = this;
    this.mine = false;
    await this.meet(u);
    if (this.unit !== u || this.turn !== turn) return false;
    if (!this.following) {
      if (this.doing !== "open") this.set("");
      return false;
    }
    this.said = said;
    this.tell();
    return true;
  }
  /** Closes the unit's SysEx page, then SAVE/LOAD. Only a page with nothing running: somebody at the unit may have begun something this very
   *  moment, and to a dump that is waiting there STOP means throw it away. So the unit is asked right before every key, in the same job, with
   *  nothing in between. True: something runs there. */
  private async leave(u: Unit, usb: boolean): Promise<boolean> {
    const after = this.said?.after ?? "listen";
    this.set("closing");
    try {
      const none = async (x: Exchange) => (await this.idle(u, x)) === PAGE.none;
      const gone = () => this.read(u, none);
      const up = { only: async (x: Exchange) => { if (await none(x)) throw new Done(); } };
      const down = { only: async (x: Exchange) => { if (!(await none(x))) throw new Done(); } };
      for (let i = 0; i < 3 && !(await gone()); i++) {
        await this.keys(u.press("stop", up));
        if (await this.until(u, this.times.soon / 2, gone)) break;
      }
      if (!(await this.until(u, this.times.soon / 2, gone))) throw new Say(HANDS);
      // the unit draws its own page again first, and after a dump over USB it goes on shutting that input for a moment
      await sleep(usb ? this.times.after : this.times.after / 2);
      for (let i = 0; i < 2 && (await this.screen(u)).up && (await gone()); i++) {
        await this.keys(u.press("live", down));
        await this.until(u, this.times.soon / 2, async () => !(await this.screen(u)).up);
      }
      if ((await this.screen(u)).up) throw new Say("The Pyramid still shows SAVE/LOAD: press LIVE on it.");
    } catch (e) {
      if (this.unit !== u) return false;
      if (e instanceof Taken) return await this.letGo(u);
      const why = e instanceof Say ? e.message : e instanceof NoAnswer || e instanceof LostReply || e instanceof Refused ? HANDS : null;
      if (why === null) throw e;
      this.say(`${this.said ? `${this.said.text} ` : ""}${why}`, true, after);
    } finally {
      if (this.unit === u && !this.following) {
        this.mine = false;
        this.found = "";
        this.set("");
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- what the visitor asks for
  /** SEND or LISTEN. "Not now" may be a matter of a moment, so then it is asked again; a missed answer is not: the status says what became of it. */
  private async begin(u: Unit, which: "send" | "listen", a0: number, taken: () => Promise<boolean>) {
    for (let i = 0; ; i++) {
      let r: number;
      try {
        r = await this.read(u, (x) => u.memory.enter(x, which, a0));
      } catch (e) {
        if (!(e instanceof LostReply)) throw e;
        if (await this.until(u, this.times.soon, taken)) return;
        throw new Say(`The Pyramid didn't say whether it ${which === "send" ? "sends the file" : "listens"}, and it doesn't look like it. Try again.`);
      }
      if (r === 0) {
        if (await this.until(u, this.times.soon, taken)) return;
        throw new Say(`The Pyramid said yes, but didn't begin. Did somebody press a button on it? Try again.`);
      }
      if ((r !== 0x81 && r !== 0x83) || i === 8) throw new No(refusal(r));
      await sleep(4 * this.times.wait);
    }
  }
  /** Opens what is needed, asks, and then follows. `taken`: why it can't be done when the page itself is connected by MIDI leads. */
  private async start(which: "send" | "listen", usb: boolean, taken: string | null, ask: (u: Unit) => Promise<void>) {
    const u = this.app.unit, no = this.shut;
    if (!u || no) return void (no && this.say(no, true, which));
    const turn = ++this.turn;
    this.said = null;
    this.sent = this.got = this.broken = null;
    this.found = "";
    this.mine = false;
    shelf(this.app).say(""); // how the last card job went: no words for beside this
    this.set("opening");
    try {
      const [known, own] = await this.read(u, async (x) => [await u.memory.librarian(x), !!taken && (await u.memory.onDin(x))] as const);
      if (!known) throw new Say("This page can't find the SysEx pages of the firmware on this Pyramid. Load the page again: there may be a newer one.");
      if (taken && own) throw new OwnSocket(taken);
      await this.open(u);
      await ask(u);
    } catch (e) {
      if (this.unit !== u || this.turn !== turn) return;
      if (e instanceof Taken) e = new No(refusal(0x81));
      const text = e instanceof Say || e instanceof Refused ? e.message : e instanceof NoAnswer || e instanceof LostReply ? GONE : e instanceof Error ? e.message : "Something went wrong.";
      this.say(text, true, which);
      const what = which === "send" ? `${this.file || "The file"} was not sent` : "This page doesn't listen";
      if (!(await (this.mine ? this.leave(u, false) : this.letGo(u)))) return;
      if (e instanceof OwnSocket) { // what runs there was begun by somebody else just now
        this.found = "there";
        return this.say(text, true, which);
      }
      if (e instanceof No) return this.say(`${what}: somebody began something else on the Pyramid itself.`, true, which);
      this.found = "back"; // the answer was missed, and it may well be what was asked for
      return this.say("", false, which);
    }
    if (this.unit !== u || this.turn !== turn) return;
    this.mine = true;
    this.set(which === "send" ? "sending" : "listening", usb);
    await this.follow(u);
  }
  send(f: { name: string; size: number; report: SysexReport | null }, output: Output) {
    const no = this.features?.sendsSysex ? whyNotSend(f) : "This firmware can't send files.";
    if (no) return void this.say(no, true, "send");
    return this.start("send", false, output === 1 ? A_TAKEN : null, async (u) => {
      this.file = shown(f.name);
      const was = (await this.status(u))[0];
      await this.read(u, (x) => u.memory.nameFile(x, f.name, async () => void (await this.idle(u, x))));
      await this.begin(u, "send", output, async () => {
        const [s] = await this.status(u);
        if (s.job === was.job) return false;
        this.job = s.job;
        this.sent = s;
        return true;
      });
    });
  }
  listen(input: Input) {
    if (!this.features?.catchesSysex) return void this.say("This firmware can't catch dumps.", true, "listen");
    return this.start("listen", INPUTS[input] === "USB", input === 1 ? IN_TAKEN : null, async (u) => {
      const was = (await this.status(u))[1];
      await this.begin(u, "listen", input, async () => {
        const r = (await this.status(u))[1];
        if (!r || r.state === PAGE.opening || (r.count === was?.count && r.state !== PAGE.sorry)) return false;
        this.got = r;
        return true;
      });
    });
  }
  /** One of the entries that only say yes or no. What comes of it shows in the status, whatever becomes of the answer. */
  private async tellUnit(which: Entry, only?: (x: Exchange) => Promise<void>) {
    const u = this.unit, { mine, turn } = this;
    if (!u) return false;
    this.mine = true;
    try {
      return (await this.read(u, async (x) => {
        if (!u.info) throw new NoAnswer(); // after a longer silence, who it is comes first
        if (!u.memory.pages) await u.memory.librarian(x);
        if (only) {
          await u.memory.calm(x);
          await only(x);
        }
        return u.memory.enter(x, which);
      })) === 1;
    } catch (e) {
      if (e instanceof LostReply) return true;
      if (e instanceof Done) return (this.turn === turn && (this.mine = mine), false);
      if (!(e instanceof NoAnswer || e instanceof Refused || e instanceof Fenced)) throw e;
      // it never went out
      if (this.unit === u && this.turn === turn) {
        this.mine = mine;
        this.say("The Pyramid wasn't answering just then, so your click didn't reach it. Press the button again.", true, this.doing === "sending" ? "send" : "listen");
      }
      return false;
    }
  }
  async stop() {
    this.hush();
    if (this.doing === "sending") await this.tellUnit("sendStop");
    else if (this.doing === "listening") await this.tellUnit("listenStop");
  }
  async save() {
    if (this.doing !== "got" || this.saveAsked) return;
    this.said = null;
    this.saveAsked = performance.now();
    this.tell();
    if (!(await this.tellUnit("save"))) this.saveAsked = 0;
    else if (this.saveAsked) this.saveAsked = performance.now(); // the click may have waited for the unit to answer
  }
  async throwAway() {
    if (this.doing !== "got" || this.saveAsked) return;
    const count = this.got?.count, u = this.unit;
    this.said = null;
    this.dropped = true;
    // the dump that the visitor saw, and no other: somebody at the unit may have saved it and caught the next
    const same = async (x: Exchange) => {
      const at = u?.memory.pages?.receiving;
      if (!u || at == null) throw new NoAnswer();
      const r = receiving(await u.memory.peek(x, at, RECEIVING_LEN));
      if (r.state === PAGE.got && r.count === count) return;
      this.say("That dump is gone from the Pyramid already, so nothing was thrown away.", true, "listen");
      throw new Done();
    };
    if (!(await this.tellUnit("drop", same))) this.dropped = false;
  }
  /** Its page was left open: by the page before a reload, or by somebody at the unit. */
  async close() {
    const u = this.unit;
    if (!u || this.doing !== "open") return;
    this.turn++; // a look that is under way counts no more
    this.said = null;
    this.mine = true;
    await this.leave(u, true);
  }

  // ---------------------------------------------------------------- for the view
  get now(): string {
    const { sent: s, got: r } = this, from = r ? (INPUTS[r.input] ?? "its input") : "its input";
    switch (this.doing) {
      case "opening": return `${TRAFFIC.opening}…`;
      case "closing": return `${TRAFFIC.closing}…`;
      case "sending": {
        const out = OUTPUTS[s?.output ?? 0] ?? "its output", what = this.file || "a file";
        if (!s?.total || s.state === PAGE.loading) return `The Pyramid is reading ${what} from the card.`;
        if (s.state === PAGE.stopping) return `Stopping ${what}.`;
        return `Sending ${what} out of ${out}: message ${Math.min(s.messages + 1, s.all).toLocaleString("en")} of ${s.all.toLocaleString("en")}, ${s.done.toLocaleString("en")} of ${s.total.toLocaleString("en")} bytes`;
      }
      case "listening": return r?.bytes ? `Receiving from ${from}: ${amount(r.messages, r.bytes)}` : from === "USB" ? "Listening to USB. Now send the dump from the other program." : `Listening to ${from}. Now start the dump on the other unit.`;
      case "got": return r ? `Received from ${from}${r.damage ? ", but damaged" : ""}: ${amount(r.messages, r.bytes)}. It is in the Pyramid's memory, not on the card yet.` : "";
      case "saving": return "Saving the dump on the card, and reading it back…";
      case "open": return "The Pyramid shows its SysEx page. While it is open, the panel's buttons work that page and nothing else, and this page can't use the card.";
      default: return "";
    }
  }
}
export const traffic = onePer((app) => new Traffic(app));
