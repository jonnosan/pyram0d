/** What the Pyramid itself makes of definition files, step by step as PyraOS 4.03 does it (read from its code; the names it ends up with were
 *  seen on a unit). The page compares this with what a file means, so its warnings are about what would really happen.
 *
 *  The parts that surprise people:
 *  - a line is read 29 bytes at a time: what is left of a longer one is taken for a line of its own;
 *  - NAME, CHANNEL and OUTPUT count by their first three letters, in capitals, small letters or Like This, and only at the start of the line;
 *  - OUT looks at one letter right after the colon: a space there means output A;
 *  - any other line with a colon in its 2nd to 5th place names a controller or, if it starts with N, a note; no number means 0;
 *  - a name is taken as it stands, 8 characters (4 for a note), the line's end included;
 *  - lines before a file's first NAME go to the last instrument of the file before. */
export const PLACES = 16;
export const LINE = 29;
export interface AsRead {
  /** up to 8 characters, with whatever is in them */ name: string;
  out: "A" | "B" | "USB" | null;
  /** 0: every other channel; null: no CHANNEL line */ channel: number | null;
  controls: Map<number, string>;
  notes: Map<number, string>;
}

/** C's atoi, then one byte of it. */
const byteOf = (s: string) => {
  const n = Number(/^[ \t-\r]*([+-]?\d+)/.exec(s)?.[1] ?? 0);
  return ((n % 256) + 256) % 256;
};
const starts = (key: string, words: readonly string[]) => words.includes(key.slice(0, 3));

/** `files` in the card's order. Never more than 16 files or 16 instruments. */
export function unitReads(files: readonly Uint8Array[]): AsRead[] {
  const got: AsRead[] = [];
  let seen = 0;
  for (const d of files.slice(0, PLACES)) {
    let at = 0;
    while (at < d.length && seen <= PLACES) {
      const nl = d.indexOf(10, at);
      const end = Math.min(nl < 0 ? d.length : nl + 1, at + LINE);
      let line = "";
      for (let i = at; i < end && d[i] !== 0; i++) line += String.fromCharCode(d[i] ?? 0);
      at = end;
      if (!line) break; // a zero byte at the start of a line ends the file
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const key = line.slice(0, colon), value = line.slice(colon + 1);
      if (starts(key, ["NAM", "nam", "Nam"])) {
        if (++seen <= PLACES) got.push({ name: value.slice(0, 8), out: null, channel: null, controls: new Map(), notes: new Map() });
        continue;
      }
      const it = got[got.length - 1];
      if (!it) continue;
      if (starts(key, ["CHA", "cha", "Cha"])) {
        const n = byteOf(value.slice(0, 8));
        it.channel = n <= 16 ? n : 1;
      } else if (starts(key, ["OUT", "out", "Out"])) it.out = /^b/i.test(value) ? "B" : /^u/i.test(value) ? "USB" : "A";
      else if (line.slice(1, 5).includes(":")) {
        if (/^n/i.test(line)) {
          const n = byteOf(key.slice(1));
          if (n < 128) it.notes.set(n, value.slice(0, 4));
        } else {
          const n = byteOf(key);
          if (n < 120) it.controls.set(n, value.slice(0, 8));
        }
      }
    }
    if (seen > PLACES) break;
  }
  return got;
}

/** Whether the unit opens a file of the card's root as a definition file: the first dot of its name begins `.txt` or `.TXT`. */
export const isRead = (name: string) => /^[^.]+\.(txt|TXT)/.test(name);
