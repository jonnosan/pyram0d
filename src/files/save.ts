/** Giving the visitor a file: the kit's (files/save). */
import { keepFile as keep, saveFile } from "jtx-panel-kit/files/save";

export { saveFile };
/** "saved": written where the visitor chose, and closed. "given": handed to the browser as a download, and nobody here knows more. "no": the
 *  visitor changed their mind. */
export type Given = "saved" | "given" | "no";
export type Keep = (name: string, bytes: Uint8Array) => Promise<Given>;
/** For a file that matters. Call it straight from a click. Where the kit says "failed" (the place they chose didn't take it), the file is given as a
 *  download, and whoever called asks the visitor to look for it there. The firmware's steps use the kit's own, and say it. */
export const keepFile: Keep = async (name, bytes) => {
  const copy = new Uint8Array(bytes), how = await keep(name, copy);
  if (how !== "failed") return how;
  saveFile(name, copy);
  return "given";
};
