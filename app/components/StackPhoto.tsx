"use client";

import { useEffect, useId, useRef, useState } from "react";
import { expandWeights, nextWeight, pickStack, type Stack, type StackUnit } from "@/lib/stack";
import type { Photo } from "./stack/read.worker";

type State = { at: "idle" } | { at: "reading" } | { at: "found"; stack: Stack; unit: StackUnit } | { at: "none" } | { at: "failed" };

const LB = 0.45359237;
const convert = (v: number, from: StackUnit, to: StackUnit) => (from === to ? v : Math.round((from === "lb" ? v * LB : v / LB) * 10) / 10);

/** Straightened, shrunk pixels of a photo. Phones store them sideways and huge. */
async function pixels(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
    return { data, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The weights a machine has: typed, or read off a photo of its stack. The photo
 * is read on the phone and never sent anywhere. Nothing is saved until the
 * lifter has seen the list and saves the page.
 */
export default function StackPhoto({ name, units, defaultValue, label, onPick }: { name?: string; units: StackUnit; defaultValue?: string; label: string; onPick?: (weights: number[]) => void }) {
  const id = useId();
  const [text, setText] = useState(defaultValue ?? "");
  const [state, setState] = useState<State>({ at: "idle" });
  const worker = useRef<Worker | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => () => worker.current?.terminate(), []);

  const wake = () => {
    if (!worker.current) {
      worker.current = new Worker(new URL("./stack/read.worker.ts", import.meta.url));
      worker.current.postMessage({ warm: true }); // start fetching while they line up the photo
    }
    return worker.current;
  };

  const readPhoto = async (f: File) => {
    setState({ at: "reading" });
    try {
      const w = wake();
      const photo = await pixels(f);
      const stacks = await new Promise<Stack[]>((ok, no) => {
        const slow = setTimeout(() => no(new Error("too slow")), 60_000);
        const end = (run: () => void) => () => (clearTimeout(slow), run());
        w.onmessage = (e: MessageEvent<{ stacks?: Stack[] }>) => end(() => (e.data.stacks ? ok(e.data.stacks) : no(new Error("reader"))))();
        w.onerror = end(() => no(new Error("worker")));
        w.postMessage({ photo }, [photo.data.buffer]);
      });
      const stack = pickStack(stacks, units);
      setState(stack ? { at: "found", stack, unit: stack.unit ?? units } : { at: "none" });
    } catch (e) {
      console.error("stack photo", e);
      worker.current?.terminate();
      worker.current = null;
      setState({ at: "failed" });
    }
  };

  const use = (stack: Stack, unit: StackUnit) => {
    const list = stack.weights.map((v) => convert(v, unit, units));
    setText(list.join(", "));
    setState({ at: "idle" });
    onPick?.(list);
  };

  const change = (weights: number[]) => state.at === "found" && setState({ ...state, stack: { ...state.stack, weights } });
  const end = (which: "lighter" | "heavier") => {
    const v = state.at === "found" ? nextWeight(state.stack.weights, which) : null;
    if (v == null || state.at !== "found") return null;
    return (
      <li>
        <button type="button" className="more" aria-label={`Add ${v}`} onClick={() => change(which === "lighter" ? [v, ...state.stack.weights] : [...state.stack.weights, v])}>
          +
        </button>
      </li>
    );
  };

  return (
    <div className="stack-photo">
      <label htmlFor={id}>{label}</label>
      <div className="stack-row">
        <input id={id} name={name} inputMode="text" autoComplete="off" placeholder="e.g. 45, 52, 59 ... 100" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => setText(expandWeights)} />
        <button type="button" className="btn small" disabled={state.at === "reading"} onClick={() => (wake(), file.current?.click())}>
          {state.at === "reading" ? "Reading…" : "Photograph the stack"}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="Photo of the weight stack"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void readPhoto(f);
          }}
        />
      </div>
      <div aria-live="polite">
        {state.at === "reading" && <p className="muted small">Reading the numbers on your phone. The first time takes a few seconds longer.</p>}
        {state.at === "none" && <p className="small">Couldn&apos;t make out the weights. Get closer, so the numbers fill the picture, and take it straight on. Or type the first few and the last: 5, 12, 19 ... 96.</p>}
        {state.at === "failed" && <p className="small">Couldn&apos;t open that photo. Try another one, or type the first few and the last: 5, 12, 19 ... 96.</p>}
        {state.at === "found" && (
          <div className="stack-found">
            <b>Is this your stack?</b>
            <ul>
              {end("lighter")}
              {state.stack.weights.map((v) => (
                <li key={v}>
                  <button type="button" className={state.stack.read.includes(v) ? "" : "guess"} aria-label={`Remove ${v}${state.stack.read.includes(v) ? "" : ", filled in"}`} onClick={() => change(state.stack.weights.filter((x) => x !== v))}>
                    {v}
                  </button>
                </li>
              ))}
              {end("heavier")}
              <li className="unit">
                {state.stack.unit ? (
                  state.unit
                ) : (
                  <select aria-label="Unit on the stack" value={state.unit} onChange={(e) => setState({ ...state, unit: e.target.value as StackUnit })}>
                    <option value="kg">kg</option>
                    <option value="lb">lb</option>
                  </select>
                )}
              </li>
            </ul>
            <p className="muted small">{state.stack.weights.some((v) => !state.stack.read.includes(v)) && "Dashed ones were hidden or blurry, so they're filled in from the pattern. "}Tap one to remove it, or + to add the next plate.</p>
            {state.unit !== units && <p className="muted small">They&apos;ll be converted to {units}.</p>}
            <div className="actions" style={{ marginTop: 10 }}>
              <button type="button" className="btn small primary" onClick={() => use(state.stack, state.unit)}>
                Use these
              </button>
              <button type="button" className="btn small" onClick={() => file.current?.click()}>
                Take another
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
