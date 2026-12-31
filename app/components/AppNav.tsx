"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const TABS = [
  { href: "/dashboard", label: "Home", also: "/routines", icon: icon(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.6" /></>) },
  { href: "/lifts", label: "Lifts", icon: icon(<path d="M3 12h18M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5" />) },
  { href: "/progress", label: "Progress", icon: icon(<path d="M4 18l5-6 4 3 7-9M15 6h5v5" />) },
  { href: "/settings", label: "Settings", also: "/setup", icon: icon(<><path d="M4 8h9M19 8h1M4 16h1M11 16h9" /><circle cx="16" cy="8" r="2.6" /><circle cx="8" cy="16" r="2.6" /></>) },
];

/**
 * Shows the press at once, while the next page reads the latest from Hevy.
 * (Not a loading.tsx: with one, Next 15.5 can leave buttons on the page stuck
 * on "Updating Hevy" after the update has already gone through.)
 */
function Tab({ icon, label }: { icon: ReactNode; label: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`tab ${pending ? "pending" : ""}`}>
      {icon}
      {label}
    </span>
  );
}

/** The app's four places. A bar at the top on a computer, tabs under your thumb on a phone. */
export default function AppNav({ tabs = false }: { tabs?: boolean }) {
  const path = usePathname();
  return (
    <nav className={tabs ? "tabbar" : "links"} aria-label={tabs ? "Tabs" : "Main"}>
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} prefetch={false} aria-current={path.startsWith(t.href) || (t.also && path.startsWith(t.also)) ? "page" : undefined}>
          <Tab icon={tabs ? t.icon : null} label={t.label} />
        </Link>
      ))}
    </nav>
  );
}
