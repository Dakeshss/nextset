"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A submit button that says what it's doing while Hevy answers, and can't be pressed twice. */
export default function Submit({ children, busy, className = "btn", ...rest }: { children: ReactNode; busy?: string; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending} {...rest}>
      {pending && busy ? `${busy}…` : children}
    </button>
  );
}
