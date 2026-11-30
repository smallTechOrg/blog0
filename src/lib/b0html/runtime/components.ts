// Renderers for the blog0 HTML v1 components (spec/b0html/format-v1.md §7), except b0-chart
// (./chart.ts). Each takes the authored element, builds its controls inside it, and registers an
// update hook that re-reads the values. Labels are announced; everything is keyboard-operable.

import { formatValue, parseFormat } from '../format';
import { h, kids, num, on, type Rt } from './dom';

// ---------------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------------

export function renderSlider(el: HTMLElement, rt: Rt): void {
  const name = el.getAttribute('name') ?? '';
  const min = num(el, 'min', 0);
  const max = num(el, 'max', 1);
  const step = num(el, 'step', (max - min) / 100);
  const fmt = parseFormat(el.getAttribute('format'));
  const id = rt.uid('b0-slider');
  const val = h('output', { class: 'b0-ctl__val', for: id });
  const input = h('input', { type: 'range', id, min, max, step: step > 0 ? step : 'any' });
  input.value = String(rt.get(name) ?? min);
  el.replaceChildren(
    h('div', { class: 'b0-ctl' }, h('div', { class: 'b0-ctl__row' }, h('label', { class: 'b0-ctl__label', for: id, text: el.getAttribute('label') ?? '' }), val), input),
  );
  on(rt, input, 'input', () => rt.set(name, Number(input.value)));
  rt.onUpdate(() => {
    const v = rt.get(name) ?? NaN;
    const text = formatValue(v, fmt);
    val.textContent = text;
    input.setAttribute('aria-valuetext', text);
    if (typeof v === 'number' && Number(input.value) !== v) input.value = String(v);
  });
}

export function renderToggle(el: HTMLElement, rt: Rt): void {
  const name = el.getAttribute('name') ?? '';
  const btn = h('button', { type: 'button', role: 'switch', class: 'b0-switch' }, h('span', { class: 'b0-switch__track', 'aria-hidden': 'true' }), h('span', { text: el.getAttribute('label') ?? '' }));
  el.replaceChildren(h('div', { class: 'b0-ctl' }, btn));
  on(rt, btn, 'click', () => rt.set(name, rt.get(name) === 1 ? 0 : 1));
  rt.onUpdate(() => btn.setAttribute('aria-checked', rt.get(name) === 1 ? 'true' : 'false'));
}

export function renderChoice(el: HTMLElement, rt: Rt): void {
  const name = el.getAttribute('name') ?? '';
  const options = kids(el, 'b0-option').map((o) => ({ value: o.getAttribute('value') ?? '', text: (o.textContent ?? '').trim() }));
  const labelId = rt.uid('b0-choice');
  const buttons = options.map((o) => h('button', { type: 'button', role: 'radio', class: 'b0-btn', 'data-value': o.value, text: o.text }));
  const group = h('div', { class: 'b0-seg', role: 'radiogroup', 'aria-labelledby': labelId }, ...buttons);
  el.replaceChildren(h('div', { class: 'b0-ctl' }, h('div', { class: 'b0-ctl__row' }, h('span', { class: 'b0-ctl__label', id: labelId, text: el.getAttribute('label') ?? '' })), group));
  buttons.forEach((b, i) => {
    on(rt, b, 'click', () => rt.set(name, options[i].value));
    on(rt, b, 'keydown', (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const j = (i + d + buttons.length) % buttons.length;
      rt.set(name, options[j].value);
      buttons[j].focus();
    });
  });
  rt.onUpdate(() => {
    const v = rt.get(name);
    buttons.forEach((b, i) => {
      const onNow = options[i].value === v;
      b.setAttribute('aria-checked', onNow ? 'true' : 'false');
      b.classList.toggle('is-on', onNow);
      b.tabIndex = onNow ? 0 : -1;
    });
  });
}

