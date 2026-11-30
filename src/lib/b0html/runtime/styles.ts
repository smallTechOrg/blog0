// blog0 HTML runtime styles (spec/b0html/format-v1.md §5, §13). The component CSS is scoped to
// the content root — `.b0doc` on blog0 pages, the `<b0-doc>` element in an author's standalone
// file — and uses only blog0 design tokens, so it follows the site theme. The token copies below
// are for the standalone file (and the desk's forced-theme preview); a unit test keeps them equal
// to src/styles/design.css.

export const B0_TOKENS_LIGHT: Record<string, string> = {
  '--bg': '#F6F4F0',
  '--bg-blur': 'rgba(246, 244, 240, 0.62)',
  '--bg-head': 'rgba(246, 244, 240, 0.93)',
  '--text': '#22252B',
  '--accent': '#C9861E',
  '--accent-ink': '#7A4F0C',
  '--on-accent': '#1F1606',
  '--accent-soft': 'rgba(201, 134, 30, 0.20)',
  '--accent-softer': 'rgba(201, 134, 30, 0.10)',
  '--muted': '#62666D',
  '--faint': '#8C8F95',
  '--surface': '#FBFAF7',
  '--surface-2': '#E9E6DE',
  '--border': '#D9D5CB',
  '--border-strong': '#C4BFB2',
  '--grid-line': 'rgba(34, 37, 43, 0.055)',
  '--tex-dot': 'rgba(34, 37, 43, 0.055)',
  '--tex-line': 'rgba(34, 37, 43, 0.022)',
  '--tex-pitch': '22px',
  '--band': '#22252B',
  '--band-text': '#EDEAE2',
  '--band-muted': '#A3A6AC',
  '--band-line': 'rgba(237, 234, 226, 0.16)',
  '--shadow': '0 1px 1px rgba(34,37,43,.04), 0 10px 26px rgba(34,37,43,.07)',
  '--thumb-a': '#DED9CD',
  '--thumb-b': '#CFCABC',
  '--font-head': "'Space Grotesk', 'Helvetica Neue', Arial, sans-serif",
  '--font-body': "'Source Serif 4', Georgia, 'Times New Roman', serif",
  '--font-mono': "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace",
};

export const B0_TOKENS_DARK: Record<string, string> = {
  '--bg': '#1C1B18',
  '--bg-blur': 'rgba(28, 27, 24, 0.6)',
  '--bg-head': 'rgba(28, 27, 24, 0.93)',
  '--text': '#C4C0B8',
  '--accent': '#C9861E',
  '--accent-ink': '#E3A953',
  '--on-accent': '#1F1606',
  '--accent-soft': 'rgba(201, 134, 30, 0.26)',
  '--accent-softer': 'rgba(201, 134, 30, 0.14)',
  '--muted': '#A29D92',
  '--faint': '#857F75',
  '--surface': '#232220',
  '--surface-2': '#2B2925',
  '--border': '#3A3833',
  '--border-strong': '#4C4941',
  '--grid-line': 'rgba(237, 234, 226, 0.05)',
  '--tex-dot': 'rgba(237, 234, 226, 0.055)',
  '--tex-line': 'rgba(237, 234, 226, 0.02)',
  '--tex-pitch': '22px',
  '--band': '#121110',
  '--band-text': '#EDEAE2',
  '--band-muted': '#8D877C',
  '--band-line': 'rgba(237, 234, 226, 0.12)',
  '--shadow': '0 1px 1px rgba(0,0,0,.35), 0 10px 26px rgba(0,0,0,.35)',
  '--thumb-a': '#2F2D28',
  '--thumb-b': '#393730',
};

/** Chart series colours s1–s6 (s1 = accent), chosen for contrast on each theme's surface. */
export const B0_SERIES_LIGHT = ['#B07418', '#2F7F86', '#5168B0', '#B0533C', '#5F7F2E', '#8A5A9E'];
export const B0_SERIES_DARK = ['#D9973A', '#5FB3B9', '#8C9EDB', '#DB8268', '#A2BF6E', '#BC8FCF'];

function decls(tokens: Record<string, string>): string {
  return Object.entries(tokens)
    .map(([k, v]) => `${k}:${v};`)
    .join('');
}

function series(colors: string[]): string {
  return colors.map((c, i) => `--b0-s${i + 1}:${c};`).join('');
}

