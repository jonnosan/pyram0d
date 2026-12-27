/** The Pyramid's card in this computer, as a folder that the owner chose: the kit's work (nothing on the card is lost by it, nothing is ever deleted,
 *  and there is no half PyraOs.bin), with the names and sizes that are the Pyramid's. */
import { pickFolder as pick, putInFolder as put, type CardFile, type CardRules, type FolderLike, type OnCard } from "jtx-panel-kit/install/cardfolder";

export { canPickFolder, type CardFile, type CardRules, type FolderLike, type OnCard } from "jtx-panel-kit/install/cardfolder";
export const LIVE = "PyraOs.bin";
const RULES: CardRules = {
  live: LIVE,
  /** more than any PyraOs.bin */
  largest: 4_000_000,
  inside: /^(PYRA_.*|BACKUP|SYX)$/i,
  ours: /^PyraOs/i,
  room: "2 MB",
};

/** Puts these on the card. The first is PyraOs.bin, what the Pyramid takes; the others are to be kept beside it. `keep`: the name for a PyraOs.bin
 *  that is there and is none of them. `sure`: the owner has said that this folder is the card. */
export const putInFolder = (dir: FolderLike, files: readonly [CardFile, ...CardFile[]], keep: string, sure = false): Promise<OnCard> => put(dir, files, keep, RULES, sure);
/** Asks for the card, straight from a click. Null: the visitor changed their mind. */
export const pickFolder = () => pick("pyramid-card");
