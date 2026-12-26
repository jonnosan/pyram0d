/** Pieces of the SysEx and Instruments tabs. */
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import type { App } from "../contracts.js";
import type { Work } from "../files/work.js";
import "./files.css";

/** Draws again when the state behind the tab changes. */
export function useWork<T extends { subscribe(fn: () => void): () => void }>(w: T): T {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    again(undefined);
    return w.subscribe(() => again(undefined));
  }, [w]);
  return w;
}

const nothing = () => {
  const a = document.activeElement;
  return !a || a === document.body;
};
const usable = (b: Element | null | undefined): b is HTMLElement => b instanceof HTMLElement && b.isConnected && !b.matches(":disabled");
const near = (el: Element | null | undefined) => el?.scrollIntoView({ block: "nearest" });

/** What is going on, or how the last thing went. It comes into sight when something begins and when it ends. While it runs the buttons can't be
 *  used, so the browser takes the focus from the one that was pressed: it is given back at the end, unless something else has it by then.
 *  Read aloud are only the beginning and the end; how far it is stands in the bar. */
export function Said({ w }: { w: Work }) {
  const b = w.busy, on = b !== null, box = useRef<HTMLDivElement>(null), from = useRef<Element | null>(null), last = useRef<Element | null>(null), first = useRef(true);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const into = (e: FocusEvent) => (last.current = e.target as Element), point = () => (last.current = null);
    document.addEventListener("focusin", into);
    document.addEventListener("pointerdown", point, true);
    return () => (document.removeEventListener("focusin", into), document.removeEventListener("pointerdown", point, true));
  }, []);
  useLayoutEffect(() => {
    // the button may be gone already, with the question it stood in
    if (on) from.current = nothing() ? last.current : document.activeElement;
    else if (from.current) {
      const was = from.current;
      from.current = null;
      if (!nothing()) return;
      if (usable(was)) was.focus({ preventScroll: true });
      // gone with what it was about: then to the words about that, which may come a moment later
      else setTimeout(() => nothing() && box.current?.querySelector<HTMLElement>("#said-ok")?.focus({ preventScroll: true }), 50);
    }
  }, [on]);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    near(box.current);
  }, [on, w.said, w.note]);
  useEffect(() => {
    if (!w.stopping) return setLong(false);
    const t = setTimeout(() => setLong(true), 1200);
    return () => clearTimeout(t);
  }, [w.stopping]);
  return (
    <div ref={box}>
      {b && (
        <div class="files-said">
          {w.waits || long ? "Waiting for the Pyramid to answer. This can take a minute." : <>{b.doing}{b.total ? ` (${Math.min(100, Math.floor((100 * b.done) / b.total))}%${w.left ? `, ${w.left}` : ""})` : ""}</>}
          {b.total ? <progress max={b.total} value={b.done} aria-label="How far it is" /> : null}
          <div class="row"><button class="btn small" id="job-stop" disabled={w.stopping} onClick={() => w.cancel()}>{w.stopping ? "Stopping…" : "Stop"}</button></div>
        </div>
      )}
      <div role="status">
        {b ? <span class="aloud">{w.began}</span> : <>
          {w.said && <p class={`files-said ${w.said.bad ? "bad" : ""}`}>{w.said.text}</p>}
          {w.note && <p class="files-said bad">{w.note}</p>}
          {w.careful && <p class="files-said">{w.careful}</p>}
        </>}
      </div>
      {!b && (w.said || w.note) && <div class="row said-ok"><button class="btn small" id="said-ok" onClick={() => w.hush()}>OK</button></div>}
    </div>
  );
}

/** Why the card can't be used just now, with the way out where the page has one. */
export function Shut({ w, app, id, more = "" }: { w: Work; app: App; id: string; more?: string }) {
  const why = w.closed;
  return why ? <p class="mute" id={id}>{why}{w.playing && !w.busy && <> <button class="link" id={`${id}-stop`} onClick={() => void app.unit?.press("stop").catch(() => undefined)}>Stop it</button></>}{more}</p> : null;
}

/** A question in the page, before something goes: it comes into sight and takes the focus, at each of its stages the button marked `data-here`.
 *  Escape is no, and the focus goes back to where it came from. */
export function Question({ id, label, stage, no, children }: { id?: string; label: string; stage: string; no: (() => void) | null; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current, from = nothing() ? document.querySelector("[data-asked]") : document.activeElement;
    return () => {
      // still there when it goes: what had the focus in it goes too
      if ((nothing() || el?.contains(document.activeElement)) && usable(from)) setTimeout(() => nothing() && usable(from) && from.focus());
    };
  }, []);
  useEffect(() => {
    near(box.current);
    const to = box.current?.querySelector("[data-here]");
    if (usable(to)) to.focus({ preventScroll: true });
  }, [stage]);
  return (
    <div class="files-said" role="alertdialog" aria-label={label} ref={box} {...(id ? { id } : {})} onKeyDown={(e) => {
      if (e.key !== "Escape" || !no) return;
      e.stopPropagation();
      no();
    }}>{children}</div>
  );
}

/** A button that asks for files. */
export function PickFiles(p: { id: string; accept: string; main?: boolean; take: (files: File[]) => void; children: ComponentChildren }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button class={`btn ${p.main ? "main" : ""}`} id={p.id} onClick={() => input.current?.click()}>{p.children}</button>
      <input ref={input} type="file" multiple hidden accept={p.accept} onChange={(e) => {
        const files = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = ""; // the same file can be chosen again
        if (files.length) p.take(files);
      }} />
    </>
  );
}

/** A card that takes dropped files. */
export function DropCard({ take, children }: { take: (files: File[]) => void; children: ComponentChildren }) {
  const [over, set] = useState(false);
  return (
    <div class={`card ${over ? "drop" : ""}`}
      onDragOver={(e) => { e.preventDefault(); set(true); }}
      onDragLeave={() => set(false)}
      onDrop={(e) => {
        e.preventDefault();
        set(false);
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length) take(files);
      }}>
      {children}
    </div>
  );
}
