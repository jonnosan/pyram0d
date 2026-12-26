/** The card of one unit, as jobs: each has the unit to itself from the first question to the memory given back. */
import { CardError, featuresOf, type CardJob, type CardService, type MakeCard, type OpenCard, type Unit } from "../contracts.js";
import { VERSION_AT, VERSION_LEN } from "../map.js";
import { cardError, Files, idle, stateOf } from "./files.js";

class Card implements CardService {
  note: string | null = null;
  constructor(private readonly unit: Unit) {}

  use<T>(why: string, fn: (card: OpenCard) => Promise<T>, o: CardJob = {}): Promise<T> {
    return this.job(why, fn, o);
  }
  private async job<T>(why: string, fn: (card: Files) => Promise<T>, o: CardJob = {}): Promise<T> {
    const { session, memory } = this.unit, notes: string[] = [];
    try {
      if (o.signal?.aborted) throw new CardError("stopped", "Stopped before anything was sent");
      const r = await session.job(why, async (x) => {
        // Memory still lent from a job that ended with a dead line may be of a unit since switched off and on, where the same place belongs to
        // something else: it is never given back late.
        if (memory.heap) memory.forget();
        const version = String.fromCharCode(...(await memory.peek(x, VERSION_AT, VERSION_LEN))).replace(/\0.*$/s, "");
        const can = featuresOf(version);
        if (!can?.card) throw new CardError("no-features", `The firmware on this Pyramid (${version.replace(/[^\x20-\x7e]/g, "?")}) can't work with the card from here`);
        const state = await stateOf(memory, x);
        await idle(memory, x, state, can.freeCard);
        const files = await Files.open(memory, x, state, o, notes, can);
        try {
          return await fn(files);
        } finally {
          await files.end();
        }
      });
      this.note = notes.length ? join(notes) : null;
      return r;
    } catch (e) {
      const c = cardError(e);
      if (c instanceof CardError && c.left.length) notes.unshift(`Look at these on the card: ${c.left.join(", ")}.`);
      if (notes.length) this.note = join([...(this.note ? [this.note] : []), ...notes]);
      throw c;
    }
  }

  projects(o?: CardJob) {
    return this.job("Reading the list of projects", (c) => c.projects(), o);
  }
  getProject(name: string, o?: CardJob) {
    return this.job(`Reading the project ${name}`, (c) => c.getProject(name), o);
  }
  putProject(name: string, files: ReadonlyMap<string, Uint8Array>, o?: CardJob) {
    return this.job(`Writing the project ${name}`, (c) => c.putProject(name, files), o);
  }
  removeProject(name: string, was: ReadonlyMap<string, Uint8Array>, o?: CardJob) {
    return this.job(`Removing the project ${name}`, (c) => c.removeProject(name, was), o);
  }
  backUp(each: Parameters<CardService["backUp"]>[0], o?: CardJob) {
    return this.job("Backing up the card", (c) => c.backUp(each), o);
  }
}
const join = (notes: readonly string[]) => [...new Set(notes)].join(" ");

export const cardService: MakeCard = (unit) => new Card(unit);
