/** The page's one source of truth: which unit there is, its card, the open tab, and what to say. The parts are joined here (contracts.ts, `App`).
 *  Connecting, following the ports, one tab at a time and letting go are the kit's `Link`; a unit is there for the views from the moment the
 *  ports are open and it is this tab's. */
import { Link } from "jtx-panel-kit/core/link";
import type { Log } from "jtx-panel-kit/core/log";
import { midiSupport, requestMidi, type MidiAccessLike, type MidiSupport } from "jtx-panel-kit/core/midi";
import type { Session } from "jtx-panel-kit/core/session";
import { keep, kept } from "jtx-panel-kit/core/store";
import { sleep } from "jtx-panel-kit/core/timer";
import { cardService } from "./card/index.js";
import type { App, CardService, Demo, DemoOptions, Tab, Unit } from "./contracts.js";
import { makeDemo } from "./demo/index.js";
import { isTraffic } from "./files/traffic.js";
import { sessionOn, unitLog, unitOver, type Lent } from "./unit/index.js";
import { pageLine } from "./unit/meaning.js";

export interface ModelOptions {
  request?: () => Promise<MidiAccessLike>;
  support?: MidiSupport;
  /** where a card job is remembered, if not in the browser's small store; null: nowhere */ store?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  demoOnly?: boolean;
}
/** What this page keeps in the browser: the names of the two ports (the kit does), and a card job that was going on. A tab that asks another one
 *  for the unit leaves a line that says when. Until the tab is closed also how far somebody was in the firmware steps (firmware/kept.ts).
 *  Nothing else; Help says so under Privacy. */
export const KEEPS = { ports: "pyram0d.ports", job: "pyram0d.job" } as const;
/** The page before this one kept the names one by one. They are read once and left alone: it may still be in use at the same address. */
const BEFORE = { input: "pyram0d.input", output: "pyram0d.output" } as const;
/** One tab at a time, those of the page before this one too: it takes the same lock. */
const NAME = "pyram0d-unit";
const NO_MIDI = {
  safari: "Safari has no MIDI for web pages. The demo unit works here; for your own Pyramid use Chrome or Edge.",
  "no-webmidi": "This browser has no MIDI for web pages. The demo unit works here; for your own Pyramid use Chrome or Edge.",
  insecure: "The browser gives MIDI only to a page opened by its https address. The demo unit works here.",
} as const;
export const noMidi = (s: MidiSupport) => (s.ok ? null : NO_MIDI[s.reason]);
const DENIED = "The browser didn't give this page MIDI. Click the sign beside the address, allow MIDI devices with SysEx, and connect again.";

export class Model implements App {
  unit: Unit | null = null;
  card: CardService | null = null;
  tab: Tab = "Start";
  part = "";
  message = "";
  answered = false;
  silentSince: number | null = null;
  unfinished: string | null = null;
  readonly support: MidiSupport;
  readonly demoOnly: boolean;
  readonly link: Link;
  /** what `unit` is, until the link has ended it: it goes from the page's sight a moment earlier */
  private live: Lent | null = null;
  private readonly lines = unitLog(() => this.live);
  private logged = false;
  /** it is on its way out: nothing of it is shown any more */
  private leaving = false;
  /** the browser said no to MIDI just now */
  private denied = false;
  private heard = "";
  private readonly ears = new Set<() => void>();

