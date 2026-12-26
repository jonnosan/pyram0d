/** A new PyraOs.bin on the card over USB, the old one kept. It flashes nothing: the unit does that when it is switched on with the big
 *  encoder held, and it takes whatever PyraOs.bin it finds. So the new file goes on under a name the unit doesn't look for, is read
 *  back whole, and only then two renames put it in place. At every moment a whole file is there under one of the three names.
 *  The order of steps is that of a tool that has done this on a unit; this code itself hasn't been near one.
 *
 *  Where on the card the file lies matters as much as what is in it. The part of the unit that takes it at power-on works places out in 32 bits,
 *  whatever firmware is on: past the first 4 GB it reads other bytes, and it doesn't check them. So the room is looked at before anything is
 *  changed, and the file is called good only when every cluster of it was seen to lie before that place (card/place.ts). */
import { CardError, LIVE_FILE, NEW_FILE, type CardEntry, type CardJob, type CardPath, type CardService, type Installer, type OpenCard, type Patcher } from "../contracts.js";
import { LAY_OUT_ANEW, LAY_OUT_STOCK, tooMuch } from "../card/files.js";
import { FirmwareError } from "./patcher.js";

const KEEP = /^\/[A-Za-z0-9][A-Za-z0-9_-]{0,31}(\.[A-Za-z0-9]{1,3})?$/;
const named = (path: string) => path.slice(1);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The card doesn't tell big letters from small ones. */
const find = (all: readonly CardEntry[], path: string) => all.find((e) => e.name.toLowerCase() === named(path).toLowerCase());

/** The nth name for the file that was there: PyraOs-old.bin, PyraOs-old2.bin, ... */
export const keepName = (n: number): CardPath => `/PyraOs-old${n > 1 ? n : ""}.bin`;

export function makeInstallerWith(who: Patcher): (card: CardService) => Installer {
  return (service) => ({
    async putOnCard(given, keepAs, o: CardJob = {}) {
      const image = new Uint8Array(given);
      const kind = (await who.identify(image)).is;
      if (kind === "other") throw new FirmwareError("That isn't a firmware file this page knows: nothing was put on the card");
      if (!KEEP.test(keepAs) || [LIVE_FILE, NEW_FILE].some((n) => n.toLowerCase() === keepAs.toLowerCase())) throw new CardError("bad-name", `The old file can't be kept as ${named(keepAs)}`);

      // Stopping is for before the renames. Between the two of them there is no PyraOs.bin, so there it has to wait.
      const inner = new AbortController();
      let swapping = false;
      const stop = () => {
        if (!swapping) inner.abort();
      };
      if (o.signal?.aborted) throw new CardError("stopped", "Stopped before anything was sent");
      o.signal?.addEventListener("abort", stop);
      try {
        await service.use("Putting the firmware file on the card", (card) => install(card, image, kind === "stock", keepAs, () => {
          if (inner.signal.aborted) throw new CardError("stopped", `Stopped. PyraOs.bin on the card is as it was; the new file is there as ${named(NEW_FILE)}. Start again to go on.`, [named(NEW_FILE)]);
          swapping = true;
        }, () => o.progress?.({ doing: "Waiting: stop the Pyramid, close SAVE/LOAD on it with LIVE, and set SYNC STOP to MUTE CLOCK if it sends clock while stopped. Then the page puts the new file in place", done: 0, total: null })), { ...o, signal: inner.signal });
      } finally {
        o.signal?.removeEventListener("abort", stop);
      }
    },
  });
}

/** `there`: the card's list said it is there. By length first, which saves a minute when it is another one. */
const holds = async (card: OpenCard, path: CardPath, there: CardEntry, image: Uint8Array) => there.size === image.length && same(await card.get(path), image);

const tooFar = (what: string, then: string) => new CardError("large-card", `${what} past the first 4 GB of the card. What takes the file at power-on can't read there, and would read something else. ${then}`);

