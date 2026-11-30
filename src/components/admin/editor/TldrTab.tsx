'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
  ArticleDetailDto,
  ClearDeckResponse,
  DeckInvalidDetails,
  GenerateTldrErrorDetails,
  GenerateTldrResponse,
  GenerationDto,
  SaveDeckResponse,
  SentenceDto,
  TldrStateDto,
} from '@/lib/api/dto';

import { AdminLoadError, useAdminLoad } from '../AdminLoad';
import { apiRequest, articleApi } from '../api';
import { FORMAT_STATUS_LABEL, generationMeta } from '../labels';
import { DeckList } from '../tldr/DeckList';
import { DeckPreview } from '../tldr/DeckPreview';
import {
  addImage,
  addSentence,
  deckFromDraft,
  deckFromPicks,
  deckIsDirty,
  editImage,
  editLive,
  imageLine,
  liveLine,
  moveLine,
  reconcileDeck,
  removeLine,
  toSaveSlides,
  type DeckLine,
} from '../tldr/deck-edit';
import { SentencePicker } from '../tldr/SentencePicker';

import { uploadImage } from '../listen/listen-api';
import { generateButtonLabel, generatedNotice, runExclusive, type GeneratePhase } from './tldr-generate';

// TLDR tab (spec/ui.md §4, capability jev-tldr). Generate with AI (one ranking call per click —
// the AI scores every sentence, the top k become the draft deck; "Save & generate" when the editor
// is dirty), meta/cost line, failure card with hand-pick fallback, relevance scores on deck lines
// and article lines (no reasons anywhere), hand-edit (remove / add from article lines sorted by
// relevance or in article order / reorder), Preview deck (the real TldrDeck), Save deck, Reset to
// the AI's picks, Clear deck.

export interface TldrTabProps {
  article: ArticleDetailDto;
  editorDirty: boolean;
  title: string;
  dek: string;
  topic: string;
  dateLabel: string;
  timeZone: string;
  /** Saves the editor; resolves to the saved article, or null when the save failed. */
  saveFirst: () => Promise<ArticleDetailDto | null>;
  /** Re-reads the article (format chips, publish state) after a deck change. */
  onArticleChanged: () => void;
  /** A slideshow-only post (SMA-49): the deck is the post — no title card, no Read hand-over. */
  mediaOnly?: boolean;
}

type DeckState = { saved: DeckLine[]; lines: DeckLine[] };
type Failure = { message: string; generation: GenerationDto | null };
type Notice = { tone: 'ok' | 'error'; text: string } | null;

const NO_DECK: DeckState = { saved: [], lines: [] };

export const CONFIRM_REGENERATE = "Replace your current deck with the AI's new top lines?";
export const CONFIRM_CLEAR = 'Clear the draft deck? The published deck (if any) keeps serving until you publish again.';

function trimStop(message: string): string {
  return message.replace(/[.\s]+$/, '');
}

const PIECE_KIND: Record<string, string> = { chart: 'Chart', hotspots: 'Picture', compare: 'Comparison', quiz: 'Quiz', figure: 'Figure' };

