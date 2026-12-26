/** The demo unit's front panel: what each key does, in words and numbers; screens.ts draws it. Our own model after the menu map we published
 *  (jtx-undocumented-midi-details), a good part of it and not all: it makes no notes, and what it leaves out says so on its screen.
 *  Time comes in from outside (ms), so nothing here runs by itself: where the player is is worked out when somebody looks. */
import type { Encoder, PanelWord } from "../keys.js";
import type { Core } from "./files.js";

export const MODES = ["LIVE", "STEP", "TRACK", "SEQ"] as const;
export const STEPMODES = ["NOTE", "CHORD", "EUCLID", "EFFECTS", "CC"] as const;
export const SMART = ["CHORD", "REPEAT", "SCALE", "CUSTOM"] as const;
export const ZOOMS = ["/4", "/2", "X1", "X2", "X4", "X8", "X16"] as const;
export const OUTS = ["A", "B", "USB", "CV"] as const;
const EFFECTS = ["ARP", "HARMONY", "SWING", "RANDOM", "DELAY", "EQUALIZER", "SCALE", "NOTE2CC", "BPM", "CHANCE", "LFO"] as const;
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteName = (n: number) => `${NOTES[n % 12] ?? "C"}${Math.floor(n / 12)}`;
/** TRACK, SEQ and STEP held longer than this change nothing when they are let go. */
const SHORT = 160;
const clamp = (n: number, least: number, most: number) => Math.max(least, Math.min(most, n));

export interface Track {
  name: string;
  out: (typeof OUTS)[number];
  channel: number;
  /** by pattern, 0 to 31 */ steps: Map<number, Set<number>>;
  note: number;
  pattern: number;
  patterns: boolean;
  muted: boolean;
  solo: boolean;
  zoom: number;
  bars: number;
  beats: number;
  stepmode: number;
  smart: number;
  octave: number;
  run: number;
  transpose: boolean;
  hold: number;
  effects: { name: string; on: boolean; values: number[] }[];
}
const freshTrack = (n: number): Track => ({
  name: "", out: "A", channel: (n % 16) + 1, steps: new Map(), note: 60, pattern: 0, patterns: false, muted: false, solo: false, zoom: 4, bars: 1, beats: 4,
  stepmode: 0, smart: 0, octave: 5, run: 0, transpose: true, hold: 0, effects: [{ name: "QUANTIZE", on: true, values: [100, 0, 0, 0, 0] }],
});

/** A page that lies over the mode: a list or a few boxes with a cursor. */
export interface Page {
  id: string;
  title: string;
  look: "list" | "boxes" | "name" | "effect" | "question";
  items: string[];
  at: number;
  /** what a click on item `i` does */ click: (i: number) => void;
  /** DATA, instead of moving the cursor */ turn?: (by: number) => boolean;
  /** FX: one level up, instead of the effects */ up?: () => void;
  /** 2ND closes it */ second?: boolean;
  /** belongs to SAVE/LOAD: every other key only closes it */ project?: boolean;
  /** text above the items */ head?: string;
}
export interface Shelf {
  projects(): string[];
  load(name: string): { core: Core; tracks: Map<number, { steps: number[]; note: number }> } | null;
  /** "" or why not */ save(name: string, m: Machine, asNew: boolean): string;
  remove(name: string): boolean;
  instruments(): { name: string; channel: number; out: number }[];
}
interface Setting {
  name: string;
  values: readonly string[];
  at: number;
}
const setting = (name: string, values: string, at = 0): Setting => ({ name, values: values.split("|"), at });
const OFF_ON = "--|ON";
const settings = () => ({
  "MIDI IN": [setting("PYRAMIDI", `--|${Array.from({ length: 16 }, (_, i) => i + 1).join("|")}`), setting("CLOCK SYNC", OFF_ON), setting("START/STOP", OFF_ON), setting("USB SYNC", OFF_ON), setting("CC MESSAGES", OFF_ON, 1), setting("PITCHBEND", OFF_ON, 1), setting("SYSEX TO", "--|A|B|AB")],
  "MIDI OUT": [setting("A MODE", "OUT|THRU|BOTH|--"), setting("A SYNC", "--|SEND"), setting("B MODE", "OUT|THRU|BOTH|--"), setting("B SYNC", "--|SEND"), setting("USB SYNC", "--|SEND"), setting("SYNC STOP", "MUTE CLOCK|SEND CLOCK")],
  "CV/PEDAL": [setting("CV IN MODE", "--|GATE|MONO|STEREO|CLOCK"), setting("CV OUT", "VOLT|HERTZ"), setting("PEDAL", "PLAY|REC|TAP|UNDO")],
  MISC: [setting("PLAY PAD", "PAUSE|RESTART|MUTE"), setting("COUNTDOWN", "--|1 BAR|2 BAR", 1), setting("TOUCHPAD", OFF_ON, 1), setting("USB", OFF_ON, 1), setting("AUTOLOAD", "--|SAVED|LOADED"), setting("LEDS", "DEFAULT|STOP|NIGHT")],
});
export type Settings = ReturnType<typeof settings>;
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-", "SPACE", "BACK", "CANCEL", "SAVE"];
const PADS = /^pad(\d+)$/;

