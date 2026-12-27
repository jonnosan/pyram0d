/** A Pyramid in memory (contracts.ts, `Demo`): the page talks to it as to a real one, in messages, through memory.ts. It answers from the
 *  same addresses, does the same calls and takes about the same time. What would crash or hang a real unit makes this one stop answering
 *  until it is switched off, and is noted in `mistakes`.
 *
 *  It is not built on the kit's `Simulator`: that one answers in the loop in which it takes a command, and here a card routine takes its own
 *  time, during which nothing else is answered. Nothing runs while nobody asks: the player's place is worked out from the time. */
import { featuresOf } from "../contracts.js";
import type { CardPath, Demo, DemoFaults, DemoOptions, MakeDemo } from "../contracts.js";
import { later } from "../../kit/src/core/timer.js";
import { keyCode, panelWord, pressWord, releaseWord, turnCode, ENCODERS } from "../keys.js";
import * as at from "../map.js";
import { crc32, decode, encode } from "../protocol.js";
import { CardDrive, Crash, FS, type FatHost } from "./fat.js";
import { coreFile, firmwareIn, firstCard, instruments, readCore, readTrack, shownName, standIn, trackFile, type Runs } from "./files.js";
import { Machine, type Shelf } from "./machine.js";
import { AT, entryAt, headOf, LINES, madeUpDump, Pages } from "./pages.js";
import { Picture } from "./draw.js";
import { draw, screenName } from "./screens.js";
import { NAME_LEN, RECEIVING_LEN, SENDING_LEN } from "../librarian.js";

export { standIn };

/** Where this one keeps things a real one keeps somewhere else each time: found only by its pointers. */
const STATE_AT = 0x2000026c, TRACKS_AT = 0x20002000, SEQUENCES_AT = 0x2000a000, HEAP_FROM = 0x20010000, HEAP_TOTAL = 160_000;
const CCM = 0x10000000;
/** An answer leaves with the panel's next scan, ms. */
const SCAN = 2.6;
/** A lamp dimmed to a quarter is lit 4 ms of 16. */
const PWM = 16;
/** The switch, then the start-up screen. */
const BOOT = 1500;
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
const text = (s: string) => [...Array.from(s, (c) => c.charCodeAt(0) & 255), 0];
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);
const hex = (n: number) => `0x${n.toString(16)}`;
/** Everything on the page's list that isn't in main memory: a real unit answers from more, and faults on what isn't there at all. */
const HERE: readonly [number, number][] = [
  [at.ADDON, 16], [at.HEAD, at.HEAD_LEN], [at.SCREEN, at.SCREEN_LEN], [at.DRAWING, at.SCREEN_LEN], [at.LAMPS, at.LAMPS_LEN], [at.STATE_PTR, 4], [at.PROJECT, at.PROJECT_LEN], [at.LOADED, at.LOADED_LEN],
  [at.HELD, at.HELD_LEN], [at.DEFS, at.DEFS_LEN], [at.DEF_NAMES, at.DEF_NAMES_EACH * at.DEF_PLACES], ...Object.values(at.PINS).map((a): [number, number] => [a, 2]),
];

class DemoUnit implements Demo {
  readonly name = "Demo unit";
  readonly mistakes: string[] = [];
  readonly faults: DemoFaults = { din: false, silent: false, loseEvery: 0, slow: 0, cardOut: false, cardRoom: 64_000_000, badSector: 0, spoilNextWrite: false, wasFull: false, cardBusy: 0, badMounts: 0 };
  readonly card: Map<CardPath, Uint8Array>;
  firmware: Runs;
  on = true;
  bootText: readonly string[] = [];
  usb = true;
  private ram = new Uint8Array(at.RAM.to - at.RAM.from);
  private ccm = new Uint8Array(0x10000);
  private m: Machine;
  private drive: CardDrive;
  private pages: Pages;
  private ears = new Set<(m: Uint8Array) => void>();
  private watchers = new Set<() => void>();
  private lent: { address: number; length: number } | null = null;
  private stuck = false;
  /** the computer sees it: USB was on when it was switched on, and it did not come straight from an update */
  private seen = true;
  private ready = 0;
  /** a call waits for the panel's scan, or runs */
  private calling = false;
  private free = 0;
  private spent = 0;
  private answers = 0;
  private borrowed = 0;
  /** the helper has run since the memory was lent */
  private ran = false;
  private drawn = { t: -1, turns: -1 };
  /** set aside when it is switched off, so that old answers never come */
  private life = 0;
  private closed = false;
  private turn = 0;

