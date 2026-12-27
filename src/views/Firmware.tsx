/** Putting our firmware on, updating it, going back, and what to do when it doesn't start. The words are guide.ts, the order journey.ts. */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { keepFile } from "jtx-panel-kit/files/save";
import type { App } from "../contracts.js";
import { bench, type Bench } from "../firmware/bench.js";
import { demoStock, DEMO_WORDS, ONLY_OURS, OURS, SHOWS, SQUARP_PAGE, STARTS, STILL, stepsOf, waysFor, type Journey, type Kept, type Route, type Shows, type Step, type Via } from "../firmware/index.js";
import { canPickFolder, pickFolder } from "../firmware/cardfolder.js";
import { open, Pace } from "../files/work.js";
import { shown } from "../files/text.js";
import { labelOf, TRIALS } from "../tried.js";
import { FirmwareSource, Go, Troubles, Untested } from "./bits.js";
import { Ports } from "./Connection.js";
import { DemoSwitch } from "./DemoBox.js";
import { PickFiles, useWork } from "./files-common.js";

const WAYS: Record<`${Route}-${Via}`, { title: string; text: string } | null> = {
  "install-reader": { title: "My Pyramid still has its original firmware", text: "Put ours on, with its SD card and a card reader. Allow half an hour or more." },
  "install-usb": null,
  "update-reader": null,
  "update-usb": { title: `Update to ${OURS}`, text: "Over the USB lead, from 4.03-M3, M4 or M5. It erases the saved settings, as every update does." },
  "recover-usb": null,
  "back-usb": { title: "Go back to Squarp's firmware, over USB", text: "For a Pyramid that is connected here. No card reader needed." },
  "back-reader": { title: "Go back to Squarp's firmware, with a card reader", text: "For a Pyramid with our firmware, also one that this page can't reach." },
  "recover-reader": { title: "It doesn't start any more", text: "Dark, or stuck on some words: what to try, and how to put Squarp's firmware on." },
};
const LARGEST = 4_000_000;
const size = (n: number) => `${Math.round(n / 1000).toLocaleString("en")} KB`;
/** The file, or why it wasn't opened. `like`: what it should have been. */
const opened = async (f: File, like: string) => f.size > LARGEST ? `This file has ${size(f.size)}, and ${like}. It is another file.` : open(f, LARGEST);
const openStock = (f: File) => opened(f, "PyraOs.bin 4.03 has about 568 KB").then((b) => typeof b === "string" ? `${b} Choose the PyraOs.bin that you downloaded from Squarp's page.` : b);

function Ticks({ j, s }: { j: Journey; s: Step }) {
  const one = (t: { id: string; text: string }, type: "checkbox" | "radio") => (
    <label class="check tick" key={t.id}><input type={type} name={type === "radio" ? s.id : undefined} id={`tick-${t.id}`} checked={j.ticked(t.id)} disabled={j.running} onChange={(e) => j.tick(t.id, e.currentTarget.checked)} /> {t.text}</label>
  );
  return <>{s.oneOf?.map((t) => one(t, "radio"))}{s.ticks?.map((t) => one(t, "checkbox"))}</>;
}

