/** Where the four parts of the page meet. Types, the errors they share and the table of features; no behaviour.
 *
 *  A  unit and panel   `Unit`, `PanelState`, `Lamps`                     src/unit/, src/views/{Start,Panel,Log}.tsx
 *  B  demo unit        `Demo`                                            src/demo/
 *  C  card and files   `CardService`, `OpenCard`, `Definition*`, `Sysex*`  src/card/, src/files/, src/views/{Card,Instruments,SysEx}.tsx
 *  D  firmware, help   `FirmwarePatch`, `Patcher`, `Installer`           src/firmware/, src/views/{Firmware,Help}.tsx
 *
 *  How they find each other: B exports `makeDemo: MakeDemo` from src/demo/index.ts, C `cardService: MakeCard` from src/card/index.ts and
 *  `definitionFiles`, `sysexFiles` from src/files/index.ts, D `patcher`, `patches`, `makeInstaller: MakeInstaller` from
 *  src/firmware/index.ts. A's src/model.ts puts them together as the `App`. Each view is `(p: { app: App }) => JSX`, brings its own CSS file if
 *  it needs one, and works with `app.unit` null.
 *
 *  Already here for all: protocol.ts (messages), map.ts (the fixed list of addresses), fence.ts and memory.ts (the only way to a unit's
 *  memory), keys.ts (codes), panel.json and panel.ts (the drawing), app.tsx (tabs and the `App` handed to each view).
 *
 *  Rules in force everywhere: no message for a unit is made outside memory.ts; a CALL is never sent twice; card work only while
 *  the transport is stopped; nothing on a card is written over; a file's or the unit's text is shown as text. */
import type { Keys } from "jtx-panel-kit/core/keys";
import type { Link } from "jtx-panel-kit/core/link";
import type { Log } from "jtx-panel-kit/core/log";
import type { MidiPorts, MidiSupport } from "jtx-panel-kit/core/midi";
import type { Pixels } from "jtx-panel-kit/core/pixels";
import type { Port } from "jtx-panel-kit/core/port";
import type { Exchange, Session } from "jtx-panel-kit/core/session";
import type { Encoder } from "./keys.js";
import type { Entry, Librarian } from "./librarian.js";
import type { CardCall } from "./map.js";

// ---------------------------------------------------------------- memory (memory.ts, done)

/** The unit was asked to do something and its answer was missed: it may or may not have done it. Never ask again blindly. */
export class LostReply extends Error {
  constructor(readonly target: number) {
    super("The unit did not say whether it did that");
    this.name = "LostReply";
  }
}
/** The unit answers, but the memory it lent doesn't hold our helper any more: it was switched off and on. Nothing more may be called or
 *  written there, and nothing given back. */
