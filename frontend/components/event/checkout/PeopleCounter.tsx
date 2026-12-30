"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Minus, Plus, Users } from "lucide-react";
import { useState } from "react";

type Props = {
  people: number;
  max: number;
  disabled: boolean;
  /** Price for everyone, already formatted. */
  total: string;
  /** Maroon for the royal event design, green for the standard one. */
  royal: boolean;
  onChange: (next: number) => void;
};

/** Animated "how many people" control for the event checkout. */
export function PeopleCounter({ people, max, disabled, total, royal, onChange }: Props) {
  const still = useReducedMotion();
  const [direction, setDirection] = useState(1);

  const change = (step: number) => {
    setDirection(step);
    onChange(Math.min(max, Math.max(1, people + step)));
  };

  const button = (step: number, label: string, off: boolean, Icon: typeof Plus) => (
    <motion.button
      type="button"
      aria-label={label}
      disabled={off || disabled}
      onClick={() => change(step)}
      whileHover={still || off ? undefined : { scale: 1.1 }}
      whileTap={still || off ? undefined : { scale: 0.88 }}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ffd98a] text-[#4a1410] shadow-lg transition-opacity disabled:opacity-40"
    >
      <Icon className="h-5 w-5" strokeWidth={3} aria-hidden />
    </motion.button>
  );

  return (
    <motion.div
      role="group"
      aria-label="How many people"
      initial={still ? false : { opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.6, ease: "easeOut" }}
      className={`flex items-center justify-between gap-3 rounded-2xl border border-[#ffd98a]/50 bg-gradient-to-br px-4 py-4 text-white shadow-xl sm:px-5 ${
        royal ? "from-[#6e1d12] to-[#3a100c]" : "from-brand-forest to-brand-night"
      }`}
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-base font-semibold text-[#ffe7b0]">
          <Users className="h-[18px] w-[18px] shrink-0" aria-hidden />
          People
        </p>
        <motion.p
          key={total}
          initial={still ? false : { opacity: 0.2, scale: 1.3 }}
          animate={{ opacity: 1, scale: 1 }}
          className="mt-0.5 origin-left text-lg font-bold tabular-nums text-[#ffd98a]"
        >
          {total}
        </motion.p>
      </div>
      <div className="flex shrink-0 items-center">
        {button(-1, "Fewer people", people <= 1, Minus)}
        <div className="relative h-16 w-16 overflow-hidden" aria-live="polite">
          <AnimatePresence initial={false} custom={direction}>
            <motion.span
              key={people}
              custom={direction}
              variants={{
                enter: (d: number) => (still ? { opacity: 0 } : { y: d * 48, opacity: 0, scale: 0.6 }),
                show: { y: 0, opacity: 1, scale: 1 },
                leave: (d: number) => (still ? { opacity: 0 } : { y: d * -48, opacity: 0, scale: 0.6 })
              }}
              initial="enter"
              animate="show"
              exit="leave"
              transition={{ type: "spring", stiffness: 320, damping: 24 }}
              className="absolute inset-0 flex items-center justify-center font-serif text-4xl font-bold lining-nums tabular-nums"
            >
              {people}
            </motion.span>
          </AnimatePresence>
        </div>
        {button(1, "More people", people >= max, Plus)}
      </div>
    </motion.div>
  );
}
