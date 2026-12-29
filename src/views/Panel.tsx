import { useEffect, useMemo, useReducer, useRef, useState } from "preact/hooks";
import type { Pixels } from "jtx-panel-kit/core/pixels";
import { actOn } from "jtx-panel-kit/view/act";
import { Panel } from "jtx-panel-kit/view/Panel";
import type { Action, PanelData } from "jtx-panel-kit/view/types";
import type { App, Unit } from "../contracts.js";
import { shown } from "../files/text.js";
import { keyCode } from "../keys.js";
import { INPUTS } from "../librarian.js";
import { traffic, TRAFFIC, type Traffic } from "../files/traffic.js";
import { NARROW_REST, NARROW_TOP, WIDE } from "../panel.js";
import { Wordmark } from "../wordmark.js";
import { Manual, Untested } from "./bits.js";
import { DemoBox } from "./DemoBox.js";
import { useWork } from "./files-common.js";
import { listen } from "./keyboard.js";
import { Live } from "./SysEx.js";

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
  const parts = [s.bpm ? `${s.bpm.toFixed(1)} BPM` : null, s.track ? `track ${s.track}` : null, s.sequence ? `sequence ${s.sequence}` : null, s.project ? `project ${shown(s.project)}` : null];
  // read aloud: playing or not, and the mode; the rest changes too often
  return <p class="now" id="now"><span role="status"><b>{s.playing ? "Playing" : "Stopped"}</b>{s.mode && ` · ${s.mode} mode`}</span>{parts.filter(Boolean).map((x) => ` · ${x}`).join("")}</p>;
}

/** What the Pyramid does with SysEx, and what its buttons are for meanwhile. */
function SysexLine({ app, t }: { app: App; t: Traffic }) {
  const { doing, got } = t;
  if (!doing) return null;
  const usb = got !== null && INPUTS[got.input] === "USB", now = t.now.replace(/, [\d,]+ of [\d,]+ bytes$/, "").replace(/[.…]?$/, doing === "opening" || doing === "closing" ? "…" : ".");
  const text = doing === "open" ? "The Pyramid shows its SysEx page."
    : doing === "got" ? (usb ? "A dump is waiting to be saved, and the buttons here wait with it." : "A dump is waiting: press DATA to save it. STOP throws it away.")
    : doing === "sending" || doing === "listening" ? `${now} ${usb && doing === "listening" ? "The buttons here wait." : "Only STOP works, and ends it."}` : now;
  return <p id="panel-sysex">{text} <button class="link" id="panel-show" onClick={() => app.go("SysEx")}>Show</button><span class="aloud" role="status">{doing === "open" ? "" : TRAFFIC[doing]}</span></p>;
}

/** Shift doesn't latch here: on this page it is 2ND. The page's own "stays held" does. */
const latched = (a: Action, latch: boolean): Action => (a.do === "down" ? { do: "down", latch } : a);

