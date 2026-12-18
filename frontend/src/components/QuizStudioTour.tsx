import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Compass, X } from 'lucide-react';
import {
  QUIZ_STUDIO_TOUR_STEPS,
  computeCoachmarkPosition,
  computeSpotlightBox,
  type Rect,
  type TourStep,
} from '../utils/quizStudioTour';

interface QuizStudioTourProps {
  open: boolean;
  stepIndex: number;
  step: TourStep | null;
  onNext: () => void;
  onPrev: () => void;
  onJump: (index: number) => void;
  onExit: () => void;
}

const DEFAULT_CARD_SIZE = { width: 392, height: 248 };

function measureElementRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

export function QuizStudioTour({
  open,
  stepIndex,
  step,
  onNext,
  onPrev,
  onJump,
  onExit,
}: QuizStudioTourProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [cardSize, setCardSize] = useState(DEFAULT_CARD_SIZE);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const findTarget = useCallback((): HTMLElement | null => {
    if (!step) return null;
    return document.querySelector<HTMLElement>(`[data-tour="${step.id}"]`);
  }, [step]);

  const measure = useCallback(() => {
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    const el = findTarget();
    setTargetRect(el ? measureElementRect(el) : null);
    if (cardRef.current) {
      const cr = cardRef.current.getBoundingClientRect();
      if (cr.width > 0 && cr.height > 0) {
        setCardSize({ width: Math.round(cr.width), height: Math.round(cr.height) });
      }
    }
  }, [findTarget]);

  // Scroll the spotlighted control into view when switching steps, then re-measure.
  useEffect(() => {
    if (!open || !step) return;

    let rafId = 0;
    let settleTimer = 0;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const scrollAndMeasure = () => {
      const el = findTarget();
      if (el) {
        const block = step.id === 'questions' ? 'nearest' : 'center';
        el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block });
      }
      measure();
      settleTimer = window.setTimeout(measure, reducedMotion ? 20 : 320);
    };

    // Wait one frame so tab transitions mount the new step's target element first.
    rafId = window.requestAnimationFrame(scrollAndMeasure);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
    };
  }, [open, step, findTarget, measure]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    measure();

    const handleReposition = () => measure();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleReposition) : null;
    const targetEl = findTarget();
    if (observer && targetEl) observer.observe(targetEl);
    if (observer && cardRef.current) observer.observe(cardRef.current);

    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      observer?.disconnect();
    };
  }, [open, step, findTarget, measure]);

  useEffect(() => {
    if (!open) return;
    cardRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onPrev();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onExit, onNext, onPrev]);

  if (!open || !step) return null;

  const totalSteps = QUIZ_STUDIO_TOUR_STEPS.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;
  const spotlight = targetRect ? computeSpotlightBox(targetRect, viewport, 8) : null;
  const position = computeCoachmarkPosition(
    targetRect,
    cardSize,
    viewport,
    step.preferredPlacement
  );

  return (
    <div className="fixed inset-0 z-50" aria-live="polite">
      {/* Pointer-event shield prevents accidental API calls or destructive clicks underneath. */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 ${spotlight ? '' : 'bg-[#0B0D0E]/75'}`}
        onClick={(e) => e.stopPropagation()}
      />

      {spotlight && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl border-2 border-[#1ED760] transition-[top,left,width,height] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            boxShadow: '0 0 0 9999px rgba(11, 13, 14, 0.76)',
          }}
        />
      )}

      {/* Compact banner clearly communicating temporary local sample data mode. */}
      <div
        role="status"
        className="fixed left-1/2 top-3 z-[60] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-[#1ED760]/45 bg-[#14171A] px-4 py-1.5 text-xs shadow-2xl shadow-black/70"
      >
        <span className="inline-flex items-center gap-2 font-medium text-[#F5F7F5]">
          <Compass className="h-3.5 w-3.5 shrink-0 text-[#1ED760]" aria-hidden="true" />
          <span className="truncate">
            Interactive Tour · Previewing sample data — nothing is saved
          </span>
        </span>
        <button
          type="button"
          onClick={onExit}
          className="shrink-0 rounded-full border border-[#3D474F] bg-[#1D2226] px-2.5 py-0.5 font-semibold text-[#F5F7F5] hover:border-[#1ED760] hover:text-[#1ED760]"
        >
          Exit tour
        </button>
      </div>

      {/* Floating coachmark card */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-studio-tour-title"
        aria-describedby="quiz-studio-tour-body"
        tabIndex={-1}
        style={{
          top: position.top,
          left: position.left,
          width: position.width,
        }}
        className="fixed z-[60] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-2xl border border-[#3D474F] bg-[#14171A] p-5 text-[#F5F7F5] shadow-2xl shadow-black/80 outline-none transition-[top,left] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="tabular-nums-mono text-xs font-bold tracking-wider text-[#1ED760]">
              STEP {String(stepIndex + 1).padStart(2, '0')} / {String(totalSteps).padStart(2, '0')}
            </span>
            <div className="flex items-center gap-1.5" role="group" aria-label="Tour steps">
              {QUIZ_STUDIO_TOUR_STEPS.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onJump(idx)}
                  aria-label={`Go to step ${idx + 1}: ${s.title}`}
                  aria-current={idx === stepIndex ? 'step' : undefined}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === stepIndex
                      ? 'w-5 bg-[#1ED760]'
                      : idx < stepIndex
                        ? 'w-2 bg-[#1ED760]/45 hover:bg-[#1ED760]/70'
                        : 'w-2 bg-[#3D474F] hover:bg-[#8B9690]'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            aria-label="Close tour"
            className="rounded-lg p-1 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <h3 id="quiz-studio-tour-title" className="mt-3 text-lg font-bold text-[#F5F7F5]">
          {step.title}
        </h3>

        <p id="quiz-studio-tour-body" className="mt-2 text-sm leading-relaxed text-[#B3BDB8]">
          {step.body}
        </p>

        <p className="mt-3 border-t border-[#2A3137] pt-2.5 text-xs leading-relaxed text-[#8B9690]">
          <span className="font-semibold text-[#1ED760]">Tip:</span> {step.tip}
        </p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="rounded-lg px-2.5 py-2 text-xs font-semibold text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={onPrev}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 text-xs font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
            >
              {isLast ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Finish Tour
                </>
              ) : (
                <>
                  Next
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
