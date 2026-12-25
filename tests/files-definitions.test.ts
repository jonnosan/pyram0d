import { describe, expect, it } from "vitest";
import type { Definition } from "../src/contracts.js";
import { definitionFiles as f } from "../src/files/index.js";
import { LARGEST } from "../src/files/definitions.js";
import { isRead, unitReads } from "../src/files/reader.js";

const b = (s: string) => new TextEncoder().encode(s);
const t = (d: Uint8Array) => new TextDecoder().decode(d);
const def = (o: Partial<Definition> = {}): Definition => ({ name: "SYNTH", out: "USB", channel: 9, controls: new Map([[70, "CUTOFF"], [7, "VOLUME"]]), notes: new Map([[36, "BD"]]), ...o });
const said = (s: string) => f.parse(b(s)).problems.map((p) => p.text).join("\n");

describe("what the Pyramid reads", () => {
  it("takes a short name's line end for part of it, and no more than 8 and 4 characters", () => {
    const [r] = unitReads([b("NAME:BREATHING\r\nOUT:B\r\nCHANNEL:0\r\n2:BREATH\r\nN36:KICKER\r\n119:X\n120:Y\nN127:Z\nN128:W\n")]);
    expect(r).toEqual({ name: "BREATHIN", out: "B", channel: 0, controls: new Map([[2, "BREATH\r\n"], [119, "X\n"]]), notes: new Map([[36, "KICK"], [127, "Z\n"]]) });
  });
  it("sees output A behind a space, and one letter is enough", () => {
    const out = (s: string) => unitReads([b(`NAME:X\n${s}\n`)])[0]?.out;
    expect([out("OUT: B"), out("OUT:b"), out("Output:Usb"), out("OUT:CV"), out(" OUT:B"), out("oUT:B")]).toEqual(["A", "B", "USB", "A", null, null]);
  });
  it("takes a channel it can't use for 1, and a word for every other", () => {
    const ch = (s: string) => unitReads([b(`NAME:X\nCHANNEL:${s}\n`)])[0]?.channel;
    expect([ch("16"), ch(" 5"), ch("17"), ch("ten"), ch("256"), ch("-1")]).toEqual([16, 5, 1, 0, 0, 1]);
  });
  it("goes on in the next 29 bytes of a long line", () => {
    const [r] = unitReads([b(`NAME:X\n${"# a remark that is just as long".slice(0, 29)}12:SURPRISE\n`)]);
    expect(r?.controls).toEqual(new Map([[12, "SURPRISE"]]));
  });
  it("gives lines before the first NAME to the file before, and stops after 16 instruments and 16 files", () => {
    const [r] = unitReads([b("NAME:ONE\nCHANNEL:1\n"), b("CHANNEL:7\nNAME:TWO\n")]);
    expect(r?.channel).toBe(7);
    const many = Array.from({ length: 20 }, (_, i) => `NAME:I${i}\nCHANNEL:3\n`);
    expect(unitReads([b(many.join(""))]).map((x) => x.name.trim())).toEqual(many.slice(0, 16).map((_, i) => `I${i}`));
    expect(unitReads(many.map(b))).toHaveLength(16);
  });
  it("opens a file by the first dot of its name", () => {
    expect(["a.txt", "A.TXT", "a.txt.bak", "a.Txt", "my.synth.txt", "._a.txt", ".txt", "a"].map(isRead)).toEqual([true, true, true, false, false, false, false, false]);
  });
});

