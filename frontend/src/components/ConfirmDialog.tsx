import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { isConfirmPhraseMatched } from '../utils/confirmDialog';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmPhrase?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel = 'Cancel',
  confirmPhrase,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const titleId = useId();
  const descId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const canConfirm = isConfirmPhraseMatched(typed, confirmPhrase);

  useEffect(() => {
    if (!open) {
      setTyped('');
      return;
    }
    setTyped('');
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusTarget = confirmPhrase ? inputRef.current : cancelRef.current;
    focusTarget?.focus();

    return () => {
      previouslyFocused?.focus?.();
    };
  }, [open, title, confirmPhrase]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canConfirm || busy) return;
    void onConfirm();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D0E]/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-5 rounded-2xl border border-[#E84545]/50 bg-[#14171A] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E84545]/40 bg-[#E84545]/15 text-[#E84545]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 id={titleId} className="text-lg font-bold text-[#F5F7F5]">
                {title}
              </h2>
              <p id={descId} className="text-sm leading-relaxed text-[#B3BDB8]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {detail && (
          <p className="rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-3.5 py-2.5 text-sm font-medium text-[#F5F7F5] break-words">
            {detail}
          </p>
        )}

        {confirmPhrase && (
          <div className="space-y-1.5">
            <label htmlFor={inputId} className="block text-xs font-medium text-[#B3BDB8]">
              Type{' '}
              <span className="rounded bg-[#0B0D0E] px-1.5 py-0.5 font-mono font-bold text-[#F5F7F5]">
                {confirmPhrase}
              </span>{' '}
              to confirm
            </label>
            <input
              id={inputId}
              ref={inputRef}
              type="text"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={confirmPhrase}
              className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3.5 py-2.5 text-sm text-[#F5F7F5] placeholder:text-[#8B9690] focus:border-[#E84545] focus:outline-none disabled:opacity-50"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-3 border-t border-[#2A3137] pt-4">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-4 py-2 text-sm font-semibold text-[#F5F7F5] hover:border-[#8B9690] disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={!canConfirm || busy}
            className="rounded-lg bg-[#E84545] px-4 py-2 text-sm font-bold text-[#FFFFFF] hover:bg-[#D13B3B] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? 'Deleting...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
