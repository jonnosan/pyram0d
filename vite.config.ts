import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vitest/config";

const version = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version;
// DEMO_ONLY=1: for the single file (tools/single.mjs), which has the demo unit and no way to a real one
const demoOnly = process.env.DEMO_ONLY === "1";

// The policy goes into the built page only (the dev server needs a websocket). connect-src 'none': once loaded, the page never
// fetches anything. worker-src 'self': the kit's timer worker, which keeps time in a hidden tab.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
const csp = (): Plugin => ({
  name: "csp-meta",
  apply: "build",
  transformIndexHtml(html) {
    const out = html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
    if (out === html) throw new Error("index.html: no place for the content policy");
    return out;
  },
});

// The licences of what is in the page go wherever the page goes.
const licences = (): Plugin => ({
  name: "licences",
  apply: "build",
  generateBundle() {
    const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
    const source = `${read("./THIRD-PARTY.md").trimEnd()}\n\n## jtx-panel-kit's licence, and this page's\n\n${read("./kit/LICENSE").replace(/^(?=.)/gm, "    ")}`;
    this.emitFile({ type: "asset", fileName: "THIRD-PARTY.txt", source });
  },
});

export default defineConfig({
  base: "./",
  define: { __VERSION__: JSON.stringify(version), __DEMO_ONLY__: JSON.stringify(demoOnly) },
  plugins: [csp(), licences()],
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  worker: { format: "es" },
  build: { target: "es2022", outDir: demoOnly ? "dist/demo-parts" : "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