  constructor(private readonly o: DemoOptions) {
    this.firmware = o.firmware ?? "4.03-M6";
    this.card = firstCard(this.firmware);
    const self = this;
    const host: FatHost = {
      read: (a, n) => this.block(a, n).slice(),
      write: (a, b) => this.block(a, b.length).set(Array.from(b)),
      note: (s) => this.note(s),
      spend: (ms) => void (this.spent += ms),
      faults: this.faults,
      get safe() {
        return self.firmware !== "original" && self.firmware !== "4.03-M3";
      },
    };
    this.drive = new CardDrive(this.card, host);
    this.m = this.freshMachine();
    this.pages = this.freshPages();
    this.boot();
    this.ready = 0; // it has been on for a while
  }

  // ---------------------------------------------------------------- the switch, the card, hands
  private freshMachine() {
    const shelf: Shelf = {
      projects: () => (this.faults.cardOut ? [] : this.drive.names("/").filter((e) => e.folder && e.name.startsWith("PYRA_")).map((e) => e.name.slice(5))),
      load: (n) => {
        const core = this.faults.cardOut ? null : readCore(this.card.get(`/PYRA_${n}/core.pyr`) ?? new Uint8Array(0));
        if (!core) return null;
        const tracks = new Map<number, { steps: number[]; note: number }>();
        for (const e of this.drive.names(`/PYRA_${n}/`)) {
          const k = Number(/^track(\d\d)\.mid$/i.exec(e.name)?.[1] ?? 0);
          const f = k && readTrack(this.card.get(`/PYRA_${n}/${e.name}`) ?? new Uint8Array(0));
          if (f) tracks.set(k, f);
        }
        return { core, tracks };
      },
      save: (n, m, asNew) => {
        const folder: CardPath = `/PYRA_${n}/`;
        const there = this.drive.names(folder);
        if (this.faults.cardOut) return "SAVE FAILED";
        if (asNew && (there.length || this.card.has(folder))) return "NAME IS TAKEN";
        if (this.faults.cardRoom < 4096) return "SAVE FAILED";
        for (const [p] of [...this.card]) if (p.startsWith(`/BACKUP${folder}`)) this.card.delete(p);
        for (const e of there) {
          this.card.set(`/BACKUP${folder}${e.name}`, this.card.get(`${folder}${e.name}`) ?? new Uint8Array(0));
          if (/^track\d\d\.mid$/i.test(e.name)) this.card.delete(`${folder}${e.name}`);
        }
        this.card.set(`${folder}core.pyr`, coreFile({ bpm: m.bpm, mode: m.mode, track: m.track + 1, sequence: m.sequence + 1 }));
        m.tracks.forEach((tr, i) => m.has(tr) && this.card.set(`${folder}track${String(i + 1).padStart(2, "0")}.mid`, trackFile(i + 1, [...m.steps(tr)], tr.note)));
        return "";
      },
      remove: (n) => {
        if (this.faults.cardOut) return false;
        for (const p of [...this.card.keys()]) if (p.startsWith(`/PYRA_${n}/`)) this.card.delete(p);
        return true;
      },
      instruments: () => this.defs,
    };
    return new Machine(shelf, shownName(this.firmware), this.usb, (on) => (this.usb = on));
  }
  private freshPages() {
    const self = this, sends = this.firmware === "4.03-M5" || this.firmware === "4.03-M6";
    return new Pages({
      card: this.card, faults: this.faults, speed: this.o.instant ? 100 : 1,
      onProject: () => this.m.page?.id === "project" && !this.faults.cardOut,
      playing: () => this.m.playing,
      held: () => self.m.held.size > 0,
      changed: () => this.tell(),
    }, sends, this.firmware === "4.03-M6");
  }
  private defs: ReturnType<typeof instruments> = [];
  private boot() {
    this.ram.fill(0);
    this.ccm.fill(0);
    this.lent = null;
    this.stuck = this.calling = false;
    this.free = 0;
    this.borrowed = 0;
    this.drawn = { t: -1, turns: -1 };
    this.drive.forget();
    this.m = this.freshMachine();
    this.pages = this.freshPages();
    this.defs = this.faults.cardOut ? [] : instruments(this.card);
    this.defs.forEach((d, i) => {
      this.put(at.DEFS + 4 * i, [d.channel, d.out, d.controls.size ? 1 : 0, d.notes.size ? 1 : 0]);
      this.put(at.DEF_NAMES + i * at.DEF_NAMES_EACH, text(d.name));
    });
    this.ready = this.now() + (this.o.instant ? 0 : BOOT);
  }
  private now = () => performance.now();
  start() {
    this.closed = false;
  }
  close() {
    this.closed = true;
    this.life++;
    this.calling = false;
  }
  switchOff() {
    if (!this.on) return;
    this.on = false;
    this.life++;
    this.drive.forget();
    this.tell();
  }
  switchOn(o: { encoderHeld?: boolean } = {}) {
    if (this.on) return;
    this.on = true;
    this.bootText = [];
    this.seen = this.usb;
    if (o.encoderHeld) {
      const file = this.faults.cardOut ? undefined : [...this.card].find(([p]) => p.toLowerCase() === "/pyraos.bin")?.[1];
      const what = file && firmwareIn(file);
      if (this.faults.cardOut) this.bootText = ["UPDATE", "NO CARD"];
      else if (!file) this.bootText = ["UPDATE", "NO PYRAOS.BIN ON THE CARD"];
      else if (!what) this.bootText = ["UPDATE", "THIS FILE IS NOT FIRMWARE", "NOTHING CHANGED"];
      else {
        this.firmware = what;
        this.bootText = ["UPDATE", "WRITTEN", shownName(what)];
        this.seen = false; // as met on a unit: the computer sees it only after it was switched off and on once more
      }
    }
    this.boot();
    this.tell();
  }
  hand(key: string, does: "press" | "down" | "up") {
    if (!this.on) return;
    const turned = /^(enc[1-5]?)([+-])$/.exec(key);
    const encoder = ENCODERS.find((e) => e === turned?.[1]);
    if (encoder) return this.panel(turnCode(encoder, turned?.[2] === "+") >> 8, 0);
    const code = keyCode(key), down = pressWord(code), up = releaseWord(code);
    if (does !== "up") this.panel(down.type, down.code);
    if (does !== "down") this.panel(up.type, up.code);
  }
  private panel(type: number, code: number) {
    const w = panelWord(type, code);
    if (!w) return this.note(`the panel has no ${hex(type)}, ${hex(code)}`);
    const was = !!this.m.page?.project;
    if (!this.pages.key(w, this.now())) this.m.word(w, this.now());
    if (was !== !!this.m.page?.project) {
      const waits = this.drive.next !== null;
      this.drive.forItself(!was);
      if (!waits) this.atCard();
    }
    this.tell();
  }
  /** The unit's own work at the card, step by step. It waits while a call runs. */
  private atCard() {
    const life = this.life, ms = this.drive.next;
    if (ms === null) return;
    this.soon(() => {
      if (life !== this.life) return;
      if (this.o.instant || this.now() >= this.free) this.drive.step();
      this.tell();
      this.atCard();
    }, ms);
  }
  dump(o: { damaged?: boolean; at?: 1 | 2 } = {}) {
    const ok = this.on && this.pages.dump(o.at ?? 1, madeUpDump(o.damaged ?? false), this.now());
    this.tell();
    return ok;
  }
  onChange(fn: () => void) {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }
  private tell() {
    for (const w of [...this.watchers]) w();
  }
  private note(mistake: string) {
    this.mistakes.push(mistake);
    this.tell();
  }

