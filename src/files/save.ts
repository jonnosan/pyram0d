/** Giving the visitor a file: the kit's (files/save). */
import { keepFile as keep, saveFile } from "jtx-panel-kit/files/save";

export { saveFile };
/** "saved": written where the visitor chose, and closed. "given": handed to the browser as a download, and nobody here knows more. "instead": the
 *  same, since the place they chose didn't take it: what lies there may be cut short. "no": the visitor changed their mind. */
export type Given = "saved" | "given" | "instead" | "no";
/** Before the question whether it is in the downloads. */
export const NOT_THERE = (name: string) => `${name} couldn't be written where you chose: what lies there now may be empty or cut short. Don't use it. The page gave it to the browser as a download instead.`;
export type Keep = (name: string, bytes: Uint8Array) => Promise<Given>;
/** For a file that matters. Call it straight from a click. Where the kit says "failed" (the place they chose didn't take it), the file is given as a
 *  download, and whoever called says so. */
export const keepFile: Keep = async (name, bytes) => {
  const copy = new Uint8Array(bytes), how = await keep(name, copy);
  if (how !== "failed") return how;
  saveFile(name, copy);
  return "instead";
};
