/** The demo unit's two SysEx pages (4.03-M5: SAVE/LOAD, pad 1 sends a file; M6: pad 2 catches a dump): our own model of what the firmware in
 *  firmware/ does, with its status blocks, its answers to a computer, its keys and about its times. Nothing runs by itself: `tick` works out
 *  what has happened since somebody last looked. What goes out goes nowhere, and what comes in is made up here (`dump`). */
import type { CardPath, DemoFaults } from "../contracts.js";
import { sysexFiles } from "../files/sysex.js";
import type { PanelWord } from "../keys.js";
import { INPUTS, isListening, isReceiving, isSending, MOST, NAME_MOST, OUTPUTS, PAGE, RECEIVING_LEN, SENDING_LEN, type Entry, type Receiving, type Sending } from "../librarian.js";
import { ADDON } from "../map.js";
import type { Picture } from "./draw.js";

export interface PagesHost {
  readonly card: Map<CardPath, Uint8Array>;
  readonly faults: DemoFaults;
  /** SAVE/LOAD is up, on its first page, with the card there */ onProject(): boolean;
  playing(): boolean;
  /** a key is held on the unit */ held(): boolean;
  /** 1; more: faster than a real one, for tests */ readonly speed: number;
  /** what is on the card has changed */ changed(): void;
}
/** Where the real ones are in 4.03-M6 (its own list says so). */
export const AT = { sending: 0x1000f320, name: 0x1000f360, receiving: 0x1000e400 } as const;
const ENTRIES: readonly (readonly [Entry, number])[] = [["send", 0x10bd], ["sendStop", 0x12fd], ["listen", 0x34f1], ["listenStop", 0x3605], ["save", 0x362b], ["drop", 0x3653]];
export const entryAt = (address: number): Entry | null => ENTRIES.find(([, a]) => ADDON + a === (address | 1))?.[0] ?? null;
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24], u16 = (n: number) => [n & 255, (n >> 8) & 255];
/** The list at HEAD. `catches`: M6's, else M5's. */
export const headOf = (catches: boolean) => {
  const a = ENTRIES.map(([, x]) => u32(ADDON + x));
  return [0x4a, 0x54, 0x58, 0x35, ...u32(AT.sending), ...u32(AT.name), ...(a[0] ?? []), ...(a[1] ?? []), catches ? 2 : 1, 0, 0, 0, ...(catches ? [...u32(AT.receiving), ...a.slice(2).flat()] : [])];
};

const FOLDER = "/SYX/";
/** bytes a ms, with the breath the unit leaves for its clock */
const RATE = 2.95, DIN = 3.125, GAP = 100, ROOM = 112_640, NOISY = 500, ROWS = 4;
const CARD = 3, NO_FILE = 4, TOO_LARGE = 5, EMPTY = 7, NOT_SYSEX = 8, STOPPED = 11, CUT = 12;
const LOST_CUT = 4, OPEN_END = 8, FULL = 16;
/** The bottom lines: the unit's own words, as far as they go into 21 letters of this display's font. The unit has a narrower one. */
export const LINES = {
  list: "CLICK SEND  STOP BACK", result: "CLICK LIST  STOP BACK", loading: "STOP CANCEL", waiting: "ENC1 INPUT  STOP BACK", receiving: "STOP WHEN DUMP ENDS", got: "CLICK SAVE STOP THROW",
  again: "CLICK AGAIN STOP BACK", both: "PAD 1 SEND  2 RECEIVE", send: "PAD 1 SEND SYSEX",
} as const;

export class Pages {
  state: number = PAGE.none;
  private job: { file: string; bytes: Uint8Array | null; ends: number[]; from: number; ready: number; stopAt: number | null } | null = null;
  private tx: Sending = { done: 0, total: 0, messages: 0, all: 0, state: 0, error: 0, output: 1, job: 0 };
  private txName = "";
  private rx: Receiving = { bytes: 0, room: 0, messages: 0, state: 0, damage: 0, error: 0, input: 1, count: 0, asides: 0, name: "", card: 0, left: false };
  private kept: Uint8Array = new Uint8Array(0);
  private stream: { bytes: Uint8Array; from: number } | null = null;
  private listenFrom = 0;
  private saveUntil = 0;
  private lastByte = -Infinity;
  private guard = 0;
  private list: string[] = [];
  private at = 0;
  /** pressed while a page was up: let go, they are nobody's either */
  private mine = new Set<string>();

