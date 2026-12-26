/** The papers beside the page say what the page says: INSTALL.md is written from guide.ts (`npx vitest run tests/docs.test.ts -u` writes it
 *  anew), and the README's table of what was tried is tried.ts. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SQUARP_PAGE, stepsOf, triedOf, TROUBLES, SOURCE_WORDS, LIMITS, labelOf, type Route, type Via } from "../src/firmware/index.js";
import { TRIALS, type Trial } from "../src/tried.js";

const WAYS: [Route, Via, string][] = [
  ["install", "reader", "Putting it on a Pyramid with its original firmware"],
  ["update", "usb", "Updating from 4.03-M3, M4 or M5, over USB"],
  ["back", "reader", "Going back to Squarp's firmware, with a card reader"],
  ["back", "usb", "Going back to Squarp's firmware, over USB"],
  ["recover", "reader", "It doesn't start any more"],
];
function install(): string {
  const out = ["# Firmware: on, off, and when it doesn't start", "",
    "The same steps as on the page's Firmware tab, which checks each one and makes the file. Written from `src/firmware/guide.ts` by a test:", "don't edit it here.", "",
    `Squarp's file: <${SQUARP_PAGE}>. Not made, checked or supported by Squarp.`, ""];
  for (const [route, via, title] of WAYS) {
    const label = labelOf(triedOf(route, via));
    out.push(`## ${title}`, "", ...(label ? [`**${label}**`, ""] : []));
    stepsOf(route, via)?.forEach((s, i) => {
      out.push(`### ${i + 1}. ${s.title}`, "", ...s.text.flatMap((t) => [t, ""]));
      if (s.list) out.push(...s.list.map((t, n) => `${n + 1}. ${t}`), "");
      if (s.byHand) out.push("By hand, where the browser can't do it (Firefox, for one):", "", ...(s.handText ? [s.handText, ""] : []), ...s.byHand.map((t, n) => `${n + 1}. ${t}`), "");
      if (s.mac) out.push(`On a Mac: ${s.mac}`, "");
      if (s.windows) out.push(`On Windows: ${s.windows}`, "");
      if (s.more) out.push(`#### ${s.more.title}`, "", ...s.more.text.flatMap((t) => [t, ""]));
      if (s.oneOf) out.push("One of these:", "", ...s.oneOf.map((t) => `- [ ] ${t.text}`), "");
      if (s.ticks) out.push("Before you go on:", "", ...s.ticks.map((t) => `- [ ] ${t.text}`), "");
    });
  }
  out.push("## Nothing happens", "", "| ID | What you see | What to try, most likely first | Where we know it from |", "|---|---|---|---|");
  TROUBLES.forEach((t, i) => out.push(`| N${i + 1} | ${t.see} | ${t.try.map((x, n) => `${n + 1}. ${x}`).join("<br>")} | ${SOURCE_WORDS[t.source]} |`));
  out.push("", "## What to know about the firmware", "", ...LIMITS.map((l) => `- ${l.text} (${SOURCE_WORDS[l.source]})`), "");
  return out.join("\n");
}
it("INSTALL.md is what the page's Firmware tab says", async () => {
  await expect(install()).toMatchFileSnapshot("../INSTALL.md");
});
it("the README's table of what was tried is the page's", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  Object.values<Trial>(TRIALS).forEach((t, i) => expect(readme).toContain(`| T${i + 1} | ${t.part} | ${t.state === "unit" ? "yes" : "no"} | ${t.how} |`));
});