describe("format", () => {
  it("pads every name, ends lines in CR LF, and is read back the same by the page and by the Pyramid", () => {
    const defs = [def(), def({ name: "A B", out: "B", channel: 0, controls: new Map(), notes: new Map([[0, "x"], [127, "ABCD"]]) }), def({ out: "A", channel: 16, controls: new Map(Array.from({ length: 120 }, (_, n) => [n, `CC ${n}`])) })];
    const d = f.format(defs);
    expect(t(d).startsWith("NAME:SYNTH   \r\nOUT:USB\r\nCHANNEL:9\r\n7:VOLUME  \r\n70:CUTOFF  \r\nN36:BD  \r\n")).toBe(true);
    expect(Math.max(...t(d).split("\n").map((l) => l.length + 1))).toBeLessThanOrEqual(29);
    const p = f.parse(d);
    expect(p).toEqual({ definitions: defs.map((x) => ({ ...x, controls: new Map([...x.controls].sort(([a], [c]) => a - c)) })), rest: [], problems: [] });
    const read = unitReads([d]);
    expect(read.map((r) => ({ ...r, name: r.name.trimEnd(), controls: new Map([...r.controls].map(([k, v]) => [k, v.trimEnd()])), notes: new Map([...r.notes].map(([k, v]) => [k, v.trimEnd()])) }))).toEqual(p.definitions);
    expect(read.flatMap((r) => [r.name, ...r.controls.values(), ...r.notes.values()]).some((s) => /[\r\n]/.test(s))).toBe(false);
  });
  it("keeps remarks, but so that the Pyramid can't take them for anything", () => {
    const rest = ["# 4: a long remark, 12: with numbers and colons in it, all the way", "1:é\r\nNAME:EVIL", "N5:NO", "日本語のとても長いコメントです"];
    const d = f.format([def()], rest);
    expect(d.length).toBeGreaterThan(0);
    expect(unitReads([d])).toEqual(unitReads([f.format([def()])]));
    let line = 0;
    for (const x of d) if ((line++, x === 10)) { expect(line).toBeLessThanOrEqual(29); line = 0; }
    const again = f.parse(d);
    expect(again.rest.join("")).toContain("a long remark");
    expect(f.format(again.definitions, again.rest)).toEqual(d);
  });
  it("refuses what can't be written", () => {
    for (const o of [{ name: "" }, { name: "NINE CHAR" }, { name: "A\nB" }, { channel: 17 }, { channel: 1.5 }, { controls: new Map([[120, "X"]]) }, { notes: new Map([[1, "FIVE5"]]) }, { controls: new Map([[1, "A\r\nNAME:B"]]) }] as Partial<Definition>[])
      expect(() => f.format([def(o)]), JSON.stringify(o)).toThrow(RangeError);
  });
});

