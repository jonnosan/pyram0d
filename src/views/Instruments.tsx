/** The names a Pyramid shows for controllers and notes: its definition files, read from the card, changed here and put back. */
import { useEffect, useState } from "preact/hooks";
import type { App, Definition } from "../contracts.js";
import { CONTROLS, NOTES, place } from "../files/definitions.js";
import { editor, type Editor } from "../files/editor.js";
import { PLACES } from "../files/reader.js";
import { count, shown } from "../files/text.js";
import { NOT_THERE } from "../files/save.js";
import { Untested } from "./bits.js";
import { DropCard, PickFiles, Question, Said, Shut, useWork } from "./files-common.js";

const has = (d: Definition) => [d.controls.size ? `${d.controls.size} CC` : "", d.notes.size ? count(d.notes.size, "note") : ""].filter(Boolean).join(", ") || "no names";

/** The names of controllers or notes. A field that was shown stays when it is emptied. */
function Names({ e, d, what, all }: { e: Editor; d: Definition; what: "controls" | "notes"; all: boolean }) {
  const named = d[what], most = what === "notes" ? NOTES : CONTROLS;
  const [seen] = useState(() => new Set(named.keys()));
  for (const k of named.keys()) seen.add(k);
  const numbers = Array.from({ length: most }, (_, n) => n).filter((n) => all || !seen.size || seen.has(n));
  return (
    <div class="names">
      {numbers.map((n) => (
        <label key={n}><span>{n}</span>
          <input aria-label={`${what === "notes" ? "Note" : "Controller"} ${n}`} maxLength={what === "notes" ? 4 : 8} value={named.get(n) ?? ""} disabled={!!e.busy} onInput={(x) => e.rename(what, n, x.currentTarget.value)} />
        </label>
      ))}
    </div>
  );
}