  constructor(private readonly host: PagesHost, readonly sends: boolean, readonly catches: boolean) {}
  get up() {
    return this.state !== PAGE.none;
  }
  private ms = (n: number) => n / this.host.speed;

  // ---------------------------------------------------------------- time
  tick(t: number) {
    if (isSending(this.state)) this.send1(t);
    if (isListening(this.state)) {
      if (this.state === PAGE.opening && t >= this.listenFrom) this.state = PAGE.listening;
      this.take(t);
    }
    if (this.state === PAGE.saving && t >= this.saveUntil) this.saved();
  }
  private send1(t: number) {
    const j = this.job;
    if (!j?.bytes || t < j.ready) return;
    if (this.tx.total === 0) {
      const r = sysexFiles.inspect(j.bytes);
      const bad = !j.bytes.length ? EMPTY : j.bytes.length > MOST ? TOO_LARGE : !r.whole ? NOT_SYSEX : 0;
      this.tx.total = j.bytes.length;
      this.tx.all = bad ? 0 : r.messages.length;
      if (bad) return this.result(bad);
      j.ends = r.messages.map((m) => m.at + m.length);
    }
    // the messages one after the other, each with its pause
    let at = j.ready, from = 0;
    const until = j.stopAt === null ? t : Math.min(t, j.stopAt);
    this.tx.done = this.tx.messages = 0;
    for (const end of j.ends) {
      const takes = this.ms((end - from) / RATE);
      if (until < at + takes) {
        this.tx.done = from + Math.max(0, Math.floor((until - at) * RATE * this.host.speed));
        this.state = PAGE.sending;
        if (j.stopAt !== null) this.result(this.tx.done > from ? CUT : STOPPED);
        return;
      }
      this.tx.done = end;
      this.tx.messages++;
      at += takes + this.ms(GAP);
      from = end;
      if (until < at) {
        this.state = PAGE.pause;
        if (j.stopAt !== null) this.result(this.tx.messages === this.tx.all ? 0 : STOPPED);
        return;
      }
    }
    this.result(0);
  }
  private result(error: number) {
    this.tx.error = error;
    this.job = null;
    this.state = PAGE.result;
  }
  /** What has come in so far. */
  private take(t: number) {
    const s = this.stream;
    if (!s) return;
    const came = Math.min(s.bytes.length, Math.max(0, Math.floor((t - s.from) * DIN * this.host.speed))), n = Math.min(came, ROOM);
    if (!n) return;
    this.kept = s.bytes.subarray(0, n);
    this.lastByte = Math.min(t, s.from + this.ms(s.bytes.length / DIN));
    this.rx.bytes = n;
    const r = sysexFiles.inspect(this.kept), open = r.messages.at(-1);
    this.rx.messages = r.messages.filter((m) => m.whole).length;
    this.rx.damage = r.messages.some((m) => !m.whole && m !== open) ? LOST_CUT : 0;
    if (came > ROOM) { // it stops by itself
      this.rx.damage |= FULL | (this.kept.at(-1) === 0xf7 ? 0 : OPEN_END);
      this.stream = null;
      this.state = PAGE.got;
      this.guard = t + this.ms(2000);
    }
  }
  /** After a dump the input is still the page's own for half a second. */
  noisy = (t: number) => t - this.lastByte < this.ms(NOISY);