  // ---------------------------------------------------------------- messages
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  send(raw: Uint8Array, _at?: number) {
    // the original drops SysEx that comes over USB
    if (!this.on || this.closed || !this.seen || this.stuck || this.faults.silent || this.firmware === "original" || this.now() < this.ready) return;
    const bytes = raw.slice();
    if (bytes.length > 750) for (let i = 750; i < bytes.length - 1; i++) bytes[i] = (bytes[i] ?? 0) ^ 1; // as met on a unit
    const m = decode(bytes);
    if (!m) return;
    const kind = m.op === "peek" ? "peek" : m.op === "call" && entryAt(m.target) ? "entry" : m.op === "call" && m.target === at.PANEL ? "key" : "other";
    const is = this.pages.usb(kind, this.now());
    if (is === "data") this.note(`a message of the page (${m.op}) went into the dump that comes in over USB`);
    if (is !== "ours") return;
    if (m.op === "peek") {
      const d = this.look(m.address, m.length);
      if (d) this.answer(encode({ op: "peekData", data: d }), 0);
    } else if (m.op === "poke") this.poke(m.address, m.data);
    else if (m.op === "call") {
      if (this.calling) return this.note(`a second call (${hex(m.target)}) while one waits: it is lost`);
      this.calling = true;
      const life = this.life;
      this.soon(() => {
        if (life !== this.life) return;
        this.spent = 0;
        let v: number;
        try {
          v = this.call(m.target, m.a0, m.a1) >>> 0;
        } catch (e) {
          if (!(e instanceof Crash)) throw e;
          this.stuck = true;
          return this.note(`the unit hangs: ${e.message}`);
        }
        this.answer(encode({ op: "callResult", value: v }), this.spent, () => (this.calling = false));
      }, 1);
    }
  }
  /** Answers go out in order, with the panel's scan, which waits while a call runs. */
  private answer(m: Uint8Array, busy: number, then: () => void = () => undefined) {
    const t = this.now(), life = this.life;
    const due = Math.max(t + SCAN + busy, this.free) + this.faults.slow;
    this.free = Math.max(this.free, t + busy);
    const lost = this.faults.loseEvery > 0 && ++this.answers % this.faults.loseEvery === 0;
    this.soon(() => {
      if (life !== this.life) return;
      then();
      if (!lost && !this.faults.silent) for (const e of [...this.ears]) e(m);
    }, due - t, this.faults.slow);
  }
  private soon(fn: () => void, ms: number, least = 0) {
    if (!this.o.instant || least > 0) return void later(fn, ms);
    // no waiting; now and then the page's own timers get their turn
    if (++this.turn % 64) queueMicrotask(fn);
    else setTimeout(fn, 0);
  }

