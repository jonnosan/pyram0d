/** The page's one source of truth: which unit there is, its card, the open tab, and what to say. The parts are joined here (contracts.ts, `App`). */
import { guardJobs } from "../kit/src/core/guards.js";
import type { Log } from "../kit/src/core/log.js";
import { MidiPorts, midiSupport, requestMidi, type MidiAccessLike, type MidiSupport } from "../kit/src/core/midi.js";
import { sleep } from "../kit/src/core/timer.js";
import { cardService } from "./card/index.js";
import type { App, CardService, Demo, DemoOptions, Tab, Unit } from "./contracts.js";
import { makeDemo } from "./demo/index.js";
import { isTraffic } from "./files/traffic.js";
import { makeUnit, unitOn } from "./unit/index.js";
import { pageLine } from "./unit/meaning.js";

interface Locks {
  request(name: string, o: { ifAvailable: true }, fn: (lock: unknown) => Promise<unknown>): Promise<unknown>;
}
export interface ModelOptions {
  request?: () => Promise<MidiAccessLike>;
  support?: MidiSupport;
  /** the browser's small store; null: it has none, and nothing is remembered */ store?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** null: a browser without locks; two tabs can't see each other then */ locks?: Locks | null;
  demoOnly?: boolean;
}
/** What this page keeps in the browser: the names of the two ports, and a card job that was going on. Until the tab is closed also how far
 *  somebody was in the firmware steps (firmware/kept.ts). Nothing else; Help says so under Privacy. */
export const KEEPS = { input: "pyram0d.input", output: "pyram0d.output", job: "pyram0d.job" } as const;
const NO_MIDI = {
  safari: "Safari has no MIDI for web pages. The demo unit works here; for your own Pyramid use Chrome or Edge.",
  "no-webmidi": "This browser has no MIDI for web pages. The demo unit works here; for your own Pyramid use Chrome or Edge.",
  insecure: "The browser gives MIDI only to a page opened by its https address. The demo unit works here.",
} as const;
export const noMidi = (s: MidiSupport) => (s.ok ? null : NO_MIDI[s.reason]);
const store = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // switched off by the visitor
  }
};
const locks = () => (globalThis.navigator as unknown as { locks?: Locks } | undefined)?.locks ?? null;

export class Model implements App {
  unit: Unit | null = null;
  card: CardService | null = null;
  demo: Demo | null = null;
  ports: MidiPorts | null = null;
  tab: Tab = "Start";
  part = "";
  message = "";
  answered = false;
  silentSince: number | null = null;
  log: Log | null = null;
  unfinished: string | null = null;
  readonly support: MidiSupport;
  readonly demoOnly: boolean;
  private readonly ears = new Set<() => void>();
  private offs: (() => void)[] = [];
  private unlock: (() => void) | null = null;
  private opening = false;