export function renderPlay(el: HTMLElement, rt: Rt): void {
  const name = el.getAttribute('name') ?? '';
  const from = num(el, 'from', 0);
  const to = num(el, 'to', 1);
  const duration = Math.max(0.2, num(el, 'duration', 1)) * 1000;
  const loop = el.hasAttribute('loop');
  const label = el.getAttribute('label') ?? '';
  const btn = h('button', { type: 'button', class: 'b0-btn' });
  const scrub = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': `${label}: position` });
  el.replaceChildren(h('div', { class: 'b0-ctl' }, h('div', { class: 'b0-ctl__row' }, h('span', { class: 'b0-ctl__label', text: label })), h('div', { class: 'b0-play__row' }, btn, scrub)));

  let playing = false;
  let raf = 0;
  let startAt = 0; // performance.now() minus elapsed
  const progress = (): number => {
    const v = rt.get(name);
    return typeof v === 'number' && to !== from ? Math.min(1, Math.max(0, (v - from) / (to - from))) : 0;
  };
  const paint = () => {
    btn.textContent = playing ? 'Pause' : progress() >= 1 && !loop ? 'Replay' : 'Play';
    btn.setAttribute('aria-label', `${label}: ${playing ? 'pause' : 'play'}`);
    scrub.value = String(Math.round(progress() * 1000));
  };
  const tick = (now: number) => {
    let p = (now - startAt) / duration;
    if (p >= 1) {
      if (loop) {
        startAt = now;
        p = 0;
      } else {
        p = 1;
        playing = false;
      }
    }
    rt.set(name, from + (to - from) * p);
    if (playing) raf = requestAnimationFrame(tick);
    else paint();
  };
  const play = () => {
    let p = progress();
    if (p >= 1) p = 0;
    playing = true;
    startAt = performance.now() - p * duration;
    raf = requestAnimationFrame(tick);
    paint();
  };
  const pause = () => {
    playing = false;
    cancelAnimationFrame(raf);
    paint();
  };
  on(rt, btn, 'click', () => (playing ? pause() : play()));
  on(rt, scrub, 'input', () => {
    pause();
    rt.set(name, from + ((to - from) * Number(scrub.value)) / 1000);
  });
  rt.onUpdate(paint);
  rt.cleanup(() => cancelAnimationFrame(raf));
  if (el.hasAttribute('autoplay') && !rt.reducedMotion) play();
}

// ---------------------------------------------------------------------------------------------
// Layout components
// ---------------------------------------------------------------------------------------------

export function renderNote(el: HTMLElement): void {
  const label = el.getAttribute('label');
  if (label && !el.querySelector(':scope > .b0-note__label')) el.prepend(h('p', { class: 'b0-note__label', text: label }));
}

export function renderReveal(el: HTMLElement, rt: Rt): void {
  const id = rt.uid('b0-reveal');
  const body = h('div', { class: 'b0-reveal__body', id });
  body.append(...Array.from(el.childNodes));
  let open = el.hasAttribute('open');
  const btn = h('button', { type: 'button', class: 'b0-reveal__btn', 'aria-controls': id, text: el.getAttribute('label') ?? '' });
  const paint = () => {
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    body.hidden = !open;
  };
  el.replaceChildren(btn, body);
  on(rt, btn, 'click', () => {
    open = !open;
    paint();
  });
  rt.revealer(el, () => {
    open = true;
    paint();
  });
  paint();
}

export function renderCompare(el: HTMLElement): void {
  for (const side of kids(el, 'b0-side')) {
    if (!side.querySelector(':scope > .b0-side__label')) side.prepend(h('p', { class: 'b0-side__label', text: side.getAttribute('label') ?? '' }));
  }
}

/** An internal value name for an unnamed steps/tabs (cannot collide: names are [a-z…]). */
let internal = 0;
function stateName(el: HTMLElement): string {
  return el.getAttribute('name') ?? `#${el.localName}-${++internal}`;
}

export function renderTabs(el: HTMLElement, rt: Rt): void {
  const name = stateName(el);
  const tabs = kids(el, 'b0-tab');
  if (rt.get(name) === undefined) rt.set(name, Math.min(tabs.length, Math.max(1, num(el, 'value', 1))));
  const buttons = tabs.map((t, i) => {
    rt.revealer(t, () => rt.set(name, i + 1));
    const tabId = rt.uid('b0-tab');
    const panelId = rt.uid('b0-panel');
    t.id = t.id || panelId;
    t.setAttribute('role', 'tabpanel');
    t.setAttribute('aria-labelledby', tabId);
    t.tabIndex = 0;
    const b = h('button', { type: 'button', role: 'tab', class: 'b0-tab', id: tabId, 'aria-controls': t.id, text: t.getAttribute('label') ?? `Tab ${i + 1}` });
    on(rt, b, 'click', () => rt.set(name, i + 1));
    on(rt, b, 'keydown', (e) => {
      let j = -1;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = tabs.length - 1;
      if (j < 0) return;
      e.preventDefault();
      rt.set(name, j + 1);
      buttons[j].focus();
    });
    return b;
  });
  el.prepend(h('div', { class: 'b0-tablist', role: 'tablist' }, ...buttons));
  rt.onUpdate(() => {
    const cur = Number(rt.get(name)) || 1;
    tabs.forEach((t, i) => {
      const onNow = i + 1 === cur;
      t.hidden = !onNow;
      buttons[i].setAttribute('aria-selected', onNow ? 'true' : 'false');
      buttons[i].tabIndex = onNow ? 0 : -1;
    });
  });
}

