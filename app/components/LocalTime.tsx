"use client";

import { useEffect, useState } from "react";

/** Shows a time in the viewer's own timezone (the server only knows UTC). */
export default function LocalTime({ iso }: { iso: string }) {
  const fmt = (tz?: string) => new Date(iso).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz });
  const [text, setText] = useState(() => fmt("UTC"));
  useEffect(() => setText(fmt()), [iso]);
  return <time dateTime={iso} suppressHydrationWarning>{text}</time>;
}
