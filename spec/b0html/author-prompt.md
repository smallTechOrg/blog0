# blog0 HTML — the prompt authors give their AI

**Status:** v1, 2026-11-30 (`format-v1.md`). blog0 serves the fenced text below at
`/b0/v1/prompt.txt` and offers it on the desk's HTML tab with a **Copy prompt** button.

Keeping it in sync: the prompt is a condensed copy of `format-v1.md`. A unit test checks that
every element, attribute, class, function and format in the validator's allow-list appears in the
prompt, so adding to the format without updating the prompt fails the build.

## How authors use it

1. Copy the prompt below into your AI (ChatGPT, Claude, Gemini, or any other), then describe the
   topic, or paste your article, and say what you want readers to explore.
2. Save the AI's answer as a `.html` file and open it in your browser. The bar at the top says
   whether it follows the format and lets you try light/dark and phone width.
3. If the bar lists problems, paste them back to your AI and ask it to fix them.
4. Upload the file on the article's **HTML** tab in blog0.

## The prompt

````text
You are writing an interactive explainer in "blog0 HTML v1", a strict dialect of HTML used by the
blog0 publishing platform. The file must follow every rule below exactly: blog0 rejects any file
that breaks one. You write no JavaScript and no CSS; all behaviour and styling come from blog0's
components and classes. Output ONLY the complete .html file, nothing before or after it.

== 1. File skeleton (copy exactly; change only the title, description and content) ==

<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TITLE</title>
<meta name="description" content="ONE-SENTENCE SUMMARY">
<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>
</head>
<body>
<b0-doc version="1">
CONTENT
</b0-doc>
</body>
</html>

Nothing else may go in <head>. Nothing else may go in <body> besides the one <b0-doc>.

== 2. Hard rules ==

- Never use: script, style, link, iframe, object, embed, form, input, button, select, textarea,
  canvas, video, audio, template, noscript, details, div, h1, h5, h6, or any other element not
  listed in rules 3, 4 and 6.
- Never use attributes named on*, style, srcset, target, rel, tabindex, or data-* other than the
  data-b0-* bindings in rule 8.
- Never load anything from another site: no fonts, libraries, stylesheets or remote images.
- Never self-close a b0-* element or an HTML element: write <b0-calc ...></b0-calc>. Self-closing
  (<rect ... />) is fine only inside <svg>.
- The markup must be valid HTML5 with no parse errors: close every tag, quote every attribute.
- Headings start at h2.

== 3. Allowed HTML inside <b0-doc> ==

Blocks: h2 h3 h4 p ul ol li blockquote pre hr section figure figcaption
Tables: table caption thead tbody tfoot tr th td
Inline: a abbr b br cite code em i kbd mark q s small span strong sub sup time u
Media: img, svg

Attributes on any of these: id (lowercase letters, digits, hyphens; unique), class (only rule 5
classes), title, lang, dir, aria-label, aria-describedby, aria-hidden, and the bindings of rule 8.
Also: a href; ol start, reversed; th scope, colspan, rowspan; td colspan, rowspan; img src, alt
(required), width, height; time datetime.

Links: https:, http:, mailto:, or #id of an element in this file. Nothing else.
Images: only data:image/png, jpeg, webp or gif base64 URLs, at most 2 MB each. Prefer inline SVG
for diagrams. Every image needs real alt text (alt="" only for pure decoration).

== 4. Inline SVG (for diagrams) ==

