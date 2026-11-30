'use client';

import { useRef, useState, type DragEvent } from 'react';

import { HtmlView } from '@/components/reader/HtmlView';
import { copyToClipboard } from '@/components/reader/clipboard';
import type { ArticleDetailDto, B0IssueDto, HtmlInvalidDetails, HtmlStateDto, HtmlStatus } from '@/lib/api/dto';
import { fmtDate } from '@/lib/format-date';

import { AdminLoadError, useAdminLoad } from '../AdminLoad';
import { deleteHtml, getHtml, htmlDownloadUrl, uploadHtmlFile } from '../html/html-api';
import { fmtMb } from '../listen/listen-api';
import { relativeTime } from '../relative-time';

// HTML tab (SMA-91, spec/capabilities/html-mode.md → UI). The writer uploads one blog0 HTML v1 file
// (made by hand or by their own AI from the published prompt); the server validates it with code
// and either stores a rebuilt copy or returns every problem with its line. The preview is the
// reader's view exactly (same content, same runtime), with Light/Dark and Desktop/Phone switches.

export interface HtmlTabProps {
  article: ArticleDetailDto;
  timeZone: string;
  /** Re-reads the article (format chips, publish state) after a change. */
  onArticleChanged: () => void;
}

export const HTML_STATUS_LABEL: Record<HtmlStatus, string> = {
  missing: 'No file',
  ready: 'Ready',
  text_changed: 'Text changed',
};

export const HTML_TEXT_CHANGED =
  'The article text changed after this HTML was uploaded. If the explainer depends on the wording, upload an updated file. Publishing is not blocked.';

export const CONFIRM_REMOVE_HTML = 'Remove the HTML file? The published HTML keeps serving until you publish again.';

type Rejection = { message: string; errors: B0IssueDto[]; warnings: B0IssueDto[] } | null;
type Notice = { tone: 'ok' | 'error'; text: string } | null;

/** "line 12:5 · B0_… · message (path)" — one line per issue, for the list and for pasting to an AI. */
export function issueLine(i: B0IssueDto): string {
  const at = i.line !== null ? `line ${i.line}${i.column !== null ? ':' + i.column : ''}` : i.path;
  return `${at} · ${i.code} · ${i.message}${i.line !== null && i.path ? ` (${i.path})` : ''}`;
}

/** The text "Copy problems" puts on the clipboard: ready to paste back into the writer's AI. */
export function problemsForAi(errors: B0IssueDto[], warnings: B0IssueDto[]): string {
  const lines = ['blog0 rejected my blog0 HTML v1 file. Fix every problem below and return the complete corrected file only.', ''];
  for (const e of errors) lines.push('- ' + issueLine(e));
  if (warnings.length) {
    lines.push('', 'Warnings (fix if you can):');
    for (const w of warnings) lines.push('- ' + issueLine(w));
  }
  return lines.join('\n');
}

/** "4 KB" / "1.2 MB" — HTML files are usually a few KB. */
function fmtSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : fmtMb(bytes);
}

function liveLine(state: HtmlStateDto, timeZone: string): string | null {
  const p = state.published;
  if (!p) return null;
  let date: string;
  try {
    date = fmtDate(p.publishedAt, timeZone);
  } catch {
    date = fmtDate(p.publishedAt, 'UTC');
  }
  return `Live: published ${date}${p.sameAsDraft ? '' : ' · differs from the draft'}`;
}