export class Restarted extends LostReply {
  constructor() {
    super(0);
    this.message = "The unit was switched off and on";
    this.name = "Restarted";
  }
}
/** Data that did not arrive whole after three tries, or memory the unit couldn't lend. Nothing was done with it. */
export class NotWhole extends Error {
  constructor(why: string) {
    super(why);
    this.name = "NotWhole";
  }
}
export interface Borrowed {
  address: number;
  length: number;
}
export interface MemoryTimes {
  /** the longest wait for an ordinary call, ms */ call: number;
  /** ... for a card routine */ card: number;
  /** ... for mounting the card */ mount: number;
  /** a pause that lets a late answer pass */ quiet: number;
}
/** The unit's memory, inside a job: `session.run((x) => memory.peek(x, ...))`. Refuses (`Fenced`) whatever isn't on the fixed list. */
export interface Memory {
  /** any length, 16 bytes a message; about 2.6 ms each over USB, 17 ms over DIN. Split long reads into several jobs, or keys wait. */
  peek(x: Exchange, address: number, length: number): Promise<Uint8Array>;
  /** Only into borrowed memory, past the helper; each block is checked on the unit by CRC. */
  poke(x: Exchange, address: number, bytes: Uint8Array): Promise<void>;
  /** The panel's routine, the touchpad's words, the hardware version, the memory left. Sent once; `LostReply` if unanswered. */
  call(x: Exchange, target: number, a0?: number, a1?: number, ms?: number): Promise<number>;
  /** `call` for a page that is closing: sent now, past everything that waits, and its answer is nobody's. Only what `call` may call. */
  atOnce(target: number, a0?: number, a1?: number): void;
  /** 7 KB from the unit's own allocator, with our helper in it. One at a time. `guarded`: `Features.guarded` of what runs on the unit, which says
   *  which helper it must be. */
  borrow(x: Exchange, guarded?: boolean): Promise<Borrowed>;
  /** Always, also after a failure. If this throws, the memory stays lost until the unit is restarted: say so. */
  giveBack(x: Exchange): Promise<void>;
  readonly heap: Borrowed | null;
  /** found out since the last `borrow`: the unit was switched off and on */ readonly restarted: boolean;
  /** the last `borrow` failed, and its memory may still be lent: nothing can prove it, so nothing was freed, and it isn't `heap` */ readonly stranded: boolean;
  /** CRC-32 of memory, computed on the unit. */
  crc(x: Exchange, address: number, length: number): Promise<number>;
  /** `peek` of borrowed memory, checked by CRC. */
  fetch(x: Exchange, address: number, length: number): Promise<Uint8Array>;
  /** One card routine through the helper; its result (FatFs: 0 is good; map.ts, `REFUSED`: nothing was called). Never more than one sector a read
   *  or write. With `guarded` the card is mounted by "begin" and let go of by "end", never step by step; without it only step by step. */
  run(x: Exchange, routine: CardCall, args?: readonly number[]): Promise<number>;
  /** Reads a pointer and, if it is sound, allows what the page may read there. null: it points nowhere. */
  pointer(x: Exchange, which: "state" | "track" | "sequence" | "volume", address: number): Promise<number | null>;
  /** After a missed answer or a pause: goes on only when no old one can still come and the unit is still the same running one, with our helper
   *  in the memory it lent (else `Restarted`, and all of that is forgotten). `call`, `crc`, `poke` (before every piece) and `run` do it by
   *  themselves. */
  settle(x: Exchange): Promise<void>;
  /** Where the unit's own SysEx pages are, from its own list; null: this firmware has none, or none this page knows. Asked anew after `forget`. */
  librarian(x: Exchange): Promise<Librarian | null>;
  /** Does the unit hear this page at MIDI IN, and answer on MIDI A? */ onDin(x: Exchange): Promise<boolean>;
  readonly pages: Librarian | null;
  /** One of their entries, sent once: the unit's answer, or `LostReply`: then read their status, and never ask again blindly. */
  enter(x: Exchange, which: Entry, a0?: number): Promise<number>;
  /** The name of the file to send, read back. */
  nameFile(x: Exchange, name: string, free: () => Promise<void>): Promise<void>;
  /** After a missed answer: waits, with questions only, until no old one can come any more. For a look that something is to follow at once. */
  calm(x: Exchange): Promise<void>;
  /** The unit was off, or it is another one: nothing is borrowed, every pointer is asked for again. */
  forget(): void;
}

// ---------------------------------------------------------------- what a version has

export type Version = "4.03-M3" | "4.03-M4" | "4.03-M5" | "4.03-M6";
export interface Features {
  version: Version;
  /** screen, lights, keys, encoders */ panel: boolean;
  /** files on the card */ card: boolean;
  /** the card's faults are mended: a card pulled out ends in an error and not in a hang, and it reads and writes right past 4 GB. (The start-up
   *  updater doesn't, whatever firmware is on: `OpenCard.low`.) */ safeCard: boolean;
  /** the page's work on the card is kept apart from the unit's own for SAVE/LOAD: the helper looks before each routine. (On every version everything
   *  else on the unit stands still during a routine, its MIDI clock too.) */ guarded: boolean;
  /** the Pyramid itself sends a .syx file from its card */ sendsSysex: boolean;
  /** ... and catches a dump */ catchesSysex: boolean;
}
const FEATURES: Readonly<Record<Version, Features>> = {
  "4.03-M3": { version: "4.03-M3", panel: true, card: true, safeCard: false, guarded: false, sendsSysex: false, catchesSysex: false },
  "4.03-M4": { version: "4.03-M4", panel: true, card: true, safeCard: true, guarded: false, sendsSysex: false, catchesSysex: false },
  "4.03-M5": { version: "4.03-M5", panel: true, card: true, safeCard: true, guarded: true, sendsSysex: true, catchesSysex: false },
  "4.03-M6": { version: "4.03-M6", panel: true, card: true, safeCard: true, guarded: true, sendsSysex: true, catchesSysex: true },
};
/** What the version promises. The two SysEx parts count only when the unit's own list of them is there too (unit/index.ts).
 *  null for a version this page doesn't know: say so, offer nothing, guess nothing. */
