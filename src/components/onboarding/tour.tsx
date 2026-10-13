import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { TOUR_STEPS } from "./steps";

type Props = {
  open: boolean;
  onClose: (completed: boolean) => void;
};

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 8;

function findTarget(name?: string): HTMLElement | null {
  if (!name) return null;
  // The sidebar and the mobile nav both carry the same data-tour value and one
  // of them is always display:none. Pick the one that is actually laid out.
  // (Don't use offsetParent: it is null for position:fixed elements such as
  // the quick-add button.) If nothing is visible, return null and the step is
  // shown centered instead of spotlighting a 0x0 box in the top-left corner.
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`));
  return nodes.find(n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
}

export function OnboardingTour({ open, onClose }: Props) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  const step = TOUR_STEPS[i];

  // Scroll the target into view ONCE per step. This used to live in measure(),
  // which also runs on every scroll event, so each smooth-scroll frame
  // re-triggered another scrollIntoView and the spotlight jittered.
  useLayoutEffect(() => {
    if (!open) return;
    findTarget(step?.target)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [open, step]);

  useLayoutEffect(() => {
    if (!open) return;
    function measure() {
      const el = findTarget(step?.target);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    }
    measure();
    // Re-measure after the smooth scroll settles.
    const t1 = setTimeout(measure, 250);
    const t2 = setTimeout(measure, 600);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step]);

  // Keyboard: Esc skips, arrows move.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose(true);
      else if (e.key === "ArrowRight") setI(v => (v >= TOUR_STEPS.length - 1 ? v : v + 1));
      else if (e.key === "ArrowLeft") setI(v => Math.max(0, v - 1));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !step) return null;

  const isLast = i === TOUR_STEPS.length - 1;
  const isFirst = i === 0;

  function next() {
    if (isLast) onClose(true);
    else setI(v => v + 1);
  }
  function back() {
    if (!isFirst) setI(v => v - 1);
  }
  function skip() {
    onClose(true);
  }

  // Compute tooltip position
  let tooltipStyle: React.CSSProperties = {};
  if (rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tipW = Math.min(340, vw - 24);
    const spaceBelow = vh - (rect.top + rect.height);
    const showBelow = spaceBelow > 220 || rect.top < 220;
    const top = showBelow ? rect.top + rect.height + PAD + 6 : rect.top - PAD - 6;
    let left = rect.left + rect.width / 2 - tipW / 2;
    left = Math.max(12, Math.min(left, vw - tipW - 12));
    tooltipStyle = {
      top,
      left,
      width: tipW,
      transform: showBelow ? "none" : "translateY(-100%)",
    };
  }

  return createPortal(
    <div className="fixed inset-0 z-[100]" aria-live="polite">
      {/* Backdrop with spotlight cutout */}
      <svg className="absolute inset-0 h-full w-full" style={{ pointerEvents: "auto" }}>
        <defs>
          <mask id="tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.left - PAD}
                y={rect.top - PAD}
                width={rect.width + PAD * 2}
                height={rect.height + PAD * 2}
                rx={10}
                ry={10}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(2,6,23,0.72)" mask="url(#tour-mask)" />
        {rect && (
          <rect
            x={rect.left - PAD}
            y={rect.top - PAD}
            width={rect.width + PAD * 2}
            height={rect.height + PAD * 2}
            rx={10}
            ry={10}
            fill="none"
            stroke="rgb(59,130,246)"
            strokeWidth={2}
          />
        )}
      </svg>

      {/* Tooltip / modal */}
      {rect ? (
        <div
          className="absolute rounded-xl border border-border bg-card p-4 shadow-2xl"
          style={tooltipStyle}
          onClick={(e) => e.stopPropagation()}
        >
          <TourCard step={step} i={i} isFirst={isFirst} isLast={isLast} onBack={back} onNext={next} onSkip={skip} />
        </div>
      ) : (
        <div
          className="absolute left-1/2 top-1/2 w-[min(420px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-6 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <TourCard step={step} i={i} isFirst={isFirst} isLast={isLast} onBack={back} onNext={next} onSkip={skip} centered />
        </div>
      )}
    </div>,
    document.body,
  );
}

function TourCard({
  step, i, isFirst, isLast, onBack, onNext, onSkip, centered,
}: {
  step: { title: string; body: string };
  i: number;
  isFirst: boolean;
  isLast: boolean;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  centered?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Step {i + 1} of {TOUR_STEPS.length}
          </div>
          <h3 className={`mt-1 font-serif font-semibold ${centered ? "text-xl" : "text-base"}`}>{step.title}</h3>
        </div>
        <button
          onClick={onSkip}
          aria-label="Skip tour"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className={`text-muted-foreground ${centered ? "text-sm leading-relaxed" : "text-sm"}`}>{step.body}</p>
      <div className="flex items-center justify-between pt-1">
        <Button variant="ghost" size="sm" onClick={onSkip}>Skip</Button>
        <div className="flex gap-2">
          {!isFirst && (
            <Button variant="outline" size="sm" onClick={onBack}>Back</Button>
          )}
          <Button size="sm" onClick={onNext}>{isLast ? "Finish" : "Next"}</Button>
        </div>
      </div>
    </div>
  );
}
