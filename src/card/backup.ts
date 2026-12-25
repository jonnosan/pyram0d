/** Projects as files on the computer: one project or the whole card as a zip, and projects found in a zip or in files somebody picked. */
import type { CardJob, CardService, Project } from "../contracts.js";
import { FOLDER } from "./names.js";
import { unzip, Zip } from "./zip.js";

/** `PYRA_NAME/...`, as it is on the card. */
export function zipProject(name: string, files: Project, when?: Date): Uint8Array<ArrayBuffer> {
  const z = new Zip(when);
  for (const [f, d] of files) z.add(`${FOLDER}${name}/${f}`, d);
  return z.bytes();
}
/** The whole card. If it fails or is stopped there is no zip: half a backup that looks whole is worse than none. */
export async function zipCard(card: CardService, o?: CardJob, when?: Date): Promise<Uint8Array<ArrayBuffer>[]> {
  const z = new Zip(when);
  await card.backUp((path, d) => z.add(path.slice(1), d), o);
  return z.parts();
}

export interface Found {
  /** by its folder's name, without `PYRA_`; "" when the files lay in no folder */ name: string;
  files: Project;
}
/** What computers add to folders and zips by themselves. */
const LITTER = /(^|\/)(__MACOSX(\/|$)|\.|Thumbs\.db$|desktop\.ini$)/i;
/** The projects in some files (name with folders -> bytes): every folder that has a core.pyr. `rest`: files that belong to none. */
export function projectsIn(files: ReadonlyMap<string, Uint8Array>): { projects: Found[]; rest: string[] } {
  const all = [...files].filter(([n]) => !LITTER.test(n)), rest: string[] = [], by = new Map<string, Map<string, Uint8Array>>();
  const cut = (n: string) => [n.slice(0, n.lastIndexOf("/") + 1), n.slice(n.lastIndexOf("/") + 1)] as const;
  for (const [n] of all) if (cut(n)[1].toLowerCase() === "core.pyr") by.set(cut(n)[0], new Map());
  for (const [n, d] of all) {
    const [folder, f] = cut(n), p = by.get(folder);
    if (p) p.set(f.toLowerCase() === "core.pyr" ? "core.pyr" : f, d);
    else rest.push(n);
  }
  return { projects: [...by].map(([folder, p]) => ({ name: (folder.split("/").at(-2) ?? "").replace(/^PYRA_/i, ""), files: p })), rest };
}
export const projectsInZip = async (zip: Uint8Array) => projectsIn(await unzip(zip));