export const featuresOf = (version: string): Features | null => (Object.hasOwn(FEATURES, version) ? FEATURES[version as Version] : null);

// ---------------------------------------------------------------- A: the unit

export interface UnitInfo {
  /** as the unit says it, also when unknown */ version: string;
  features: Features | null;
  /** the hardware version byte; 0: not asked, since the unit was busy with a dump over USB */ hardware: number;
  /** it hears this page at MIDI IN and answers on MIDI A, so neither is free for another unit */ din?: boolean;
}
/** Brightness 0 to 1 by the control's name in panel.json (`lamp`). A light that is dimmed is switched fast, so one look is on or off:
 *  average several looks, or work it out from the sources (map.ts, SRC). */
export type Lamps = Readonly<Record<string, number>>;
export interface PanelState {
  mode: "LIVE" | "STEP" | "TRACK" | "SEQ" | null;
  playing: boolean;
  /** the project screen is open: no card work */ projectScreen: boolean;
  bpm: number | null;
  /** 1 to 64 */ track: number | null;
  /** 1 to 32 */ sequence: number | null;
  /** without `PYRA_`; "" before anything was loaded */ project: string;
  /** which of its own SysEx pages is up (librarian.ts, `PAGE`); 0: none */ sysex: number;
}
export interface Unit {
  readonly kind: "demo" | "real";
  readonly session: Session;
  readonly memory: Memory;
  /** keys held by hand, taps, latch, encoder steps: what the panel's hands go through (codes from keys.ts, rules from panel.ts) */
  readonly keys: Keys;
  /** 128 x 64, shades 0 and 1; changes as the unit is read */
  readonly screen: Pixels;
  readonly log: Log;
  /** null until our firmware has answered; again after it was off */
  readonly info: UnitInfo | null;
  readonly lamps: Lamps;
  readonly state: PanelState | null;

  /** Ping, version, hardware version, pointers. Sends nothing else. Rejects with the kit's NoAnswer if nothing answers. */
  connect(): Promise<UnitInfo>;
  /** By name (keys.ts), for scripts and the computer's keyboard: down, 50 ms, up, as one job. `holdMs`: longer. */
  /** `only`: a last look in the same job, right before the key goes down; if it throws, nothing is pressed. */
  press(key: string, o?: { holdMs?: number; only?: (x: Exchange) => Promise<void> }): Promise<void>;
  /** `held` down, `key` tapped, `held` up, as one job; what was pressed is let go whatever fails in between. */
  chord(held: string, key: string): Promise<void>;
  /** + is clockwise. `held`: a key held meanwhile. */
  turn(encoder: Encoder, steps: number, o?: { held?: string }): Promise<void>;
  /** The touchpad's two slides, 0 to 127 each. Emulator only so far: label it untested. */
  touch(x: number, y: number): Promise<void>;
  /** One read each, now. The unit also does them by itself: the lights often, the state a few times a second, the screen 2 or 3 times a
   *  second and at once after a key, once a second while it plays, nothing while the tab is hidden. In pieces, so that keys don't wait. */
  readScreen(): Promise<Pixels>;
  readLamps(): Promise<Lamps>;
  readState(): Promise<PanelState>;
  /** Everything held is let go; also done on `close` and when the tab goes. */
  releaseAll(): void;
  /** `screen` says so itself (Pixels.subscribe). */
  on(what: "info" | "lamps" | "state" | "link", fn: () => void): () => void;
  close(): Promise<void>;
}