  // ---------------------------------------------------------------- what is asked, by a computer or by hand
  call(which: Entry, a0: number, name: string, t: number): number {
    this.tick(t);
    const runs = isSending(this.state) || isReceiving(this.state);
    if (which === "sendStop") return isSending(this.state) ? (this.halt(t), 1) : 0;
    if (which === "listenStop") return isListening(this.state) ? (this.halt(t), 1) : 0;
    if (which === "save") return this.state === PAGE.got ? (this.save(t), 1) : 0;
    if (which === "drop") return this.state === PAGE.got ? (this.close(), 1) : 0;
    if (runs || (this.noisy(t) && (which === "send" || a0 !== this.rx.input))) return 0x81;
    if (this.host.playing()) return 0x82;
    if (!this.host.onProject() || (!this.up && this.host.held()) || this.state === PAGE.folder) return 0x83;
    if (which === "send") {
      if (!name || name.length > NAME_MOST || /[/\\:]|[^\x20-\x7e]/.test(name)) return 0x84;
      if (!OUTPUTS[a0]) return 0x85;
      this.tx.output = a0;
      this.list = [];
      this.begin(name, t);
    } else {
      if (!INPUTS[a0]) return 0x85;
      this.rx.input = a0;
      this.open(t);
    }
    return 0;
  }
  private begin(file: string, t: number) {
    const bytes = this.host.faults.cardOut ? null : ([...this.host.card].find(([p]) => p.toLowerCase() === `${FOLDER}${file}`.toLowerCase())?.[1] ?? null);
    this.tx = { ...this.tx, done: 0, total: 0, messages: 0, all: 0, error: 0, job: (this.tx.job + 1) & 255 };
    this.txName = file.slice(0, 31);
    this.job = { file, bytes, ends: [], from: t, ready: t + this.ms(90 + (bytes?.length ?? 0) / 400), stopAt: null };
    this.state = PAGE.loading;
    if (!bytes) this.result(this.host.faults.cardOut ? CARD : NO_FILE);
  }
  private open(t: number) {
    this.rx = { ...this.rx, bytes: 0, room: ROOM, messages: 0, damage: 0, error: 0, asides: 0, name: "", card: 0, left: false, count: (this.rx.count + 1) & 255 };
    this.stream = null;
    this.kept = new Uint8Array(0);
    this.state = PAGE.opening;
    this.listenFrom = t + this.ms(50);
  }
  private halt(t: number) {
    if (isSending(this.state) && this.job) {
      if (this.state === PAGE.loading) return this.result(STOPPED);
      this.job.stopAt = t;
      this.send1(t);
    } else if (isListening(this.state)) {
      this.take(t);
      if (!isListening(this.state)) return; // full, just now
      const s = this.stream, whole = !!s && this.rx.bytes === s.bytes.length;
      this.stream = null;
      if (!this.rx.bytes) return this.close();
      if (!whole && this.kept.at(-1) !== 0xf7) this.rx.damage |= OPEN_END;
      this.state = PAGE.got;
      this.guard = t + this.ms(600);
    }
  }
  private save(t: number) {
    this.state = PAGE.saving;
    this.saveUntil = t + this.ms(250 + (this.kept.length / 512) * 3.4 + (this.host.faults.cardOut ? 900 : 0));
  }
  private saved() {
    const { faults, card } = this.host;
    const fail = (error: number, at = 0) => {
      this.rx.error = error;
      this.rx.card = at;
      this.state = PAGE.got;
      this.guard = this.saveUntil + this.ms(600);
    };
    this.rx.left = false;
    if (faults.cardOut) return fail(3);
    const taken = new Set([...card.keys()].map((p) => /^\/SYX\/DUMP(\d\d\d)(\.|$)/i.exec(p)?.[1]).filter(Boolean).map(Number));
    const n = Array.from({ length: 999 }, (_, i) => i + 1).find((i) => !taken.has(i));
    if (!n) return fail(6);
    this.rx.name = `DUMP${String(n).padStart(3, "0")}`;
    if (faults.badSector > 0) return ((faults.badSector = 0), fail(4, 1));
    if (faults.cardRoom < this.kept.length) return fail(5, 7);
    this.rx.name += this.rx.damage ? ".BAD" : ".SYX";
    this.rx.error = 0;
    faults.cardRoom -= this.kept.length;
    card.delete(FOLDER as CardPath); // the mark of an empty folder
    card.set(`${FOLDER}${this.rx.name}` as CardPath, this.kept.slice());
    this.state = PAGE.saved;
    this.rx.room = 0;
    this.host.changed();
  }
  private close() {
    this.state = PAGE.none;
    this.rx.room = 0;
    this.stream = null;
    this.list = [];
  }
  /** Another unit begins to send. True: somebody listens. */
  dump(input: number, bytes: Uint8Array, t: number): boolean {
    this.tick(t);
    if (!isListening(this.state) || this.rx.input !== input || this.stream) return false;
    this.stream = { bytes, from: t };
    return true;
  }