  // ---------------------------------------------------------------- memory
  private put(a: number, b: ArrayLike<number>) {
    if (a >= at.RAM.from) this.ram.set(Array.from(b), a - at.RAM.from);
    else this.ccm.set(Array.from(b), a - CCM);
  }
  /** what was last asked for by MIDI IN */ private dinAsked = 0;
  private look(a: number, n: number): Uint8Array | null {
    if (this.faults.din) this.dinAsked = a;
    if (featuresOf(this.firmware)?.sendsSysex && a >= at.DIN_PORT && a + n <= at.DIN_PORT + 8) return Uint8Array.from([0, 0, 0, 0, ...u32(this.dinAsked)]).slice(a - at.DIN_PORT, a - at.DIN_PORT + n);
    if (n === 1 && featuresOf(this.firmware)?.sendsSysex && (at.WAITING as readonly number[]).includes(a)) return Uint8Array.of(a === at.WAITING[0] && this.calling ? 1 : 0);
    const inRam = a >= at.RAM.from && a + n <= at.RAM.to;
    if (!inRam && ![...HERE, ...this.ours].some(([from, len]) => a >= from && a + n <= from + len)) {
      this.note(`reading ${hex(a)} (+${n}): not known to be safe`);
      return null;
    }
    if (a >= at.ADDON && a < at.ADDON + 16) {
      const code = [...at.ADDON_SIG, 0, 0, ...text(this.firmware)];
      return Uint8Array.from({ length: n }, (_, i) => code[a - at.ADDON + i] ?? 0);
    }
    if (a >= at.HEAD && a < at.HEAD + at.HEAD_LEN) {
      const list = this.pages.sends ? headOf(this.pages.catches) : [];
      return Uint8Array.from({ length: n }, (_, i) => list[a - at.HEAD + i] ?? 0xbf);
    }
    if (a >= 0x40000000) return this.pins(a, n);
    if (inRam && this.lent && a >= this.lent.address && a < this.lent.address + this.lent.length) return this.ram.slice(a - at.RAM.from, a - at.RAM.from + n);
    this.refresh();
    return inRam ? this.ram.slice(a - at.RAM.from, a - at.RAM.from + n) : this.ccm.slice(a - CCM, a - CCM + n);
  }
  /** What only the firmware with SysEx pages keeps. */
  private get ours(): [number, number][] {
    const p = this.pages;
    return [...(p.sends ? [[AT.sending, SENDING_LEN], [AT.name, NAME_LEN]] as [number, number][] : []), ...(p.catches ? [[AT.receiving, RECEIVING_LEN]] as [number, number][] : [])];
  }
  /** Which lights are lit at this moment: a dim one is switched fast. */
  private lit(): Set<string> {
    const t = this.now(), phase = (t % PWM) / PWM;
    return new Set(Object.entries(this.m.lights(t)).filter(([, b]) => b > phase).map(([n]) => n));
  }
  private word(where: number | keyof typeof at.PINS): number {
    const lit = this.lit();
    let v = 0;
    for (const [name, l] of Object.entries(at.LAMP_BITS)) if (l.at === where && lit.has(name)) v |= 1 << l.bit;
    return v;
  }
  private pins(a: number, n: number) {
    const port = (Object.keys(at.PINS) as (keyof typeof at.PINS)[]).find((k) => at.PINS[k] <= a && a < at.PINS[k] + 2) ?? "a";
    const v = this.word(port);
    return Uint8Array.from({ length: n }, (_, i) => (v >> (8 * (a - at.PINS[port] + i))) & 255);
  }
  /** Puts the state where a real unit has it. */
  private refresh() {
    const m = this.m, t = this.now();
    this.put(at.STATE_PTR, u32(STATE_AT));
    this.pages.tick(t);
    if (this.pages.sends) this.put(AT.sending, this.pages.sending());
    if (this.pages.catches) this.put(AT.receiving, this.pages.receiving());
    const volume = this.drive.volume();
    this.put(at.VOLUME_PTR, u32(volume ? FS : 0));
    if (volume) this.put(FS, volume);
    this.put(STATE_AT + at.STATE.sequencePtr, u32(SEQUENCES_AT + 16 * m.sequence));
    this.put(SEQUENCES_AT + 16 * m.sequence, [m.sequence + 1]);
    this.put(STATE_AT + at.STATE.trackPtr, u32(TRACKS_AT + 256 * m.track));
    this.put(TRACKS_AT + 256 * m.track + at.TRACK_NUMBER, [m.track + 1]);
    this.put(STATE_AT + at.STATE.screen, [this.drive.page && !this.faults.cardOut ? at.PROJECT_SCREEN : 0]);
    this.put(STATE_AT + at.STATE.projectPage, [m.page?.id === "project" ? 0 : 1]);
    const bpm = Math.round(m.bpm * 10);
    this.put(STATE_AT + at.STATE.bpm, [bpm & 255, bpm >> 8]);
    this.put(STATE_AT + at.STATE.mode, [m.mode]);
    this.put(STATE_AT + at.STATE.playing, [m.playing ? 1 : 0]);
    this.put(STATE_AT + at.STATE.clockOut, m.clockOut);
    this.put(STATE_AT + at.STATE.syncStop, [m.clockStopped ? 1 : 0]);
    const name = (s: string, n: number) => Array.from({ length: n }, (_, i) => text(s)[i] ?? 0);
    this.put(at.PROJECT, name(m.project ? `0://PYRA_${m.project}` : "", at.PROJECT_LEN));
    this.put(at.LOADED, name(m.loaded, at.LOADED_LEN));
    this.put(at.LATCH, [this.word(0), this.word(1), this.word(2)]);
    const steps = [...m.steps()].filter((s) => s >> 4 === m.stepPage).reduce((v, s) => v | (1 << (s & 15)), 0), here = m.playing ? 1 << (m.stepAt(t) & 15) : 0;
    this.put(at.LAMPS + at.SRC.position, [here & 255, here >> 8, steps & 255, steps >> 8]);
    this.put(at.LAMPS + at.SRC.mode, [m.mode]);
    this.put(at.LAMPS + at.SRC.fx, [m.page?.id.startsWith("fx") ? 1 : 0, m.playing ? 1 : 0, m.armed ? 1 : 0, m.paused ? 1 : 0, m.playing || m.paused ? 0 : 1]);
    const pads = Array.from({ length: 16 }, (_, i) => (m.held.has(`pad${i + 1}`) ? 1 << i : 0)).reduce((a, b) => a | b);
    const keys = [["time", "length", "zoom", "channel", "solo"], ["seq", "track", "step", "live"], ["bpm", "disp", "assign", "fx"], ["play", "stop", "record", "prev", "next", "second"]];
    this.put(at.HELD, [pads & 255, pads >> 8, 0, 0, 0, 0, 0, 0, ...keys.map((k) => k.reduce((v, n, i) => v | (m.held.has(n) ? 1 << i : 0), 0))]);
    if (t - this.drawn.t < 40 && this.drawn.turns === m.turns) return;
    this.drawn = { t, turns: m.turns };
    const picture = this.pages.up ? this.picture() : (this.o.screens?.[screenName(m)] ?? draw(m, t, this.pages.catches ? LINES.both : this.pages.sends ? LINES.send : ""));
    this.put(at.DRAWING, picture);
    this.put(at.SCREEN, picture);
  }
  /** Memory a card routine may be given: only what was lent. */
  private block(a: number, n: number): Uint8Array {
    const l = this.lent;
    if (!l || a < l.address || a + n > l.address + l.length) throw new Crash(`a card routine was given ${hex(a)} (+${n})`);
    return this.ram.subarray(a - at.RAM.from, a - at.RAM.from + n);
  }
  private picture() {
    const p = new Picture();
    this.pages.draw(p);
    return p.bytes;
  }
  private poke(a: number, data: Uint8Array) {
    if (this.pages.sends && a === AT.name && data.length <= NAME_LEN) return this.put(a, data);
    const l = this.lent;
    if (!l || a < l.address || a + data.length > l.address + l.length) return this.note(`writing ${hex(a)} (+${data.length}): not lent`);
    const own = l.address + at.HEAP.block + at.BLOCK_OURS;
    if (this.ran && a < own + 4 && a + data.length > own) this.note("the helper's own word was written over");
    const d = data.slice();
    if (this.faults.spoilNextWrite && a >= l.address + at.HEAP.data) {
      this.faults.spoilNextWrite = false;
      d[d.length >> 1] = (d[d.length >> 1] ?? 0) ^ 0x10;
    }
    this.put(a, d);
  }