// ---------------------------------------------------------------- C: the card

export type CardFault =
  | "playing" // stop it first
  | "project-screen" // leave SAVE/LOAD first
  | "busy" // the unit was, or is, at the card itself: what was asked last wasn't done; start the job again
  | "no-features" // this firmware can't
  | "no-card" // none, or it can't be read
  | "exists" // a file or project of that name is there: nothing was touched
  | "missing"
  | "changed" // what is on the card isn't what the caller has a copy of: nothing was touched
  | "bad-name"
  | "full"
  | "not-whole" // read back and not the same
  | "large-card" // past the card's first 4 GB, where the firmware in question reads and writes in the wrong place
  | "disk" // the card or its file system reports an error
  | "no-memory"
  | "lost" // the unit stopped answering: say what may be left
  | "stopped"; // by the user
export class CardError extends Error {
  constructor(
    readonly fault: CardFault,
    message: string,
    /** names on the card that this left unfinished or doubtful: tell the user */
    readonly left: readonly string[] = [],
  ) {
    super(message);
    this.name = "CardError";
  }
}
export interface CardEntry {
  name: string;
  /** bytes; 0 for a folder */ size: number;
  folder: boolean;
}
export interface CardProgress {
  /** in words, for the page */ doing: string;
  done: number;
  /** null: not known yet */ total: number | null;
}
export interface CardJob {
  progress?: (p: CardProgress) => void;
  /** Stops between two blocks, cleans up, then rejects with "stopped". It can't cut a call that is running. */
  signal?: AbortSignal;
}
/** Paths are `/NAME` or `/FOLDER/NAME`: plain ASCII, no `..` or backslash, checked before anything is sent. */
export type CardPath = `/${string}`;
/** The card, open inside one job. Each step is checked on the card before the next. */
export interface OpenCard {
  list(folder: CardPath | "/"): Promise<CardEntry[]>;
  /** The whole file, as long as the directory says it is. */
  get(path: CardPath): Promise<Uint8Array>;
  /** A new file only: "exists" if the name is taken. Read back whole. If it fails, the part file it made is taken away. */
  put(path: CardPath, bytes: Uint8Array): Promise<void>;
  /** Puts `bytes` in the place of a file the caller has a copy of (`was`, saved on the computer already). The new one goes on
   *  beside it under another name and is read back; only then the old one goes and the new one takes its name. At every moment one
   *  whole file is there. "changed" if the card holds neither `was` nor `bytes`; safe to run again after any stop. */
  replace(path: CardPath, bytes: Uint8Array, was: Uint8Array): Promise<void>;
  /** Only if the card still holds exactly `was`. */
  remove(path: CardPath, was: Uint8Array): Promise<void>;
  /** "exists" if `to` is taken. */
  rename(from: CardPath, to: CardPath): Promise<void>;
  /** Makes a folder if it isn't there. */
  folder(path: CardPath): Promise<void>;
  /** The bytes of every file on the card, the computers' own folders included. */
  used(): Promise<number>;
  /** Would a new file of so many bytes come to lie wholly in the card's first 4 GB, and a few renames after it too? By the card's own records. What this card work writes with
   *  firmware without `safeCard` is asked this without being told to. `names`: new names that are to go into the card's first folder, one after
   *  the other: "full" when it doesn't take them (FAT16: it can't grow). */
  room(bytes: number, names?: readonly string[]): Promise<boolean>;
  /** Does no file, folder or piece of one lie past the first 4 GB? Reads the card's table from there on: a minute or so for each 16 GB. */
  nothingPast(): Promise<boolean>;
  /** Does all of this file, and the card's root, lie in the first 4 GB? Every cluster of both is looked at. */
  low(path: CardPath): Promise<boolean>;
}
/** Firmware without `safeCard`, Squarp's own included, reads and writes past 4 GB at the start of the card. Before the page puts Squarp's
 *  back over USB it adds up what is on the card: files take somewhat more room than their length, so it stops well before. */