/** The content root: blog0's `.b0doc` container, or the `<b0-doc>` element standalone. */
const S = ':is(.b0doc,b0-doc)';

const COLOR_VARS: Record<string, string> = {
  text: 'var(--text)',
  muted: 'var(--muted)',
  faint: 'var(--faint)',
  accent: 'var(--accent)',
  'accent-soft': 'var(--accent-soft)',
  surface: 'var(--surface)',
  surface2: 'var(--surface-2)',
  bg: 'var(--bg)',
  border: 'var(--border)',
  s1: 'var(--b0-s1)',
  s2: 'var(--b0-s2)',
  s3: 'var(--b0-s3)',
  s4: 'var(--b0-s4)',
  s5: 'var(--b0-s5)',
  s6: 'var(--b0-s6)',
};

function colorClasses(): string {
  const out: string[] = [];
  for (const [name, v] of Object.entries(COLOR_VARS)) {
    out.push(`${S} .b0-fill-${name}{fill:${v}}`);
    out.push(`${S} .b0-stroke-${name}{stroke:${v}}`);
    // accent text uses the text-safe amber of each theme
    out.push(`${S} .b0-ink-${name}{color:${name === 'accent' ? 'var(--accent-ink)' : v}}`);
  }
  return out.join('\n');
}

export const B0_COMPONENT_CSS = `
${S}{${series(B0_SERIES_LIGHT)}color:var(--text);font-family:var(--font-body);font-size:1.0625rem;line-height:1.65;display:block}
:root[data-theme="dark"] ${S}{${series(B0_SERIES_DARK)}}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) ${S}{${series(B0_SERIES_DARK)}}}
${S}[data-b0-theme="light"]{${decls(B0_TOKENS_LIGHT)}${series(B0_SERIES_LIGHT)}background:var(--bg);color:var(--text)}
${S}[data-b0-theme="dark"]{${decls(B0_TOKENS_DARK)}${series(B0_SERIES_DARK)}background:var(--bg);color:var(--text)}
${S} [hidden]{display:none!important}
${S} *{box-sizing:border-box}
${S} :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
${S} h2,${S} h3,${S} h4{font-family:var(--font-head);line-height:1.25;margin:1.8em 0 .6em;letter-spacing:-.01em}
${S} h2{font-size:1.6rem}${S} h3{font-size:1.25rem}${S} h4{font-size:1.05rem}
${S} > :first-child,${S} > :first-child h2{margin-top:0}
${S} p,${S} ul,${S} ol,${S} blockquote,${S} pre,${S} table,${S} figure{margin:0 0 1.1em}
${S} ul,${S} ol{padding-left:1.4em}
${S} a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
${S} blockquote{border-left:3px solid var(--accent);padding:.1em 0 .1em 1em;color:var(--muted);margin-left:0}
${S} code,${S} kbd,${S} pre{font-family:var(--font-mono);font-size:.88em}
${S} :not(pre) > code{background:var(--surface-2);padding:.1em .35em;border-radius:4px}
${S} pre{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:.9em 1em;overflow-x:auto;line-height:1.5}
${S} hr{border:0;border-top:1px solid var(--border);margin:2em 0}
${S} table{border-collapse:collapse;width:100%;font-size:.95em;display:block;overflow-x:auto}
${S} th,${S} td{border-bottom:1px solid var(--border);padding:.45em .6em;text-align:left;vertical-align:top}
${S} th{font-family:var(--font-head);font-weight:600}
${S} caption{caption-side:bottom;color:var(--muted);font-size:.85em;padding-top:.4em;text-align:left}
${S} img{max-width:100%;height:auto;border-radius:6px}
${S} svg{max-width:100%;height:auto;display:block}
${S} > svg,${S} figure > svg,${S} section > svg,${S} b0-stage svg{width:100%}
${S} svg text{font-family:var(--font-head);fill:currentColor}
${S} figcaption{color:var(--muted);font-size:.85em;margin-top:.4em}
${S} mark{background:var(--accent-soft);color:inherit;padding:0 .15em;border-radius:3px}
${colorClasses()}
${S} .b0-lead{font-size:1.2em;line-height:1.55;color:var(--text)}
${S} .b0-center{text-align:center}
${S} figure.b0-center img,${S} figure.b0-center svg{margin-left:auto;margin-right:auto}
${S} .b0-hl{background:var(--accent-soft);border-radius:3px;padding:0 .15em}
${S} svg .b0-hl{background:none}
${S} .b0-label{font-family:var(--font-mono);font-size:11px;letter-spacing:.02em}
${S} .b0-mono{font-family:var(--font-mono)}
${S} .b0-cols-2{display:grid;gap:1.2em}
@media (min-width:720px){${S} .b0-cols-2{grid-template-columns:1fr 1fr}}
/* two columns are for text: headings and wide parts (charts, tables, pictures, steps, tabs) span both */
${S} .b0-cols-2 > :is(h2,b0-chart,table,figure,svg,pre,hr,blockquote,b0-hotspots,b0-steps,b0-tabs,b0-compare,b0-quiz){grid-column:1/-1}
${S} .b0-cols-2 > *{margin-top:0;margin-bottom:0}
${S} .b0-cols-2 > h2{margin-top:.6em}
/* in-page link targets clear the site's sticky bars */
${S} [id]{scroll-margin-top:110px}
@media (min-width:900px){${S} .b0-wide{margin-left:-80px;margin-right:-80px;max-width:none;width:calc(100% + 160px)}}
/* framed previews (desk preview, standalone Phone width): wide parts stay inside the frame */
@media (min-width:900px){.b0doc[data-b0-contained] .b0-wide,body.b0dev-phone .b0-wide{margin-left:0;margin-right:0;width:auto;max-width:100%}}
${S} .b0-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

/* shared control + button look */
${S} .b0-btn{font:600 .85rem/1 var(--font-head);color:var(--text);background:var(--surface);border:1px solid var(--border-strong);border-radius:999px;padding:.55em 1em;cursor:pointer;min-height:36px}
${S} .b0-btn:hover:not(:disabled){border-color:var(--accent)}
${S} .b0-btn:disabled{opacity:.45;cursor:default}
${S} .b0-btn[aria-pressed="true"],${S} .b0-btn.is-on{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
${S} input[type=range]{accent-color:var(--accent);width:100%;margin:.35em 0 0}

/* no-JS / before the runtime: everything readable, nothing interactive */
${S} b0-calc{display:none}
${S} b0-slider:not(:defined),${S} b0-toggle:not(:defined),${S} b0-play:not(:defined),${S} b0-choice:not(:defined){display:block;font-family:var(--font-head);font-size:.9rem;color:var(--muted);margin:0 0 .8em}
${S} b0-step:not(:defined),${S} b0-tab:not(:defined),${S} b0-side:not(:defined){display:block;margin:0 0 1em}
${S} b0-step:not(:defined)::before,${S} b0-tab:not(:defined)::before,${S} b0-side:not(:defined)::before{content:attr(label);display:block;font:600 .85rem var(--font-head);color:var(--muted)}
${S} b0-hotspot:not(:defined)::before{content:attr(label);display:block;font:600 .85rem var(--font-head);color:var(--muted)}
${S} b0-info:not(:defined){font-size:.85em;color:var(--muted)}
${S} b0-info:not(:defined)::before{content:" ("}
${S} b0-info:not(:defined)::after{content:")"}
${S} b0-reveal:not(:defined)::before{content:attr(label);display:block;font:600 .9rem var(--font-head)}
${S} b0-chart:not(:defined):not(:has(> [data-b0-ssr]))::before{content:attr(label);display:block;font:600 .9rem var(--font-head);color:var(--muted);padding:1em;border:1px dashed var(--border);border-radius:8px}
${S} b0-chart > b0-series,${S} b0-chart > b0-data,${S} b0-chart > b0-mark{display:none}
${S} b0-option:not(:defined){display:inline-block;margin-right:.6em}

/* b0-info: a small "i" beside a word; its card opens below */
${S} b0-info{position:relative;display:inline-block;vertical-align:baseline;line-height:1}
${S} .b0-info__btn{display:inline-flex;align-items:center;justify-content:center;width:1.05em;height:1.05em;margin:0 .1em;padding:0;border:0;background:none;color:var(--muted);cursor:pointer;vertical-align:-.12em;border-radius:50%}
${S} .b0-info__btn svg{width:100%;height:100%;display:block}
${S} .b0-info__btn:hover,${S} b0-info.is-open .b0-info__btn{color:var(--accent-ink)}
${S} .b0-info__pop{position:absolute;z-index:5;top:calc(100% + 6px);left:-8px;width:max-content;max-width:min(300px,80vw);background:var(--bg);color:var(--text);border:1px solid var(--border-strong);border-radius:8px;padding:.55em .75em;box-shadow:var(--shadow);font:400 .85rem/1.45 var(--font-body);text-align:left;white-space:normal}
${S} .b0-info__term{display:block;font:600 .8rem var(--font-head);margin:0 0 .2em}
/* abbreviations: a dotted underline, the title on hover */
${S} abbr[title]{text-decoration:underline dotted;text-underline-offset:2px;cursor:help}

/* b0-slider / b0-toggle / b0-choice / b0-play */
${S} b0-slider,${S} b0-toggle,${S} b0-choice,${S} b0-play{display:block;margin:0 0 1em}
${S} .b0-ctl{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:.7em .9em}
${S} .b0-ctl__row{display:flex;align-items:baseline;justify-content:space-between;gap:1em;font-family:var(--font-head);font-size:.92rem}
${S} .b0-ctl__label{font-weight:600}
${S} .b0-ctl__val{font-family:var(--font-mono);color:var(--accent-ink);font-variant-numeric:tabular-nums}
${S} .b0-switch{display:flex;align-items:center;gap:.7em;background:none;border:0;padding:0;font:600 .92rem var(--font-head);color:var(--text);cursor:pointer;text-align:left}
${S} .b0-switch__track{flex:none;width:38px;height:22px;border-radius:11px;background:var(--surface-2);border:1px solid var(--border-strong);position:relative;transition:background .15s}
${S} .b0-switch__track::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--muted);transition:transform .15s}
${S} .b0-switch[aria-checked="true"] .b0-switch__track{background:var(--accent);border-color:var(--accent)}
${S} .b0-switch[aria-checked="true"] .b0-switch__track::after{transform:translateX(16px);background:var(--on-accent)}
${S} .b0-seg{display:flex;flex-wrap:wrap;gap:.4em;margin-top:.5em}
${S} .b0-play__row{display:flex;align-items:center;gap:.7em;margin-top:.45em}
${S} .b0-play__row input[type=range]{margin:0}

/* b0-note */
${S} b0-note{display:block;border:1px solid var(--border);border-left:4px solid var(--b0-s2);background:var(--surface);border-radius:8px;padding:.8em 1em;margin:0 0 1.2em}
${S} b0-note[kind="key"]{border-left-color:var(--accent);background:var(--accent-softer,var(--surface))}
${S} b0-note[kind="warn"]{border-left-color:var(--b0-s4)}
${S} b0-note > :last-child{margin-bottom:0}
${S} .b0-note__label{font:700 .85rem var(--font-head);text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:0 0 .4em}

/* b0-reveal */
${S} b0-reveal{display:block;margin:0 0 1.2em}
${S} .b0-reveal__btn{display:flex;align-items:center;gap:.5em;width:100%;text-align:left;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:.7em .9em;font:600 .95rem var(--font-head);color:var(--text);cursor:pointer}
${S} .b0-reveal__btn::before{content:"+";font-family:var(--font-mono);color:var(--accent-ink);width:1em}
${S} .b0-reveal__btn[aria-expanded="true"]::before{content:"−"}
${S} .b0-reveal__btn[aria-expanded="true"]{border-bottom-left-radius:0;border-bottom-right-radius:0}
${S} .b0-reveal__body{border:1px solid var(--border);border-top:0;border-radius:0 0 8px 8px;padding:.8em .9em .1em}

/* b0-tabs */
${S} b0-tabs{display:block;margin:0 0 1.2em}
${S} .b0-tablist{display:flex;gap:.2em;border-bottom:1px solid var(--border);margin-bottom:.9em;overflow-x:auto}
${S} .b0-tab{background:none;border:0;border-bottom:2px solid transparent;padding:.6em .9em;font:600 .9rem var(--font-head);color:var(--muted);cursor:pointer;white-space:nowrap;margin-bottom:-1px}
${S} .b0-tab[aria-selected="true"]{color:var(--text);border-bottom-color:var(--accent)}
${S} b0-tab{display:block}

/* b0-compare */
${S} b0-compare{display:grid;gap:1em;margin:0 0 1.2em}
@media (min-width:640px){${S} b0-compare{grid-template-columns:1fr 1fr}}
${S} b0-side{display:block;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:.8em 1em}
${S} b0-side > :last-child{margin-bottom:0}
${S} .b0-side__label{font:700 .85rem var(--font-head);text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:0 0 .5em}

/* b0-steps */
${S} b0-steps{display:block;border:1px solid var(--border);border-radius:12px;padding:1em;margin:0 0 1.4em;background:var(--surface)}
${S} b0-stage{display:block;margin-bottom:.8em}
${S} b0-step{display:block}
${S} b0-step > :last-child{margin-bottom:0}
${S} .b0-steps__nav{display:flex;align-items:center;gap:.6em;margin-top:1em;flex-wrap:wrap}
${S} .b0-steps__status{flex:1;min-width:8em;font:600 .85rem var(--font-head);color:var(--muted);text-align:center}
${S} .b0-steps__dots{display:flex;justify-content:center;gap:6px;margin-top:.6em}
${S} .b0-dot{width:9px;height:9px;border-radius:50%;border:0;padding:0;background:var(--border-strong);cursor:pointer}
${S} .b0-dot[aria-current="step"]{background:var(--accent)}

/* b0-quiz */
${S} b0-quiz{display:block;border:1px solid var(--border);border-radius:12px;padding:1em;margin:0 0 1.4em;background:var(--surface)}
${S} b0-prompt{display:block;font-weight:600}
${S} b0-answer{display:block;margin:.45em 0}
${S} .b0-answer__btn{display:flex;gap:.6em;align-items:center;width:100%;text-align:left;background:var(--bg);border:1px solid var(--border-strong);border-radius:8px;padding:.6em .8em;font:inherit;color:var(--text);cursor:pointer}
${S} .b0-answer__btn:disabled{cursor:default}
${S} b0-answer[data-state="correct"] .b0-answer__btn{border-color:var(--b0-s5);box-shadow:inset 4px 0 0 var(--b0-s5)}
${S} b0-answer[data-state="wrong"] .b0-answer__btn{border-color:var(--b0-s4);box-shadow:inset 4px 0 0 var(--b0-s4)}
${S} .b0-answer__fb{font-size:.9em;color:var(--muted);margin:.3em 0 0 .9em}
${S} .b0-quiz__foot{display:flex;align-items:center;gap:.8em;margin-top:.8em;flex-wrap:wrap}
${S} .b0-quiz__result{font:600 .9rem var(--font-head)}

/* b0-chart */
${S} b0-chart{display:block;margin:0 0 1.4em;position:relative}
${S} .b0-chart__title{font:600 .95rem var(--font-head);margin:0 0 .3em}
${S} .b0-chart__legend{display:flex;flex-wrap:wrap;gap:.3em 1em;font:500 .8rem var(--font-head);color:var(--muted);margin:0 0 .3em}
${S} .b0-chart__key{display:inline-block;width:12px;height:3px;border-radius:2px;margin-right:.4em;vertical-align:middle}
${S} .b0-chart__box{display:block;position:relative}
${[1, 2, 3, 4, 5, 6].map((n) => `${S} .b0-key-s${n}{background:var(--b0-s${n})}`).join('\n')}
${S} .b0-chart__svg{width:100%;height:auto;overflow:visible;touch-action:pan-y}
${S} .b0-chart__svg text{font-family:var(--font-mono);font-size:11px;fill:var(--muted)}
${S} .b0-chart__svg .b0-axis-title{font-family:var(--font-head);font-size:12px;fill:var(--muted)}
${S} .b0-chart__grid{stroke:var(--border);stroke-width:1}
${S} .b0-chart__axis{stroke:var(--border-strong);stroke-width:1}
${S} .b0-chart__mark{stroke:var(--accent-ink);stroke-width:1.2;stroke-dasharray:4 3}
${S} .b0-chart__svg text.b0-chart__marklabel{fill:var(--accent-ink);font-family:var(--font-head)}
${S} .b0-chart__rule{stroke:var(--muted);stroke-width:1}
${S} .b0-chart__band{fill:var(--accent-soft);opacity:.5}
${S} .b0-chart__svg text.b0-chart__cat{font-family:var(--font-head);font-size:12px;fill:var(--text)}
${S} .b0-chart__tip{position:absolute;pointer-events:none;background:var(--bg);border:1px solid var(--border-strong);border-radius:8px;padding:.45em .6em;font:500 .78rem/1.4 var(--font-mono);box-shadow:var(--shadow);white-space:nowrap;z-index:2}

/* b0-hotspots */
${S} b0-hotspots{display:block;margin:0 0 1.4em}
${S} .b0-hs__stage{position:relative}
/* the pins are placed in percent of the picture, so the picture fills the stage exactly */
${S} .b0-hs__stage > svg,${S} .b0-hs__stage > img{display:block;width:100%;max-width:100%;margin:0!important}
${S} .b0-hs__pin{position:absolute;transform:translate(-50%,-50%);width:28px;height:28px;border-radius:50%;border:2px solid var(--bg);background:var(--accent);color:var(--on-accent);font:700 .8rem var(--font-head);cursor:pointer;box-shadow:var(--shadow);padding:0}
${S} .b0-hs__pin[aria-expanded="true"]{background:var(--text);color:var(--bg)}
${S} b0-hotspot{display:block;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:.8em 1em;margin-top:.7em}
${S} b0-hotspot > :last-child{margin-bottom:0}
${S} .b0-hs__title{font:700 .9rem var(--font-head);margin:0 0 .35em;display:flex;justify-content:space-between;gap:1em}
${S} .b0-hs__close{background:none;border:0;color:var(--muted);cursor:pointer;font:600 .85rem var(--font-head)}

@media (prefers-reduced-motion: reduce){${S} *{transition:none!important;animation:none!important}}
`;