async function install(card: OpenCard, image: Uint8Array, stock: boolean, keepAs: CardPath, commit: () => void, waiting: () => void) {
  const anew = stock ? LAY_OUT_STOCK : LAY_OUT_ANEW;
  // Squarp's firmware loses its way past 4 GB in everything it does: going back must not lead there. How much there is doesn't tell where it lies.
  if (stock) {
    const much = tooMuch(await card.used());
    if (much) throw much;
    if (!(await card.nothingPast())) throw new CardError("large-card", `Something on the card lies past its first 4 GB: a project, a folder, or a piece of a file from when the card was fuller. Squarp's firmware would read and write it in the wrong place, over the start of the card. Nothing was changed. ${anew}. Then start again.`);
  }
  const all = await card.list("/");
  const [live, fresh, kept] = [find(all, LIVE_FILE), find(all, NEW_FILE), find(all, keepAs)];
  for (const e of [live, fresh]) if (e?.folder) throw new CardError("exists", `${e.name} on the card is a folder. Take it off with a card reader.`, [e.name]);
  // done before: a second try after a lost answer. In the wrong place it is only an old file, and a new one goes on beside it.
  if (live && (await holds(card, LIVE_FILE, live, image)) && (await card.low(LIVE_FILE))) return;
  if (live && kept) throw new CardError("exists", `${named(keepAs)} is on the card already: the old file needs another name. Nothing was changed.`);

  // without a PyraOs.bin the change was cut between the two renames: then it is ended first, wherever the file lies
  if (!(fresh && (await holds(card, NEW_FILE, fresh, image)) && (!live || (await card.low(NEW_FILE))))) {
    if (fresh) {
      if (!live) throw new CardError("changed", `The card has no PyraOs.bin, and ${named(NEW_FILE)} is not the file you chose. Choose the file you began with, or put the card in a computer.`, [named(NEW_FILE)]);
      const old = await card.get(NEW_FILE);
      // A rename cut short can leave one file under two names. Taking one away would then free the other's place on the card.
      if (await holds(card, LIVE_FILE, live, old)) throw new CardError("changed", `${named(NEW_FILE)} and PyraOs.bin on the card are the same, and may be one file under two names. Nothing was changed. Put the card in a computer: copy everything off, format it (FAT32) and copy it back.`, [named(NEW_FILE)]);
      await roomFor(card, image, [keepAs, LIVE_FILE], anew); // its own name is there: what goes makes room for it
      await card.remove(NEW_FILE, old); // only this page makes that name: what an earlier try left
    } else await roomFor(card, image, [NEW_FILE, keepAs, LIVE_FILE], anew);
    await card.put(NEW_FILE, image); // reads it back whole, or takes it away again
    if (!(await card.low(NEW_FILE))) {
      await card.remove(NEW_FILE, image);
      throw tooFar("The new file came to lie", `It was taken off again, and PyraOs.bin is as it was. ${anew}. Then start again.`);
    }
  }
  // the two renames may make the root longer, or find it full: nothing may stop the second one for want of room
  if (live) {
    const beside = `PyraOs.bin is as it was; the new file is beside it as ${named(NEW_FILE)}`;
    const fits = await card.room(0, [named(keepAs), named(LIVE_FILE)]).catch((e: unknown) => {
      // the new file is on the card by now, perhaps in the very gap the old one's name needs
      if (e instanceof CardError && e.fault === "full") throw new CardError("full", `The card's first folder is full: the old file's new name doesn't fit. ${beside}. Take some projects off the card, then start again to go on.`, [named(NEW_FILE)]);
      throw e;
    });
    if (!fits) throw tooFar("The Pyramid would put the card's longer list, or a part of it,", `${beside}. ${anew}. Then start again.`);
  }
  commit();
  const why = await swap(card, !!live, keepAs, waiting);

  let after: CardEntry[], done: boolean, low = false;
  try {
    after = await card.list("/");
    const now = find(after, LIVE_FILE);
    done = !!now && (await holds(card, LIVE_FILE, now, image));
    low = done && (await card.low(LIVE_FILE));
  } catch (e) {
    throw new CardError("lost", `The new file was put in place, but couldn't be read again. Start again to check it, and don't switch on with the encoder held before that. (${words(e)})`, [named(LIVE_FILE)]);
  }
  if (low) return;
  if (done) throw tooFar("PyraOs.bin on the card is the new file, whole, but it lies", `Don't switch on with the encoder held. Start again: the page puts it on once more, in a better place if there is one. If there is none: ${anew.replace(/^C/, "c")}.`);
  if (find(after, NEW_FILE)) {
    const twice = live && find(after, keepAs) ? ` PyraOs.bin and ${named(keepAs)} may be one file under two names: delete neither before the card has been copied and formatted.` : "";
    throw new CardError("disk", `The change was not made: PyraOs.bin on the card is the old file, ${named(NEW_FILE)} the new one, whole. Start again to go on.${twice}${why ? ` (${words(why)})` : ""}`, [named(NEW_FILE)]);
  }
  throw new CardError("not-whole", `PyraOs.bin doesn't read back right: don't switch on with the encoder held. ${live ? `${named(keepAs)} is the old file.` : ""}`.trim(), [named(LIVE_FILE)]);
}

async function roomFor(card: OpenCard, image: Uint8Array, names: readonly CardPath[], anew: string) {
  if (!(await card.room(image.length, names.map(named)))) throw tooFar("The Pyramid would put the new file, or a part of it,", `Nothing was changed. ${anew}. Then start again.`);
}

/** keepAs <- PyraOs.bin <- PyraOs.new. If a rename fails, looks at what is there and goes on, so that there is a PyraOs.bin if the unit still
 *  answers. Gives what went wrong, or undefined; the caller reads the file in any case. */
async function swap(card: OpenCard, hadLive: boolean, keepAs: CardPath, waiting: () => void): Promise<unknown> {
  let first: unknown;
  try {
    if (hadLive) await card.rename(LIVE_FILE, keepAs);
    await card.rename(NEW_FILE, LIVE_FILE);
    return undefined;
  } catch (e) {
    first = e;
  }
  let last = first;
  for (let i = 0, waits = 0; i < 4; i++) {
    try {
      const all = await card.list("/");
      if (find(all, LIVE_FILE)) return first;
      if (!find(all, NEW_FILE)) break;
      await card.rename(NEW_FILE, LIVE_FILE);
    } catch (e) {
      // look again: the rename may have been done with only its answer lost
      last = e;
      // Somebody pressed PLAY between the two renames: PyraOs.bin may be missing just now, so wait for them, up to a minute.
      if (e instanceof CardError && (e.fault === "playing" || e.fault === "project-screen") && waits++ < 60) {
        i--;
        waiting();
        await new Promise((ok) => setTimeout(ok, 1000));
      }
    }
  }
  throw new CardError("lost", `It stopped in the middle of the change. Start again to go on. Or put the card in a computer: if PyraOs.bin is missing, rename ${named(NEW_FILE)} (the new file, whole)${hadLive ? ` or ${named(keepAs)} (the old one)` : ""} to PyraOs.bin. (${words(last)})`, hadLive ? [named(NEW_FILE), named(keepAs)] : [named(NEW_FILE)]);
}