  // ---------------------------------------------------------------- calls
  private call(target: number, a0: number, a1: number): number {
    if (target === at.PANEL) {
      if (!panelWord(a0, a1)) throw new Crash(`the panel's routine was given ${hex(a0)}, ${hex(a1)}`);
      return (this.panel(a0, a1), 0);
    }
    const entry = entryAt(target);
    if (entry && (entry === "send" || entry === "sendStop" ? this.pages.sends : this.pages.catches)) {
      const name = this.ccm.subarray(AT.name - CCM, AT.name - CCM + NAME_LEN), end = name.indexOf(0);
      const v = this.pages.call(entry, a0, String.fromCharCode(...name.subarray(0, end < 0 ? NAME_LEN : end)), this.now());
      this.tell();
      return v;
    }
    if (target === at.TOUCH) return (this.touched(a0), 0);
    if (target === at.HW_VERSION) return 0x84;
    const left = HEAP_TOTAL - (this.lent?.length ?? 0);
    if (target === at.HEAP_LEFT) return left;
    if (target === at.MALLOC) {
      if (this.lent) this.note("memory was borrowed twice: the first is lost until it is switched off");
      if (a0 > left) return 0;
      // another place each time, and what was there before still in it
      this.ran = false;
      this.lent = { address: HEAP_FROM + 0x940 * (this.borrowed++ % 7) + 8, length: a0 };
      this.block(this.lent.address, a0).forEach((_, i, b) => (b[i] = (i * 167 + 13) & 255));
      return this.lent.address;
    }
    if (target === at.FREE) {
      if (a0 !== this.lent?.address) throw new Crash(`${hex(a0)} was given back, and it wasn't lent`);
      this.lent = null;
      return 0;
    }
    const l = this.lent;
    if (!l || (target !== l.address + at.HELPER_RUN && target !== l.address + at.HELPER_CRC)) throw new Crash(`a call to ${hex(target)}`);
    const guarded = same(this.block(l.address, at.HELPER_GUARDED.length), at.HELPER_GUARDED);
    if (!guarded && !same(this.block(l.address, at.HELPER.length), at.HELPER)) throw new Crash("the helper wasn't there whole when it was called");
    // it leaves out what only M5 and later keep apart by themselves
    if (guarded && !featuresOf(this.firmware)?.guarded) throw new Crash("the helper for 4.03-M5 and later was called on an older one");
    if (target === l.address + at.HELPER_CRC) {
      if (!this.reads(a0, a1)) throw new Crash(`a CRC of ${hex(a0)} (+${a1})`);
      this.spent += a1 / 4000;
      return crc32(this.ram.subarray(a0 - at.RAM.from, a0 - at.RAM.from + a1));
    }
    const b = this.block(a0, 32), v = new DataView(b.buffer, b.byteOffset);
    const [routine = 0, w = 0, x = 0, y = 0, z = 0, stack = 0] = Array.from({ length: 6 }, (_, i) => v.getUint32(4 * i, true));
    // FatFs needs about 1 KB for itself: below that it would run over the paths
    if (stack % 8 || stack < l.address + at.HEAP.count + 1024 || stack > l.address + l.length) throw new Crash(`a stack at ${hex(stack)}`);
    this.ran = true;
    if (guarded) {
      const no = this.refuses(routine, v.getUint32(28, true));
      if (no) return (v.setUint32(24, no, true), no);
    }
    if (this.m.playing) this.note("card work while it plays");
    if (this.m.page?.project) this.note("card work while its project screen is open");
    else if (this.drive.next !== null) this.note("card work while the unit is at the card itself");
    const r = guarded && routine <= at.OWN.end ? this.several(routine, v) : this.drive.call(routine, [w, x, y, z]);
    v.setUint32(24, r, true);
    if (routine !== at.FAT.read && routine !== at.FAT.readdir) this.tell();
    return r;
  }
  /** The whole start or the whole end, in one call of the helper for M5 and later. */
  private several(own: number, block: DataView): number {
    block.setUint32(28, 0, true);
    for (const s of own === at.OWN.begin ? (["unmount", "off", "init", "check", "mount"] as const) : (["unmount", "off"] as const)) {
      const r = this.drive.call(at.FAT[s], [0]);
      if (r && (s === "check" || s === "mount")) return r;
    }
    if (own === at.OWN.begin) block.setUint32(28, at.OUR_MOUNT + this.drive.mounts, true);
    return 0;
  }
  /** The look that the helper for M5 and later takes before it calls anything. */
  private refuses(routine: number, mount: number): number {
    if (this.drive.next !== null || (this.drive.page && !this.faults.cardOut)) return at.REFUSED.page;
    if (this.faults.cardBusy > 0) return (this.faults.cardBusy--, at.REFUSED.busy);
    if (routine === at.OWN.begin || (routine === at.OWN.end && !mount)) return 0;
    return !this.drive.volume() || mount !== at.OUR_MOUNT + this.drive.mounts ? at.REFUSED.mount : 0;
  }
  private reads = (a: number, n: number) => a >= at.RAM.from && a + n <= at.RAM.to;
  private touched(w: number) {
    const m = this.m, v = w & 127, kind = (w >>> 8) & 0xffff, top = w >>> 24;
    m.turns++;
    if (kind === 0xf5bb) (top ? (m.touch.y = v) : (m.touch.x = v)), m.say([`TOUCH X ${m.touch.x ?? "-"} Y ${m.touch.y ?? "-"}`], this.now());
    else if (kind === 0xf518) m.touch.note = v;
    else if (kind === 0xf519) m.touch.note = null;
    else throw new Crash(`the touchpad's queue was given ${hex(w)}`);
    this.tell();
  }
}

/** It has been on for a while and is ready at once; after `switchOn` it takes a moment. */
export const makeDemo: MakeDemo = (o = {}): Demo => new DemoUnit(o);
