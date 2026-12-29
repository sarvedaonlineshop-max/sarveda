"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Minus, Plus, Users } from "lucide-react";
import { useState } from "react";

type Props = {
  seats: number;
  max: number;
  disabled: boolean;
  /** Price for everyone, when it can be shown in the visitor's currency. */
  total: string | null;
  onChange: (next: number) => void;
};

/** Large, animated "how many people" control for event registration. */
export function SeatPicker({ seats, max, disabled, total, onChange }: Props) {
  const still = useReducedMotion();
  const [direction, setDirection] = useState(1);

  const change = (step: number) => {
    setDirection(step);
    onChange(Math.min(max, Math.max(1, seats + step)));
  };

  const button = (step: number, label: string, off: boolean, Icon: typeof Plus) => (
    <motion.button
      type="button"
      aria-label={label}
      disabled={off || disabled}
      onClick={() => change(step)}
      whileHover={still || off ? undefined : { scale: 1.1 }}
      whileTap={still || off ? undefined : { scale: 0.88 }}
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#ffd98a] text-[#4a1410] shadow-lg transition-opacity disabled:opacity-35"
    >
      <Icon className="h-6 w-6" strokeWidth={3} aria-hidden />
    </motion.button>
  );

  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 24, scale: 0.96 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.5 }}
      transition={{ duration: 0.6, ease: "easeOut" }}
      className="mx-auto mb-5 max-w-sm rounded-3xl border border-[#ffd98a]/50 bg-gradient-to-br from-[#6e1d12] to-[#3a100c] px-5 py-5 text-white shadow-xl"
    >
      <p className="flex items-center justify-center gap-2 text-sm font-bold uppercase tracking-[0.18em] text-[#ffd98a]">
        <Users className="h-5 w-5" aria-hidden />
        How many people?
      </p>
      <div className="mt-4 flex items-center justify-between">
        {button(-1, "Fewer people", seats <= 1, Minus)}
        <div className="relative h-20 flex-1 overflow-hidden" aria-live="polite">
          <AnimatePresence initial={false} custom={direction}>
            <motion.span
              key={seats}
              custom={direction}
              variants={{
                enter: (d: number) => (still ? { opacity: 0 } : { y: d * 56, opacity: 0, scale: 0.6 }),
                show: { y: 0, opacity: 1, scale: 1 },
                leave: (d: number) => (still ? { opacity: 0 } : { y: d * -56, opacity: 0, scale: 0.6 })
              }}
              initial="enter"
              animate="show"
              exit="leave"
              transition={{ type: "spring", stiffness: 320, damping: 24 }}
              className="absolute inset-0 flex items-center justify-center font-serif text-6xl font-bold lining-nums tabular-nums"
            >
              {seats}
            </motion.span>
          </AnimatePresence>
        </div>
        {button(1, "More people", seats >= max, Plus)}
      </div>
      <p className="mt-2 text-base text-white/90">
        {seats === 1 ? "1 person" : `${seats} people`}
        {total ? (
          <>
            {" · "}
            <motion.span
              key={total}
              initial={still ? false : { opacity: 0.2, scale: 1.3 }}
              animate={{ opacity: 1, scale: 1 }}
              className="inline-block font-bold text-[#ffd98a]"
            >
              {total}
            </motion.span>
          </>
        ) : null}
      </p>
    </motion.div>
  );
}