export const MOST_ON_CARD = 3_500_000_000;
export type Project = ReadonlyMap<string, Uint8Array>;
export interface CardService {
  /** Refuses ("playing", also for a clock that goes out though it is stopped, and would skip; "project-screen", "no-features") before anything is sent to the card. Then ONE `session.job`: borrow memory, load
   *  the helper, mount, `fn`, unmount, give back, whatever happened. Before M4 the page must say first: leave the card in, or the unit
   *  hangs until it is switched off. */
  use<T>(why: string, fn: (card: OpenCard) => Promise<T>, o?: CardJob): Promise<T>;
  /** Names without `PYRA_`, in the order of the unit's own LOAD list. */
  projects(o?: CardJob): Promise<{ name: string; files: number; bytes: number }[]>;
  getProject(name: string, o?: CardJob): Promise<Project>;
  /** A new project only. core.pyr goes on last, under another name until it is checked, so a folder cut short is never a project. */
  putProject(name: string, files: Project, o?: CardJob): Promise<void>;
  /** Only if the card holds exactly these files. core.pyr goes first. */
  removeProject(name: string, was: Project, o?: CardJob): Promise<void>;
  /** Every file, folder by folder. */
  backUp(each: (path: CardPath, bytes: Uint8Array) => void | Promise<void>, o?: CardJob): Promise<void>;
  /** The last job's leftovers on the card and memory not given back, in words, until the next good job. */
  readonly note: string | null;
}

export type MakeCard = (unit: Unit) => CardService;

// ---------------------------------------------------------------- C: files

/** One instrument of a definition file. */
export interface Definition {
  /** at most 8 characters */ name: string;
  out: "A" | "B" | "USB";
  /** 1 to 16; 0 = every channel of that output with no other instrument */ channel: number;
  /** controller 0 to 119, at most 8 characters */ controls: ReadonlyMap<number, string>;
  /** note 0 to 127, at most 4 characters */ notes: ReadonlyMap<number, string>;
}
export interface Problem {
  /** "stops": can't be put on the card; "warn": it can, but say this */ level: "stops" | "warn";
  text: string;
  /** which instrument, by its place in the list */ at?: number;
}
export interface DefinitionFiles {
  /** Takes any file people have made: unknown lines are kept in `rest` and said, never dropped silently. */
  parse(bytes: Uint8Array): { definitions: Definition[]; rest: string[]; problems: Problem[] };
  /** Names padded with spaces to 8 (4 for notes): the unit takes a line's end for part of a shorter name. No line over 29 characters. */
  format(definitions: readonly Definition[], rest?: readonly string[]): Uint8Array;
  /** Over all files on the card together, in the order the unit reads them: 16 places; the first of two on one output and channel wins. */
  check(all: readonly { file: string; definitions: readonly Definition[] }[]): Problem[];
}

export interface SysexMessage {
  /** offset in the file */ at: number;
  length: number;
  /** F0 to F7 with nothing odd inside */ whole: boolean;
}
export interface SysexReport {
  /** "E-mu (18)"; "several"; "unknown (00 21 7F)" */ maker: string;
  messages: SysexMessage[];
  whole: boolean;
  /** bytes that belong to no message */ stray: number;
  /** at MIDI speed (3125 bytes a second), and with 100 ms after each message, seconds */ seconds: { flat: number; paused: number };
  /** why it looks like a firmware update (never offered for sending), or null */ firmware: string | null;
  /** it holds messages our own firmware would obey (F0 7D ...): never offered for sending */ ours: boolean;
}
export interface SysexFiles {
  inspect(bytes: Uint8Array): SysexReport;
  /** A name the card takes: 8.3 or longer, plain ASCII, `.SYX`. */
  cardName(name: string): string;
}
/** the folder on the card */
export const SYSEX_FOLDER: CardPath = "/SYX";

// ---------------------------------------------------------------- D: the firmware

