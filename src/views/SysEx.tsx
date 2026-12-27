/** The SYX folder of the card, and the Pyramid's own two SysEx jobs with it: sending a file, and catching a dump from another unit. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { App, SysexReport } from "../contracts.js";
import { shelf, type Going, type Kept, type Shelf } from "../files/shelf.js";
import { A_TAKEN, IN_TAKEN, traffic, TRAFFIC, whyNotSend, type Traffic } from "../files/traffic.js";
import { count, kb, shown, takes } from "../files/text.js";
import { OURS } from "../firmware/index.js";
import { badAdvice, damageWords, MOST, OUTPUTS, PAGE, secondsLeft, type Input, type Output } from "../librarian.js";
import { NOT_THERE } from "../files/save.js";
import { Go, Untested } from "./bits.js";
import { DropCard, PickFiles, Question, Said, Shut, useWork } from "./files-common.js";

const time = (s: number) => (s < 1 ? "under 1 s" : s < 120 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
const holds = (r: SysexReport | null) => (r ? `${r.maker.replace(/ \([0-9A-F ]+\)$/, "")} · ${count(r.messages.length, "message")}${r.whole ? "" : ", damaged"}` : "");

function wholeness(r: SysexReport) {
  const bad = r.messages.filter((m) => !m.whole).length;
  if (r.whole) return `${r.messages.length}, all whole (F0 to F7)`;
  return `${r.messages.length}${bad ? `, ${bad} of them damaged` : ""}${r.stray ? `, and ${count(r.stray, "byte")} that belong${r.stray === 1 ? "s" : ""} to none` : ""}`;
}

const left = (s: number) => (s < 90 ? `about ${Math.max(1, Math.ceil(s))} s left` : `about ${Math.round(s / 60)} minutes left`);

/** What the Pyramid does with SysEx just now, and what can be done about it. On every tab when it was going on before this page came. */
export function Live({ app, t }: { app: App; t: Traffic }) {
  const [sure, setSure] = useState(false);
  const { doing, got, sent, said } = t, d = app.demo;
  const usb = got?.input === 2;
  // on a phone the button that began it is far below: what goes on, and Stop, come into sight
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (doing === "opening") box.current?.scrollIntoView({ block: "nearest" });
  }, [doing]);
  // the question is about the dump that was there when it was asked
  useEffect(() => setSure(false), [doing, got?.count]);
  if (!doing) return said ? (
    <div class={`files-said ${said.bad ? "bad" : ""}`} role="status" id="syx-said">
      <p>{said.text}</p>
      <div class="row">
        {said.after === "listen" && app.unit?.info?.features?.catchesSysex && <button class="btn small" id="syx-again" disabled={!!t.shut} onClick={() => void t.listen(usb ? 2 : 1)}>Listen again</button>}
        <button class="btn small" id="syx-said-ok" onClick={() => t.hush()}>OK</button>
      </div>
    </div>
  ) : null;
  const bad = got && (doing === "listening" || doing === "got") ? damageWords(got.damage) : "";
  return (
    <div class="card live" ref={box} id="syx-live" data-doing={doing}>
      {t.found && doing !== "closing" && <p class="mute" id="syx-found">{t.found === "back" ? "The Pyramid answers again. It went on by itself." : "Begun on the Pyramid or on its panel here, or before you connected."}</p>}
      <p><b>{t.now}</b></p>
      <span class="aloud" role="status">{doing === "open" ? "The Pyramid shows its SysEx page" : TRAFFIC[doing]}</span>
      {doing === "sending" && !!sent?.total && <><progress max={sent.total} value={sent.done} aria-label="Sent" /><p class="mute">{sent.state === PAGE.stopping ? "" : left(secondsLeft(sent))}</p></>}
      {doing === "listening" && !!got?.bytes && <p>Press Stop when the other unit has finished: the Pyramid can't know when a dump is over.</p>}
      {doing === "listening" && !got?.bytes && <p class="mute">{usb ? "It sends to the Pyramid's port, as to any other MIDI unit." : "Start it on the other unit; its manual calls it bulk dump, SysEx dump or transmit."} Notes and controllers from there don't reach the Pyramid meanwhile, but a clock does.</p>}
      {bad && <p class="bad" id="syx-damage">{doing === "got" ? "It came in damaged" : "Damaged"}: {bad}.</p>}
      {bad && doing === "got" && <p id="syx-bad-words">Saved, its name ends in .BAD instead of .SYX, so that nobody sends it by mistake: the Pyramid doesn't, and this page doesn't. {badAdvice(got?.damage ?? 0)}</p>}
      {said && <p class={said.bad ? "bad" : ""} id="syx-said">{said.text}</p>}
      {d && doing === "listening" && !got?.bytes && (
        <div class="row" id="syx-demo"><span class="mute">Demo:</span>
          <button class="btn small" id="demo-dump" onClick={() => d.dump({ at: usb ? 2 : 1 })}>Start a dump on the other unit</button>
          <button class="btn small" id="demo-dump-bad" onClick={() => d.dump({ at: usb ? 2 : 1, damaged: true })}>Start one that comes in damaged</button></div>
      )}
      <div class="row">
        {(doing === "sending" || doing === "listening") && <button class="btn main" id="syx-stop" onClick={() => void t.stop()}>{doing === "listening" && got?.bytes ? "Stop: the dump is over" : "Stop"}</button>}
        {doing === "got" && !sure && <>
          <button class={`btn ${bad ? "" : "main"}`} id="syx-save" disabled={t.waiting} onClick={() => void t.save()}>{t.waiting ? "Saving…" : bad ? "Save it as .BAD" : "Save on the card"}</button>
          <button class="btn" id="syx-throw" disabled={t.waiting} onClick={() => setSure(true)}>Throw away…</button>
        </>}
        {doing === "got" && sure && <>
          <span>Throw the dump away? It can't be got back.</span>
          <button class="btn" id="syx-throw-yes" onClick={() => { setSure(false); void t.throwAway(); }}>Yes, throw it away</button>
          <button class="btn" id="syx-throw-no" onClick={() => setSure(false)}>No, keep it</button>
        </>}
        {doing === "open" && <button class="btn" id="syx-close" onClick={() => void t.close()}>Close it</button>}
      </div>
    </div>
  );
}

/** What the page says when the firmware can't. */
function Later({ app, what }: { app: App; what: "send" | "catch" }) {
  const v = app.unit?.info?.version;
  return (
    <p class="mute" id={`syx-${what}-later`}>
      {!app.unit ? "Connect your Pyramid, or start the demo."
        : !v ? "The Pyramid isn't answering."
        : !app.unit.info?.features ? "This page doesn't know the firmware on this Pyramid, so it offers nothing here."
        : <>This Pyramid has {shown(v)}. {what === "send" ? "Sending needs 4.03-M5 or later" : "Catching dumps needs 4.03-M6"}: the Firmware tab puts {OURS} on, over this same lead. <Go app={app} to="Firmware" id={`syx-${what}-update`}>Update it</Go></>}
    </p>
  );
}

/** `here`: the chosen file is still on this computer only. */
function Send({ app, t, f, here }: { app: App; t: Traffic; f: Kept | null; here: boolean }) {
  const din = !!app.unit?.info?.din, [chosen, setOut] = useState<Output>(1), out: Output = din ? 2 : chosen;
  const can = !!app.unit?.info?.features?.sendsSysex;
  const no = f ? whyNotSend(f) : here ? "This file is still on this computer. Put it on the card first: the Pyramid sends from its card." : "Click a file in the list first.", shut = t.shut;
  return (
    <>
      <h3>Send it from the Pyramid <Untested id="send" /></h3>
      {!can ? <Later app={app} what="send" /> : (
        <>
          <div class="row">
            <label class="mute">Out of <select class="field" id="syx-out" value={out} onChange={(e) => setOut(e.currentTarget.value === "2" ? 2 : 1)}>{!din && <option value={1}>MIDI A</option>}<option value={2}>MIDI B</option></select></label>
            <button class="btn" id="syx-send" disabled={!!no || !!shut} aria-describedby="syx-send-why" onClick={() => f && void t.send(f, out)}>Send</button>
          </div>
          <p class="mute" id="syx-send-why">{no ?? shut ?? `Set the other unit to receive first. The Pyramid reads the file from its card and sends it out of ${OUTPUTS[out]}, with a pause of 0.1 s after each message. Notes for that output are dropped meanwhile; the clock goes on.`}</p>
          {din && <p class="mute" id="syx-a-taken">{A_TAKEN}</p>}
          <p class="mute">USB isn't offered here: those bytes would only come to this computer, and Save to computer gives you the same file faster. To send to another program, use the Pyramid's own page: SAVE/LOAD, pad 1.</p>
        </>
      )}
    </>
  );
}

function Catch({ app, t }: { app: App; t: Traffic }) {
  const din = !!app.unit?.info?.din, [chosen, setFrom] = useState<Input>(1), from: Input = din ? 2 : chosen;
  const can = !!app.unit?.info?.features?.catchesSysex, shut = t.shut;
  return (
    <>
      <h2>Catch a dump <Untested id="catch" /></h2>
      <p class="mute">The Pyramid listens, you start the dump on the other unit, and it is kept on the card as a new file: DUMP001.SYX and so on.</p>
      {!can ? <Later app={app} what="catch" /> : (
        <>
          <div class="row">
            <label class="mute">In from <select class="field" id="syx-in" value={from} onChange={(e) => setFrom(e.currentTarget.value === "2" ? 2 : 1)}>{!din && <option value={1}>MIDI IN</option>}<option value={2}>USB</option></select></label>
            <button class="btn" id="syx-listen" disabled={!!shut} aria-describedby="syx-listen-why" onClick={() => void t.listen(from)}>Listen</button>
          </div>
          {din && <p class="mute" id="syx-in-taken">{IN_TAKEN}</p>}
          <p class="mute" id="syx-listen-why">{shut ?? (from === 1
            ? `Connect the other unit's MIDI OUT to the Pyramid's MIDI IN. At most ${MOST.toLocaleString("en")} bytes, less with a large project loaded.`
            : "For a dump that another program on this computer sends to the Pyramid, such as a librarian or a DAW. While it runs, the buttons on the Panel tab wait. On Windows two programs often can't use the Pyramid at once. To put a file from this computer on the card, use Put files on the card: that is safer and faster.")}</p>
        </>
      )}
    </>
  );
}

/** Taking a file off, one step after the other, as a project on the Card tab: read it, keep the copy, say that it is there, remove it. */
function Leave({ s, a }: { s: Shelf; a: Going }) {
  const off = !!s.closed || !!s.busy, { f, given } = a, name = shown(f.name);
  const no = <button class="btn small" id="syx-keep-it" data-here={f.bytes && !f.bytes.length ? "" : undefined} disabled={!!s.busy} onClick={() => s.ask(null)}>Keep it on the card</button>;
  return (
    <Question id="syx-asking" label="Remove a file" stage={`${!!f.bytes} ${given}`} no={s.busy ? null : () => s.ask(null)}>
      {!f.bytes ? (
        <>
          Remove {name} from the card? First the page reads it, {takes(f.size)}, and you keep a copy.
          <div class="row"><button class="btn small" id="syx-copy" data-here="" disabled={off} onClick={() => void s.copy()}>Read it for the copy</button>{no}</div>
        </>
      ) : given === "no" ? (
        <>
          Remove {name} from the card? The page has read it: keep the copy now. Nothing has been removed yet.
          <div class="row"><button class="btn small main" id="syx-keep" data-here="" disabled={!!s.busy} onClick={() => void s.keepCopy()}>Save the copy…</button>{no}</div>
        </>
      ) : (
        <>
          {!f.bytes.length ? `There is nothing in ${name}.` : given === "saved" ? <>The copy was saved as {name}, or the name you gave it, where you chose.</>
            : <>{given === "instead" && `${NOT_THERE(name)} `}Is {name} in your downloads? The page can't see that, and the browser may have refused it. Look before you go on: after this it is the only copy.</>}
          <div class="row"><button class="btn small" id="syx-remove-yes" disabled={off} onClick={() => void s.remove()}>{given !== "saved" ? "It is there: remove it from the card" : "Remove it from the card"}</button>
            {f.bytes.length > 0 && <button class="btn small" id="syx-keep" data-here="" disabled={!!s.busy} onClick={() => void s.keepCopy()}>Save the copy again…</button>}{no}</div>
        </>
      )}
    </Question>
  );
}

export function SysexView({ app }: { app: App }) {
  const s = useWork(shelf(app)), t = useWork(traffic(app));
  const files = s.files, sel = s.selected, r = sel?.report, shut = s.closed;
  const row = (f: Kept, here: boolean) => (
    <tr key={`${here}${f.name}`} class={f === sel ? "sel" : ""}>
      <td><button class="pick" aria-pressed={f === sel} disabled={!!s.busy} onClick={() => void s.look(f)}>{shown(f.name)}{here && <small>on this computer</small>}{!here && /\.bad$/i.test(f.name) && <small>came in damaged</small>}</button></td>
      <td>{holds(f.report) || f.caught?.replace(/, damaged:.*/, ", damaged") || <span class="mute">not opened</span>}</td>
      <td class="size">{kb(f.size)}</td>
      <td>{here
        ? <>
            <button class="btn small" disabled={!!shut || !!s.busy} onClick={() => void s.put([f])}>Put on the card</button>{" "}
            <button class="btn small" disabled={!!s.busy} aria-label={`Drop ${shown(f.name)} from this list`} onClick={() => s.drop(f)}>Drop</button>
          </>
        : <>
            <button class="btn small" disabled={!!s.busy} aria-label={`Save ${shown(f.name)} to the computer`} onClick={() => void s.toComputer(f)}>Save to computer</button>{" "}
            <button class="btn small" disabled={!!shut || !!s.busy} aria-label={`Remove ${shown(f.name)}`} data-asked={s.asking?.f === f ? "" : undefined} onClick={() => s.ask(f)}>Remove…</button>
          </>}</td>
    </tr>
  );
  return (
    <>
      <Live app={app} t={t} />
      <Said w={s} />
      <div class="two">
        <DropCard take={(f) => void s.take(f)}>
          <h2>On the Pyramid's card <Untested id="sysex" /></h2>
          <p class="mute">The <code>SYX</code> folder. Click a file to look inside.</p>
          {(files?.length || s.here.length) ? (
            <table class="files stack">
              <thead><tr><th>File</th><th>Holds</th><th>Size</th><th /></tr></thead>
              <tbody>{files?.map((f) => row(f, false))}{s.here.map((f) => row(f, true))}</tbody>
            </table>
          ) : null}
          {s.asking && <Leave s={s} a={s.asking} />}
          {files && files.length > 0 && <p class="mute">Remove takes a file off the card, after you have kept a copy. <Untested id="remove" /></p>}
          {files && !files.length && <p>There are no .syx files on the card yet.</p>}
          <Shut w={s} app={app} id="syx-shut" more=" You can look into files from this computer without it." />
          <div class="row">
            <button class={`btn ${files ? "" : "main"}`} id="syx-read" disabled={!!shut || !!s.busy} onClick={() => void s.refresh()}>{files ? "Read again" : "Read the card"}</button>
            <PickFiles id="syx-pick" accept=".syx,.SYX" main={!!files} take={(f) => void s.take(f)}>{shut ? "Open files…" : "Put files on the card…"}</PickFiles>
            <span class="mute">or drop .syx files here</span>
          </div>
        </DropCard>
        <div class="card">
          <h2>{sel ? shown(sel.name) : "Look inside a file"}</h2>
          {!sel && <p class="mute">Whose it is, whether it is whole, and how long it takes to send.</p>}
          {sel && !r && sel.caught && (
            <div id="syx-caught">
              <p>Caught just now: {sel.caught}.{/\.bad$/i.test(sel.name) ? "" : " The Pyramid read it back and found it the same."}</p>
              <div class="row"><button class="btn" id="syx-look" disabled={!!shut || !!s.busy} onClick={() => void s.look(sel)}>Look inside</button><span class="mute">Reads it over USB, {takes(sel.size)}. Do that before you send it.</span></div>
            </div>
          )}
          {r && (
            <table class="report" id="syx-report"><tbody>
              <tr><td>Maker</td><td>{r.maker}</td></tr>
              <tr><td>Messages</td><td class={r.whole ? "" : "bad"}>{wholeness(r)}</td></tr>
              <tr><td>Time to send</td><td>{time(r.seconds.flat)} at MIDI speed, {time(r.seconds.paused)} with a pause of 0.1 s after each message</td></tr>
              <tr><td>Firmware update?</td><td class={r.firmware ? "bad" : ""}>{r.firmware ? `Looks like one: ${r.firmware}.` : "It doesn't look like one."}</td></tr>
              {r.ours && <tr><td>For this Pyramid</td><td class="bad">It has messages of the kind our own firmware obeys (F0 7D). It will not be sent.</td></tr>}
            </tbody></table>
          )}
          <Send app={app} t={t} f={sel && !s.here.includes(sel) ? sel : null} here={!!sel && s.here.includes(sel)} />
          <hr class="files-hr" />
          <Catch app={app} t={t} />
        </div>
      </div>
      <p class="mute">Files that look like firmware updates can be kept on the card, but this page will not send them: some units need exact pauses, and a bad send can leave one dead. This page can't know every maker's updates, so look at what a file is before you send it. The Pyramid's own SEND page (SAVE/LOAD, pad 1) sends any whole file and asks nothing.</p>
    </>
  );
}
