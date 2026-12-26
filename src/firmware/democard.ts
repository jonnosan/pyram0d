/** The demo unit's card as a folder in this computer, so that practising runs the same code as a real card does (cardfolder.ts). In memory only. */
import type { CardPath } from "../contracts.js";
import type { FolderLike } from "./cardfolder.js";

type Files = Map<CardPath, Uint8Array>;
/** The top of the card. Names are told apart as FAT does it: without regard to big and small letters. */
export function folderOf(name: string, files: Files): FolderLike {
  const find = (n: string) => [...files.keys()].find((k) => k.toLowerCase() === `/${n.toLowerCase()}`);
  return {
    name,
    async *keys() {
      yield* new Set([...files.keys()].map((k) => k.split("/")[1] ?? ""));
    },
    async getFileHandle(n, o) {
      const there = find(n) ?? (o?.create ? (`/${n}` as CardPath) : null);
      if (!there) throw new DOMException("There is no such file", "NotFoundError");
      return {
        getFile: async () => {
          const b = files.get(there) ?? new Uint8Array(0);
          return { size: b.length, arrayBuffer: async () => new Uint8Array(b).buffer };
        },
        createWritable: async () => {
          let d = new Uint8Array(0);
          return { write: async (x) => void (d = new Uint8Array(x)), close: async () => void files.set(there, d) };
        },
      };
    },
  };
}
