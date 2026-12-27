import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardService } from "../src/contracts.js";
import { keepFile } from "../src/files/save.js";
import { projectsIn, projectsInZip, unzip, Zip, zipCard, ZipError, zipProject } from "../src/card/index.js";

const text = (s: string) => new TextEncoder().encode(s), hex = (m: ReadonlyMap<string, Uint8Array>) => Object.fromEntries([...m].map(([k, d]) => [k, Buffer.from(d).toString("hex")]));
const when = new Date(2026, 11, 25, 14, 30, 8), noise = Uint8Array.from({ length: 5000 }, (_, i) => (i * i * 7) >> 3 & 255);
const song = new Map([["core.pyr", text("PYRAMID X\n")], ["track01.mid", noise], ["empty.mid", new Uint8Array()]]);
const python = (code: string, ...args: string[]) => execFileSync("python3", ["-I", "-c", code, ...args], { encoding: "utf8" });
const havePython = (() => { try { return python("print(1)") === "1\n"; } catch { return false; } })();

describe("zip", () => {
  it("comes back as it went in, whatever the names", async () => {
    const z = new Zip(when), files = new Map([...song, ["été/ñ.txt", text("x")]]);
    for (const [n, d] of files) z.add(n, d);
    expect(hex(await unzip(z.bytes()))).toEqual(hex(files));
    expect(() => z.add("more", noise)).toThrow(ZipError);
  });
  it.skipIf(!havePython)("Python reads ours, with its date, and we read Python's, packed and stored", async () => {
    const d = mkdtempSync(join(tmpdir(), "zip-")), a = join(d, "a.zip"), b = join(d, "b.zip");
    try {
      writeFileSync(a, zipProject("MY SONG", song, when));
      expect(python("import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),[(i.filename,i.file_size,i.date_time) for i in z.infolist()])", a).trim())
        .toBe("None [('PYRA_MY SONG/core.pyr', 10, (2026, 12, 25, 14, 30, 8)), ('PYRA_MY SONG/track01.mid', 5000, (2026, 12, 25, 14, 30, 8)), ('PYRA_MY SONG/empty.mid', 0, (2026, 12, 25, 14, 30, 8))]");
      python("import sys,zipfile\na=zipfile.ZipFile(sys.argv[1]);b=zipfile.ZipFile(sys.argv[2],'w')\nb.mkdir('PYRA_MY SONG')\nfor i,n in enumerate(a.namelist()): b.writestr(n,a.read(n),8 if i<2 else 0)\nb.comment=b'a comment'\nb.close()", a, b);
      expect(hex(await unzip(readFileSync(b)))).toEqual(hex(await unzip(readFileSync(a))));
    } finally {
      rmSync(d, { recursive: true });
    }
  });
  it("damaged, cut, dangerous or too big: an error, never a part", async () => {
    const good = zipProject("X", song, when);
    for (const at of [40, 100, 3000, good.length - 60, good.length - 10]) {
      const b = good.slice();
      b[at] = (b[at] ?? 0) ^ 0xff;
      await expect(unzip(b), `byte ${at}`).rejects.toThrow(ZipError);
    }
    for (const n of [0, 10, 200, good.length - 1, good.length - 30]) await expect(unzip(good.slice(0, n)), `cut at ${n}`).rejects.toThrow(ZipError);
    await expect(unzip(good, 4000)).rejects.toThrow(/more than/);
    for (const n of ["../x", "/x", "a/../../x", "a\\x", "C:x", "", "a//b", "a/"]) expect(() => new Zip().add(n, noise), n).toThrow(ZipError);
    const z = new Zip();
    z.add("aa/x", noise);
    const evil = z.bytes(), names = Buffer.from(evil.buffer);
    for (let i = names.indexOf("aa/x"); i >= 0; i = names.indexOf("aa/x", i + 1)) names.write("../x", i);
    await expect(unzip(evil)).rejects.toThrow(/leads elsewhere/);
    expect(() => z.parts() && new Zip().add("a", noise)).not.toThrow();
  });
  it("finds the projects in what somebody picked", async () => {
    expect((await projectsInZip(zipProject("MY SONG", song))).projects.map((p) => [p.name, hex(p.files)])).toEqual([["MY SONG", hex(song)]]);
    const got = projectsIn(new Map([["card/PYRA_A/core.pyr", noise], ["card/PYRA_A/t.mid", noise], ["card/PYRA_A/.DS_Store", noise], ["__MACOSX/card/PYRA_A/._t.mid", noise], ["card/PYRA_B/CORE.PYR", noise], ["card/x.txt", noise], ["core.pyr", noise]]));
    expect(got.projects.map((p) => [p.name, [...p.files.keys()]])).toEqual([["A", ["core.pyr", "t.mid"]], ["B", ["core.pyr"]], ["", ["core.pyr"]]]);
    expect(got.rest).toEqual(["card/x.txt"]);
  });
  it("the whole card is one zip, or none", async () => {
    const card = (fail: boolean) => ({ backUp: async (each: (p: string, d: Uint8Array) => void) => {
      each("/PYRA_A/core.pyr", noise);
      if (fail) throw new Error("pulled");
      each("/a.txt", noise);
    } }) as unknown as CardService;
    const parts = await zipCard(card(false));
    expect([...(await unzip(new Uint8Array(await new Blob(parts).arrayBuffer()))).keys()]).toEqual(["PYRA_A/core.pyr", "a.txt"]);
    await expect(zipCard(card(true))).rejects.toThrow("pulled");
  });
});

describe("a copy that is given to the visitor", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const how = async (picker?: () => Promise<unknown>) => {
    const downloads: string[] = [];
    vi.useFakeTimers();
    vi.stubGlobal("window", picker ? { showSaveFilePicker: picker } : {});
    vi.stubGlobal("document", { createElement: () => ({ href: "", download: "", click() { downloads.push(this.download); } }) });
    try {
      return [await keepFile("a.zip", noise), downloads];
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  };
  it("is saved only when it was written and closed; where the chosen place doesn't take it, it is a download, and said as one", async () => {
    const place = (fails: string) => async () => ({ createWritable: async () => ({ write: async () => { if (fails === "write") throw new Error("full"); }, close: async () => { if (fails === "close") throw new DOMException("gone", "AbortError"); } }) });
    expect(await how(place(""))).toEqual(["saved", []]);
    expect(await how(place("write"))).toEqual(["instead", ["a.zip"]]);
    expect(await how(place("close"))).toEqual(["instead", ["a.zip"]]); // nobody changed their mind: it was the card that went
    expect(await how(() => Promise.reject(new DOMException("no", "AbortError")))).toEqual(["no", []]);
    expect(await how()).toEqual(["given", ["a.zip"]]);
  });
});