/** Standalone page base + the author dev bar (never part of the content). */
export const B0_STANDALONE_CSS = `
:root{${decls(B0_TOKENS_LIGHT)}}
:root[data-theme="dark"]{${decls(B0_TOKENS_DARK)}}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${decls(B0_TOKENS_DARK)}}}
html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-body);padding:72px 16px 64px}
body > b0-doc{max-width:680px;margin:0 auto}
.b0dev__head{max-width:680px;margin:0 auto 28px;padding-bottom:16px;border-bottom:1px solid var(--border)}
.b0dev__meta{font:600 .75rem var(--font-head);color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin:0 0 .6em}
.b0dev__title{font:700 2.2rem/1.15 var(--font-head);letter-spacing:-.02em;margin:0 0 .3em}
.b0dev__dek{color:var(--muted);margin:0}
body.b0dev-phone .b0dev__head{max-width:390px}
body.b0dev-phone > b0-doc{max-width:390px;border:1px solid var(--border-strong);border-radius:18px;padding:20px 16px;box-shadow:var(--shadow)}
.b0dev{position:fixed;top:0;left:0;right:0;z-index:1000;background:var(--band);color:var(--band-text);font:500 13px/1.3 var(--font-head);box-shadow:0 2px 10px rgba(0,0,0,.2)}
.b0dev__bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:8px 16px}
.b0dev__brand{font-weight:700;letter-spacing:.02em}
.b0dev__status{background:none;border:1px solid var(--band-line);color:inherit;border-radius:999px;padding:4px 10px;font:inherit;cursor:pointer}
.b0dev__status[data-ok="true"]{border-color:#5F7F2E;background:rgba(95,127,46,.25)}
.b0dev__status[data-ok="false"]{border-color:#B0533C;background:rgba(176,83,60,.3)}
.b0dev__group{display:flex;gap:2px;border:1px solid var(--band-line);border-radius:999px;padding:2px}
.b0dev__group button{background:none;border:0;color:var(--band-muted);font:inherit;padding:3px 9px;border-radius:999px;cursor:pointer}
.b0dev__group button[aria-pressed="true"]{background:var(--band-text);color:var(--band)}
.b0dev__note{color:var(--band-muted);font-size:12px;margin-left:auto}
.b0dev__list{max-height:45vh;overflow:auto;margin:0;padding:6px 16px 12px 32px;border-top:1px solid var(--band-line);font:12px/1.5 var(--font-mono)}
.b0dev__list li{margin:3px 0}
.b0dev__code{color:#E3A953}
.b0dev__path{color:var(--band-muted)}
`;
