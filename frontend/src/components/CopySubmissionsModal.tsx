import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CopyPlus, Search, Users, X } from 'lucide-react';
import { api } from '../api/client';
import type {
  CopyDuplicateMode,
  CopySubmissionsResponse,
  Quiz,
  Submission,
} from '../types/models';
import { filterCopyableSubmissions, normalizeNickname } from '../utils/copySubmissions';

export interface CopySubmissionsModalProps {
  open: boolean;
  targetQuizId: string;
  targetSubmissions: Submission[];
  otherQuizzes: Quiz[];
  onClose: () => void;
  onCopied: (res: CopySubmissionsResponse) => void;
}

export function CopySubmissionsModal({
  open,
  targetQuizId,
  targetSubmissions,
  otherQuizzes,
  onClose,
  onCopied,
}: CopySubmissionsModalProps) {
  const titleId = useId();
  const sourceSelectId = useId();
  const searchInputId = useId();

  const [sourceQuizId, setSourceQuizId] = useState('');
  const [sourceSubs, setSourceSubs] = useState<Submission[]>([]);
  const [loadingSource, setLoadingSource] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [onDuplicate, setOnDuplicate] = useState<CopyDuplicateMode>('skip');
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState('');

  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const existingNicknames = useMemo(
    () => new Set(targetSubmissions.map((s) => normalizeNickname(s.nickname))),
    [targetSubmissions]
  );

  // Initialize state when modal opens
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    setSearch('');
    setSelectedIds(new Set());
    setOnDuplicate('skip');
    setError('');
    setSourceQuizId((prev) =>
      otherQuizzes.some((q) => q.id === prev) ? prev : (otherQuizzes[0]?.id ?? '')
    );
    closeBtnRef.current?.focus();

    return () => {
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open, otherQuizzes]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !copying) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, copying, onClose]);

  // Load submissions for selected source quiz
  useEffect(() => {
    if (!open || !sourceQuizId) {
      setSourceSubs([]);
      return;
    }
    let cancelled = false;
    setLoadingSource(true);
    setError('');
    setSelectedIds(new Set());
    setSearch('');

    api
      .listSubmissions(sourceQuizId)
      .then((subs) => {
        if (!cancelled) setSourceSubs(subs);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSourceSubs([]);
          setError(err instanceof Error ? err.message : 'Could not load source submissions.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSource(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, sourceQuizId]);

  const filteredSubs = useMemo(
    () => filterCopyableSubmissions(sourceSubs, search),
    [sourceSubs, search]
  );

  const selectedOverlaps = useMemo(
    () =>
      sourceSubs.filter(
        (s) => selectedIds.has(s.id) && existingNicknames.has(normalizeNickname(s.nickname))
      ),
    [sourceSubs, selectedIds, existingNicknames]
  );

  if (!open) return null;

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of filteredSubs) next.add(s.id);
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sourceQuizId || selectedIds.size === 0 || copying) return;
    setCopying(true);
    setError('');
    try {
      const orderedIds = sourceSubs.filter((s) => selectedIds.has(s.id)).map((s) => s.id);
      const res = await api.copySubmissions(targetQuizId, {
        source_quiz_id: sourceQuizId,
        submission_ids: orderedIds,
        on_duplicate: onDuplicate,
      });
      onCopied(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy submissions.');
    } finally {
      setCopying(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D0E]/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !copying) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[#2A3137] bg-[#14171A] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#2A3137] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1ED760]/40 bg-[#1ED760]/10 text-[#1ED760]">
              <CopyPlus className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={titleId} className="text-lg font-bold text-[#F5F7F5]">
                Copy Submissions from Another Quiz
              </h2>
              <p className="text-xs text-[#B3BDB8]">
                Copied people get independent copies in this quiz — edits here never change the
                original quiz.
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            disabled={copying}
            aria-label="Close copy submissions dialog"
            className="rounded-lg p-1.5 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {otherQuizzes.length === 0 ? (
            <div className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-6 text-center space-y-2">
              <Users className="mx-auto h-7 w-7 text-[#8B9690]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#F5F7F5]">No other quizzes yet</p>
              <p className="text-xs text-[#8B9690]">
                Create another quiz with submissions first, then you can copy overlapping people
                between them.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor={sourceSelectId}
                  className="mb-1.5 block text-xs font-semibold text-[#B3BDB8]"
                >
                  Source Quiz
                </label>
                <select
                  id={sourceSelectId}
                  value={sourceQuizId}
                  disabled={copying}
                  onChange={(e) => setSourceQuizId(e.target.value)}
                  className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3.5 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                >
                  {otherQuizzes.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B9690]"
                    aria-hidden="true"
                  />
                  <input
                    id={searchInputId}
                    type="search"
                    value={search}
                    disabled={loadingSource || sourceSubs.length === 0}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by nickname, #1 song, or #1 artist..."
                    aria-label="Filter source submissions"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] py-2 pl-9 pr-3 text-sm text-[#F5F7F5] placeholder:text-[#8B9690] focus:border-[#1ED760] focus:outline-none disabled:opacity-50"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    disabled={loadingSource || filteredSubs.length === 0 || copying}
                    className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 font-semibold text-[#F5F7F5] hover:border-[#1ED760] disabled:opacity-40"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={selectedIds.size === 0 || copying}
                    className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 font-semibold text-[#B3BDB8] hover:text-[#F5F7F5] disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {loadingSource ? (
                <p className="py-6 text-center text-sm text-[#8B9690]">Loading submissions...</p>
              ) : sourceSubs.length === 0 ? (
                <p className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-5 text-center text-sm text-[#8B9690]">
                  This quiz has no contestant submissions yet.
                </p>
              ) : filteredSubs.length === 0 ? (
                <p className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-5 text-center text-sm text-[#8B9690]">
                  No submissions match "{search}".
                </p>
              ) : (
                <ul
                  aria-label="Submissions in source quiz"
                  className="max-h-72 divide-y divide-[#2A3137] overflow-y-auto rounded-xl border border-[#2A3137] bg-[#0B0D0E]"
                >
                  {filteredSubs.map((s) => {
                    const checked = selectedIds.has(s.id);
                    const alreadyExists = existingNicknames.has(normalizeNickname(s.nickname));
                    const previewParts = [s.top_songs[0], s.top_artists[0]].filter(Boolean);
                    return (
                      <li key={s.id}>
                        <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-[#1D2226]/70">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={copying}
                            onChange={() => toggleOne(s.id)}
                            className="mt-1 h-4 w-4 shrink-0 accent-[#1ED760]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-[#F5F7F5]">
                                {s.nickname}
                              </span>
                              {alreadyExists && (
                                <span className="rounded-full border border-[#F5B82E]/50 bg-[#F5B82E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#F5B82E]">
                                  Already in this quiz
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-[#8B9690]">
                              {previewParts.length > 0
                                ? previewParts.join(' · ')
                                : 'No top song or artist listed'}
                            </p>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}

              {selectedOverlaps.length > 0 && (
                <fieldset className="rounded-xl border border-[#F5B82E]/40 bg-[#F5B82E]/5 p-4 space-y-2">
                  <legend className="px-1 text-xs font-semibold text-[#F5B82E]">
                    {selectedOverlaps.length} selected{' '}
                    {selectedOverlaps.length === 1 ? 'person is' : 'people are'} already in this
                    quiz
                  </legend>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[#F5F7F5]">
                      <input
                        type="radio"
                        name="copy-on-duplicate"
                        value="skip"
                        checked={onDuplicate === 'skip'}
                        onChange={() => setOnDuplicate('skip')}
                        className="accent-[#1ED760]"
                      />
                      Skip existing
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[#F5F7F5]">
                      <input
                        type="radio"
                        name="copy-on-duplicate"
                        value="replace"
                        checked={onDuplicate === 'replace'}
                        onChange={() => setOnDuplicate('replace')}
                        className="accent-[#1ED760]"
                      />
                      Replace existing
                    </label>
                  </div>
                </fieldset>
              )}
            </>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#E84545] bg-[#0B0D0E] px-3.5 py-2.5 text-xs text-[#E84545]"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#2A3137] px-6 py-4">
          <span className="text-xs text-[#8B9690]">
            {selectedIds.size > 0
              ? `${selectedIds.size} selected`
              : `${sourceSubs.length} available`}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={copying}
              className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2 text-sm font-semibold text-[#F5F7F5] hover:border-[#8B9690] disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={copying || selectedIds.size === 0 || otherQuizzes.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-4 py-2 text-sm font-bold text-[#071A0D] hover:bg-[#19C255] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CopyPlus className="h-4 w-4" aria-hidden="true" />
              {copying
                ? 'Copying...'
                : selectedIds.size > 0
                  ? `Copy ${selectedIds.size} Selected`
                  : 'Copy Selected'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
