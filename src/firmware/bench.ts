/** The way somebody is on in the Firmware tab. It lives outside the view, so that ticks and files outlast a change of tab, and it hands the
 *  installer of the unit that is there now to the way: the demo's for the demo's files, the real one for real files. */
import type { App, CardPath, CardService } from "../contracts.js";
import { LIVE_FILE } from "../contracts.js";
import { onePer } from "../files/work.js";
import { makeDemoInstaller, makeInstaller, newJourney } from "./index.js";
import type { Route, Via } from "./guide.js";
import type { Journey } from "./journey.js";

export class Bench {
  journey: Journey | null = null;
  /** it was begun for the demo unit */
  demo = false;
  /** why a way ended by itself */
  said = "";
  private card: CardService | null = null;
  private off: (() => void) | null = null;
  private ears = new Set<() => void>();

  constructor(private readonly app: App) {
    app.subscribe(() => this.follow());
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
  private get isDemo() {
    return this.app.demo !== null || this.app.demoOnly;
  }
  /** Another unit: files of the demo never meet a real one, nor the other way round. */
  private follow() {
    const j = this.journey;
    if (j && this.demo !== this.isDemo) {
      this.leave();
      this.said = this.demo ? "The steps for the demo unit ended with it." : "The steps for your own Pyramid ended when the demo began. Start again when you come back.";
    }
    if (this.app.card !== this.card) {
      this.card = this.app.card;
      this.journey?.otherCard(); // what the owner said was about the card and the unit of before
      this.journey?.useInstaller(this.installer);
    }
    this.tell();
  }
  private get installer() {
    return this.card && (this.demo ? makeDemoInstaller : makeInstaller)(this.card);
  }
  start(route: Route, via: Via) {
    this.leave();
    this.said = "";
    this.demo = this.isDemo;
    this.card = this.app.card;
    const j = newJourney(route, via, this.demo);
    j.useInstaller(this.installer);
    this.off = j.subscribe(() => this.tell());
    this.journey = j;
    this.tell();
  }
  leave() {
    if (this.journey?.running) return;
    this.off?.();
    this.off = this.journey = null;
    this.tell();
  }
  /** The demo's card in a card reader: what the step tells an owner to do. */
  demoPut(name: string) {
    const d = this.app.demo, j = this.journey, file = j?.toSave();
    if (!d || !j || !file) return;
    d.switchOff();
    const old = d.card.get(LIVE_FILE), keep: CardPath = j.wants === "ours" ? "/PyraOs-stock.bin" : "/PyraOs-pyram0d.bin";
    if (old && !d.card.has(keep)) d.card.set(keep, old);
    for (const p of [LIVE_FILE, "/PyraOs (1).bin"] as CardPath[]) d.card.delete(p);
    d.card.set(`/${name}`, file.bytes);
    j.didSave("saved");
    j.look(name, file.bytes);
  }
  async ask() {
    const j = this.journey;
    if (!j) return;
    j.asking();
    const version = await this.app.ask();
    if (this.journey === j) j.answered(version);
  }
}
export const bench = onePer((app) => new Bench(app));