/** A stretch of the maker's file that must be there: 64 bytes or more, since the hash of a few bytes would give them away. */
export interface PatchCheck {
  /** offset in the maker's file */ at: number;
  length: number;
  /** SHA-256 (hex) of the maker's bytes there */ sha256: string;
}
/** One change to the maker's file. Its own bytes there are never in this repo: only their place, their number and a SHA-256. */
export interface PatchEdit {
  what: string;
  /** offset in the file */ at: number;
  length: number;
  /** the maker's bytes round this place */ was: PatchCheck;
  /** our bytes, hex, `length` of them; every one differs from the maker's */ now: string;
}
/** Bytes our own code has in common with the maker's file: taken from the owner's copy, never shipped. */
export interface PatchCopy {
  from: number;
  length: number;
  was: PatchCheck;
}
export interface FirmwarePatch {
  version: Version;
  stock: { name: string; length: number; sha256: string };
  edits: readonly PatchEdit[];
  /** then filled with 0xFF to `padTo`, and our own code added there: hex, and pieces copied from the maker's file */ padTo: number;
  append: readonly (string | PatchCopy)[];
  result: { length: number; sha256: string };
}
export type FileKind = { is: "stock" } | { is: "ours"; version: string } | { is: "other"; why: string };
export interface Patcher {
  /** By SHA-256 only, on this computer. */
  identify(bytes: Uint8Array): Promise<FileKind>;
  /** Checks the file, each place, and the result; rejects rather than give anything it isn't sure of. */
  build(stock: Uint8Array, patch: FirmwarePatch): Promise<Uint8Array>;
}
/** The names the boot loader and we use on the card. */
export const LIVE_FILE: CardPath = "/PyraOs.bin";
export const NEW_FILE: CardPath = "/PyraOs.new";
export interface Installer {
  /** Over USB, for a unit that has our firmware already: writes NEW_FILE, reads it back whole, then swaps by two renames; the old one is
   *  kept as `keepAs`. Safe to run again after any stop: it goes on from what is on the card. It flashes nothing: the owner
   *  switches on with the big encoder held. `image` must be a file `identify` knows. "large-card", nothing changed: the new file wouldn't lie
   *  wholly in the card's first 4 GB, which is as far as the updater reads right; or Squarp's is to go back on a card with more than
   *  MOST_ON_CARD on it, or with anything on it past that place. "full", nothing changed: a FAT16 card whose first folder has no room for the names. It ends well only when every cluster of the file in place was seen to lie there. */
  putOnCard(image: Uint8Array, keepAs: CardPath, o?: CardJob): Promise<void>;
}

export type MakeInstaller = (card: CardService) => Installer;

// ---------------------------------------------------------------- B: the demo unit

/** A Pyramid in memory. For the page it is a kit Port like any other: it answers the same messages, byte for byte, with the same
 *  delays, and everything reaches it through memory.ts. An object of its own and not the kit's `Simulator`, whose answers take no time of their own.
 *
 *  It must hold: the fixed list of map.ts (screen, lights as latch and pins, state behind its pointers, names), RAM that MALLOC lends and
 *  FREE takes back, and an answer to each call of map.ts. A call into the helper runs only if the helper's own bytes are there: +0 reads the
 *  block and does that card routine on the demo card, +0x40 is a CRC. A call that isn't known, a write outside lent memory, a second call
 *  while one waits: noted in `mistakes`, and tests want that empty. */