export class Machine {
  mode = 0;
  tracks = Array.from({ length: 64 }, (_, i) => freshTrack(i));
  track = 0;
  bank = 0;
  sequence = 0;
  /** by sequence: the muted tracks */ sequences = new Map<number, Set<number>>([[0, new Set()]]);
  sequencePage = 0;
  chain: { sequence: number; bars: number }[] = [];
  seqPlay = 0;
  seqCursor = 0;
  /** TRACK mode shows patterns */ showPatterns = false;
  patternPage = 0;
  stepPage = 0;
  view = false;
  armed = false;
  mono = false;
  saveMutes = false;
  stepEdit = false;
  metronome = false;
  project = "";
  loaded = "";
  bpm = 120;
  playing = false;
  paused = false;
  page: Page | null = null;
  popup: { lines: string[]; until: number; click: boolean } | null = null;
  settings = settings();
  held = new Map<string, number>();
  touch: { x: number | null; y: number | null; note: number | null } = { x: null, y: null, note: null };
  velocity = 100;
  width = 1;
  offset = 0;
  private from = 0;
  private since = 0;
  /** mode buttons that were used to hold another: letting go does nothing more */
  private used = new Set<string>();
  private taps: number[] = [];
  private name: { text: string; done: (name: string) => void; cancel: () => void } | null = null;
  private buffer: Set<number> | null = null;
  private before: { steps: Set<number>; track: Track } | null = null;
  /** goes up with every key, so that the picture is drawn again */
  turns = 0;

  constructor(private readonly shelf: Shelf, readonly versionName: string, usb: boolean, private readonly setUsb: (on: boolean) => void) {
    this.usb.at = usb ? 1 : 0;
  }
  private get usb() {
    return this.settings.MISC.find((s) => s.name === "USB") as Setting;
  }
  private out = (name: string) => this.settings["MIDI OUT"].find((s) => s.name === name)?.at ?? 0;
  /** MIDI clock goes out on A, B, USB */
  get clockOut() {
    return ["A SYNC", "B SYNC", "USB SYNC"].map(this.out);
  }
  /** ... and also while it is stopped */
  get clockStopped() {
    return this.out("SYNC STOP") === 1;
  }
  get now() {
    return this.tracks[this.track] as Track;
  }
  steps(t: Track = this.now): Set<number> {
    let s = t.steps.get(t.pattern);
    if (!s) t.steps.set(t.pattern, (s = new Set()));
    return s;
  }
  has = (t: Track) => [...t.steps.values()].some((s) => s.size > 0);
  get second() {
    return this.held.has("second");
  }
  /** Which quick setting is shown: a shortcut held with TRACK, or alone in TRACK mode. */
  get quick(): "solo" | "channel" | "zoom" | "length" | "time" | null {
    if (this.second || (!this.held.has("track") && this.mode !== 2) || this.page) return null;
    return (["solo", "channel", "zoom", "length", "time"] as const).find((k) => this.held.has(k)) ?? null;
  }
  /** 16ths since the start. */
  position(t: number) {
    return this.playing ? this.from + ((t - this.since) * this.bpm) / 15_000 : this.from;
  }
  /** The step of the current track that sounds at `t`. */
  stepAt(t: number, tr: Track = this.now) {
    return Math.floor(this.position(t)) % this.lengthOf(tr);
  }
  lengthOf = (t: Track) => t.bars * t.beats * 4;
  setBpm(bpm: number, t: number) {
    this.from = this.position(t);
    this.since = t;
    this.bpm = Math.round(clamp(bpm, 20, 300) * 10) / 10;
  }
  say(lines: string[], t: number, click = false) {
    this.popup = { lines, until: t + 1500, click };
  }