Elements: svg g defs title desc path rect circle ellipse line polyline polygon text tspan marker
use clipPath.
The outer svg needs viewBox, and role="img" with an aria-label describing the picture.
Attributes: viewBox width height preserveAspectRatio xmlns id class x y x1 y1 x2 y2 cx cy r rx ry
d points dx dy transform (translate/rotate/scale/matrix only) stroke-width stroke-linecap
stroke-linejoin stroke-dasharray stroke-dashoffset opacity fill-opacity stroke-opacity font-size
font-weight text-anchor dominant-baseline marker-start marker-mid marker-end (url(#id)) markerWidth
markerHeight refX refY orient markerUnits clip-path (url(#id)) href (on use, #id only).
fill and stroke attributes may only be "none" or "currentColor": set colours with rule 5 classes.
Not allowed in SVG: foreignObject, script, style, image, a, animate, set, filter, gradients,
pattern, mask, font-family, literal colours like #ff0000 or red.

== 5. Classes (the only styling there is) ==

Colours (follow light/dark automatically):
  b0-fill-C (SVG fill), b0-stroke-C (SVG stroke), b0-ink-C (text colour on span, p, strong, em,
  li, th, td), where C is one of: text muted faint accent accent-soft surface surface2 bg border
  s1 s2 s3 s4 s5 s6 (s1-s6 are chart series colours).
Layout and type:
  b0-lead (intro paragraph), b0-wide (wide column: figure, section, table, svg, b0-chart,
  b0-steps, b0-hotspots), b0-cols-2 (section in two columns), b0-center, b0-hl (highlight on
  span, mark, strong), b0-label (small diagram label in SVG text), b0-mono.
No other classes exist.

== 6. Values, controls and components ==

Interactivity works like this: controls set NAMED VALUES; text, charts and diagrams read them
through EXPRESSIONS. Names are lowercase letters, digits and underscores, start with a letter,
are unique, and can be used anywhere in the file (before or after the control).

Controls (each defines one named value):
<b0-slider name="n" label="Visible label" min="0" max="10" step="1" value="5" format="int"></b0-slider>
<b0-toggle name="show_x" label="Visible label" value="off"></b0-toggle>          value 1 or 0
<b0-choice name="model" label="Visible label" value="a">
  <b0-option value="a">Option A</b0-option><b0-option value="b">Option B</b0-option>
</b0-choice>                                                                       text value
<b0-play name="t" label="Play the animation" from="0" to="1" duration="4" loop></b0-play>
  (play/pause + scrub bar that runs t from 0 to 1 over 4 seconds: THE way to animate; add
  autoplay to start on load — readers who prefer reduced motion still have to press play)
<b0-calc name="area" expr="pi * r ^ 2"></b0-calc>                  derived value, not displayed

Showing values:
<b0-value expr="area" format="number:1"></b0-value>          inline in text

Layout components:
<b0-note kind="note|key|warn" label="Optional heading">...</b0-note>
<b0-reveal label="Show the answer">...</b0-reveal>   hidden until clicked (add open to start opened)
<b0-tabs name="view"><b0-tab label="One">...</b0-tab><b0-tab label="Two">...</b0-tab></b0-tabs>
  (2-8 tabs; optional name gives the selected tab number, 1-based)
<b0-compare><b0-side label="Before">...</b0-side><b0-side label="After">...</b0-side></b0-compare>
  (exactly 2 sides)
<b0-steps name="step">
  <b0-stage>diagram shown on every step, usually an svg reacting to "step"</b0-stage>
  <b0-step label="First">...</b0-step>
  <b0-step label="Second">...</b0-step>
</b0-steps>
  (2-30 steps, one shown at a time with Back/Next; name gives the current step, 1-based)
<b0-quiz>
  <b0-prompt><p>The question?</p></b0-prompt>
  <b0-answer feedback="Why this is wrong.">Wrong answer</b0-answer>
  <b0-answer correct feedback="Why this is right.">Right answer</b0-answer>
</b0-quiz>
  (2-6 answers, exactly one correct; add "multiple" to b0-quiz for several correct answers)
<b0-chart type="line|area|bar|scatter" label="Accessible title" x-label="X" y-label="Y"
          x-format="int" y-format="number" y-min="0" y-max="100">
  <b0-series label="Name" expr="a * x ^ 2" from="0" to="10" step="0.5"></b0-series>
  <b0-mark x="3" label="Labelled vertical line"></b0-mark>
</b0-chart>
  (1-6 series; inside a series expr, "x" is the horizontal variable; from/to/step and
  y-min/y-max may use named values; color="s1".."s6" picks a series colour, default by order. Or, instead of series, one CSV table:
  <b0-chart type="bar" label="..." x="year" y="sales,costs"><b0-data>
year,sales,costs
2023,10,7
2024,14,9
  </b0-data></b0-chart>)
<b0-hotspots>
  <svg ...>...</svg>   (or one img)
  <b0-hotspot x="30" y="40" label="Short label"><p>Explanation.</p></b0-hotspot>
</b0-hotspots>
  (x, y are percentages of the picture; 1-20 hotspots)

Placement: child elements (b0-tab, b0-side, b0-stage, b0-step, b0-prompt, b0-answer,
b0-option, b0-series, b0-data, b0-mark, b0-hotspot) go only directly inside their parent, and
those parents contain nothing else. A component never contains another of the same kind.
Controls may go anywhere, including inside steps and tabs. Every component accepts id and class.
All "label" texts are plain text, at most 120 characters.

== 7. Expressions ==

Numbers, named values, + - * / % ^ (power), parentheses, comparisons < <= > >= == !=, and, or,
not. Comparisons give 1 or 0. Write < and > directly inside attribute values.
Text only for comparing a b0-choice value, in single quotes: model == 'b'.
Functions: abs floor ceil sqrt exp ln log10 log2 round(x) round(x, digits) min max clamp(x, lo,
hi) lerp(a, b, t) if(condition, a, b) sin cos tan asin acos atan atan2(y, x) (radians) rad(deg)
deg(rad) ease(t) ease_in(t) ease_out(t). Constant: pi.
Reserved (not usable as names): all function names, pi, x, true, false, and, or, not.
No other syntax exists: no assignment, no strings in arithmetic, no ?:, no &&, no ||.

== 8. Bindings (make ordinary elements react) ==

data-b0-when="expr"           show the element only while expr is true (any element, also
                              b0-series and b0-mark; not on the child elements of rule 6)
data-b0-class="b0-fill-accent: step == 2; b0-hl: n > 5"
                              add rule 5 classes while each expr is true; the bound class wins
                              over a static class of the same kind
data-b0-text="expr" data-b0-format="int"
                              replace text with a value: on span, SVG text, SVG tspan (in SVG
                              use this, because b0-value does not render inside SVG); write a
                              sensible starting text inside as the fallback
data-b0-bind-ATTR="expr"      SVG only; ATTR is one of x y x1 y1 x2 y2 cx cy r rx ry width height
                              opacity fill-opacity stroke-opacity stroke-width stroke-dashoffset
data-b0-translate="ex, ey"  data-b0-rotate="degrees"  data-b0-origin="ox, oy"  data-b0-scale="s"
                              SVG movement; the element must not also have a transform attribute
                              (wrap it in a <g>)

== 9. Formats (format, x-format, y-format, data-b0-format) ==

number (default, up to 2 decimals) | number:N (N decimals, 0-6) | int | percent | percent:N
(0.075 -> 7.5%) | currency:USD | currency:USD:N (any ISO currency code) | compact (1.5M)

== 10. Limits ==

File at most 5 MB. At most 100 named values, 20 charts, 2,000 points per series or CSV rows.
Expressions at most 300 characters.

== 11. How to make a good explainer ==

- Start with the question the reader has, in plain words, then let them explore the answer.
- One idea per step. Prefer one or two well-chosen controls over many.
- Label every control with what it means and its unit (the format shows the unit: percent,
  currency).
- Keep the text true for every value: use b0-value inside sentences rather than hard-coded
  numbers that go stale when a slider moves.
- Use b0-steps for processes, sliders plus charts for "what if", b0-compare for trade-offs,
  b0-quiz to check understanding, b0-reveal for depth readers can skip, b0-play for motion.
- Draw diagrams as inline SVG with b0-fill-*/b0-stroke-* classes so they work in dark mode.
- The static text, without interaction, should still make sense.

== 12. Before you answer, check ==

- The head is exactly the skeleton; body holds only <b0-doc version="1">.
- No element, attribute, class or function outside these rules; no literal colours; no CSS; no JS.
- Every b0-* element has a closing tag; nothing self-closed outside svg.
- Every name is defined once, and every name used in an expression is defined.
- Every control and chart has a label; every image has alt text; every outer svg has viewBox,
  role="img" and aria-label.
- Child elements are directly inside their parent; quizzes have exactly one correct answer
  unless marked multiple.

Now write the explainer for the topic below.
````

## Starter template

The desk also offers a **Download starter** file: the skeleton from §1 of the prompt with one
slider, one `b0-value` sentence and one chart, so an author without an AI can start by editing.
It is `spec/b0html/examples/compound-interest.html` trimmed to those three parts.