export function renderSteps(el: HTMLElement, rt: Rt): void {
  const name = stateName(el);
  const steps = kids(el, 'b0-step');
  const n = steps.length;
  if (rt.get(name) === undefined) rt.set(name, Math.min(n, Math.max(1, num(el, 'value', 1))));
  const back = h('button', { type: 'button', class: 'b0-btn', text: 'Back' });
  const next = h('button', { type: 'button', class: 'b0-btn', text: 'Next' });
  const status = h('span', { class: 'b0-steps__status', 'aria-live': 'polite' });
  const dots = steps.map((s, i) => h('button', { type: 'button', class: 'b0-dot', 'aria-label': `Step ${i + 1}: ${s.getAttribute('label') ?? ''}` }));
  el.append(h('div', { class: 'b0-steps__nav' }, back, status, next), h('div', { class: 'b0-steps__dots' }, ...dots));
  const go = (i: number) => rt.set(name, Math.min(n, Math.max(1, i)));
  steps.forEach((s, i) => rt.revealer(s, () => go(i + 1)));
  const cur = () => Number(rt.get(name)) || 1;
  on(rt, back, 'click', () => go(cur() - 1));
  on(rt, next, 'click', () => go(cur() + 1));
  dots.forEach((d, i) => on(rt, d, 'click', () => go(i + 1)));
  on(rt, el, 'keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('input, b0-tabs, b0-choice')) return;
    if (e.key === 'ArrowRight') go(cur() + 1);
    else if (e.key === 'ArrowLeft') go(cur() - 1);
    else return;
    e.preventDefault();
  });
  rt.onUpdate(() => {
    const c = cur();
    steps.forEach((s, i) => (s.hidden = i + 1 !== c));
    dots.forEach((d, i) => (i + 1 === c ? d.setAttribute('aria-current', 'step') : d.removeAttribute('aria-current')));
    back.disabled = c <= 1;
    next.disabled = c >= n;
    status.textContent = `Step ${c} of ${n} · ${steps[c - 1]?.getAttribute('label') ?? ''}`;
  });
}

export function renderQuiz(el: HTMLElement, rt: Rt): void {
  const multiple = el.hasAttribute('multiple');
  const answers = kids(el, 'b0-answer');
  const result = h('span', { class: 'b0-quiz__result', role: 'status' });
  const again = h('button', { type: 'button', class: 'b0-btn', text: 'Try again', hidden: true });
  const check = multiple ? h('button', { type: 'button', class: 'b0-btn', text: 'Check' }) : null;
  const items = answers.map((a) => {
    const content = Array.from(a.childNodes);
    const fb = h('p', { class: 'b0-answer__fb', hidden: true, text: a.getAttribute('feedback') ?? '' });
    let control: HTMLButtonElement | HTMLInputElement;
    if (multiple) {
      const box = h('input', { type: 'checkbox' });
      const lab = h('label', { class: 'b0-answer__btn' }, box);
      lab.append(...content);
      a.replaceChildren(lab, fb);
      control = box;
    } else {
      const btn = h('button', { type: 'button', class: 'b0-answer__btn' });
      btn.append(...content);
      a.replaceChildren(btn, fb);
      control = btn;
    }
    return { a, fb, control, correct: a.hasAttribute('correct') };
  });
  el.append(h('div', { class: 'b0-quiz__foot' }, check, result, again));

  const reveal = (chosen: Set<number>) => {
    let right = true;
    items.forEach((it, i) => {
      const picked = chosen.has(i);
      if (picked !== it.correct) right = false;
      if (it.correct) it.a.dataset.state = 'correct';
      else if (picked) it.a.dataset.state = 'wrong';
      it.fb.hidden = !(it.fb.textContent && (picked || (multiple && it.correct)));
      it.control.disabled = true;
    });
    if (check) check.disabled = true;
    result.textContent = right ? 'Correct.' : multiple ? 'Not quite — the right answers are marked.' : 'Not quite — the right answer is marked.';
    again.hidden = false;
  };
  const reset = () => {
    for (const it of items) {
      delete it.a.dataset.state;
      it.fb.hidden = true;
      it.control.disabled = false;
      if (it.control instanceof HTMLInputElement) it.control.checked = false;
    }
    if (check) check.disabled = false;
    result.textContent = '';
    again.hidden = true;
    items[0]?.control.focus();
  };
  if (multiple && check) {
    on(rt, check, 'click', () => reveal(new Set(items.flatMap((it, i) => ((it.control as HTMLInputElement).checked ? [i] : [])))));
  } else {
    items.forEach((it, i) => on(rt, it.control as HTMLButtonElement, 'click', () => reveal(new Set([i]))));
  }
  on(rt, again, 'click', reset);
}