  // ---------------------------------------------------------------- hands
  word(w: PanelWord, t: number) {
    this.turns++;
    if (this.popup && !this.popup.click && t > this.popup.until) this.popup = null;
    if (w.does === "turn") return this.turn(w.encoder, w.up ? 1 : -1, t);
    if (w.does === "press") {
      for (const k of this.held.keys()) this.used.add(k);
      this.held.set(w.key, t);
      return this.press(w.key, t);
    }
    const at = this.held.get(w.key);
    this.held.delete(w.key);
    const used = this.used.delete(w.key);
    if (at !== undefined) this.release(w.key, t - at, used, t);
  }
  private press(k: string, t: number) {
    const pad = Number(PADS.exec(k)?.[1] ?? 0) - 1;
    if (this.page?.project && !["enc", "second", "time", "zoom"].includes(k)) {
      if (pad < 0 && k !== "prev" && !k.startsWith("enc")) (this.closePage(), this.used.add(k));
      return;
    }
    if (pad >= 0) return this.pad(pad, t);
    if (k === "enc") return this.click(t);
    if (k.startsWith("enc")) return this.knobClick(Number(k.slice(3)) - 1, t);
    const s = this.second && k !== "second";
    switch (k) {
      case "second": if (this.page?.second) this.closePage(); return;
      case "fx": return s ? this.openSettings() : this.fx();
      case "bpm": this.closePage(); this.view = false; return this.tap(t);
      case "disp": return this.disp();
      case "record": return this.record(t);
      case "play": return s ? this.hold(t) : this.play(t);
      case "stop": return this.stop(t);
      case "prev": case "next": return this.arrow(k === "next" ? 1 : -1, t);
      case "track": if (s) (this.used.add(k), this.page?.id === "track" ? this.closePage() : this.openTrack()); return;
      case "live": if (s) (this.used.add(k), (this.metronome = !this.metronome), this.say(["METRONOME", this.metronome ? "ON" : "OFF"], t)); return;
      case "step": case "seq": if (s) this.used.add(k); return;
      case "solo": case "channel": case "zoom": case "length": case "time": if (s) this.edit(k, t); return;
      default: return; // ASSIGN acts when it is let go, or with what is turned meanwhile
    }
  }
  private release(k: string, ms: number, used: boolean, t: number) {
    const mode = ["live", "step", "track", "seq"].indexOf(k);
    if (mode >= 0) {
      if (k === "live" ? !used || this.mode !== 0 : !used && ms <= SHORT) this.goTo(mode);
    } else if (k === "assign" && !used) {
      if (this.page?.id.startsWith("assign")) this.closePage();
      else if (this.mode === 1) (this.stepEdit = !this.stepEdit), this.say(["STEP EDIT", this.stepEdit ? "ON" : "OFF"], t);
    }
  }
  private goTo(mode: number) {
    this.closePage();
    this.armed = false;
    if (mode === 2 && this.mode === 2) (this.showPatterns = false), (this.view = false);
    if (mode !== this.mode) this.view = false;
    if (mode === 2 && this.mode !== 2) this.showPatterns = false;
    this.mode = mode;
  }
  closePage() {
    this.page = null;
    this.name = null;
  }

  private pad(n: number, t: number) {
    const tr = this.now;
    if (this.held.has("track") || this.quick === "solo") {
      const to = this.bank * 16 + n;
      if (this.quick !== "solo") return void (this.track = to);
      const on = !this.tracks[to]?.solo;
      for (const x of this.tracks) x.solo = false;
      (this.tracks[to] as Track).solo = on;
      return;
    }
    if (this.held.has("seq")) return this.launch(this.sequencePage * 16 + n);
    if (this.held.has("step")) return tr.patterns ? void (tr.pattern = this.patternPage * 16 + n) : this.say(["PATTERNS ARE OFF", "2ND + TRACK"], t);
    if (this.quick === "zoom") return void (tr.zoom = Math.min(6, n));
    if (this.quick === "length") return void (tr.bars = n + 1);
    if (this.quick) return;
    if (this.mode === 1) {
      if (tr.stepmode === 2) return; // the circle makes its own steps
      const at = this.stepPage * 16 + n;
      if (at >= this.lengthOf(tr)) return;
      this.keep();
      const steps = this.steps();
      if (!steps.delete(at)) steps.add(at);
    } else if (this.mode === 2) {
      if (this.showPatterns) return void (tr.pattern = this.patternPage * 16 + n);
      const x = this.tracks[this.bank * 16 + n] as Track;
      if (!this.has(x)) return this.say(["EMPTY TRACK"], t);
      x.muted = !x.muted;
      if (this.saveMutes) this.sequences.set(this.sequence, this.mutes());
    } else if (this.mode === 3) {
      if (this.seqPlay === 0) this.launch(this.sequencePage * 16 + n);
    } else if (this.armed && this.playing) {
      this.keep();
      this.steps().add(this.stepAt(t));
    }
  }
  private mutes = () => new Set(this.tracks.flatMap((x, i) => (x.muted ? [i] : [])));
  private launch(n: number) {
    this.sequence = n;
    const m = this.sequences.get(n);
    if (m) this.tracks.forEach((x, i) => (x.muted = m.has(i)));
    else this.sequences.set(n, this.mutes());
  }

