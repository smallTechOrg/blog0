# Capability: HTML mode (blog0 HTML upload)

**Status:** Built — SMA-91, owner-approved exception to the freeze (owner, 2026-11-30; see
`spec/roadmap.md` → HTML mode). Format: `spec/b0html/format-v1.md`. Author prompt:
`spec/b0html/author-prompt.md`.

## What It Does
A fourth way to take in an article, next to Read, TLDR and Listen: **HTML**, an interactive
explainer. The writer already has an interactive HTML page; their own AI converts it into blog0
HTML v1 with the published prompt (which keeps a static version of anything v1 can't express and
lists it in a conversion report comment), and the writer uploads that one self-contained file. blog0 validates it with code, stores a rebuilt copy, and shows
it inline in the article page, styled by blog0 and following the reader's theme. No AI runs on
blog0's side; the AI cost of this capability is zero.

## Inputs
| Input | Type | Source | Required |
|---|---|---|---|
| HTML file | one `.html` file, ≤ 5 MB, blog0 HTML v1 | HTML tab upload (button or drag-drop) | yes |
| Remove click | explicit action by a signed-in writer | HTML tab | to clear the draft |
| Publish | existing article publish | editor | to make it public |

## Outputs
| Output | Type | Destination |
|---|---|---|
| Validation report | issues `{ severity, code, message, line, column, path }` (format §12) | HTML tab; API response |
| Draft HTML format | `HtmlPayload` (below) | `article_format` row, kind `html` |
| Extracted images | each `data:` image as an image asset | media library (`media_asset` kind `image`) |
| Reader HTML mode | inline, server-rendered snapshot + runtime | `/p/<slug>/html`, capsule **HTML** |
| Runtime and author kit | `runtime.js`, `prompt.txt`, `starter.html` | public `/b0/v1/` |
| Log lines | `html.upload` (outcome, codes, counts), `html.publish` | structured log |

## External Calls
| System | Operation | On Failure |
|---|---|---|
| Storage | write each extracted image (shared media pipeline) | 500 INTERNAL; the draft is unchanged |
| Database | `media_asset` row per image, then the `article_format` draft in one transaction | 500 INTERNAL with retry; images already stored stay in the media library (images are never deleted automatically — `spec/data.md` → media_asset) |

No LLM or third-party calls.

## Data
```ts
// article_format.kind = 'html' (registry: 'html' in FORMAT_KINDS, label 'HTML'); src/server/formats/payload.ts
interface HtmlPayload {
  version: 1;                          // format major
  validatorVersion: string;            // e.g. '1.0.0', the v1.x allow-list that accepted the file
  title: string;                       // the file's <title>
  description: string | null;          // its <meta name="description">
  source: string;                      // rebuilt inner HTML of b0-doc (clean: what Download re-wraps)
  content: string;                     // the same with every binding applied at the initial values (what readers get)
  filename: string; bytes: number;     // the upload's name and size
  imageAssetIds: string[];             // data: images moved to the media library (both strings hold /media/ URLs)
  warnings: Array<{ code: string; message: string; line: number | null; path: string }>;
  stats: { elements: number; values: number; components: Record<string, number> };
  uploadFingerprint: string | null;    // paragraphs fingerprint of the article at upload (text_changed warning)
}
```
No migration (`kind` is free text; payloads are jsonb). **The uploaded bytes are never stored** —
only content rebuilt from the validated tree — so there is no raw author HTML anywhere to serve.

## API
| Method + path | Auth | Request | Response |
|---|---|---|---|
| POST `/api/admin/articles/:id/html` | admin | multipart `file` | 200 `{ html: HtmlStateDto }` (with warnings); 422 `B0_INVALID` `{ details: { errors, warnings } }` and nothing stored; 413 over 5 MB |
| GET `/api/admin/articles/:id/html` | admin | — | `{ html: HtmlStateDto }` |
| DELETE `/api/admin/articles/:id/html` | admin | — | `{ html: HtmlStateDto }` with status `missing`; published copy untouched; idempotent |
| GET `/api/admin/articles/:id/html/download` | admin | — | the draft as a complete, valid blog0 HTML v1 file, rebuilt (`source` + skeleton, images as absolute /media/ URLs) — always an attachment (below) |
| POST `/api/admin/articles/:id/publish` | admin | existing | also copies the HTML draft to published; no draft clears the published HTML (as Listen) |

`HtmlStateDto = { status: 'missing' | 'ready' | 'text_changed', draft: { title, content, warnings, stats, filename, bytes, imageCount, uploadedAt, uploadedBy } | null, published: { publishedAt, sameAsDraft } | null, limits: { maxFileMb, maxImageMb }, kit: { promptUrl, starterUrl, runtimeUrl } }` (`src/lib/api/dto.ts`).

