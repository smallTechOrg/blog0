// Tiny DOM helpers for the runtime (no framework). Everything the runtime creates lives inside the
// content root it was mounted on.

import type { Env } from '../bindings';
import type { Value } from '../expr';

export type Attrs = Record<string, string | number | boolean | null | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

/** The runtime context every renderer gets. */
export interface Rt {
  get(name: string): Value | undefined;
  set(name: string, v: Value): void;
  env: Env;
  /** Called after every batch of value changes (and once at mount). */
  onUpdate(fn: () => void): void;
  cleanup(fn: () => void): void;
  uid(prefix: string): string;
  reducedMotion: boolean;
  /** Registers how to make `el` visible (open its reveal, select its tab or step) for in-page links. */
  revealer(el: Element, show: () => void): void;
}

export function num(el: Element, name: string, fallback: number): number {
  const v = el.getAttribute(name);
  if (v === null || v.trim() === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Child elements of `el` with the given tag. */
export function kids(el: Element, tag: string): HTMLElement[] {
  return Array.from(el.children).filter((c): c is HTMLElement => c.localName === tag);
}

export function on<K extends keyof HTMLElementEventMap>(rt: Rt, target: HTMLElement | Window | Document, type: K, fn: (e: HTMLElementEventMap[K]) => void): void {
  target.addEventListener(type, fn as EventListener);
  rt.cleanup(() => target.removeEventListener(type, fn as EventListener));
}