  private turn(e: Encoder, by: number, t: number) {
    for (const k of this.held.keys()) this.used.add(k);
    if (this.held.has("assign") && e !== "enc") return this.openAssign(e.slice(3));
    if (e !== "enc") return this.knob(Number(e.slice(3)) - 1, by, t);
    const tr = this.now;
    const step = this.second ? 10 : 1;
    if (this.held.has("bpm")) return this.setBpm(this.bpm + by * (this.held.has("enc") ? 0.1 : 1), t);
    if (this.held.has("live")) return void ((tr.smart = clamp(tr.smart + by, 0, 3)), (this.mode = 0));
    if (this.held.has("step")) return void ((tr.stepmode = clamp(tr.stepmode + by, 0, 4)), (this.mode = 1));
    if (this.quick) return this.quickTurn(by);
    if (this.held.has("track")) {
      if (by > 0 && !tr.patterns) return this.say(["PATTERNS ARE OFF", "2ND + TRACK"], t);
      this.mode = 2;
      this.showPatterns = by > 0;
      return this.closePage();
    }
    const p = this.page;
    if (p) {
      if (p.turn?.(by)) return;
      if (p.look !== "effect") p.at = clamp(p.at + by * (p.look === "name" && this.second ? 14 : 1), 0, p.items.length - 1);
      return;
    }
    if (this.mode === 0) tr.octave = clamp(tr.octave + by, 0, 9);
    else if (this.mode === 1) tr.note = clamp(tr.note + by * step, 0, 127);
    else if (this.mode === 3) this.seqCursor = clamp(this.seqCursor + by, 0, 3 + this.chain.length);
  }
  private quickTurn(by: number) {
    const tr = this.now, push = this.held.has("enc");
    if (this.quick === "channel" && push) tr.out = OUTS[clamp(OUTS.indexOf(tr.out) + by, 0, 3)] ?? "A";
    else if (this.quick === "channel") tr.channel = clamp(tr.channel + by, 1, 16);
    else if (this.quick === "zoom") tr.zoom = clamp(tr.zoom + by, 0, 6);
    else if (this.quick === "length") tr.bars = clamp(tr.bars + by, 1, 64);
    else if (this.quick === "time") tr.beats = clamp(tr.beats + by, 1, 24);
  }
  /** Encoders 1 to 5. */
  private knob(n: number, by: number, t: number) {
    const p = this.page;
    const fx = p?.look === "effect" ? this.now.effects[p.at] : undefined;
    if (fx) return void (fx.values[n] = clamp((fx.values[n] ?? 0) + by, 0, 127));
    if (this.mode === 1) {
      if (n === 0) this.velocity = clamp(this.velocity + by, 1, 127);
      else if (n === 1) this.width = clamp(this.width + by, 1, 16);
      else if (n === 2) this.offset = clamp(this.offset + by, -50, 50);
      else this.say([`ENCODER ${n + 1}`, "NOT ASSIGNED"], t);
      return;
    }
    this.say([`ENCODER ${n + 1}`, "NOT ASSIGNED"], t);
  }
  private knobClick(n: number, t: number) {
    const p = this.page;
    if (p?.id === "fx") {
      p.at = Math.min(n, 4);
      const fx = this.now.effects[n];
      if (this.second && fx) fx.on = !fx.on;
      else if (fx) this.openEffect(n);
      return;
    }
    if (p) return;
    this.say([`ENCODER ${n + 1}`, "PRESSED"], t);
  }
  private click(t: number) {
    if (this.popup?.click) return void (this.popup = null);
    const p = this.page;
    if (p) return p.click(p.at);
    if (this.quick || this.held.has("bpm") || this.held.has("track")) return;
    if (this.mode === 3) {
      if (this.seqCursor < 3) {
        if (this.seqCursor > 0 && !this.chain.length) return this.say(["THE CHAIN IS", "EMPTY"], t);
        this.seqPlay = this.seqCursor;
      } else if (this.seqCursor === 3 + this.chain.length) (this.chain.push({ sequence: this.sequence, bars: 1 }), this.seqCursor++);
      else this.chain.splice(this.seqCursor - 3, 1);
    }
  }