  // ---------------------------------------------------------------- the unit's own keys
  /** True: the rest of the unit never sees it. */
  key(w: PanelWord, t: number): boolean {
    this.tick(t);
    if (w.does === "release") return this.mine.delete(w.key);
    if (!this.up) {
      const pad = w.does === "press" ? w.key : "";
      if (!((pad === "pad1" && this.sends) || (pad === "pad2" && this.catches)) || !this.host.onProject() || this.host.held() || this.host.playing()) return false;
      this.mine.add(pad);
      if (pad === "pad2") this.open(t);
      else this.folder();
      return true;
    }
    if (w.does === "turn") {
      if (this.state === PAGE.list && w.encoder === "enc") this.at = Math.max(0, Math.min(this.list.length - 1, this.at + (w.up ? 1 : -1)));
      if (this.state === PAGE.list && w.encoder === "enc1") this.tx.output = Math.max(1, Math.min(2, this.tx.output + (w.up ? 1 : -1)));
      if (this.state === PAGE.listening && w.encoder === "enc1" && !this.rx.bytes) this.rx.input = w.up ? 2 : 1;
      return true;
    }
    this.mine.add(w.key);
    const s = this.state;
    if (w.key === "stop") {
      if (s === PAGE.got) t > this.guard && this.close();
      else if (s === PAGE.result && this.list.length) this.state = PAGE.list;
      else if (isSending(s) || isListening(s)) this.halt(t);
      else if (s !== PAGE.saving) this.close();
    } else if (w.key === "enc") {
      if (s === PAGE.list) this.begin(this.list[this.at] ?? "", t);
      else if (s === PAGE.result) this.folder();
      else if (s === PAGE.got) this.save(t);
      else if (s === PAGE.saved || s === PAGE.sorry) this.open(t);
    }
    return true;
  }
  private folder() {
    this.list = [...this.host.card.keys()].filter((p) => /^\/SYX\/[^/]+\.syx$/i.test(p)).map((p) => p.slice(FOLDER.length)).sort();
    this.at = Math.min(this.at, Math.max(0, this.list.length - 1));
    this.state = this.list.length ? PAGE.list : PAGE.result;
    if (!this.list.length) ((this.tx.error = 2), (this.tx.done = 0), (this.txName = ""));
  }

  // ---------------------------------------------------------------- while it listens at USB
  /** What a message from the computer is to it then. "data": it went into the dump, or was thrown away with the rest of one. */
  usb(kind: "peek" | "entry" | "key" | "other", t: number): "ours" | "data" | "lost" {
    this.tick(t);
    if (INPUTS[this.rx.input] !== "USB" || !(isReceiving(this.state) || this.noisy(t))) return "ours";
    if (this.state === PAGE.listening && !this.rx.bytes) return "ours"; // before the dump begins everything still works
    if (kind === "peek" || kind === "entry" || (kind === "key" && this.up)) {
      if (this.state === PAGE.listening) this.rx.asides = (this.rx.asides + 1) & 255;
      return "ours";
    }
    return this.state === PAGE.listening ? "data" : "lost";
  }

