/** Part D: getting our firmware on, and going back. */
import type { MakeInstaller } from "../contracts.js";
import { demoPatch, demoPatcher } from "./demo.js";
import { Journey } from "./journey.js";
import { makeInstallerWith } from "./installer.js";
import { patcher, patches } from "./patcher.js";
import type { Route, Via } from "./guide.js";

export { patcher, patches, sha256, FirmwareError } from "./patcher.js";
/** For a real unit: takes only Squarp's 4.03 and our own images. */
export const makeInstaller: MakeInstaller = makeInstallerWith(patcher);
/** For the demo unit: takes only the demo's made-up files. */
export const makeDemoInstaller: MakeInstaller = makeInstallerWith(demoPatcher);
export { demoPatch, demoPatcher, demoPatches, demoStock } from "./demo.js";
export * from "./guide.js";
export { putInFolder, type FolderLike, type OnCard } from "./cardfolder.js";
export type { Kept } from "./kept.js";
export { Journey, waysFor, type FileState, type Heard, type LookedAt, type PutState, type Shows, type Verdict } from "./journey.js";

/** `demo`: the files are the demo's (`demoStock()` is what "Choose PyraOs.bin" gives there), else the real ones. */
export const newJourney = (route: Route, via: Via, demo: boolean) =>
  new Journey(route, via, demo ? { patcher: demoPatcher, patch: demoPatch } : { patcher, patch: patches[patches.length - 1]! });