  constructor(private readonly o: ModelOptions = {}) {
    this.support = o.support ?? midiSupport();
    this.demoOnly = o.demoOnly ?? false;
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
  private say(text: string) {
    this.message = text;
    if (this.log) pageLine(this.log, text);
    this.tell();
  }
  go(tab: Tab, part = "") {
    this.tab = tab;
    this.part = part;
    this.message = "";
    this.tell();
  }
  /** Why the unit can't be let go of just now. */
  private get working() {
    return this.unit?.session.busy.holds("job") ?? null;
  }

  // ---------------------------------------------------------------- a unit comes and goes
  private attach(unit: Unit) {
    this.unit = unit;
    this.card = cardService(unit);
    this.log = unit.log;
    this.answered = false;
    this.silentSince = performance.now();
    const busy = unit.session.busy;
    this.offs.push(
      guardJobs(unit.session),
      unit.on("info", () => {
        this.answered ||= !!unit.info;
        this.tell();
      }),
      unit.on("state", () => this.tell()),
      unit.on("link", () => {
        this.silentSince = unit.session.status.phase === "ready" ? null : (this.silentSince ?? performance.now());
        this.tell();
      }),
    );
    if (unit.kind === "real") {
      this.unfinished = this.remember(KEEPS.job);
      // stays behind only when the tab goes while it runs: a job that fails ends too, and says itself what it left
      this.offs.push(busy.subscribe(() => {
        const job = busy.holds("job");
        // sending and catching SysEx is the unit's own work: at the next connection it says itself how that stands (traffic.ts)
        if (job && !isTraffic(job)) this.keep(KEEPS.job, job);
        else if (!this.unfinished) this.keep(KEEPS.job, null);
      }));
    }
    this.tell();
    void unit.connect().then((i) => i.features && this.tab === "Start" && this.unit === unit && this.go("Panel"), () => undefined);
  }
  startDemo(o: DemoOptions = {}) {
    if (this.working) return this.say(`Wait until this has ended: ${this.working}.`);
    void this.disconnect();
    const demo = makeDemo(o);
    this.demo = demo;
    demo.start();
    this.offs.push(demo.onChange(() => this.tell()));
    this.message = "";
    this.attach(makeUnit(demo, { kind: "demo" }));
    if (demo.firmware !== "original") this.go("Panel");
  }
  async connect() {
    if (this.demoOnly) return this.say("This file holds only the demo unit. For your own Pyramid open the page itself.");
    const no = noMidi(this.support);
    if (no) return this.say(no);
    if (this.ports || this.opening) return this.go("Start");
    if (this.working) return this.say(`Wait until this has ended: ${this.working}.`);
    this.opening = true;
    try {
      await this.disconnect();
      if (!(await this.take())) return this.say("Another tab of this page is using the Pyramid. Disconnect it there, or close that tab, and connect again.");
      const access = await (this.o.request ?? requestMidi)();
      const ports = (this.ports = new MidiPorts(access, { input: this.remember(KEEPS.input) ?? "", output: this.remember(KEEPS.output) ?? "" }));
      this.message = "";
      this.offs.push(ports.watch(() => {
        if (ports.link === "open") {
          this.keep(KEEPS.input, ports.chosen.input?.name ?? null);
          this.keep(KEEPS.output, ports.chosen.output?.name ?? null);
          if (!this.unit) return this.attach(unitOn(ports));
        }
        this.tell();
      }));
      this.tell();
    } catch {
      this.letGo();
      this.say("The browser didn't give this page MIDI. Click the sign beside the address, allow MIDI devices with SysEx, and connect again.");
    } finally {
      this.opening = false;
    }
  }
  async disconnect() {
    const { unit, ports } = this;
    for (const off of this.offs.splice(0)) off();
    this.unit = this.card = this.demo = this.ports = this.unfinished = this.silentSince = null;
    this.tell();
    await unit?.close(); // lets go of every key first, then closes the port under it
    ports?.close();
    this.letGo();
  }
  async ask() {
    const unit = this.unit, until = performance.now() + 5000;
    if (!unit) return null;
    if (this.working) return unit.info?.version ?? null;
    for (;;) {
      if (unit.session.status.phase !== "unplugged") unit.session.recheck();
      try {
        return (await unit.connect()).version;
      } catch {
        if (this.unit !== unit || performance.now() > until) return null;
        await sleep(400);
      }
    }
  }

  // ---------------------------------------------------------------- one tab at a time
  /** Before anything is sent. The kit's `holdUnit` takes a session that is there already, and that one would have asked the unit by then. */
  private async take(): Promise<boolean> {
    const l = this.o.locks === undefined ? locks() : this.o.locks;
    if (!l) return true;
    const once = () => new Promise<boolean>((said) => {
      void l.request("pyram0d-unit", { ifAvailable: true }, (lock) => {
        if (!lock) return (said(false), Promise.resolve());
        return new Promise<void>((free) => {
          this.unlock = free;
          said(true);
        });
      }).catch(() => said(true));
    });
    if (await once()) return true;
    await sleep(500); // that tab may just be closing
    return once();
  }
  private letGo() {
    this.unlock?.();
    this.unlock = null;
  }

  // ---------------------------------------------------------------- what the browser keeps
  private remember(key: string): string | null {
    try {
      return (this.o.store === undefined ? store() : this.o.store)?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  private keep(key: string, value: string | null) {
    try {
      const s = this.o.store === undefined ? store() : this.o.store;
      if (value === null) s?.removeItem(key);
      else s?.setItem(key, value);
    } catch {
      // full, or switched off: it is only not remembered
    }
  }
  seenUnfinished() {
    this.unfinished = null;
    this.keep(KEEPS.job, null);
    this.tell();
  }
}
