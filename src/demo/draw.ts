/** A 128 x 64 picture in the display's own layout (columns first, byte x*8 + (y >> 3), bit y & 7), and a 5 x 7 font drawn for this page. */
import { SCREEN_H, SCREEN_LEN, SCREEN_W } from "../map.js";

/** Seven rows from the top, each a base-32 digit whose five bits are the pixels, left to right. Small letters are drawn as capitals. */
const FONT: Record<string, string> = {
  A: "EHHVHHH", B: "UHHUHHU", C: "EHGGGHE", D: "UHHHHHU", E: "VGGUGGV", F: "VGGUGGG", G: "EHGNHHF", H: "HHHVHHH", I: "E44444E", J: "72222IC",
  K: "HIKOKIH", L: "GGGGGGV", M: "HRLLHHH", N: "HHPLJHH", O: "EHHHHHE", P: "UHHUGGG", Q: "EHHHLID", R: "UHHUKIH", S: "FGGE11U", T: "V444444",
  U: "HHHHHHE", V: "HHHHHA4", W: "HHHLLLA", X: "HHA4AHH", Y: "HHA4444", Z: "V1248GV",
  0: "EHJLPHE", 1: "4C4444E", 2: "EH1248V", 3: "V2421HE", 4: "26AIV22", 5: "VGU11HE", 6: "68GUHHE", 7: "V124888", 8: "EHHEHHE", 9: "EHHF12C",
  ".": "00000CC", ",": "0000CC8", ":": "0CC0CC0", "-": "000V000", _: "000000V", "+": "044V440", "/": "01248G0", "#": "AAVAVAA", "!": "4444404", "?": "EH12404",
  "'": "4400000", "(": "2488842", ")": "8422248", "%": "OP248J3", "<": "248G842", ">": "8421248", "*": "04LEL40", "=": "00V0V00", " ": "0000000",
};
const ROWS = new Map(Object.entries(FONT).map(([c, r]) => [c, Array.from(r, (d) => parseInt(d, 32))]));
/** An unknown character is drawn as a full block, so that it shows. */
const rowsOf = (c: string) => ROWS.get(c.toUpperCase()) ?? [31, 31, 31, 31, 31, 31, 31];
export const known = (c: string) => ROWS.has(c.toUpperCase());

export interface TextStyle {
  /** 2 = twice the size */ size?: number;
  /** light on dark: the box behind it is filled */ inverse?: boolean;
  /** cut to this many characters */ most?: number;
}
export class Picture {
  readonly bytes = new Uint8Array(SCREEN_LEN);
  set(x: number, y: number, on = true) {
    if (x < 0 || y < 0 || x >= SCREEN_W || y >= SCREEN_H) return;
    const at = x * 8 + (y >> 3), bit = 1 << (y & 7);
    this.bytes[at] = on ? (this.bytes[at] ?? 0) | bit : (this.bytes[at] ?? 0) & ~bit;
  }
  get(x: number, y: number) {
    return (((this.bytes[x * 8 + (y >> 3)] ?? 0) >> (y & 7)) & 1) === 1;
  }
  fill(x: number, y: number, w: number, h: number, on = true) {
    for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) this.set(i, j, on);
  }
  box(x: number, y: number, w: number, h: number) {
    for (let i = x; i < x + w; i++) (this.set(i, y), this.set(i, y + h - 1));
    for (let j = y; j < y + h; j++) (this.set(x, j), this.set(x + w - 1, j));
  }
  dots(x: number, y: number, w: number) {
    for (let i = x; i < x + w; i += 2) this.set(i, y);
  }
  /** Returns the x after the text. */
  text(x: number, y: number, s: string, o: TextStyle = {}) {
    const k = o.size ?? 1;
    const t = s.slice(0, o.most ?? s.length);
    if (o.inverse) this.fill(x - 1, y - 1, t.length * 6 * k + 1, 7 * k + 2);
    for (const c of t) {
      rowsOf(c).forEach((r, j) => {
        for (let i = 0; i < 5; i++) if ((r >> (4 - i)) & 1) this.fill(x + i * k, y + j * k, k, k, !o.inverse);
      });
      x += 6 * k;
    }
    return x;
  }
}
/** The display's bytes as shades, row by row, for the kit's `Pixels`. */
export function shades(bytes: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(SCREEN_W * SCREEN_H);
  for (let x = 0; x < SCREEN_W; x++) for (let y = 0; y < SCREEN_H; y++) out[y * SCREEN_W + x] = ((bytes[x * 8 + (y >> 3)] ?? 0) >> (y & 7)) & 1;
  return out;
}