export function TldrTab(props: TldrTabProps) {
  const { article, editorDirty, saveFirst, onArticleChanged, timeZone } = props;
  const articleId = article.id;
  const revisionId = article.currentRevision.id;

  const [tldr, setTldr] = useState<TldrStateDto | null>(null);
  const [deck, setDeck] = useState<DeckState>(NO_DECK);
  const [running, setRunning] = useState<number | null>(null); // start time (ms)
  const [presaving, setPresaving] = useState(false); // "Save & generate": saving the editor first
  const generating = useRef(false); // set synchronously on click, so a double-click can't start twice
  const savingDeck = useRef(false); // same single-flight guard for Save deck
  const clearingDeck = useRef(false); // and for Clear deck
  const [elapsed, setElapsed] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<null | 'save' | 'clear'>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [previewing, setPreviewing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => new Date());

  /** Take the server's state; keep the writer's unsaved deck edits unless `force`. */
  const applyServer = useCallback((state: TldrStateDto, force: boolean) => {
    setTldr(state);
    setNow(new Date());
    setDeck((prev) => {
      const fresh = deckFromDraft(state);
      if (force || !deckIsDirty(prev.saved, prev.lines)) return { saved: fresh, lines: fresh };
      return { saved: fresh, lines: reconcileDeck(prev.lines, state.sentences) };
    });
  }, []);

  // (Re)load whenever the saved revision changes — the sentence list belongs to it.
  const { load, reload } = useAdminLoad(
    () => apiRequest<TldrStateDto>(articleApi(articleId, 'tldr')),
    articleId + ' ' + revisionId,
    (state) => applyServer(state, false),
  );

  // Elapsed seconds while the AI reads.
  useEffect(() => {
    if (running === null) return;
    const t = window.setInterval(() => setElapsed(Math.round((Date.now() - running) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [running]);

  const sentences: SentenceDto[] = useMemo(() => tldr?.sentences ?? [], [tldr]);
  const chosen = useMemo(() => new Set(deck.lines.map((l) => l.sid)), [deck.lines]);
  const dirtyDeck = deckIsDirty(deck.saved, deck.lines);
  // a live slide whose piece left the HTML keeps its copy: flagged, never blocking
  const missingCount = deck.lines.filter((l) => l.missing && !l.live).length;
  const hasDraft = Boolean(tldr?.draft);
  const latest = tldr?.latestGeneration ?? null;
  const isRunning = running !== null;
  const inFlight = isRunning || presaving;
  const noEligible = !editorDirty && tldr !== null && tldr.eligibleCount === 0;

  function generate(): Promise<void> {
    return runExclusive(generating, runGenerate).then(() => undefined);
  }

  async function runGenerate(): Promise<void> {
    if ((hasDraft || deck.lines.length > 0) && !window.confirm(CONFIRM_REGENERATE)) return;
    setNotice(null);
    setFailure(null);

    let revId = revisionId;
    if (editorDirty) {
      setPresaving(true);
      let saved: ArticleDetailDto | null;
      try {
        saved = await saveFirst();
      } finally {
        setPresaving(false);
      }
      if (!saved) {
        setNotice({ tone: 'error', text: 'Couldn’t save the article, so the AI didn’t run. Fix the save error above and try again.' });
        return;
      }
      revId = saved.currentRevision.id;
    }

    const started = Date.now();
    setElapsed(0);
    setRunning(started);
    const res = await apiRequest<GenerateTldrResponse>(articleApi(articleId, 'tldr/generate'), {
      method: 'POST',
      body: { revisionId: revId },
    });
    setRunning(null);

    if (res.ok) {
      applyServer(res.data.tldr, true);
      setNotice({
        tone: 'ok',
        text: generatedNotice(res.data.generation.sentenceCount, res.data.tldr.draft?.slides.length ?? 0),
      });
      onArticleChanged();
      return;
    }
    const details = res.error.details as Partial<GenerateTldrErrorDetails> | undefined;
    setFailure({ message: res.error.message, generation: details?.generation ?? null });
    onArticleChanged(); // chips: a failed run can move TLDR to `failed`
    // Refresh status + latest generation without touching the writer's deck.
    const fresh = await apiRequest<TldrStateDto>(articleApi(articleId, 'tldr'));
    if (fresh.ok) applyServer(fresh.data, false);
  }

  function saveDeck(): Promise<void> {
    return runExclusive(savingDeck, runSaveDeck).then(() => undefined);
  }

  async function runSaveDeck(): Promise<void> {
    if (busy || deck.lines.length === 0) return;
    setBusy('save');
    setNotice(null);
    const res = await apiRequest<SaveDeckResponse>(articleApi(articleId, 'tldr'), {
      method: 'PUT',
      body: { revisionId, slides: toSaveSlides(deck.lines) },
    });
    setBusy(null);
    if (res.ok) {
      applyServer(res.data.tldr, true);
      setNotice({ tone: 'ok', text: 'Deck saved.' });
      onArticleChanged();
      return;
    }
    if (res.error.code === 'DECK_INVALID') {
      const sids = (res.error.details as Partial<DeckInvalidDetails> | undefined)?.sids ?? [];
      setDeck((prev) => ({ ...prev, lines: prev.lines.map((l) => (sids.includes(l.sid) ? { ...l, missing: true } : l)) }));
    }
    if (res.error.code === 'CONFLICT') {
      setNotice({ tone: 'error', text: `${res.error.message} Reload the page to pick up the latest version.` });
      return;
    }
    setNotice({ tone: 'error', text: `Couldn’t save the deck: ${res.error.message}` });
  }

  function clearDeck(): Promise<void> {
    return runExclusive(clearingDeck, runClearDeck).then(() => undefined);
  }

  async function runClearDeck(): Promise<void> {
    if (busy || !window.confirm(CONFIRM_CLEAR)) return;
    setNotice(null);
    if (!hasDraft) {
      setDeck(NO_DECK);
      return;
    }
    setBusy('clear');
    const res = await apiRequest<ClearDeckResponse>(articleApi(articleId, 'tldr'), { method: 'DELETE' });
    setBusy(null);
    if (res.ok) {
      applyServer(res.data.tldr, true);
      setNotice({ tone: 'ok', text: 'Draft deck cleared.' });
      onArticleChanged();
    } else {
      setNotice({ tone: 'error', text: `Couldn’t clear the deck: ${res.error.message}` });
    }
  }

  function resetToJev(): void {
    if (!latest?.picks) return;
    const { lines, dropped } = deckFromPicks(latest.picks, sentences);
    setDeck((prev) => ({ ...prev, lines }));
    setNotice(
      dropped > 0
        ? { tone: 'error', text: `${dropped} of the AI’s picks are no longer in the article and were left out.` }
        : { tone: 'ok', text: 'Deck reset to the AI’s picks — Save deck to keep it.' },
    );
  }

  /** Adds the chosen picture(s) to the end of the deck (an upload to the media library first). */
  async function addImages(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    setUploading(true);
    setNotice(null);
    try {
      for (const file of Array.from(files)) {
        const res = await uploadImage(file, { alt: '', articleId });
        if (!res.ok) {
          setNotice({ tone: 'error', text: `Couldn’t add ${file.name}: ${res.error.message}` });
          break;
        }
        const line = imageLine(res.data.asset, '');
        setDeck((prev) => ({ ...prev, lines: addImage(prev.lines, line) }));
      }
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function toggle(sentence: SentenceDto, checked: boolean): void {
    setDeck((prev) => ({
      ...prev,
      lines: checked ? addSentence(prev.lines, sentence, sentences) : removeLine(prev.lines, sentence.sid),
    }));
  }

  if (load.kind === 'loading' && !tldr) {
    return (
      <p className="admin-muted" role="status">
        Loading the TLDR deck…
      </p>
    );
  }
  if (load.kind === 'error' && !tldr) {
    return <AdminLoadError error={load} what="the TLDR deck" onRetry={reload} />;
  }

  const status = tldr?.status ?? 'missing';
  const phase: GeneratePhase = isRunning ? 'running' : presaving ? 'saving' : 'idle';
  const generateLabel = generateButtonLabel({
    phase,
    elapsed,
    editorDirty,
    hasDraft,
    latestSucceeded: latest?.status === 'succeeded',
  });
  const saveDisabled = busy !== null || inFlight || !dirtyDeck || deck.lines.length === 0 || missingCount > 0;
  const saveHint =
    deck.lines.length === 0 && hasDraft
      ? 'A deck needs at least one line — use Clear deck to remove it.'
      : missingCount > 0
        ? 'Remove the lines that are no longer in the article before saving.'
        : null;
  const readMinutes = Math.max(1, Math.ceil(article.currentRevision.wordCount / 230));
  // No AI provider set up (SMA-44; spec/ui.md §4): Generate disabled + notice.
  const aiAvailable = tldr?.aiAvailable !== false;

  const articleImages = tldr?.articleImages ?? [];
  const pieces = tldr?.pieces ?? [];
  const inDeck = new Set(deck.lines.filter((l) => l.image).map((l) => l.sid));

  return (
    <div className="tldrtab">
      <div className="tldrtab__head">
        <div className="tldrtab__headl">
          <span className={`fchip fchip--${status}`} data-status={status}>
            TLDR {FORMAT_STATUS_LABEL[status] ?? status}
          </span>
        </div>
      </div>

      {status === 'stale' ? (
        <p className="tldrtab__stale">
          Some lines in the deck are no longer in the article. Remove or replace the flagged lines — the live page keeps its
          published deck until you publish.
        </p>
      ) : null}
      {editorDirty ? (
        <p className="admin-hint">
          The lines below come from the last save (rev {article.currentRevision.number}). Save to pick from your latest text.
        </p>
      ) : null}

      {notice ? (
        <p className={notice.tone === 'ok' ? 'admin-ok' : 'admin-error'} role={notice.tone === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      ) : null}

      <div className={isRunning ? 'tldrtab__cols is-dim' : 'tldrtab__cols'} aria-busy={isRunning}>
        <section className="tldrtab__col" aria-labelledby={`deck-h-${articleId}`}>
          <h2 className="tldrtab__h" id={`deck-h-${articleId}`}>
            Deck <span className="admin-faint">({deck.lines.length})</span>
            {dirtyDeck ? <span className="dirtydot" title="Unsaved deck changes" aria-label="unsaved changes" /> : null}
          </h2>
          {deck.lines.length === 0 ? (
            <p className="tldrtab__empty">
              No deck yet. Tick lines from the article on the right, or add pictures below — then order them here. Each line is shown word
              for word.
            </p>
          ) : (
            <DeckList
              lines={deck.lines}
              disabled={inFlight || busy !== null}
              onMove={(pos, delta) => setDeck((prev) => ({ ...prev, lines: moveLine(prev.lines, pos, delta) }))}
              onRemove={(sid) => setDeck((prev) => ({ ...prev, lines: removeLine(prev.lines, sid) }))}
              onEditImage={(sid, patch) => setDeck((prev) => ({ ...prev, lines: editImage(prev.lines, sid, patch) }))}
              onEditLive={(sid, text) => setDeck((prev) => ({ ...prev, lines: editLive(prev.lines, sid, text) }))}
            />
          )}

          {pieces.length > 0 ? (
            <div className="tldrtab__pieces">
              <h3 className="tldrtab__sub">Add an interactive piece</h3>
              <p className="admin-hint">From the article&apos;s HTML: readers can use it right in the summary (the deck pauses while they do).</p>
              <ul className="piecepick" aria-label="Interactive pieces of the HTML" data-testid="piece-picker">
                {pieces.map((piece) => {
                  const added = deck.lines.some((l) => l.sid === `live:${piece.ref}`);
                  return (
                    <li key={piece.ref} className="piecepick__item">
                      <span className="deck__livebadge">{PIECE_KIND[piece.kind] ?? 'Piece'}</span>
                      <span className="piecepick__label">{piece.label}</span>
                      <button
                        type="button"
                        className="admin-btn admin-btn--small"
                        disabled={added || inFlight || busy !== null}
                        onClick={() => setDeck((prev) => ({ ...prev, lines: [...prev.lines, liveLine(piece)] }))}
                        aria-label={added ? `${piece.label}: already in the deck` : `Add ${piece.label} to the deck`}
                      >
                        {added ? 'In deck' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <div className="tldrtab__images">
            <h3 className="tldrtab__sub">Add a picture</h3>
            {articleImages.length > 0 ? (
              <ul className="imgpick" aria-label="Images in this article">
                {articleImages.map((img) => {
                  const sid = `img:${img.assetId}`;
                  const added = inDeck.has(sid);
                  return (
                    <li key={img.assetId} className="imgpick__item">
                      {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of an uploaded image */}
                      <img className="imgpick__thumb" src={img.url} alt="" width={96} />
                      <button
                        type="button"
                        className="admin-btn admin-btn--small"
                        disabled={added || inFlight || busy !== null}
                        onClick={() => setDeck((prev) => ({ ...prev, lines: addImage(prev.lines, imageLine({ id: img.assetId, key: img.key, url: img.url, mimeType: 'image/png', bytes: 0, width: img.width, height: img.height }, img.alt)) }))}
                        aria-label={added ? 'Already in the deck' : 'Add this image to the deck'}
                      >
                        {added ? 'In deck' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <p className="tldrtab__addimg">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                hidden
                data-testid="deck-image-input"
                onChange={(e) => void addImages(e.target.files)}
              />
              <button
                type="button"
                className="admin-btn admin-btn--small"
                onClick={() => fileInput.current?.click()}
                disabled={uploading || inFlight || busy !== null}
                aria-busy={uploading}
              >
                {uploading ? 'Uploading…' : 'Upload a new image'}
              </button>{' '}
              <span className="admin-hint">
                {articleImages.length > 0 ? 'Or pick one the article already shows, above. ' : ''}PNG, JPEG, WebP or GIF; add a caption and alt text under each.
              </span>
            </p>
          </div>
        </section>
        <section className="tldrtab__col" aria-labelledby={`lines-h-${articleId}`}>
          <h2 className="tldrtab__h" id={`lines-h-${articleId}`}>
            Article lines <span className="admin-faint">({sentences.length})</span>
          </h2>
          <SentencePicker sentences={sentences} chosen={chosen} onToggle={toggle} disabled={inFlight || busy !== null} />
        </section>
      </div>

      <div className="tldrtab__foot">
        <button type="button" className="admin-btn admin-btn--primary" onClick={() => void saveDeck()} disabled={saveDisabled}>
          {busy === 'save' ? 'Saving deck…' : 'Save deck'}
          {dirtyDeck && busy !== 'save' ? <span className="dirtydot" aria-hidden="true" /> : null}
        </button>
        <button
          type="button"
          className="admin-btn"
          onClick={() => setPreviewing(true)}
          disabled={deck.lines.length === 0 || inFlight}
        >
          Preview deck
        </button>
        {deck.lines.length > 0 || hasDraft ? (
          <button type="button" className="admin-btn admin-btn--ghost" onClick={() => void clearDeck()} disabled={inFlight || busy !== null}>
            {busy === 'clear' ? 'Clearing…' : 'Clear deck'}
          </button>
        ) : null}
        {saveHint ? <span className="admin-hint">{saveHint}</span> : null}
      </div>

      {/* SMA-52: building the deck by hand is the default; the AI is an optional add-on down here */}
      <section className="tldrtab__ai" aria-labelledby={`ai-h-${articleId}`}>
        <h2 className="tldrtab__h" id={`ai-h-${articleId}`}>
          Fill the deck with AI <span className="admin-faint">(optional)</span>
        </h2>
        <p className="admin-hint">
          The AI reads the saved article and puts its strongest lines in the deck, replacing what is there. One call, usually well under a cent.
        </p>
        {!aiAvailable ? (
          <p className="stub" role="note" data-testid="ai-no-provider">
            <span className="stub__label">No AI provider set up</span> — add an endpoint, model and API key in{' '}
            <a href="/admin/site#ai">Site → AI provider</a> to use this.
          </p>
        ) : null}
        <div className="tldrtab__aiactions">
          <button
            type="button"
            className="admin-btn"
            onClick={() => void generate()}
            disabled={inFlight || busy !== null || noEligible || !aiAvailable}
            aria-busy={inFlight}
            title={
              !aiAvailable ? 'No AI provider set up' : noEligible ? 'The saved article has no sentences of 5+ words for the AI' : undefined
            }
          >
            {inFlight ? <span className="spinner" aria-hidden="true" /> : null}
            {generateLabel}
          </button>
          {latest?.status === 'succeeded' && latest.picks && latest.picks.length > 0 ? (
            <button type="button" className="admin-btn admin-btn--ghost" onClick={resetToJev} disabled={inFlight || busy !== null}>
              Reset to the AI’s picks
            </button>
          ) : null}
        </div>
        {latest && latest.status === 'succeeded' && !failure ? (
          <p className="tldrtab__meta mono">{generationMeta(latest, now, timeZone)}</p>
        ) : null}
        {failure || (latest?.status === 'failed' && !isRunning) ? (
          <div className="failcard" role="alert">
            <p>The AI couldn’t make a deck: {trimStop(failure?.message ?? latest?.errorMessage ?? 'unknown error')}.</p>
            <p>
              <button
                type="button"
                className="admin-btn admin-btn--small"
                onClick={() => void generate()}
                disabled={inFlight || noEligible || !aiAvailable}
              >
                Try again
              </button>{' '}
              <span className="admin-muted">or build the deck yourself above.</span>
            </p>
          </div>
        ) : null}
      </section>

      {previewing ? (
        <DeckPreview
          title={props.title || 'Untitled'}
          dek={props.dek}
          topic={props.topic}
          dateLabel={props.dateLabel}
          readMinutes={readMinutes}
          lines={deck.lines}
          mediaOnly={props.mediaOnly}
          shareLink={article.publicUrl ? `${article.publicUrl.replace(/\/$/, '')}/tldr` : undefined}
          onClose={() => setPreviewing(false)}
        />
      ) : null}
    </div>
  );
}