function IssueList({ issues, kind }: { issues: B0IssueDto[]; kind: 'error' | 'warning' }) {
  if (!issues.length) return null;
  return (
    <ul className={`htmltab__issues htmltab__issues--${kind}`} data-testid={`html-${kind}s`}>
      {issues.map((i, n) => (
        <li key={n}>
          <span className="htmltab__at">{i.line !== null ? `line ${i.line}${i.column !== null ? ':' + i.column : ''}` : '—'}</span>
          <code className="htmltab__code">{i.code}</code>
          <span className="htmltab__msg">{i.message}</span>
          {i.path ? <span className="htmltab__path">{i.path}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function HtmlTab({ article, timeZone, onArticleChanged }: HtmlTabProps) {
  const articleId = article.id;
  const [state, setState] = useState<HtmlStateDto | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState<null | 'upload' | 'remove'>(null);
  const [rejection, setRejection] = useState<Rejection>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [dropping, setDropping] = useState(false);
  const [theme, setTheme] = useState<'site' | 'light' | 'dark'>('site');
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop');
  const input = useRef<HTMLInputElement>(null);

  const { load, reload } = useAdminLoad(() => getHtml(articleId), articleId + ' ' + article.currentRevision.id, (res) => {
    setState(res.html);
    setNow(new Date());
  });

  async function upload(file: File): Promise<void> {
    if (busy) return;
    setBusy('upload');
    setNotice(null);
    setRejection(null);
    const res = await uploadHtmlFile(articleId, file);
    setBusy(null);
    if (res.ok) {
      setState(res.data.html);
      setNow(new Date());
      const w = res.data.html.draft?.warnings.length ?? 0;
      setNotice({ tone: 'ok', text: `Uploaded — it follows the format${w ? ` (${w} warning${w === 1 ? '' : 's'})` : ''}. Readers get it on the next publish. Checked with checker ${state?.kit.checkerVersion ?? ""}.` });
      onArticleChanged();
    } else if (res.error.code === 'B0_INVALID') {
      const d = res.error.details as HtmlInvalidDetails | undefined;
      setRejection({ message: res.error.message, errors: d?.errors ?? [], warnings: d?.warnings ?? [] });
    } else {
      setNotice({ tone: 'error', text: res.error.message });
    }
    if (input.current) input.current.value = '';
  }

  async function remove(): Promise<void> {
    if (busy || !window.confirm(CONFIRM_REMOVE_HTML)) return;
    setBusy('remove');
    const res = await deleteHtml(articleId);
    setBusy(null);
    if (res.ok) {
      setState(res.data.html);
      setNotice({ tone: 'ok', text: 'HTML removed.' });
      onArticleChanged();
    } else setNotice({ tone: 'error', text: res.error.message });
  }

  async function copyPrompt(): Promise<void> {
    if (!state) return;
    try {
      const r = await fetch(state.kit.promptUrl, { cache: 'no-store' });
      const ok = r.ok && (await copyToClipboard(await r.text()));
      setNotice(ok ? { tone: 'ok', text: 'Prompt copied — paste it into your AI, then paste your HTML page after it.' } : { tone: 'error', text: "Couldn't copy the prompt; open it and copy it by hand." });
    } catch {
      setNotice({ tone: 'error', text: "Couldn't load the prompt; open it and copy it by hand." });
    }
  }

  async function copyProblems(): Promise<void> {
    if (!rejection) return;
    const ok = await copyToClipboard(problemsForAi(rejection.errors, rejection.warnings));
    setNotice(ok ? { tone: 'ok', text: 'Problems copied — paste them back into your AI.' } : { tone: 'error', text: "Couldn't copy to the clipboard." });
  }

  function onDrop(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault();
    setDropping(false);
    const file = e.dataTransfer.files[0];
    if (file) void upload(file);
  }

  if (load.kind === 'loading' && !state) {
    return (
      <p className="admin-muted" role="status">
        Loading the HTML…
      </p>
    );
  }
  if (load.kind === 'error' && !state) return <AdminLoadError error={load} what="the HTML" onRetry={reload} />;
  if (!state) return null;

  const { status, draft } = state;
  const live = liveLine(state, timeZone);

  return (
    <div className="listentab htmltab" data-status={status}>
      <div className="listentab__head">
        <div className="listentab__headl">
          <span className={`fchip fchip--${status}`} data-status={status} data-testid="html-status">
            HTML · {HTML_STATUS_LABEL[status]}
          </span>
          <span className="admin-hint">
            {draft
              ? `${draft.filename} · uploaded ${relativeTime(draft.uploadedAt, now, timeZone)} by ${draft.uploadedBy}. Readers get it on the next publish.`
              : `An interactive explainer readers open from the HTML tab. Upload one blog0 HTML file (up to ${state.limits.maxFileMb} MB).`}
          </span>
        </div>
        {live ? (
          <span className="admin-hint listentab__live" data-testid="html-live">
            {live}
          </span>
        ) : null}
      </div>

      {status === 'text_changed' ? (
        <div className="admin-alert is-warn" role="status" data-testid="html-text-changed">
          <p>{HTML_TEXT_CHANGED}</p>
        </div>
      ) : null}

      {notice ? (
        <p className={notice.tone === 'ok' ? 'admin-ok' : 'admin-error'} role={notice.tone === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      ) : null}

      <section className="htmltab__kit" aria-labelledby={`kit-h-${articleId}`}>
        <h2 className="tldrtab__h" id={`kit-h-${articleId}`}>
          Convert your HTML with your own AI
        </h2>
        <ol className="htmltab__steps">
          <li>Copy the prompt into your AI (ChatGPT, Claude, Gemini…), then paste your HTML page after it. The AI converts it to the blog0 format and lists anything it couldn&apos;t carry over.</li>
          <li>Save its answer as an .html file and open it in your browser — the bar at the top says whether it follows the format.</li>
          <li>Upload the file here. If anything is wrong you get every problem with its line, ready to paste back to your AI.</li>
        </ol>
        <div className="htmltab__actions">
          <button type="button" className="admin-btn admin-btn--small" onClick={() => void copyPrompt()}>
            Copy prompt
          </button>
          <a className="admin-btn admin-btn--small" href={state.kit.promptUrl} target="_blank" rel="noopener noreferrer">
            Open the prompt
          </a>
          <a className="admin-btn admin-btn--small" href={state.kit.starterUrl} download="starter.html">
            Download starter
          </a>
        </div>
      </section>

      <section aria-labelledby={`file-h-${articleId}`}>
        <h2 className="tldrtab__h" id={`file-h-${articleId}`}>
          File
        </h2>
        <div
          className={'dropzone' + (dropping ? ' is-dropping' : '')}
          onDragOver={(e) => {
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={onDrop}
          data-testid="html-dropzone"
        >
          <p className="dropzone__text">{busy === 'upload' ? 'Checking the file…' : draft ? 'Drop a new .html file to replace it' : 'Drop an .html file here'}</p>
          <p>
            <button type="button" className="admin-btn admin-btn--small" disabled={busy !== null} onClick={() => input.current?.click()}>
              {draft ? 'Replace…' : 'Choose a file…'}
            </button>
            <input
              ref={input}
              type="file"
              accept=".html,.htm,text/html"
              hidden
              data-testid="html-file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
          </p>
        </div>

        {rejection ? (
          <div className="admin-alert htmltab__rejected" role="alert" data-testid="html-rejected">
            <p>{rejection.message}</p>
            <p className="admin-hint">
              Checked with checker {state.kit.checkerVersion}. If your browser&apos;s check bar shows a different version, reload your file with Cmd/Ctrl+Shift+R.
            </p>
            <IssueList issues={rejection.errors} kind="error" />
            {rejection.warnings.length ? <p className="admin-hint">Warnings</p> : null}
            <IssueList issues={rejection.warnings} kind="warning" />
            <div className="htmltab__actions">
              <button type="button" className="admin-btn admin-btn--small" onClick={() => void copyProblems()}>
                Copy problems
              </button>
            </div>
          </div>
        ) : null}

        {draft ? (
          <div className="htmltab__file">
            <p className="admin-hint" data-testid="html-file">
              {draft.title || draft.filename} · {fmtSize(draft.bytes)} · {draft.stats.elements} elements · {draft.stats.values} values
              {draft.imageCount ? ` · ${draft.imageCount} image${draft.imageCount === 1 ? '' : 's'} moved to the media library` : ''}
            </p>
            {draft.warnings.length ? (
              <>
                <p className="admin-hint">Warnings (not blocking)</p>
                <IssueList issues={draft.warnings} kind="warning" />
              </>
            ) : null}
            <details className="htmltab__text" data-testid="html-text">
            <summary>
              Text version · {draft.text.words.toLocaleString('en-US')} words — made from the HTML for search engines, RSS and newsletters. Readers
              don&apos;t see it as a separate mode.
            </summary>
            <pre>{draft.text.markdown || '(no text found)'}</pre>
          </details>
            <div className="htmltab__actions">
              <a className="admin-btn admin-btn--small" href={htmlDownloadUrl(articleId)} download>
                Download
              </a>
              <button type="button" className="admin-btn admin-btn--small" disabled={busy !== null} onClick={() => void remove()}>
                {busy === 'remove' ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {draft ? (
        <section aria-labelledby={`prev-h-${articleId}`}>
          <div className="htmltab__previewbar">
            <h2 className="tldrtab__h" id={`prev-h-${articleId}`}>
              Preview
            </h2>
            <div className="htmltab__switch" role="group" aria-label="Theme">
              {(['site', 'light', 'dark'] as const).map((t) => (
                <button key={t} type="button" className={'admin-btn admin-btn--small' + (theme === t ? ' is-on' : '')} aria-pressed={theme === t} onClick={() => setTheme(t)}>
                  {t === 'site' ? 'Site theme' : t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
            <div className="htmltab__switch" role="group" aria-label="Width">
              {(['desktop', 'phone'] as const).map((w) => (
                <button key={w} type="button" className={'admin-btn admin-btn--small' + (width === w ? ' is-on' : '')} aria-pressed={width === w} onClick={() => setWidth(w)}>
                  {w === 'desktop' ? 'Desktop' : 'Phone'}
                </button>
              ))}
            </div>
          </div>
          <div className={`htmltab__preview htmltab__preview--${width}`} data-testid="html-preview">
            <HtmlView key={theme + draft.uploadedAt} content={draft.content} theme={theme === 'site' ? undefined : theme} contained />
          </div>
        </section>
      ) : null}
    </div>
  );
}