export interface Demo extends Port {
  start(): void;
  /** Notes nobody may miss: what a real unit would have crashed or hung on. */
  readonly mistakes: readonly string[];
  readonly faults: DemoFaults;
  /** What runs. "original" answers nothing at all. */
  readonly firmware: "original" | Version;
  readonly on: boolean;
  switchOff(): void;
  /** With the encoder held, the boot loader looks for PyraOs.bin on the card and installs it if it is one this page made or the
   *  original's stand-in; what its display then says is in `bootText`. After an update it answers only when it was switched off and on
   *  once more, as met on a unit. */
  switchOn(o?: { encoderHeld?: boolean }): void;
  readonly bootText: readonly string[];
  /** MISC > USB; off when it was switched on = nothing reaches the page */
  usb: boolean;
  /** The card, as a card reader sees it. Paths as in `CardPath`; an empty folder is the key `/NAME/`. Changing it while a job runs is the "card pulled" fault. */
  readonly card: Map<CardPath, Uint8Array>;
  /** Somebody at the unit itself; `enc+`, `enc1-` and so on turn an encoder a step. */
  hand(key: string, does: "press" | "down" | "up"): void;
  /** Another unit sends it a dump, or a computer does over USB (`at` 2). False: it isn't listening there. `damaged`: a message in it is cut off. */
  dump(o?: { damaged?: boolean; at?: 1 | 2 }): boolean;
  onChange(fn: () => void): () => void;
}
export interface DemoFaults {
  /** the page is connected by MIDI leads, to MIDI IN and MIDI A, and not over USB */ din: boolean;
  /** answers nothing, as with a lead pulled */ silent: boolean;
  /** loses every nth answer (0: none) */ loseEvery: number;
  /** ms more for each answer */ slow: number;
  /** the card is out: M4 reports it after a while, M3 hangs until it is switched off */ cardOut: boolean;
  /** bytes free on the card */ cardRoom: number;
  /** the nth sector from now fails (0: none) */ badSector: number;
  /** a 16 GB card that was full once: its next free place lies past 4 GB */ wasFull: boolean;
  /** a data block arrives damaged once */ spoilNextWrite: boolean;
  /** 4.03-M5 and later: so many times it says that it is at the card itself */ cardBusy: number;
  /** so many times the card's first reads fail, and it isn't mounted */ badMounts: number;
}
export interface DemoOptions {
  firmware?: "original" | Version;
  /** no delays, for tests */ instant?: boolean;
  /** fixed screens, one per state it can show, 1 KB each in the display's layout: our own drawing, never the maker's pictures */
  screens?: Readonly<Record<string, Uint8Array>>;
}
export type MakeDemo = (o?: DemoOptions) => Demo;

// ---------------------------------------------------------------- the page

export type Tab = "Start" | "Panel" | "Card" | "SysEx" | "Instruments" | "Firmware" | "MIDI log" | "Help";
export type TryState = "untested" | "emulator" | "unit";
/** What every view is given. `go` changes the tab; `unit` is null while nothing is connected. */
export interface App {
  readonly unit: Unit | null;
  readonly card: CardService | null;
  readonly demo: Demo | null;
  readonly tab: Tab;
  /** a part of the tab to begin at, by its id (help-nothing); "": its top */
  readonly part: string;
  /** what the page has to say just now (no MIDI in this browser, nothing answers, ...), or "" */
  readonly message: string;
  /** the owner's MIDI ports, once the browser has given them; the owner chooses, never the page */
  readonly ports: MidiPorts | null;
  /** the connection itself (the kit's): is another tab using the unit, and taking it over */
  readonly link: Link;
  /** can this browser do MIDI at all? */
  readonly support: MidiSupport;
  /** a copy of the page that has only the demo unit in it (the single file) */
  readonly demoOnly: boolean;
  /** when the unit fell silent (performance.now), or null while it answers or there is none */
  readonly silentSince: number | null;
  /** the unit has answered since it was connected */
  readonly answered: boolean;
  /** the log of this connection, and after it of the last one */
  readonly log: Log | null;
  /** a card job that was cut off when the tab was closed, in words; null: none, or the owner has seen to it */
  readonly unfinished: string | null;
  seenUnfinished(): void;
  /** Asks the unit anew who it is, for some seconds: it may be starting. Its version, or null when nothing answers. */
  ask(): Promise<string | null>;
  go(tab: Tab, part?: string): void;
  /** Only on the owner's click: the browser may ask for MIDI permission. */
  connect(): Promise<void>;
  startDemo(o?: DemoOptions): void;
  disconnect(): Promise<void>;
  /** The views draw again on it. */
  subscribe(fn: () => void): () => void;
}