  constructor(private readonly o: ModelOptions = {}) {
    this.support = o.support ?? midiSupport();
    this.demoOnly = o.demoOnly ?? false;
    this.link = new Link({
      name: NAME, log: this.lines, remember: KEEPS.ports,
      saySeconds: 86_400, // what it says stays until the tab is changed, or there is something newer
      session: (port) => sessionOn(port),
      begin: (s) => this.begin(s),
      end: () => {
        this.live?.leave();
        this.hide();
      },
      last: () => this.live?.lastWords(),
    }, () => (o.request ?? requestMidi)().catch((e: unknown) => {
      this.denied = true;
      throw e;
    }));
    this.link.on(() => this.linked());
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
  get demo() {
    return this.leaving ? null : (this.link.demo as Demo | null);
  }
  get ports() {
    return this.leaving ? null : this.link.ports;
  }
  get log(): Log | null {
    return this.logged ? this.lines : null;
  }
  /** Why the unit can't be let go of just now. */
  private get working() {
    return this.unit?.session.busy.holds("job") ?? null;
  }

  // ---------------------------------------------------------------- a unit comes and goes
  private linked() {
    if (this.link.mode === "none") this.leaving = false;
    const { message } = this.link;
    if (message === this.heard) return this.tell();
    this.heard = message;
    this.say(message && this.denied ? DENIED : message);
  }
  /** The session is this tab's. The unit on it is there once the ports are open: before that there is nothing to ask. */
  private begin(session: Session): () => void {
    const offs: (() => void)[] = [], { demo, ports } = this.link;
    this.message = "";
    let over = false;
    const open = () => {
      if (over || this.live || (ports && ports.link !== "open")) return;
      this.attach((this.live = unitOver(session, this.lines, { kind: ports ? "real" : "demo" })), offs);
    };
    if (demo) offs.push((demo as Demo).onChange(() => this.tell()));
    if (ports) offs.push(ports.watch(() => queueMicrotask(open))); // once the link has told the session of it too, or nothing would go out yet
    open();
    return () => {
      over = true;
      for (const off of offs) off();
      this.live?.gone();
      this.live = null;
    };
  }
  private attach(unit: Unit, offs: (() => void)[]) {
    this.unit = unit;
    this.card = cardService(unit);
    this.lines.clear(); // it holds the last connection until here
    this.logged = true;
    this.answered = false;
    this.silentSince = performance.now();
    const busy = unit.session.busy;
    offs.push(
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
    this.unfinished = null;
    if (unit.kind === "real") {
      this.unfinished = this.remembered();
      // stays behind only when the tab goes while it runs: a job that fails ends too, and says itself what it left
      offs.push(busy.subscribe(() => {
        const job = busy.holds("job");
        // sending and catching SysEx is the unit's own work: at the next connection it says itself how that stands (traffic.ts)
        // words that nobody has seen to yet aren't lost to a job that goes well
        const before = this.unfinished;
        this.remember(job && !isTraffic(job) ? (before ? `${before}; after that: ${job}` : job) : before);
      }));
    }
    this.tell();
    void unit.connect().then((i) => i.features && this.tab === "Start" && this.unit === unit && this.go("Panel"), () => undefined);
  }
  /** Out of the page's sight at once, though the last messages may still be on their way. */
  private hide() {
    this.leaving = true;
    this.unit = this.card = this.silentSince = null; // `unfinished` stays until it was seen: while it stands, nothing takes the note out of the store
    this.tell();
  }
  startDemo(o: DemoOptions = {}) {
    if (this.working) return this.say(`Wait until this has ended: ${this.working}.`);
    this.message = "";
    const demo = makeDemo(o);
    if (this.link.startDemo(demo) && demo.firmware !== "original") this.go("Panel");
  }
  async connect() {
    if (this.demoOnly) return this.say("This file holds only the demo unit. For your own Pyramid open the page itself.");
    const no = noMidi(this.support);
    if (no) return this.say(no);
    if (this.ports) return this.go("Start");
    if (this.working) return this.say(`Wait until this has ended: ${this.working}.`);
    this.denied = false;
    this.message = "";
    this.link.say(""); // the same words may be needed again
    this.portsOfBefore();
    await this.link.connect();
  }
  async disconnect() {
    this.hide();
    await this.link.disconnect();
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

  // ---------------------------------------------------------------- what the browser keeps
  private portsOfBefore() {
    if (kept(KEEPS.ports) !== null) return;
    const input = kept(BEFORE.input), output = kept(BEFORE.output);
    if (input || output) keep(KEEPS.ports, JSON.stringify({ ...(input ? { input } : {}), ...(output ? { output } : {}) }));
  }
  private remembered(): string | null {
    const { store } = this.o;
    return store === undefined ? kept(KEEPS.job) : (store?.getItem(KEEPS.job) ?? null);
  }
  private remember(job: string | null) {
    const { store } = this.o;
    if (store === undefined) keep(KEEPS.job, job);
    else if (job === null) store?.removeItem(KEEPS.job);
    else store?.setItem(KEEPS.job, job);
  }
  seenUnfinished() {
    this.unfinished = null;
    this.remember(null);
    this.tell();
  }
}