## Business Rules
- **Validation is code.** Any error rejects the upload; nothing is stored and the previous draft
  stays. Warnings are shown but don't block.
- **Rebuild, don't trust.** The stored `content` is re-serialised from the validated tree; the
  uploaded bytes are never rendered.
- **No author HTML is ever served on the site's origin as a page.** The uploaded bytes are not
  stored; the admin Download is rebuilt and sent as `Content-Type: application/octet-stream`,
  `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: sandbox`.
- Uploading replaces the draft. Remove clears the draft only. The published copy keeps serving
  until the next publish, like every format.
- Status: `missing` (no draft), `ready`, or `text_changed` when the article's paragraphs
  fingerprint differs from `uploadFingerprint`: a non-blocking notice ("The article text changed
  since this HTML was uploaded"), as with Listen. Publishing is never blocked by it.
- The HTML mode appears to readers only on articles with a published HTML format. Read stays the
  canonical page: `/p/<slug>/html` has `<link rel="canonical">` to `/p/<slug>`; feed, newsletter,
  TLDR and Listen are unchanged.
- The reader page renders the server snapshot at initial values (format §13), so it works without
  JavaScript; the runtime is part of blog0's own client bundle (`src/lib/b0html/runtime/mount.ts`,
  imported by `src/components/reader/HtmlView.tsx`), so the page CSP needs no change.
- The desk preview renders the draft exactly as readers will see it, inline in the admin page.
  This is safe because the content is validated and rebuilt and contains no author code.
- `/b0/v1/runtime.js` is a public static file (`public/b0/v1/`, bundled by `pnpm b0:runtime`
  from `src/lib/b0html/runtime/standalone.ts`). `/b0/v1/prompt.txt` and `/b0/v1/starter.html` are
  made per request (`src/app/b0/v1/*/route.ts`, `src/server/b0html/kit.ts`) from templates that
  `pnpm b0:runtime` generates (`src/lib/b0html/kit-templates.generated.ts`, from the prompt's text
  fence and `spec/b0html/examples/starter.html`), with the runtime line set to this site's own
  `BLOG0_PUBLIC_BASE_URL` + `/b0/v1/runtime.js`. Validation messages suggest that same line. A unit
  test fails when the runtime or the templates are stale.
- The kit is public and meant to be loaded by other origins: `runtime.js` loads from `file://`
  pages and any site (a classic script), and `/b0/*` is served with `Access-Control-Allow-Origin: *`,
  `Cross-Origin-Resource-Policy: cross-origin` and
  `Cache-Control: public, no-cache` (`next.config.ts`): every use revalidates, so an author never
  copies a stale prompt or tests against a stale runtime.
- The prompt is a **conversion** prompt: the author pastes their existing HTML page after it, and
  their AI rewrites it into v1, keeps a static version of anything v1 can't express, and lists
  those parts in a `blog0-conversion` comment (allowed, never stored). It is versioned with the
  format (`/b0/v1/prompt.txt`; v2 would get `/b0/v2/`), see `spec/b0html/author-prompt.md`.
- `spec/b0html/examples/gallery.html` uses every v1 component and chart type; the standalone
  browser tests drive each one, and a unit test checks the server draws all four charts.
- Chart series colours are at least 3:1 against the background and surface in both themes
  (unit test).
- The validator, expression evaluator and formatter are one pure TypeScript module
  (`src/lib/b0html/`) used by the server, the desk and the standalone runtime, so a file passes
  or fails identically everywhere it can be checked.

- **HTML-only articles.** The Read body is optional once an HTML version is uploaded: publishing
  refuses an empty body (`BODY_REQUIRED`) only when there is no HTML draft (and the post is not a
  slideshow). Readers of such an article land in HTML at `/p/<slug>` (the address stays), see the
  article head (topic, byline, date, title, dek) above the explainer, and the capsule has no Read
  tab and no TLDR tab (there is no text to summarise); the X goes back to all articles.

- **Text version.** At upload blog0 extracts the explainer's text from the server snapshot
  (`src/lib/b0html/text.ts`): headings, paragraphs, lists, table rows, captions, the content of
  every tab, step, reveal, note and hotspot (labels in bold), values at their starting values;
  controls, chart data and SVG internals are left out, charts and pictures become one-line figure
  notes from their labels, and parts hidden at the start (`data-b0-when`) are skipped. It is stored
  in the HTML payload (`text: { markdown, lead, words }`; older payloads derive it from their
  content) and shown on the desk's HTML tab. It is never a Read mode — HTML is the reading. It is
  used where text is needed: the meta description and JSON-LD `description` when the dek is empty,
  JSON-LD `articleBody` + `wordCount` for an HTML-only article, the RSS item description when the
  dek is empty, and the newsletter excerpt when the article has no Read body.

