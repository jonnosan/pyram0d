import { defineConfig } from "vitest/config";
import { panel } from "jtx-panel-kit/build/vite.mjs";

// DEMO_ONLY=1: for the single file (npm run single), which has the demo unit and no way to a real one
export default defineConfig(panel(import.meta.url, { demoOnly: process.env.DEMO_ONLY === "1" }));