export function renderHotspots(el: HTMLElement, rt: Rt): void {
  const picture = Array.from(el.children).find((c) => c.localName === 'img' || c.localName === 'svg');
  const spots = kids(el, 'b0-hotspot');
  if (!picture) return;
  const stage = h('div', { class: 'b0-hs__stage' });
  picture.replaceWith(stage);
  stage.append(picture);
  let open = -1;
  const pins = spots.map((s, i) => {
    const id = s.id || rt.uid('b0-hotspot');
    s.id = id;
    s.setAttribute('role', 'region');
    s.setAttribute('aria-label', s.getAttribute('label') ?? `Point ${i + 1}`);
    const close = h('button', { type: 'button', class: 'b0-hs__close', text: 'Close' });
    s.prepend(h('p', { class: 'b0-hs__title' }, h('span', { text: `${i + 1}. ${s.getAttribute('label') ?? ''}` }), close));
    on(rt, close, 'click', () => set(-1, true));
    const pin = h('button', {
      type: 'button',
      class: 'b0-hs__pin',
      text: String(i + 1),
      'aria-controls': id,
      'aria-label': `${i + 1}: ${s.getAttribute('label') ?? ''}`,
    });
    pin.style.left = `${num(s, 'x', 50)}%`;
    pin.style.top = `${num(s, 'y', 50)}%`;
    on(rt, pin, 'click', () => set(open === i ? -1 : i, false));
    stage.append(pin);
    return pin;
  });
  spots.forEach((s, i) => rt.revealer(s, () => set(i, false)));
  const set = (i: number, refocus: boolean) => {
    const prev = open;
    open = i;
    spots.forEach((s, j) => (s.hidden = j !== open));
    pins.forEach((p, j) => p.setAttribute('aria-expanded', j === open ? 'true' : 'false'));
    if (refocus && prev >= 0) pins[prev].focus();
  };
  on(rt, el, 'keydown', (e) => {
    if (e.key === 'Escape' && open >= 0) set(-1, true);
  });
  set(-1, false);
}

// ---------------------------------------------------------------------------------------------
// b0-info: a small "i" in the text that opens a short explanation (tap, click, Enter/Space;
// Escape or a click elsewhere closes it). The explanation is the element's own inline content.
// ---------------------------------------------------------------------------------------------

export function renderInfo(el: HTMLElement, rt: Rt): void {
  const term = el.getAttribute('label');
  const id = rt.uid('b0-info');
  const pop = h('span', { class: 'b0-info__pop', id, role: 'note', hidden: true });
  if (term) pop.append(h('strong', { class: 'b0-info__term', text: term }));
  const body = h('span', { class: 'b0-info__body' });
  body.append(...Array.from(el.childNodes));
  pop.append(body);
  const btn = h('button', {
    type: 'button',
    class: 'b0-info__btn',
    'aria-expanded': 'false',
    'aria-controls': id,
    'aria-label': term ? `About ${term}` : 'More information',
  });
  btn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="5" r="0.95" fill="currentColor"/><path d="M8 7.3v4.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  el.replaceChildren(btn, pop);
  const set = (open: boolean) => {
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    el.classList.toggle('is-open', open);
    if (!open) return;
    // keep the card inside the viewport
    pop.style.left = '';
    const r = pop.getBoundingClientRect();
    const over = r.right - (document.documentElement.clientWidth - 8);
    if (over > 0) pop.style.left = `${-over}px`;
    else if (r.left < 8) pop.style.left = `${8 - r.left}px`;
  };
  on(rt, btn, 'click', (e) => {
    e.stopPropagation();
    set(pop.hidden);
  });
  on(rt, document, 'click', (e) => {
    if (!pop.hidden && !el.contains(e.target as Node)) set(false);
  });
  on(rt, el, 'keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      set(false);
      btn.focus();
    }
  });
}