- **Sharing in HTML mode.** At upload every plain paragraph and list item of the reader content
  gets Read's kind of bookmark (`p-<8 hex of its text>`, class `para`; `src/server/b0html/paragraphs.ts`),
  so HTML mode has Read's paragraph share: tap a paragraph or select words to copy or share them
  with a link to `/p/<slug>/html#p-…`. Opening that link reveals the paragraph (its tab, step or
  reveal) and lights it. Files uploaded before this need a re-upload to get bookmarks.
- The explainer is excluded from the page typewriter (`data-type-skip`): its pictures and controls
  are there at once.

## UI
- **Editor → HTML tab** (beside TLDR and Listen): an empty state with **Copy prompt**, **Download
  starter**, **Open the prompt**; an upload drop zone; after an upload, the warnings, the
  preview with Site theme / Light / Dark and Desktop / Phone switches, the file line,
  **Download**, **Replace** and **Remove** (confirmed). A rejected upload shows every error with
  line, column and path and a **Copy problems** button (text ready to paste back to the author's
  AI); the previous draft is kept.
- **Desk chips** show HTML status like the other formats.
- **Reader:** the mode capsule gains **HTML** (sub-line "interactive" instead of minutes), only
  when published. The mode bar reads "HTML". The capsule at phone width needs a design check
  with four modes.

## Build (SMA-91)
Slices, disjoint paths:
1. **Format core** — `src/lib/b0html/`: parser adapter, allow-list, placement rules, expression
   parser + type checker + evaluator, formats, rebuild serialiser; fixture corpus
   `tests/fixtures/b0html/` (valid examples, one invalid file per error code, an XSS corpus).
2. **Runtime** — framework-free web components for every v1 component and binding, the
   standalone dev bar, built to `public/b0/v1/runtime.js`; the blog0 stylesheet for `.b0doc`.
3. **Desk** — API routes (`src/app/api/admin/articles/[id]/html/`), `src/server/b0html/`, HTML tab, chips.
4. **Reader** — `/p/<slug>/html`, server snapshot, capsule and mode bar.
5. **Author kit** — `prompt.txt` generated from `spec/b0html/author-prompt.md`, `starter.html`,
   the allow-list ↔ prompt sync test.

## Success Criteria
- [ ] Both files in `spec/b0html/examples/` validate with 0 errors and 0 warnings, on the server
  and in the standalone runtime.
- [ ] Every invalid fixture is rejected with exactly its expected code and line.
- [ ] XSS corpus — `<script>` in any casing, `on*` attributes, `javascript:` links (including
  entity-encoded, tab-split and mixed case), `data:text/html` links and images, `svg` with
  `onload`, `foreignObject`, `<svg><style>`, `animate` setting `href`, `<noscript>` and
  `<template>` mutation tricks, `<base>`, `<meta http-equiv>`, `srcdoc`, `form action` — every
  file is rejected, and a property test shows rebuilt content never contains an element or
  attribute outside the allow-list.
- [ ] Uploading a valid file returns 200, creates one `article_format` row (kind `html`), moves
  each `data:` image into the media library once (content holds `/media/` URLs, no `data:`), and
  the preview matches the reader page.
- [ ] A rejected upload returns 422 `B0_INVALID` with the issues, and the database and storage
  are unchanged.
- [ ] The admin download carries `Content-Disposition: attachment`, `application/octet-stream`,
  `nosniff` and `Content-Security-Policy: sandbox`, and the downloaded file validates again.
- [ ] `/p/<slug>/html` with JavaScript disabled shows the snapshot: `b0-value` text at initial
  values, `data-b0-when` elements hidden when false, controls as "label: value" text, chart labels
  (the runtime adds the screen-reader data table).
- [ ] With JavaScript, moving a slider in `compound-interest.html` updates the sentence values and
  the chart in the same frame; Next in `binary-search.html` moves the `mid` pointer.
- [ ] Opening either example from disk (`file://`) shows the dev bar with ✓, and switching
  Light/Dark changes the colours; adding `<script>` to the file makes the bar list
  `B0_ELEMENT_NOT_ALLOWED`.
- [ ] Editing a paragraph after upload makes the status `text_changed`; publishing still
  succeeds.
- [ ] The prompt sync test fails when an element is added to the allow-list but not to the prompt.
- [ ] No `ai_generation` row is ever created by this capability.