  // ---------------------------------------------------------------- keys with a meaning of their own
  /** The third tap in time sets the tempo, and each one after it. */
  private tap(t: number) {
    if (t - (this.taps[this.taps.length - 1] ?? 0) > 2000) this.taps = [];
    this.taps.push(t);
    const n = this.taps.length - 1;
    if (n >= 2 && t > (this.taps[0] ?? t)) this.setBpm((60_000 * n) / (t - (this.taps[0] ?? 0)), t);
  }
  private play(t: number) {
    this.from = this.position(t);
    this.since = t;
    this.paused = this.playing;
    this.playing = !this.playing;
  }
  private stop(t: number) {
    // the first stops, the next goes to the start
    if (this.playing) this.from = this.position(t);
    else this.from = 0;
    this.playing = this.paused = this.armed = false;
  }
  private record(t: number) {
    if (this.mode === 0) {
      if (this.now.hold) return this.say(["NO RECORDING", "WITH HOLD ON"], t);
      this.armed = !this.armed;
    } else if (this.mode === 1) this.mono = !this.mono;
    else if (this.mode === 2 && !this.showPatterns) this.saveMutes = !this.saveMutes;
  }
  private hold(t: number) {
    if (this.mode !== 0) return;
    this.now.hold = (this.now.hold + 1) % 3;
    this.say([["HOLD OFF", "HOLD", "RELATCH"][this.now.hold] ?? ""], t);
  }
  private disp() {
    if (this.page?.id === "track") return this.closePage();
    if (!this.page && !(this.mode === 2 && this.showPatterns)) this.view = !this.view;
  }
  private arrow(by: number, t: number) {
    const tr = this.now;
    if (this.held.has("bpm")) return this.setBpm(by > 0 ? this.bpm * 2 : this.bpm / 2, t);
    if (this.held.has("track") || (this.mode === 2 && !this.showPatterns)) return void (this.bank = clamp(this.bank + by, 0, 3));
    if (this.held.has("seq") || this.mode === 3) return void (this.sequencePage = clamp(this.sequencePage + by, 0, 1));
    if (this.held.has("step") || this.mode === 2) return void (this.patternPage = clamp(this.patternPage + by, 0, 1));
    if (this.mode === 0) return void (tr.octave = clamp(tr.octave + by, 0, 9));
    if (!this.second) return void (this.stepPage = clamp(this.stepPage + by, 0, Math.ceil(this.lengthOf(tr) / 16) - 1));
    const n = this.lengthOf(tr);
    this.keep();
    tr.steps.set(tr.pattern, new Set([...this.steps()].map((s) => (s + by + n) % n)));
  }
  private keep() {
    this.before = { track: this.now, steps: new Set(this.steps()) };
  }
  /** 2ND with a green button. */
  private edit(k: string, t: number) {
    const tr = this.now;
    if (k === "time") return this.openProject();
    const list = this.page?.id === "project-list" ? this.page : null;
    if (list) {
      const name = list.items[list.at];
      if (k === "zoom" && name && list.at < list.items.length - 1) {
        if (!this.shelf.remove(name)) this.say(["DELETE FAILED"], t, true);
        this.openLoad();
      }
      return;
    }
    if (this.page) return;
    if (k === "solo") (this.buffer = new Set(this.steps())), this.say(["COPIED"], t);
    else if (k === "channel") {
      if (!this.buffer) return this.say(["NOTHING COPIED"], t);
      this.keep();
      tr.steps.set(tr.pattern, new Set(this.buffer));
      this.say(["PASTED"], t);
    } else if (k === "zoom") {
      this.keep();
      this.steps().clear();
      this.say(["DELETED"], t);
    } else if (this.before) {
      const b = this.before, redo = new Set(this.steps(b.track));
      b.track.steps.set(b.track.pattern, b.steps);
      this.before = { track: b.track, steps: redo };
      this.say(["UNDONE", "AGAIN: REDO"], t);
    } else this.say(["NOTHING TO UNDO"], t);
  }

