/// <reference lib="webworker" />
/**
 * Reads the numbers in a photo of a weight stack, on the lifter's own phone.
 * Two small open models (PP-OCRv6 tiny, Apache 2.0, trimmed to plain letters
 * and digits): one finds text, one reads it. lib/stack.ts then works out the
 * pattern. The photo never leaves the device.
 */
import { findStacks, mergeLooks, type Box, type Read, type Stack } from "@/lib/stack";

declare const self: DedicatedWorkerGlobalScope;

interface Tensor {
  data: Float32Array;
  dims: readonly number[];
}
interface Session {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>>;
}
interface Ort {
  env: { wasm: { wasmPaths: string; wasmBinary?: ArrayBuffer; numThreads: number }; logLevel: string };
  InferenceSession: { create(url: string, opts?: object): Promise<Session> };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown;
}
export interface Photo {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
interface Found extends Box {
  /** Radians, clockwise in the photo. */
  angle: number;
}

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,-/";

let ready: Promise<{ ort: Ort; find: Session; read: Session }> | null = null;
function load() {
  return (ready ??= (async () => {
    importScripts("/stack/ort.wasm.min.js");
    const ort = (self as unknown as { ort: Ort }).ort;
    ort.env.wasm.wasmPaths = `${self.location.origin}/stack/`;
    const packed = await fetch("/stack/ort.bin");
    if (!packed.ok || !packed.body) throw new Error(`engine ${packed.status}`);
    ort.env.wasm.wasmBinary = await new Response(packed.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = "error";
    const [find, read] = await Promise.all(["find", "read"].map((m) => ort.InferenceSession.create(`/stack/${m}.onnx`, { executionProviders: ["wasm"] })));
    return { ort, find, read };
  })().catch((e) => {
    ready = null;
    throw e;
  }));
}

/** Darkest and brightest parts of an area, so a dim gym or a dark plate still has contrast. */
function range(im: Photo, a: Area): [number, number] {
  const bins = new Uint32Array(256);
  let n = 0;
  const dx = Math.max(1, Math.floor((a.x1 - a.x0) / 160)), dy = Math.max(1, Math.floor((a.y1 - a.y0) / 160));
  for (let y = Math.floor(a.y0); y < a.y1; y += dy) for (let x = Math.floor(a.x0); x < a.x1; x += dx, n++) bins[im.data[(Math.min(im.height - 1, y) * im.width + Math.min(im.width - 1, x)) * 4 + 1]]++;
  const cut = (k: number) => {
    let s = 0;
    for (let i = 0; i < 256; i++) if ((s += bins[i]) >= n * k) return i;
    return 255;
  };
  const lo = cut(0.01), hi = cut(0.985);
  return hi - lo < 24 ? [0, 255] : [lo, Math.min(255, hi + (hi - lo) * 0.15)];
}

/** A piece of the photo, turned by `angle` and resized to w x h, as the models want it (blue first). */
function sample(im: Photo, cx: number, cy: number, sw: number, sh: number, angle: number, w: number, h: number, padTo: number, mean: number[], std: number[], [lo, hi]: [number, number]): Float32Array {
  const out = new Float32Array(3 * h * padTo);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const kx = sw / w, ky = sh / h;
  // Average several points per pixel when shrinking, so thin digits don't break up.
  const m = Math.min(4, Math.max(1, Math.round(Math.max(kx, ky))));
  const { data, width: W, height: H } = im;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < m; j++) {
        for (let i = 0; i < m; i++) {
          const u = (x + (i + 0.5) / m) * kx - sw / 2, v = (y + (j + 0.5) / m) * ky - sh / 2;
          const px = Math.min(W - 1.001, Math.max(0, cx + u * cos - v * sin - 0.5)), py = Math.min(H - 1.001, Math.max(0, cy + u * sin + v * cos - 0.5));
          const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
          const p = (y0 * W + x0) * 4, q = p + W * 4;
          const a = (1 - fx) * (1 - fy), c = fx * (1 - fy), d = (1 - fx) * fy, e = fx * fy;
          r += data[p] * a + data[p + 4] * c + data[q] * d + data[q + 4] * e;
          g += data[p + 1] * a + data[p + 5] * c + data[q + 1] * d + data[q + 5] * e;
          b += data[p + 2] * a + data[p + 6] * c + data[q + 2] * d + data[q + 6] * e;
        }
      }
      const k = 1 / (m * m), at = y * padTo + x, n = h * padTo;
      const light = (v: number) => Math.min(1, Math.max(0, (v * k - lo) / (hi - lo)));
      out[at] = (light(b) - mean[0]) / std[0];
      out[n + at] = (light(g) - mean[1]) / std[1];
      out[2 * n + at] = (light(r) - mean[2]) / std[2];
    }
  }
  return out;
}

/** Smallest tilted rectangle around a set of points. */
function tightBox(pts: Array<[number, number]>): { cx: number; cy: number; w: number; h: number; angle: number } {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Array<[number, number]>) => {
    const s: Array<[number, number]> = [];
    for (const q of list) {
      while (s.length > 1 && (s.at(-1)![0] - s.at(-2)![0]) * (q[1] - s.at(-2)![1]) - (s.at(-1)![1] - s.at(-2)![1]) * (q[0] - s.at(-2)![0]) <= 0) s.pop();
      s.push(q);
    }
    return s.slice(0, -1);
  };
  const hull = [...half(p), ...half([...p].reverse())];
  let best = { cx: 0, cy: 0, w: 0, h: 0, angle: 0 }, area = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i], [bx, by] = hull[(i + 1) % hull.length];
    const t = Math.atan2(by - ay, bx - ax), c = Math.cos(t), s = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = y * c - x * s;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0 + 1, h = v1 - v0 + 1;
    if (w * h < area) {
      area = w * h;
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { cx: u * c - v * s, cy: u * s + v * c, w, h, angle: t };
    }
  }
  if (best.h > best.w) best = { ...best, w: best.h, h: best.w, angle: best.angle + Math.PI / 2 };
  // Upright, not upside down.
  while (best.angle > Math.PI / 2) best.angle -= Math.PI;
  while (best.angle <= -Math.PI / 2) best.angle += Math.PI;
  return best;
}

interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

async function findText(im: Photo, a: Area, long: number, tone: [number, number]): Promise<Found[]> {
  const { ort, find } = await load();
  const aw = a.x1 - a.x0, ah = a.y1 - a.y0, k = long / Math.max(aw, ah);
  const w = Math.max(32, Math.round((aw * k) / 32) * 32), h = Math.max(32, Math.round((ah * k) / 32) * 32);
  const x = sample(im, (a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, aw, ah, 0, w, h, w, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225], tone);
  const res = await find.run({ [find.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, h, w]) });
  const p = res[find.outputNames[0]].data;
  const seen = new Uint8Array(w * h), out: Found[] = [], sx = aw / w, sy = ah / h;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || p[s] <= 0.25) continue;
    const stack = [s], edge: Array<[number, number]> = [];
    seen[s] = 1;
    let sum = 0, count = 0;
    while (stack.length) {
      const q = stack.pop()!, qx = q % w, qy = (q / w) | 0;
      sum += p[q]; count++;
      let rim = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = qx + dx, ny = qy + dy, n = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || p[n] <= 0.25) rim = true;
        else if (!seen[n]) { seen[n] = 1; stack.push(n); }
      }
      if (rim) edge.push([qx, qy]);
    }
    if (count < 12 || sum / count < 0.4) continue;
    const b = tightBox(edge);
    if (b.h < 3) continue;
    const grow = (b.w * b.h * 1.6) / (b.w + b.h); // the model marks the middle of each word
    out.push({ x: a.x0 + (b.cx + 0.5) * sx, y: a.y0 + (b.cy + 0.5) * sy, w: (b.w + grow) * sx, h: (b.h + grow) * sy, angle: b.angle });
  }
  return out;
}

async function readText(im: Photo, f: Found, tone: [number, number]): Promise<Read> {
  const { ort, read } = await load();
  const w = Math.min(640, Math.max(16, Math.round((f.w * 48) / f.h))), pad = Math.max(160, w);
  const x = sample(im, f.x, f.y, f.w, f.h, f.angle, w, 48, pad, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], tone);
  const { data, dims } = (await read.run({ [read.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, 48, pad]) }))[read.outputNames[0]];
  const n = dims[2];
  let text = "", conf = 0, was = 0;
  for (let t = 0; t < dims[1]; t++) {
    let k = 0;
    for (let i = 1; i < n; i++) if (data[t * n + i] > data[t * n + k]) k = i;
    if (k && k !== was) { text += CHARS[k - 1]; conf += data[t * n + k]; }
    was = k;
  }
  return { x: f.x, y: f.y, w: f.w, h: f.h, text, conf: text ? conf / text.length : 0 };
}

async function look(im: Photo, a: Area, long: number, brighten = false): Promise<{ stacks: Stack[]; reads: Read[] }> {
  const tone: [number, number] = brighten ? range(im, a) : [0, 255];
  const found = (await findText(im, a, long, tone)).sort((p, q) => q.w * q.h - p.w * p.h).slice(0, 90);
  const reads: Read[] = [];
  for (const f of found) reads.push(await readText(im, f, tone));
  return { stacks: findStacks(reads, found), reads };
}

const size = (s: Stack[]) => s.slice(0, 2).reduce((n, x) => n + x.weights.length, 0);

/** Look at the whole photo, then go closer to the numbers for as long as that keeps finding more. */
async function readStack(im: Photo): Promise<Stack[]> {
  const all = { x0: 0, y0: 0, x1: im.width, y1: im.height };
  let seen = await look(im, all, 960), dim = false;
  // Nothing yet: taken from across the room, or in the dark.
  if (!seen.stacks.length) seen = await look(im, all, 1600);
  if (!seen.stacks.length) seen = await look(im, all, 1600, (dim = true));
  let best = seen.stacks;
  for (let i = 0; i < 3; i++) {
    const nums = seen.reads.filter((r) => /\d/.test(r.text) && r.conf > 0.5);
    const at: Area[] = best.length ? best.slice(0, 2).map((s) => s.area) : nums.map((r) => ({ x0: r.x - r.w / 2, x1: r.x + r.w / 2, y0: r.y - r.h / 2, y1: r.y + r.h / 2 }));
    if (!at.length) break;
    const [x0, x1, y0, y1] = [Math.min(...at.map((s) => s.x0)), Math.max(...at.map((s) => s.x1)), Math.min(...at.map((s) => s.y0)), Math.max(...at.map((s) => s.y1))];
    const w = x1 - x0, h = y1 - y0;
    const near = { x0: Math.max(0, x0 - w), x1: Math.min(im.width, x1 + w), y0: Math.max(0, y0 - h * 0.45), y1: Math.min(im.height, y1 + h * 0.45) };
    const was = size(best);
    best = mergeLooks(best, (await look(im, near, 1280, dim)).stacks);
    if (size(best) <= was && i > 0) break;
  }
  return best;
}

self.onmessage = async (e: MessageEvent<{ warm?: true; photo?: Photo }>) => {
  try {
    if (e.data.warm) {
      await load();
      return;
    }
    self.postMessage({ stacks: await readStack(e.data.photo!) });
  } catch (err) {
    console.error("stack reader", String((err as Error)?.stack ?? err));
    self.postMessage({ error: true });
  }
};
