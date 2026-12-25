/** Text that a unit, a card or a stranger's file gives us, made fit for a small display or a file name. */
const PLAIN: Readonly<Record<string, string>> = { "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u00a0": " ", "\t": " ", "\u00df": "ss", "\u00b0": "o" };

/** Plain ASCII: accents off, what can't be written as `?`, control characters away. */
export const ascii = (s: string) =>
  Array.from(s.normalize("NFKD"), (c) => PLAIN[c] ?? (/\p{M}|\p{Cc}/u.test(c) ? "" : c >= " " && c <= "~" ? c : "?")).join("");

/** The same for a name of at most `n` characters, with no spaces round it. */
export const label = (s: string, n: number) => ascii(s.slice(0, 200)).trim().slice(0, n).trimEnd();

/** To show: control characters and those that turn the writing direction round can't play tricks. */
export const shown = (s: string) => s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "?").slice(0, 120);

/** The part of a file name before its last dot, in letters that a FAT card, Windows and src/card/names.ts all take. No dots: for a definition
 *  file the Pyramid looks at the first one. */
export function stem(name: string, longest = 40): string {
  const base = ascii((name.split(/[/\\]/).pop() ?? "").slice(-300).replace(/(?<=.)\.[^.]*$/, ""));
  const s = base.replace(/[^A-Za-z0-9_ ()@&!#$'~-]/g, "_").replace(/ {2,}/g, " ").replace(/^[^A-Za-z0-9_(]+/, "").slice(0, longest).trim();
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s;
}
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** How long the card takes over USB, in words. Measured with this page on our own unit, over a studio network: a project of 93 KB in
 *  12 files took 50 s, one of 58 KB 28 s. A lead straight to the computer may do better. */
export const takes = (bytes: number) => {
  const s = Math.ceil((bytes * 50) / 93_000);
  return s < 90 ? `about ${Math.max(1, s)} s` : `about ${Math.round(s / 60)} minutes`;
};
export const kb = (n: number) => (n < 1000 ? `${n} bytes` : `${(n / 1000).toFixed(1)} KB`);
export const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