describe("parse", () => {
  it("knows what is meant and says where the Pyramid reads it otherwise", () => {
    const p = f.parse(b("NAME: BASS\nOUT: B\nCHANNEL: 5\n7: VOLUME\n"));
    expect(p.definitions).toEqual([def({ name: "BASS", out: "B", channel: 5, controls: new Map([[7, "VOLUME"]]), notes: new Map() })]);
    expect(p.problems.map((x) => x.text).join()).toContain("uses output A, not B");
    expect(said("NAME: BASS\nOUT: A\nCHANNEL: 5\n")).not.toContain("uses output");
  });
  it("copes with a byte-order mark, UTF-16 and old Mac line ends, and says the Pyramid doesn't", () => {
    const s = "NAME:ONE     \rOUT:B\rCHANNEL:2\r";
    const u16 = new Uint8Array(2 + 2 * s.length);
    u16.set([0xff, 0xfe]);
    Array.from(s).forEach((c, i) => (u16[2 + 2 * i] = c.charCodeAt(0)));
    for (const d of [b(`\ufeff${s.replaceAll("\r", "\r\n")}`), u16]) {
      const p = f.parse(d);
      expect(p.definitions[0]).toMatchObject({ name: "ONE", out: "B", channel: 2 });
      expect(p.problems[0]?.text).toContain("finds no instrument in it, not 1");
    }
    expect(f.parse(b(s)).definitions[0]).toMatchObject({ name: "ONE", out: "B", channel: 2 });
    expect(said(s)).toContain("As the file is now");
  });
  it("gives lines before the first NAME to that instrument, and says so", () => {
    const p = f.parse(b("OUT:B\nCHANNEL:3\n7:VOLUME  \nNAME:LATE    \n8:BALANCE \n"));
    expect(p.definitions).toEqual([def({ name: "LATE", out: "B", channel: 3, controls: new Map([[7, "VOLUME"], [8, "BALANCE"]]), notes: new Map() })]);
    expect(p.problems.map((x) => x.text).join()).toMatch(/doesn't see its output; doesn't see its channel; gives other names, or none, to controllers 7/);
  });
  it("cuts long names and says which; changes letters the display hasn't got", () => {
    const p = f.parse(b("NAME:DRUMSTATION\nOUT:A\nCHANNEL:1\n1:PORTAMENTO\n2:café\nN3:CLAVES\n"));
    expect(p.definitions[0]).toEqual(def({ name: "DRUMSTAT", out: "A", channel: 1, controls: new Map([[1, "PORTAMEN"], [2, "cafe"]]), notes: new Map([[3, "CLAV"]]) }));
    expect(p.problems.map((x) => x.text).join()).toMatch(/DRUMSTATION to DRUMSTAT.*aren't plain ASCII/s);
  });
  it("never drops a line in silence", () => {
    const p = f.parse(b("# mine\nNAME:X\nOUT:A\nCHANNEL:99\nCC5:FIVE\n120:TOO FAR\nN200:TOO FAR\n9:\njust words\n"));
    expect(p.rest).toEqual(["# mine", "CC5:FIVE", "120:TOO FAR", "N200:TOO FAR", "just words"]);
    expect(p.definitions[0]?.controls.size).toBe(0);
    expect(p.problems.map((x) => x.text).join()).toMatch(/channels go from 1 to 16.*takes this for 1.*no name: left out.*Not used: 120.*to controllers 0.*3 lines/s);
  });
  it("asks for what is missing", () => {
    expect(f.parse(b("NAME:\nOUT:\nCHANNEL:\n")).problems.filter((p) => p.level === "stops")).toEqual([{ level: "stops", text: "An instrument has no name.", at: 0 }]);
    expect(said("NAME:X\n")).toMatch(/no OUT line.*no CHANNEL line/s);
  });
  it("refuses what isn't a definition file, and stays small on hostile ones", () => {
    expect(f.parse(Uint8Array.from([0x4d, 0x5a, 0, 1, 2])).problems[0]?.level).toBe("stops");
    expect(f.parse(new Uint8Array(LARGEST + 1)).definitions).toEqual([]);
    expect(f.parse(new Uint8Array()).problems[0]?.level).toBe("stops");
    const p = f.parse(b("NAME:X\n".repeat(30000)));
    expect(p.definitions).toHaveLength(64);
    expect(p.problems.length).toBeLessThan(250);
    expect(p.problems.some((x) => x.text.includes("30000 instruments"))).toBe(true);
    const names = f.parse(b("NAME:<img src=x onerror=alert(1)>\n__proto__:1\nconstructor:2\n"));
    expect(names.definitions[0]?.name).toBe("<img src");
  });
  it("lives through any bytes, and what it then writes is always read as shown", () => {
    let r = 1;
    const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n;
    const bits = ["NAME:", "OUT:", "CHANNEL:", "N", ":", "\r\n", "\n", "\r", " ", "12", "7:", "USB", "B", "é", "\u202e", "\ufeff", "x".repeat(40), "Name", "out", "\t", "N36:", "0", "-1", "999", "'"];
    for (let i = 0; i < 3000; i++) {
      const p = f.parse(b(Array.from({ length: rnd(40) }, () => bits[rnd(bits.length)]).join("")));
      const good = p.definitions.filter((d) => d.name).slice(0, 16);
      const read = unitReads([f.format(good, p.rest)]);
      expect(read.map((x) => [x.name.trimEnd(), x.out, x.channel, x.controls.size, x.notes.size])).toEqual(good.map((d) => [d.name, d.out, d.channel, d.controls.size, d.notes.size]));
    }
    for (let i = 0; i < 500; i++) f.parse(Uint8Array.from({ length: rnd(300) }, () => rnd(256)));
  });
});

describe("check", () => {
  const file = (name: string, ...definitions: Definition[]) => ({ file: name, definitions });
  it("says which of two on one output and channel is used", () => {
    const p = f.check([file("a.txt", def({ name: "ONE" }), def({ name: "TWO", channel: 10 })), file("b.txt", def({ name: "THREE" }), def({ name: "FOUR", out: "A" }))]);
    expect(p).toEqual([{ level: "warn", at: 2, text: "THREE (b.txt) and ONE (a.txt) are both on USB 9. The Pyramid uses only the first one it reads." }]);
    expect(f.check([file("a.txt", def({ channel: 0 }), def({ channel: 0 }))])[0]?.text).toContain("USB, any other");
  });
  it("counts 16 places and 16 files", () => {
    const n = (k: number) => Array.from({ length: k }, (_, i) => file(`${i}.txt`, def({ name: `I${i}`, channel: i % 17, out: i > 16 ? "A" : "B" })));
    expect(f.check(n(16))).toEqual([]);
    expect(f.check(n(18)).map((p) => [p.level, p.text])).toEqual([["stops", "The Pyramid reads 16 files. It leaves out 16.txt, 17.txt."], ["stops", "18 instruments: the Pyramid has 16 places. It leaves out I16, I17."]]);
  });
  it("stops at a name the Pyramid doesn't open and at a faulty instrument", () => {
    expect(f.check([file("my.synth.txt", def({ name: "" }))]).map((p) => p.level)).toEqual(["stops", "stops"]);
  });
});