/** The front panel, live. */
export function PanelView({ app }: { app: App }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const [stay, setStay] = useState(false);
  const narrow = useNarrow(), u = app.unit, t = useWork(traffic(app));
  /** what the page said about the keys, until the next one is pressed */ const old = useRef<unknown>(null);
  const hand = () => (old.current = u?.keys.state().note ?? null);
  useEffect(() => {
    if (!u) return;
    const offs = [u.on("lamps", () => again(0)), u.keys.subscribe(() => again(0))];
    const stop = listen({
      down: (k) => (hand(), u.keys.down(keyCode(k))),
      up: (k) => u.keys.up(keyCode(k)),
      turn: (n) => (hand(), u.keys.turn(n, "enc")),
    });
    return () => {
      stop();
      for (const off of offs) off();
    };
  }, [u]);
  // the kit's hands on keys and encoders; the touchpad is no key: only the newest place of the finger goes out
  const act = useMemo(() => actOn(WIDE, () => u?.keys ?? null, (_, a) => a.do === "slide" && (void u?.touch(a.x, a.y).catch(() => undefined), true)), [u]);
  const s = u?.keys.state(), busy = u?.session.busy.holds("controls");
  const held = (code: number | undefined) => (code === undefined || !s ? null : s.latched.has(code) ? "latched" as const : s.down.has(code) || s.waiting.has(code) ? "down" as const : null);
  const second = keyCode("second");
  const drawing = (data: PanelData) => (
    <Panel
      data={data} lights={NONE} max={127} linked={u?.session.status.phase === "ready" && !!u.info?.features && !busy} latchHint=""
      value={() => 0} say={() => ""} lamps={(n) => u?.lamps[n] ?? 0} pixels={() => u?.screen ?? null}
      held={(c) => held(c.code)} pressed={(c) => held(c.click)}
      act={(id, a) => {
        if (!u) return;
        if (a.do !== "up" && a.do !== "lift") hand();
        act(id, latched(a, stay && id === "second"));
      }}
    />
  );
  // One line in a place of its own above the keys: whatever it says, they stay where they are
  const line = (
    <div class="line">
      {!u ? <p id="only-drawn">Nothing is connected: this is only the drawing. <button class="link" onClick={() => app.go("Start")}>Connect a Pyramid or start the demo</button></p>
        : t.doing ? <SysexLine app={app} t={t} />
        : busy ? <p id="panel-busy" role="status">The panel waits: {busy}.</p>
        : <Now u={u} />}
    </div>
  );
  const note = s?.note && s.note !== old.current ? s.note : null;
  return (
    <>
      <div class="unit">
        <div class="brand"><div><Wordmark /><small>REMOTE PANEL FOR THE SQUARP PYRAMID</small></div>{!narrow && line}</div>
        {narrow ? <><div class="unit-top">{drawing(NARROW_TOP)}{line}</div>{drawing(NARROW_REST)}</> : drawing(WIDE)}
      </div>
      {t.found && t.doing !== "" && <div id="sysex-going-on"><Live app={app} t={t} /></div>}
      {note && <p class={`files-said ${note.bad ? "bad" : ""}`} id="key-note" role="status">{note.text.replace(/^Let go: (.*)$/, "The page let go of the button you held, because this began: $1.")}</p>}
      <div class="row">
        <button class="btn" id="stay" aria-pressed={stay} onClick={() => {
          if (stay && u && s?.latched.has(second)) u.releaseAll();
          setStay(!stay);
        }}>2ND stays held <b>{stay ? "on" : "off"}</b></button>
        <button class="btn" id="release" disabled={!u} onClick={() => u?.releaseAll()}>Let go of everything</button>
        <button class="btn" id="picture" disabled={!u?.state} onClick={() => u && savePicture(u.screen, palette)}>Save the screen as a picture</button>
      </div>
      <p class="mute" id="panel-words">Drag an encoder up or right to turn it, down or left to turn it back, or roll the mouse wheel over it. A click presses it, and after that the arrow keys are for that one. Computer keys: arrows = DATA, Enter = its click, Space = PLAY, 1–8 and Q–I = pads, Shift = 2ND. <Untested id="panel" /></p>
      <p class="mute">What does a button do? Rest the mouse on it, or see <button class="link" id="to-buttons" onClick={() => app.go("Help", "help-buttons")}>the list in Help</button>. <Manual>Squarp's manual</Manual> has all of it.</p>
      <p class="mute">The touchpad sends X and Y slides. Slides in STEP mode and drawing automation don't go this way: use the encoders for those. <Untested id="touchpad" /></p>
      <p class="mute" id="clock-note">If the Pyramid is your MIDI clock: with this page connected over USB its clock was as even as without, measured on our Pyramid at MIDI A. Differences under about 0.3 ms wouldn't have shown there; an emulator says up to 0.15 ms. The tempo stays right.</p>
      <DemoBox app={app} />
    </>
  );
}
