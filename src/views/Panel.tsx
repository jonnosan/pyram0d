import { useEffect, useReducer, useState } from "preact/hooks";
import type { Pixels } from "../../kit/src/core/pixels.js";
import { Panel } from "../../kit/src/view/Panel.js";
import type { App, Unit } from "../contracts.js";
import { shown } from "../files/text.js";
import { keyCode } from "../keys.js";
import { hands, NARROW, WIDE } from "../panel.js";
import { Wordmark } from "../wordmark.js";
import { Untested } from "./bits.js";
import { DemoBox } from "./DemoBox.js";
import { listen } from "./keyboard.js";

const NONE = new Uint8Array(0);
const query = "(max-width: 820px)";
export function useNarrow() {
  const [narrow, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const look = () => set(m.matches);
    m.addEventListener("change", look);
    return () => m.removeEventListener("change", look);
  }, []);
  return narrow;
}
/** The unit's screen as a picture, eight times as large, in the drawing's two colours. */
function savePicture(p: Pixels, palette: readonly string[]) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), n = 8;
  if (!g) return;
  [c.width, c.height] = [p.width * n, p.height * n];
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      g.fillStyle = palette[p.data[y * p.width + x] ?? 0] ?? "#000";
      g.fillRect(x * n, y * n, n, n);
    }
  c.toBlob((b) => {
    if (!b) return;
    const url = URL.createObjectURL(b), a = document.createElement("a");
    [a.href, a.download] = [url, "pyramid-screen.png"];
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
}
const palette = WIDE.controls.flatMap((c) => (c.kind === "pixels" ? [c.palette] : []))[0] ?? [];

/** What is going on, for eyes that aren't on the small screen. */
function Now({ u }: { u: Unit }) {
  const s = u.state;
  if (!s) return <p class="now" id="now">{!u.info ? "Waiting for the unit" : u.info.features ? "Reading the panel" : "This page doesn't know this firmware, so there is nothing to see here"}</p>;
  const parts = [s.mode ? `${s.mode} mode` : null, s.bpm ? `${s.bpm.toFixed(1)} BPM` : null, s.track ? `track ${s.track}` : null, s.sequence ? `sequence ${s.sequence}` : null, s.project ? `project ${shown(s.project)}` : null];
  return <p class="now" id="now"><b>{s.playing ? "Playing" : "Stopped"}</b> · {parts.filter(Boolean).join(" · ")}</p>;
}

/** The front panel, live. */
export function PanelView({ app }: { app: App }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const [stay, setStay] = useState(false);
  const narrow = useNarrow(), u = app.unit;
  useEffect(() => {
    if (!u) return;
    const offs = [u.on("lamps", () => again(0)), u.keys.subscribe(() => again(0))];
    const stop = listen({
      down: (k) => u.keys.down(keyCode(k)),
      up: (k) => u.keys.up(keyCode(k)),
      turn: (n) => u.keys.turn(n, "enc"),
    });
    return () => {
      stop();
      for (const off of offs) off();
    };
  }, [u]);
  const s = u?.keys.state(), busy = u?.session.busy.holds("controls");
  const held = (code: number | undefined) => (code === undefined || !s ? null : s.latched.has(code) ? "latched" as const : s.down.has(code) || s.waiting.has(code) ? "down" as const : null);
  const second = keyCode("second");
  return (
    <>
      <div class="unit">
        <div class="brand"><Wordmark /><small>REMOTE PANEL FOR THE SQUARP PYRAMID</small></div>
        <Panel
          data={narrow ? NARROW : WIDE} lights={NONE} max={127} linked={u?.session.status.phase === "ready" && !!u.info?.features && !busy} latchHint=""
          value={() => 0} say={() => ""} lamps={(n) => u?.lamps[n] ?? 0} pixels={() => u?.screen ?? null}
          held={(c) => held(c.code)} pressed={(c) => held(c.click)}
          act={(id, a) => {
            if (!u) return;
            if (a.do === "slide") void u.touch(a.x, a.y).catch(() => undefined);
            else hands(u.keys, id, a, stay && id === "second");
          }}
        />
      </div>
      {!u && <p class="notice in">Nothing is connected: this is only the drawing. <button class="link" onClick={() => app.go("Start")}>Connect a Pyramid or start the demo</button></p>}
      {u && <Now u={u} />}
      {busy && <p class="files-said" id="panel-busy">The panel waits: {busy}.</p>}
      {s?.note && <p class={`files-said ${s.note.bad ? "bad" : ""}`} id="key-note" role="status">{s.note.text}</p>}
      <div class="row">
        <button class="btn" id="stay" aria-pressed={stay} onClick={() => {
          if (stay && u && s?.latched.has(second)) u.releaseAll();
          setStay(!stay);
        }}>2ND stays held <b>{stay ? "on" : "off"}</b></button>
        <button class="btn" id="release" disabled={!u} onClick={() => u?.releaseAll()}>Let go of everything</button>
        <button class="btn" id="picture" disabled={!u?.state} onClick={() => u && savePicture(u.screen, palette)}>Save the screen as a picture</button>
      </div>
      <p class="mute" id="panel-words">Drag an encoder or use the mouse wheel; a click presses it. Everything lit on the unit is lit here. Keys: arrows = DATA, Enter = its click, Space = PLAY, 1–8 and Q–I = pads, Shift = 2ND. <Untested id="panel" /></p>
      <p class="mute">The touchpad sends X and Y slides. Slides in STEP mode and drawing automation don't go this way: use the encoders for those. <Untested id="touchpad" /></p>
      <p class="mute" id="clock-note">If the Pyramid is your MIDI clock: while this page is connected its clock can be slightly uneven, by up to about 0.15 ms in an emulator (not measured on a real unit). The tempo stays right. Disconnect for a clock as steady as without this page.</p>
      <DemoBox app={app} />
    </>
  );
}