  // ---------------------------------------------------------------- pages
  private fx() {
    const p = this.page;
    if (p?.up) return p.up();
    if (p?.id === "fx") return this.closePage();
    this.openEffects();
  }
  private openEffects(at = 0) {
    const tr = this.now;
    this.page = {
      id: "fx", title: "EFFECTS", look: "boxes", at, items: Array.from({ length: 5 }, (_, i) => tr.effects[i]?.name ?? "+"),
      click: (i) => (tr.effects[i] ? this.openEffect(i) : this.addEffect()),
    };
  }
  private addEffect() {
    const tr = this.now;
    this.page = {
      id: "fx-add", title: "ADD AN EFFECT", look: "list", at: 0, items: [...EFFECTS, "EXIT"], up: () => this.openEffects(),
      click: (i) => {
        const name = EFFECTS[i];
        if (!name) return this.openEffects();
        tr.effects.push({ name, on: true, values: [64, 32, 0, 0, 0] });
        this.openEffect(tr.effects.length - 1);
      },
    };
  }
  private openEffect(i: number) {
    this.page = { id: "fx-edit", title: this.now.effects[i]?.name ?? "", look: "effect", items: [], at: i, click: () => this.openEffects(i), up: () => this.openEffects(i) };
  }
  private openSettings(at = 0) {
    const names = ["MIDI IN", "MIDI OUT", "CV/PEDAL", "MISC", "INFO", "SAVE"];
    this.page = {
      id: "settings", title: "SETTINGS", look: "boxes", at, items: names, second: true, up: () => this.closePage(),
      click: (i) => {
        const name = names[i] ?? "";
        if (name === "INFO") return this.openInfo();
        if (name === "SAVE") return this.openSaveSettings();
        this.openSub(name as keyof Settings, i);
      },
    };
  }
  private openSub(name: keyof Settings, box: number) {
    const list = this.settings[name];
    // twenty letters a line
    const line = (s: Setting) => ((v) => `${s.name.padEnd(Math.min(12, 20 - v.length))}${v}`)(s.values[s.at] ?? "");
    let editing = false;
    const page: Page = {
      id: `settings-${name}`, title: name, look: "list", at: 0, items: list.map(line), second: true, up: () => this.openSettings(box),
      click: () => {
        editing = !editing;
        page.title = editing ? `${name}: CHANGE` : name;
      },
      turn: (by) => {
        const s = list[page.at];
        if (!editing || !s) return false;
        s.at = clamp(s.at + by, 0, s.values.length - 1);
        page.items[page.at] = line(s);
        if (s === this.usb) this.setUsb(s.at === 1);
        return true;
      },
    };
    this.page = page;
  }
  private openInfo() {
    this.page = { id: "info", title: this.versionName, look: "list", at: 0, items: ["HARDWARE    1.4", "SYSTEM      4.03", "THIS IS A DEMO", "NO PYRAMID HERE"], second: true, up: () => this.openSettings(4), click: () => undefined };
  }
  private openSaveSettings() {
    this.page = {
      id: "settings-save", title: "SAVE", look: "boxes", at: 0, items: ["SETTINGS", "TRACKS", "RESET TR", "RESET ALL"], second: true, up: () => this.openSettings(5),
      click: (i) => {
        if (i === 3) (this.settings = settings()), this.setUsb(true);
        this.closePage();
      },
    };
  }
  private openTrack(at = 0) {
    const tr = this.now;
    const items = () => ["NAME", "CALL", "CONS", `RUN ${["FREE", "RLT", "TRIG"][tr.run] ?? ""}`, `TRSP ${tr.transpose ? "ON" : "--"}`, `PTRN ${tr.patterns ? "ON" : "--"}`];
    this.page = {
      id: "track", title: `TRACK ${this.track + 1}`, look: "boxes", at, items: items(), second: true,
      click: (i) => {
        if (i === 0) return this.typeName("TRACK NAME", tr.name, (n) => ((tr.name = n), this.openTrack()), () => this.openTrack());
        if (i === 1) return this.openCall();
        if (i === 2) return this.openTracks();
        if (i === 3) tr.run = (tr.run + 1) % 3;
        if (i === 4) tr.transpose = !tr.transpose;
        if (i === 5) tr.patterns = !tr.patterns;
        if (this.page) this.page.items = items();
      },
    };
  }
  private openCall() {
    const list = this.shelf.instruments();
    if (!list.length) return;
    this.page = {
      id: "track-call", title: "INSTRUMENTS", look: "list", at: 0, items: [...list.map((d) => `${d.name.padEnd(9)}${OUTS[d.out] ?? "A"} ${d.channel || "ALL"}`), "BACK"],
      click: (i) => {
        const d = list[i], tr = this.now;
        if (d) (tr.name = d.name.trim()), (tr.out = OUTS[d.out] ?? "A"), (tr.channel = d.channel || tr.channel);
        this.openTrack(1);
      },
    };
  }
  private openTracks() {
    const from = this.now;
    if (!this.has(from)) return;
    this.page = {
      id: "track-cons", title: "WRITE TO TRACK", look: "list", at: this.track, items: this.tracks.map((x, i) => `${String(i + 1).padStart(2, "0")} ${x === from ? "THIS" : this.has(x) ? "FULL" : "EMPTY"}`),
      click: (i) => {
        const to = this.tracks[i];
        if (!to || (to !== from && this.has(to))) return;
        to.steps = new Map([...from.steps].map(([n, s]) => [n, new Set(s)]));
        to.note = from.note;
        this.openTrack(2);
      },
    };
  }
  private openAssign(what: string) {
    this.page = {
      id: "assign", title: `ENCODER ${what} TO`, look: "list", at: 0, items: ["MIDI CC", "EFFECT", "CANCEL"],
      click: (i) => {
        if (i === 2) return this.closePage();
        const items = i === 0 ? Array.from({ length: 120 }, (_, n) => `CC ${n}`) : this.now.effects.map((f) => f.name);
        this.page = { id: "assign-to", title: "NOT IN THE DEMO", look: "list", at: 0, items: [...items, "BACK"], click: () => this.closePage() };
      },
    };
  }
  /** SAVE/LOAD: the project screen. */
  private openProject(at = 0) {
    if (this.page?.project) return this.closePage();
    if (this.page && !this.page.second) return this.closePage();
    this.page = {
      id: "project", title: "SAVE/LOAD", look: "boxes", at, project: true, second: true, head: this.project || ":::", items: ["SAVE", "SAVE AS", "NEW", "LOAD"],
      click: (i) => {
        if (i === 0 && this.project) return this.save(this.project, false);
        if (i < 2) return this.saveAs();
        if (i === 2) return this.askNew();
        this.openLoad();
      },
    };
  }
  private back(at: number) {
    this.page = null;
    this.openProject(at);
  }
  private saveAs() {
    this.typeName("SAVE AS", "", (n) => this.save(n, true), () => this.back(1), true);
  }
  private save(name: string, asNew: boolean) {
    this.playing = this.paused = false;
    const no = this.shelf.save(name, this, asNew);
    this.closePage();
    if (no) return void (this.popup = { lines: [no, "PRESS DATA"], until: 0, click: true });
    this.project = name;
  }
  private askNew() {
    this.page = {
      id: "project-new", title: "NEW PROJECT", look: "question", at: 0, project: true, head: "LOSE THIS ONE?", items: ["NO", "YES"],
      click: (i) => (i ? this.fresh() : this.back(2)),
    };
  }
  fresh() {
    this.tracks = this.tracks.map((_, i) => freshTrack(i));
    this.sequences = new Map([[0, new Set()]]);
    this.chain = [];
    this.track = this.bank = this.sequence = this.mode = this.stepPage = this.patternPage = this.sequencePage = this.from = this.seqPlay = this.seqCursor = 0;
    this.playing = this.paused = this.armed = this.showPatterns = this.view = false;
    this.project = "";
    this.bpm = 120;
    this.closePage();
  }
  private openLoad() {
    const list = this.shelf.projects();
    this.page = {
      id: "project-list", title: "LOAD A PROJECT", look: "list", at: 0, project: true, items: [...list, "BACK"],
      click: (i) => {
        const name = list[i];
        if (name === undefined) return this.back(3);
        this.load(name, this.second);
      },
    };
  }
  load(name: string, keepTempo = false) {
    const p = this.shelf.load(name);
    const bpm = this.bpm;
    this.closePage();
    if (!p) return void (this.popup = { lines: ["LOAD FAILED", "PRESS DATA"], until: 0, click: true });
    this.fresh();
    for (const [n, f] of p.tracks) {
      const tr = this.tracks[n - 1];
      if (tr) (tr.note = f.note), tr.steps.set(0, new Set(f.steps));
    }
    this.bpm = keepTempo ? bpm : p.core.bpm;
    this.mode = p.core.mode;
    this.track = p.core.track - 1;
    this.bank = this.track >> 4;
    this.sequence = p.core.sequence - 1;
    this.launch(this.sequence);
    this.project = this.loaded = name;
  }
  private typeName(title: string, text: string, done: (n: string) => void, cancel: () => void, project = false) {
    this.name = { text, done, cancel };
    const page: Page = {
      id: "name", title, look: "name", at: 0, items: LETTERS, project, head: text,
      click: (i) => {
        const n = this.name, c = LETTERS[i] ?? "";
        if (!n) return;
        if (c === "CANCEL") return (this.name = null), n.cancel();
        if (c === "SAVE") {
          const name = n.text.trim();
          if (name) (this.name = null), n.done(name);
          return;
        }
        n.text = c === "BACK" ? n.text.slice(0, -1) : (n.text + (c === "SPACE" ? " " : c)).slice(0, project ? 16 : 8);
        page.head = n.text;
      },
    };
    this.page = page;
  }

