"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Tells the server which time zone to write dates in. `current` is what this page was drawn with. */
export default function TimeZone({ current }: { current?: string }) {
  const router = useRouter();
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz || tz === current) return;
    document.cookie = `tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
    if (current) router.refresh();
  }, [current, router]);
  return null;
}
