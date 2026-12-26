/** The demo unit as a thing on the table: its switch, its card, its lead, and what its own display says. Only there with the demo. */
import { useReducer } from "preact/hooks";
import type { App, Demo } from "../contracts.js";
import { shownName } from "../demo/files.js";
import { SHOWS } from "../firmware/index.js";

/** What its display says after it was switched on, without the panel being read over the cable. */
export function displayOf(d: Demo): readonly string[] {
  if (!d.on) return ["(dark)"];
  const start = d.firmware === "original" ? [SHOWS.stock.version] : shownName(d.firmware) === d.firmware ? [d.firmware] : [shownName(d.firmware), SHOWS.ours.version];
  return d.bootText.length ? [...d.bootText.slice(0, 2), "then:", ...start] : start;
}
export function DemoSwitch({ demo, encoder }: { demo: Demo; encoder?: boolean }) {
  return (
    <div class="demo-unit">
      <div class={`demo-display ${demo.on ? "" : "off"}`} id="demo-display" role="status" aria-label="The demo unit's display">{displayOf(demo).map((l, i) => <div key={i}>{l}</div>)}</div>
      <div class="row">
        <button class="btn" id="demo-off" disabled={!demo.on} onClick={() => demo.switchOff()}>Switch it off</button>
        <button class="btn" id="demo-on" disabled={demo.on} onClick={() => demo.switchOn()}>Switch it on</button>
        {encoder && <button class="btn" id="demo-on-held" disabled={demo.on} onClick={() => demo.switchOn({ encoderHeld: true })}>Switch it on, big encoder held</button>}
      </div>
    </div>
  );
}
export function DemoBox({ app }: { app: App }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const d = app.demo;
  if (!d) return null;
  const f = d.faults;
  const box = (id: string, label: string, on: boolean, set: (on: boolean) => void) => (
    <label class="check"><input type="checkbox" id={id} checked={on} onChange={(e) => { set(e.currentTarget.checked); again(0); }} /> {label}</label>
  );
  return (
    <details class="card" id="demo-box">
      <summary>The demo unit itself: switch it off, pull its card, turn a knob on it</summary>
      <DemoSwitch demo={d} encoder />
      <div class="row">
        <button class="btn small" id="demo-hand" disabled={!d.on} onClick={() => d.hand("enc+", "press")}>Turn DATA on the unit</button>
        {d.firmware === "4.03-M6" && <button class="btn small" id="demo-hand-listen" disabled={!d.on} onClick={() => {
          d.hand("second", "down"), d.hand("time", "press"), d.hand("second", "up"), d.hand("pad2", "press");
        }}>On the unit: SAVE/LOAD, pad 2, to catch a dump</button>}
        <button class="btn small" id="demo-hand-play" disabled={!d.on} onClick={() => d.hand("play", "press")}>Press PLAY on the unit</button>
      </div>
      <div class="checks">
        {box("fault-lead", "Its lead is out", f.silent, (on) => (f.silent = on))}
        {box("fault-card", "Its card is out", f.cardOut, (on) => (f.cardOut = on))}
        {box("fault-full", "Its card is full", f.cardRoom <= 0, (on) => (f.cardRoom = on ? 0 : 64_000_000))}
        {box("fault-was-full", "Its card is a large one that was full once: a new file would lie past 4 GB", f.wasFull, (on) => (f.wasFull = on))}
        {box("fault-lose", "One answer in 25 gets lost", f.loseEvery > 0, (on) => (f.loseEvery = on ? 25 : 0))}
        {box("fault-usb", "MISC, USB is ON (looked at when it is switched on)", d.usb, (on) => (d.usb = on))}
      </div>
      <p class="mute" id="demo-lacks">Not in the demo: assigning an encoder, custom chords and the drawing screen; some step modes only show themselves. It is our own model and not the real firmware.</p>
      <p class="mute">Start another one: {([["4.03-M6", "with 4.03-M6"], ["4.03-M5", "with 4.03-M5"], ["4.03-M4", "with 4.03-M4"], ["4.03-M3", "with 4.03-M3"], ["original", "with its original firmware"]] as const).map(([v, t]) => (
        <button key={v} class="link" id={`demo-new-${v}`} onClick={() => app.startDemo({ firmware: v })}>{t}</button>
      ))}</p>
      {d.mistakes.length > 0 && <div id="demo-mistakes" class="bad">A real unit would have crashed or hung here: {d.mistakes.slice(-3).join("; ")}</div>}
    </details>
  );
}