function Edit({ e }: { e: Editor }) {
  const s = e.selected;
  const [what, setWhat] = useState<"controls" | "notes">("controls");
  const [all, setAll] = useState(false);
  const [asking, ask] = useState(false);
  const key = s ? `${e.files.indexOf(s.file)}.${s.at}` : "";
  useEffect(() => ask(false), [key]);
  if (!s) return <div class="card"><h2>No instrument chosen</h2><p class="mute">Read the card, open a file, or make a new one.</p></div>;
  const { file, d, at } = s, blocked = e.blocked, off = !!e.busy;
  const about = file.problems.filter((p) => p.at === undefined || p.at === at);
  const channels = Array.from({ length: 16 }, (_, n) => n + 1);
  return (
    <div class="card" id="def-edit">
      <div class="row" style={{ margin: "0 0 10px" }}>
        <label class="mute">Name <input class="field mono" id="def-name" size={8} maxLength={8} value={d.name} disabled={off} onInput={(x) => e.edit({ name: x.currentTarget.value.replace(/[^\x20-\x7e]/g, "").slice(0, 8) })} /></label>
        <label class="mute">Output <select class="field" id="def-out" value={d.out} disabled={off} onChange={(x) => e.edit({ out: x.currentTarget.value as Definition["out"] })}><option>USB</option><option>A</option><option>B</option></select></label>
        <label class="mute">Channel <select class="field" id="def-channel" value={String(d.channel)} disabled={off} onChange={(x) => e.edit({ channel: Number(x.currentTarget.value) })}>
          {channels.map((n) => <option key={n} value={String(n)}>{n}</option>)}<option value="0">any other</option></select></label>
      </div>
      <p class="mute">{shown(e.nameOf(file))}{file.definitions.length > 1 ? `, with ${count(file.definitions.length - 1, "other instrument")}` : ""} · {file.was ? (file.changed ? "changed, not on the card yet" : "on the card") : "not on the card yet"}</p>
      <div class="row">
        <button class="btn" aria-pressed={what === "controls"} onClick={() => setWhat("controls")}>Controls</button>
        <button class="btn" aria-pressed={what === "notes"} onClick={() => setWhat("notes")}>Notes</button>
        <label class="mute"><input type="checkbox" id="def-all" checked={all} onChange={(x) => setAll(x.currentTarget.checked)} /> show every number</label>
        <span class="mute">8 characters for a control, 4 for a note</span>
      </div>
      <Names key={`${key}.${what}`} e={e} d={d} what={what} all={all} />
      {about.length > 0 && !(file.changed && file.was) && (
        <ul class="warns" id="def-problems">{about.map((p, i) => <li key={i} class={p.level}>{p.text}</li>)}</ul>
      )}
      <div class="row">
        <button class="btn main" id="def-put" disabled={!!blocked} aria-describedby="def-why" onClick={() => void e.put()}>Put on the card</button>
        <button class="btn" id="def-save" onClick={() => e.toComputer()}>Save to computer</button>
        {file.was && file.changed && <button class="btn" id="def-undo" disabled={off} onClick={() => e.undo()}>Undo my changes</button>}
        <button class="btn" id="def-remove" disabled={off} onClick={() => ask(true)}>Remove…</button>
      </div>
      {asking && (
        <Question label="Remove" stage={String(e.copied)} no={() => ask(false)}>
          {e.removal}
          {(e.copied === "given" || e.copied === "instead") && <p>{e.copied === "instead" && `${NOT_THERE("The copy")} `}Is the copy in your downloads? The page can't see that. Look before you go on: after this it is the only one.</p>}
          {e.copied === "saved" && <p>The copy was saved where you chose.</p>}
          <div class="row">
            {e.copied && <button class="btn small" id="def-keep" data-here="" onClick={() => void e.keepCopy()}>{e.copied === "no" ? "Save the copy…" : "Save the copy again…"}</button>}
            {e.copied !== "no" && <button class="btn small" id="def-remove-yes" onClick={() => { ask(false); void e.remove(); }}>{e.copied !== "saved" ? "It is there: remove it" : "Yes, remove it"}</button>}
            <button class="btn small" data-here={e.copied ? undefined : ""} onClick={() => ask(false)}>No</button>
          </div>
        </Question>
      )}
      <p class="mute" id="def-why">{blocked ?? (file.was ? "The old file stays on the card under another name, and is given to the browser too. Switch the Pyramid off and on to see the names." : "Switch the Pyramid off and on to see the names.")}</p>
    </div>
  );
}

export function InstrumentsView({ app }: { app: App }) {
  const e = useWork(editor(app));
  const shut = e.closed, sel = e.selected, waiting = e.files.filter((f) => !f.was).reduce((n, f) => n + f.definitions.length, 0);
  const none = e.files.filter((f) => !f.definitions.length);
  return (
    <>
      <Said w={e} />
      <div class="two wide-right">
        <DropCard take={(f) => void e.openFiles(f)}>
          <h2>Instrument names <Untested id="names" /></h2>
          <p class="mute" id="def-used">
            {e.read ? `${e.used} of ${PLACES} places used. ` : ""}{waiting ? `${waiting} not on the card yet. ` : ""}The Pyramid reads them when it is switched on, if SETTINGS, MISC, LOAD DEFINITION is on.
          </p>
          {!e.read && e.onCard.length > 0 && <p class="mute">These were read before. Read the card again before you put anything on it.</p>}
          <table class="files"><tbody>
            {e.files.flatMap((f, i) => f.definitions.map((d, at) => (
              <tr key={`${i}.${at}`} class={sel?.file === f && sel.at === at ? "sel" : ""}>
                <td><button class="pick" aria-pressed={sel?.file === f && sel.at === at} onClick={() => e.select(f, at)}>{shown(d.name) || "(no name)"}{f.changed && <small>{f.was ? "changed" : "new"}</small>}</button></td>
                <td>{place(d)}</td><td>{has(d)}</td>
              </tr>
            )))}
          </tbody></table>
          {none.length > 0 && <p class="mute">The Pyramid also opens {none.slice(0, 5).map((f) => shown(e.nameOf(f))).join(", ")}{none.length > 5 ? " and more" : ""}, with no instrument in {none.length === 1 ? "it" : "them"}.</p>}
          <Shut w={e} app={app} id="def-shut" more=" You can make and open files without it." />
          <div class="row">
            <button class={`btn ${e.read ? "" : "main"}`} id="def-read" disabled={!!shut || !!e.busy} onClick={() => void e.refresh()}>{e.read ? "Read again" : "Read the card"}</button>
            <button class="btn" id="def-new" disabled={!!e.busy} onClick={() => e.create()}>New</button>
            <button class="btn" id="def-copy" disabled={!sel || !!e.busy} onClick={() => e.copy()}>Copy</button>
            <PickFiles id="def-open" accept=".txt,.TXT,text/plain" take={(f) => void e.openFiles(f)}>Open a file…</PickFiles>
          </div>
          {e.problems.length > 0 && <ul class="warns" id="def-all-problems">{e.problems.slice(0, 20).map((p, i) => <li key={i} class={p.level}>{p.text}</li>)}{e.problems.length > 20 && <li>And {e.problems.length - 20} more.</li>}</ul>}
          <p class="mute">Two instruments on one output and channel: the Pyramid uses only the first.</p>
        </DropCard>
        <Edit e={e} />
      </div>
    </>
  );
}