  // ---------------------------------------------------------------- lights
  /** Each light's share of the time lit, 0 to 1, by the control's name in panel.json. */
  lights(t: number): Record<string, number> {
    const on: Record<string, number> = {};
    const DIM = 0.25;
    const m = this.mode, tr = this.now, step = this.stepAt(t);
    on[["live", "step", "track", "seq"][m] ?? "live"] = m === 2 ? 0.9 : 1;
    for (const k of ["step", "track", "seq", "second", "disp", "solo", "channel", "zoom", "length", "time"]) if (this.held.has(k)) on[k] = 1;
    if (m !== 1 || this.stepEdit) on.assign = 1;
    if (this.view) on.disp = 1;
    if (this.page?.id.startsWith("fx")) on.fx = 1;
    if (this.armed || (m === 1 && this.mono) || (m === 2 && this.saveMutes)) on.record = 1;
    if (this.playing) on.play = 1;
    else if (this.paused) on.play = Math.floor(t / 300) % 2;
    else on.stop = 1;
    if (this.playing && (this.position(t) / 4) % 1 < 0.25) on.bpm = 1;
    const arrows = (at: number, last: number) => {
      if (at > 0) on.prev = DIM;
      if (at < last) on.next = DIM;
    };
    const pad = (n: number, b: number) => (on[`pad${n + 1}`] = Math.max(b, on[`pad${n + 1}`] ?? 0));
    for (const k of this.held.keys()) if (PADS.test(k)) on[k] = 1;
    if (this.touch.note !== null) pad((this.touch.note & 7) + 8, 1);
    if (this.held.has("track") || m === 2) {
      arrows(this.showPatterns && !this.held.has("track") ? this.patternPage * 3 : this.bank, 3);
      if (this.held.has("track") || !this.showPatterns) {
        for (let i = 0; i < 16; i++) if (this.has(this.tracks[this.bank * 16 + i] as Track) && !this.tracks[this.bank * 16 + i]?.muted) pad(i, 1);
        if (this.track >> 4 === this.bank) pad(this.track & 15, DIM);
      } else {
        for (const [p, s] of tr.steps) if (s.size && p >> 4 === this.patternPage) pad(p & 15, DIM);
        if (tr.pattern >> 4 === this.patternPage) pad(tr.pattern & 15, 1);
      }
    } else if (this.held.has("seq") || m === 3) {
      arrows(this.sequencePage, 1);
      for (const s of this.sequences.keys()) if (s >> 4 === this.sequencePage) pad(s & 15, DIM);
      if (this.sequence >> 4 === this.sequencePage) pad(this.sequence & 15, 1);
    } else if (m === 1) {
      arrows(this.stepPage, Math.ceil(this.lengthOf(tr) / 16) - 1);
      for (const s of this.steps()) if (s >> 4 === this.stepPage) pad(s & 15, DIM);
      if (this.playing && step >> 4 === this.stepPage) pad(step & 15, 1);
    } else {
      arrows(tr.octave, 9);
      if (this.playing && this.steps().has(step) && !tr.muted) pad(tr.note % 12 >> 1, 1);
    }
    return on;
  }
}
/** For `Machine.word`. */
export type { PanelWord };