function FileStep({ b, j }: { b: Bench; j: Journey }) {
  const f = j.file;
  const take = async (x: File | undefined) => {
    if (!x) return;
    const bytes = await openStock(x);
    if (typeof bytes === "string") j.cantTake(bytes);
    else await j.pick(bytes);
  };
  const page = <a class="btn" id="squarp-page" href={SQUARP_PAGE} target="_blank" rel="noopener noreferrer">Open Squarp's download page</a>;
  return (
    <>
      <div class="row">
        {j.wants === "ours" && page}
        {b.demo
          ? <><button class="btn main" id="demo-file" onClick={() => void j.pick(demoStock())}>Choose PyraOs.bin (the demo's)</button>
              <button class="btn" id="demo-file-bad" onClick={() => void j.pick(demoStock().fill(0, 9000, 9100))}>Choose a damaged one</button></>
          : <PickFiles id="fw-pick" accept=".bin,.BIN" main={f.is !== "ready"} take={(x) => void take(x[0])}>Choose {j.wants === "ours" ? "PyraOs.bin" : "Squarp's file"}…</PickFiles>}
        {j.wants === "stock" && page}
      </div>
      <p role="status" id="file-state" class={f.is === "bad" ? "bad" : ""}>
        {f.is === "checking" ? "Checking…" : f.is === "bad" ? f.why
          : f.is === "ready" ? <>{f.what === "ours" ? (j.hasStock ? "It is Squarp's 4.03. The finished file is made and checked." : `It is our finished ${OURS}, whole.`) : "It is Squarp's 4.03, exactly."} <small>{f.length.toLocaleString("en")} bytes, SHA-256 <code>{f.sha256}</code></small></> : ""}
      </p>
    </>
  );
}

/** With the demo unit it is always as in Chrome: there a card can be chosen, and the real one is best done there. */
const byPage = (b: Bench) => b.demo || canPickFolder();
function PutReader({ b, j, s }: { b: Bench; j: Journey; s: Step }) {
  const file = j.toSave(), c = j.onCard, can = byPage(b), [asked, ask] = useState(false);
  const alone = j.wants === "ours" && !!file && !j.hasStock;
  const choose = () => b.demo ? ask(true) : void pickFolder().then((d) => {
    if (b.journey !== j || j.at !== "put") return; // somebody has gone elsewhere meanwhile
    return d ? j.putInFolder(d) : j.noCard();
  }, (e: unknown) => j.noFolder(e instanceof Error ? e.message : String(e)));
  return (
    <>
      {alone && <p id="fw-one-file">{ONLY_OURS.back}</p>}
      {can && <>
        <div class="row"><button class={`btn ${c.is === "done" ? "" : "main"}`} id="card-choose" disabled={!file || j.running} onClick={choose}>{c.is === "running" ? "Writing…" : c.is === "done" ? "Choose it again…" : "Choose the card…"}</button></div>
        {asked && <fieldset id="demo-folders"><legend>Demo: here the browser's own window opens. What do you choose in it?</legend>
          <div class="row">{b.demoFolders().map((f) => <button class="btn" key={f.id} id={`demo-folder-${f.id}`} onClick={() => (ask(false), b.demoPutIn(f.dir))}>{f.what}</button>)}
            <button class="btn" id="demo-folder-none" onClick={() => (ask(false), j.noCard())}>Cancel</button></div>
        </fieldset>}
        <div role="status" id="card-state">
          {c.is === "running" && <p>Writing the files and reading them back. Leave the card in.</p>}
          {(c.is === "done" || c.is === "bad") && <p class={c.is === "done" ? "good" : "bad"}>{c.text}</p>}
          {j.warning && <p class="bad" id="card-damaged">{j.warning}</p>}
          {c.is === "done" && j.unopened && <p class="bad" id="card-unopened">{j.unopened}</p>}
          {c.is === "ask" && <><p class="bad">{c.text}</p><div class="row"><button class="btn" id="card-sure" onClick={() => void j.putInFolder(undefined, true)}>Yes, this is the card</button></div></>}
        </div>
      </>}
      {c.is !== "done" && c.is !== "running" && <details id="by-hand" open={!can}><summary>{can ? "Or put the files on by hand" : "By hand, one after the other:"}</summary>
        {s.byHand && <ol class="todo">{s.byHand.map((t) => (alone && t.startsWith("Save both files") ? ONLY_OURS.save : t)).map((t) => <li key={t}>{t}</li>)}</ol>}
        <ByHand b={b} j={j} /></details>}
      {b.demo && b.formatted && j.saved && <div class="row"><button class="btn" id="demo-copy-back" onClick={() => b.demoCopyBack()}>Copy the rest back to the demo's card</button></div>}
    </>
  );
}
/** The place that was chosen for it, the card itself perhaps, didn't take it. */
const NOT_TAKEN = (name: string) => `${name} couldn't be written where you chose: what lies there now may be empty or cut short. Don't use it.`;
function ByHand({ b, j }: { b: Bench; j: Journey }) {
  const file = j.toSave(), stock = j.stockToSave(), ours = j.wants === "ours", [beside, setBeside] = useState<"no" | "yes" | "failed">("no");
  const like = `the one for the card has about ${size(file?.bytes.length ?? 0)}`;
  const save = async (f: { name: string; bytes: Uint8Array }) => {
    const how = await keepFile(f.name, f.bytes);
    if (how === "failed") j.couldntSave(`${NOT_TAKEN(f.name)} Save it once more, there or in another place.`);
    else if (how !== "no") j.didSave(how);
  };
  const saveBeside = async (f: { name: string; bytes: Uint8Array }) => {
    const how = await keepFile(f.name, f.bytes);
    if (how !== "no") setBeside(how === "failed" ? "failed" : "yes");
  };
  return (
    <>
      <div class="row">
        {b.demo
          ? <><button class="btn" id="demo-put" disabled={!file} onClick={() => b.demoPut("PyraOs.bin")}>Put {ours ? "both files" : "it"} on the demo's card</button>
              <button class="btn" id="demo-put-wrong" disabled={!file} onClick={() => b.demoPut("PyraOs (1).bin")}>…under the wrong name</button></>
          : <><button class={`btn ${j.saved ? "" : "main"}`} id="fw-save" disabled={!file} onClick={() => file && void save(file)}>Save PyraOs.bin ({ours ? "ours" : "Squarp's"})…</button>
              {stock && <button class={`btn ${j.saved && beside !== "yes" ? "main" : ""}`} id="fw-save-stock" onClick={() => void saveBeside(stock)}>Save PyraOs-stock.bin (Squarp's, your way back)…</button>}
              <PickFiles id="fw-look" accept=".bin,.BIN" take={(x) => void (async () => {
                const f = x[0], bytes = f && (await opened(f, like));
                if (!f || !bytes) return;
                if (typeof bytes === "string") j.cantLook(`${bytes} Choose PyraOs.bin on the card.`);
                else j.look(f.name, bytes);
              })()}>Look at the file on the card…</PickFiles></>}
      </div>
      {!b.demo && j.saved && <p id="fw-saved" role="status">{j.saved === "saved" ? "It was saved where you chose. If that wasn't the card, copy it there."
        : "The browser put it among your downloads, not on the card, and perhaps as PyraOs (1).bin, since Squarp's file has the same name. Copy the newest one to the card, and call it PyraOs.bin there."}{beside === "yes" && " The same goes for PyraOs-stock.bin."}</p>}
      {beside === "failed" && stock && <p id="fw-stock-failed" class="bad" role="alert">{NOT_TAKEN(stock.name)} It is your way back: save it once more, there or in another place.</p>}
      {j.looked && <p id="looked" role="status" class={j.looked.good ? "good" : "bad"}>{j.looked.say}</p>}
      {!b.demo && j.saved && !j.looked && <label class="check tick"><input type="checkbox" id="fw-unseen" checked={j.unseen} onChange={(e) => j.sawMyself(e.currentTarget.checked)} /> I can't let the page look. I saw myself that PyraOs.bin on the card has {file?.bytes.length.toLocaleString("en")} bytes</label>}
    </>
  );
}

let pace = new Pace();
function PutUsb({ app, j }: { app: App; j: Journey }) {
  const p = j.put, on = !!app.card && !!app.unit?.info?.features?.card && (j.running || app.unit.session.status.phase === "ready"), g = p.is === "running" ? p.progress : null;
  const start = () => {
    pace = new Pace();
    void j.putOnCard();
  };
  return (
    <>
      {!on && <p class="bad" id="put-shut">The Pyramid isn't answering. Connect it first.</p>}
      <div class="row">
        <button class="btn main" id="put-start" disabled={!on || j.running || p.is === "done"} onClick={start}>{p.is === "failed" ? "Go on" : "Put it on the card"}</button>
        {j.running && <button class="btn" id="put-stop" onClick={() => j.stop()}>Stop</button>}
      </div>
      <div role={p.is === "running" ? undefined : "status"} id="put-state">
        {p.is === "running" && <><span class="aloud" role="status">Putting the file on the card</span><p>{g?.doing ?? "Starting"}{g?.total ? `: ${Math.floor((100 * g.done) / g.total)}%` : ""} {g && (pace.next(g) ?? "")}</p>{g?.total ? <progress max={g.total} value={g.done} /> : null}</>}
        {p.is === "done" && <p class="good">The file is on the card, read back whole. The Pyramid still runs on the old one until the next step.</p>}
        {p.is === "failed" && <p class={p.stopped ? "" : "bad"}>{p.why}{p.left.length > 0 && ` On the card now: ${p.left.join(", ")}.`}</p>}
      </div>
    </>
  );
}

const DISPLAY: readonly [Shows, string][] = [
  ["ours", `INFO says ${SHOWS.ours.name} and ${SHOWS.ours.version}`],
  ["stock", `INFO says ${SHOWS.stock.version} alone, without PYRAM0D or M3`],
  ["older", "INFO still says PYRAM0D M4, PYRAM0D M5 or 4.03-M3"],
  ["ready-to-jump", "READY TO JUMP, and it stays there"],
  ["no-file", "That it finds no card or no PyraOs"],
  ["write-error", "ERASE ERROR or FLASH ERROR"],
  ["dark", "Nothing, or it stays on its first picture"],
];
function Flash({ app, b, j }: { app: App; b: Bench; j: Journey }) {
  const v = j.shows && j.shows !== j.wants ? j.verdict() : null;
  return (
    <>
      {app.demo && <DemoSwitch demo={app.demo} encoder />}
      <fieldset><legend>What does yours show?</legend>
        {DISPLAY.map(([id, text]) => <label class="check tick" key={id}><input type="radio" name="shows" id={`shows-${id}`} checked={j.shows === id} onChange={() => j.say(id)} /> {text}</label>)}
      </fieldset>
      {v && <div id="flash-trouble"><p class="bad">{v.say}</p><Troubles only={v.troubles} />
        {j.route !== "recover" && (j.shows === "dark" || j.shows === "ready-to-jump") && <div class="row"><button class="btn" id="to-recover" onClick={() => b.start("recover", "reader")}>The steps for one that doesn't start</button></div>}</div>}
    </>
  );
}

function Ask({ app, b, j }: { app: App; b: Bench; j: Journey }) {
  const v = j.verdict(), h = j.heard;
  return (
    <>
      {app.demo && <DemoSwitch demo={app.demo} />}
      {!app.unit && !b.demo && !app.ports && <div class="row"><button class="btn" id="ask-connect" onClick={() => { const back = app.tab; void app.connect().then(() => app.go(back)); }}>Connect…</button></div>}
      {!v.done && app.unit?.session.status.phase !== "ready" && <Ports app={app} />}
      <div class="row"><button class="btn main" id="ask" disabled={!app.unit || h.is === "asking"} onClick={() => void b.ask()}>{h.is === "asking" ? "Asking…" : j.wants === "ours" ? "Is it there?" : "Does it still answer?"}</button></div>
      <p id="heard" class="mute">{h.is === "silent" ? "Nothing answered." : h.is === "answers" ? `It answers: PyraOS ${h.version}.` : ""}</p>
      {(h.is === "silent" || h.is === "answers" || v.done) && <div id="verdict" role="status"><p class={v.done ? "good" : "bad"}>{v.say}</p>{v.troubles.length > 0 && <Troubles only={v.troubles} />}</div>}
    </>
  );
}

function StepBody({ app, b, j, s }: { app: App; b: Bench; j: Journey; s: Step }) {
  const at = j.steps.indexOf(s), last = at === j.steps.length - 1, missing = j.missing(s.id);
  const byReader = s.id === "put" && j.via === "reader", alone = byReader && j.wants === "ours" && j.file.is === "ready" && !j.hasStock;
  const hand = byReader && !byPage(b) ? (alone ? ONLY_OURS.hand : s.handText) : undefined, list = hand ? undefined : s.list;
  const special: ComponentChildren =
    s.id === "see" ? <Troubles only={STARTS} />
    : s.id === "file" ? <FileStep b={b} j={j} />
    : s.id === "put" ? (j.via === "usb" ? <PutUsb app={app} j={j} /> : <PutReader b={b} j={j} s={s} />)
    : s.id === "flash" ? <Flash app={app} b={b} j={j} />
    : s.id === "ask" ? <Ask app={app} b={b} j={j} />
    : s.id === "ready" && b.demo ? <div class="row"><button class="btn" id="demo-format" disabled={b.formatted} onClick={() => b.demoFormat()}>The card is copied: format the demo's card</button>{b.formatted && <span class="mute" role="status">The demo's card is empty. Its copy is on the computer.</span>}</div>
    : s.id === "play" ? <div class="row"><Go app={app} to="Panel" main id="to-panel">Open the panel</Go><Go app={app} to="Card" id="to-card">Open the card</Go></div>
    : s.id === "backup" && j.via === "usb" ? <div class="row"><Go app={app} to="Card" id="to-card">Open the Card tab</Go></div>
    : null;
  return (
    <div class="step-body">
      {(hand ? [hand] : alone ? [ONLY_OURS.text] : s.text).map((t) => <p key={t}>{t}</p>)}
      {list && <ol class="todo">{list.map((t) => <li key={t}>{t}</li>)}</ol>}
      {s.mac && <details open={s.id === "ready"}><summary>On a Mac</summary><p>{s.mac}</p></details>}
      {s.windows && <details open={s.id === "ready"}><summary>On Windows</summary><p>{s.windows}</p></details>}
      {special}
      {s.more && <><h3>{s.more.title}</h3>{s.more.text.map((t) => <p key={t}>{t}</p>)}</>}
      <Ticks j={j} s={s} />
      <div class="row">
        {at > 0 && <button class="btn" id="step-back" disabled={j.running} onClick={() => j.back()}>Back</button>}
        {last && b.demo && j.route === "install" && !app.demoOnly && <button class="btn main" id="step-own" onClick={() => void b.startOwn()}>Now do it on my own Pyramid</button>}
        {last ? <button class="btn" id="step-end" onClick={() => b.leave()}>Done</button>
          : <button class="btn main" id="step-next" disabled={j.running || missing.length > 0} aria-describedby="step-missing" onClick={() => j.next()}>Next</button>}
        <span class="mute" id="step-missing">{last || !missing.length ? "" : missing.length > 1 && (s.ticks?.length ?? 0) + (s.oneOf?.length ?? 0) > 2 ? "First tick the boxes above" : `First: ${missing.join("; ")}`}</span>
      </div>
    </div>
  );
}

function Way({ app, b, j }: { app: App; b: Bench; j: Journey }) {
  const w = WAYS[`${j.route}-${j.via}`];
  // The button that was pressed is gone: whoever works by keyboard goes on at the new step and not at the top of the page. When the tab was
  // only opened again, the focus is on its button and stays there.
  const title = useRef<HTMLElement>(null), was = useRef<string | null>(null);
  useEffect(() => {
    if (was.current !== null || document.activeElement === document.body) title.current?.focus({ preventScroll: true });
    if (was.current !== null) title.current?.scrollIntoView({ block: "nearest" });
    was.current = j.at;
  }, [j, j.at]);
  return (
    <div class="card" id="way">
      <div class="row head"><h2>{w?.title} {j.label && <span class="untested">{j.label}</span>}</h2><button class="btn small" id="way-leave" disabled={j.running} onClick={() => b.leave()}>All ways</button></div>
      {b.said && j.at === j.steps[0]?.id && <p class="files-said" role="status" id="way-said">{b.said}</p>}
      {b.demo && <p class="files-said">{DEMO_WORDS}</p>}
      <ol class="steps">
        {j.steps.map((s) => {
          const here = s.id === j.at, done = !here && j.open(s.id) && j.missing(s.id).length === 0 && j.steps.indexOf(s) < j.steps.findIndex((x) => x.id === j.at);
          return (
            <li key={s.id} class={here ? "here" : done ? "done" : ""} {...(here ? { "aria-current": "step" as const } : {})} id={`at-${s.id}`}>
              {done ? <button class="link" disabled={j.running} onClick={() => j.go(s.id)}>{s.title}</button> : <b {...(here ? { ref: title, tabIndex: -1 } : {})}>{s.title}</b>}
              {here && s.id === "fit" && j.route === "install" && !b.demo && <p>Not sure? <button class="link" id="practise-here" onClick={() => { app.startDemo({ firmware: "original" }); b.start("install", "reader"); }}>Practise on a demo unit first</button>, with every step and made-up files.</p>}
              {here && <StepBody app={app} b={b} j={j} s={s} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** After a reload: on from the step of before, with the file chosen anew, and the card asked about. */
function GoOn({ b, k }: { b: Bench; k: Kept }) {
  const steps = stepsOf(k.route, k.via) ?? [], at = steps.findIndex((s) => s.id === k.step), file = at > steps.findIndex((s) => s.id === "file");
  const [still, say] = useState(false);
  return (
    <div class="card" id="go-on">
      <h2>You were at step {at + 1}: {steps[at]?.title}</h2>
      <p>{WAYS[`${k.route}-${k.via}`]?.title}. The page still has your ticks{file ? ", but not the file: choose Squarp's PyraOs.bin 4.03 again to go on." : "."}</p>
      {k.put && <><label class="check tick"><input type="checkbox" id="go-on-still" checked={still} onChange={(e) => say(e.currentTarget.checked)} /> {STILL[k.via]}</label>
        <p class="mute">If that isn't so, leave the box empty: the page then goes back to the steps about the card.</p></>}
      <div class="row">
        {file ? <PickFiles id="go-on-pick" accept=".bin,.BIN" main take={(x) => x[0] && void openStock(x[0]).then((f) => b.resume(k, still, f))}>Choose PyraOs.bin…</PickFiles>
          : <button class="btn main" id="go-on-yes" onClick={() => void b.resume(k, still, null)}>Go on from there</button>}
        <button class="btn" id="go-on-no" onClick={() => b.forget()}>Forget it</button>
      </div>
    </div>
  );
}

export function FirmwareView({ app }: { app: App }) {
  const b = useWork(bench(app)), j = b.journey, info = app.unit?.session.status.phase === "ready" ? app.unit.info : null;
  if (j) return <Way app={app} b={b} j={j} />;
  const label = labelOf(TRIALS.install.state), kept = app.demo || app.demoOnly ? null : b.keeps;
  return (
    <>
      {b.said && <p class="files-said" role="status">{b.said}</p>}
      {kept && <GoOn b={b} k={kept} />}
      <div class="card">
        <h2>Firmware {label && <span class="untested">{label}</span>}</h2>
        <p>{info?.features ? <>This {app.demo ? "demo unit" : "Pyramid"} runs <b>PyraOS {info.version}</b>, our add-on to Squarp's 4.03.{info.version !== OURS && <> <span id="newer">There is a newer one, {OURS}: the Pyramid then {info.features.sendsSysex ? "also" : "sends SysEx files from its card, and"} catches SysEx dumps. It is up to you: what you have goes on working with this page.</span></>}</>
          : info ? <>This page doesn't know PyraOS {shown(info.version)}. To put ours on, first go back to Squarp's 4.03 with a card reader, then start again here. Or load the page again: there may be a newer one.</>
          : app.demo && !app.demoOnly && app.demo.firmware === "original" ? "The demo unit has its original firmware, so nothing answers. Take the first way."
          : "The page needs our add-on to PyraOS 4.03 on the Pyramid. It is free, your projects stay as they are, and there is a way back. Every update erases the Pyramid's saved settings and the tuning of its CV outputs: the steps say what to note first."}</p>
        {app.demo && !app.demoOnly && <p id="own-instead">These ways are for the demo unit. <button class="link" id="way-own" onClick={() => void b.startOwn()}>Put it on my own Pyramid instead</button></p>}
        <div class="ways">
          {waysFor(info).map(({ route, via }) => {
            const w = WAYS[`${route}-${via}`];
            return w && <div key={`${route}-${via}`}><button class="btn" id={`way-${route}-${via}`} onClick={() => b.start(route, via)}>{w.title}</button><p class="mute">{w.text}</p></div>;
          })}
        </div>
      </div>
      <div class="card">
        <h2>Practise first</h2>
        <p class="mute">The demo unit goes through every step, and things go wrong on it as they do on a real one. Its files are made up.</p>
        <div class="row">
          <button class="btn" id="practise-install" onClick={() => app.startDemo({ firmware: "original" })}>A demo unit with its original firmware</button>
          <button class="btn" id="practise-update" onClick={() => { app.startDemo({ firmware: "4.03-M4" }); app.go("Firmware"); }}>A demo unit with 4.03-M4, to update</button>
        </div>
      </div>
      <p class="mute">Nothing of Squarp's is on this page: you bring their file, and the page adds our changes to it on your computer. <FirmwareSource>The source code of our changes</FirmwareSource> is open, with a script that builds the same file. We use it on an MK1; on an MK2 or MK3: <Untested id="models" /></p>
    </>
  );
}