  // ---------------------------------------------------------------- for a computer, and for the display
  sending(): number[] {
    const s = this.tx, name = Array.from({ length: 32 }, (_, i) => (i < 31 ? this.txName.charCodeAt(i) || 0 : 0));
    const flags = (this.up ? 1 : 0) | (isSending(this.state) || isReceiving(this.state) ? 2 : 0) | (this.state >= PAGE.opening ? 8 : 0);
    const b = [0x53, 0x58, 0x30, 0x35, 1, flags, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(s.done), ...u32(s.total), ...u16(s.messages), ...u16(s.all), this.state, s.error, s.output, s.job, ...name];
    return b.slice(0, SENDING_LEN);
  }
  receiving(): number[] {
    const r = this.rx, name = Array.from({ length: 14 }, (_, i) => r.name.charCodeAt(i) || 0);
    return [...u32(r.bytes), ...u32(r.room), ...u16(r.messages), this.state, r.damage, r.error, r.input, r.count, r.asides, ...name, r.card, r.left ? 1 : 0].slice(0, RECEIVING_LEN);
  }
  draw(p: Picture) {
    const { state: s, tx, rx } = this;
    const mid = (y: number, text: string, size: 1 | 2 = 1) => {
      const most = size === 2 ? 10 : 21, x = text.slice(0, most);
      p.text(Math.max(0, (128 - 6 * size * x.length) >> 1), y, x, { size, most });
    };
    const head = (left: string, right: string) => {
      p.fill(0, 0, 128, 9);
      p.text(2, 1, left, { inverse: true, most: 14 });
      p.text(127 - 6 * right.length, 1, right, { inverse: true });
    };
    if (s < PAGE.opening) {
      head("SEND SYSEX", `OUT ${["A", "B", "USB"][tx.output - 1] ?? ""}`);
      if (s === PAGE.list) {
        const from = Math.max(0, Math.min(this.at - 1, this.list.length - ROWS));
        this.list.slice(from, from + ROWS).forEach((f, i) => {
          if (from + i === this.at) p.fill(0, 11 + i * 10, 128, 10);
          p.text(3, 13 + i * 10, f, { inverse: from + i === this.at, most: 20 });
        });
        return mid(55, LINES.list);
      }
      mid(12, this.txName);
      if (s === PAGE.result) {
        mid(23, !tx.error ? "SENT" : tx.error === STOPPED || tx.error === CUT ? "STOPPED" : "NOT SENT", 2);
        mid(42, tx.error && tx.error !== STOPPED && tx.error !== CUT ? { 2: "NO SYX FILES", 3: "CARD ERROR", 4: "NO SUCH FILE", 5: "TOO LARGE", 7: "FILE IS EMPTY", 8: "NOT A SYSEX FILE" }[tx.error] ?? "" : `${tx.messages} MSGS ${tx.done} BYTES`);
        return mid(55, LINES.result);
      }
      mid(23, s === PAGE.loading ? "LOADING" : "SENDING", 2);
      p.box(8, 41, 112, 7);
      if (tx.total) p.fill(9, 42, Math.round((110 * tx.done) / tx.total), 5);
      return mid(55, tx.all ? `MSG ${Math.min(tx.messages + 1, tx.all)} OF ${tx.all}` : LINES.loading);
    }
    head("RECEIVE SYSEX", INPUTS[rx.input] === "USB" ? "USB IN" : "MIDI IN");
    const count = `${rx.messages} MSGS ${rx.bytes} BYTES`;
    if (s === PAGE.opening) return;
    if (s === PAGE.listening) {
      if (rx.bytes) mid(12, count);
      mid(23, rx.bytes ? "RECEIVING" : "WAITING", 2);
      mid(42, rx.damage ? "DAMAGED: .BAD" : rx.bytes ? "" : "NOW START THE DUMP");
      return mid(55, rx.bytes ? LINES.receiving : LINES.waiting);
    }
    mid(12, count);
    if (s === PAGE.got) {
      mid(23, rx.error ? "NOT SAVED" : rx.damage ? "DAMAGED" : "RECEIVED", 2);
      mid(42, rx.error ? { 3: "NO CARD", 4: "CARD ERROR", 5: "CARD FULL", 6: "NO NAME LEFT" }[rx.error] ?? "" : rx.damage ? "WILL END IN .BAD" : "");
      return mid(55, LINES.got);
    }
    mid(23, s === PAGE.saving ? "SAVING" : s === PAGE.saved ? "SAVED" : "SORRY", 2);
    if (s === PAGE.saved) (mid(42, rx.name), mid(55, LINES.again));
  }
}

/** What the demo's other unit sends: tunings of 128 notes, a universal message that is nobody's, with their pauses left out. `damaged`: one of them is
 *  cut off in the middle, as by a loose lead. */
export function madeUpDump(damaged: boolean): Uint8Array {
  const one = (n: number) => [0xf0, 0x7e, 0x7f, 8, 1, n, ...Array.from("DEMO DUMP       ", (c) => c.charCodeAt(0)), ...Array.from({ length: 128 }, (_, k) => [k, (n * 9 + k) & 127, 0]).flat(), 0, 0xf7];
  const all = Array.from({ length: 24 }, (_, n) => one(n));
  if (damaged) all[10] = (all[10] ?? []).slice(0, 150);
  return Uint8Array.from(all.flat());
}
