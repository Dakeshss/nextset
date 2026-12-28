"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Asked once per page load, however many buttons are on the page.
let asked: Promise<boolean> | null = null;
const check = () =>
  (asked ??= fetch("/api/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((r) => !!r?.signedIn)
    .catch(() => false)); // keep "Connect Hevy": it works either way

/** "Connect Hevy", or "Open NextSet" once we know this browser is signed in. */
export default function ConnectButton({ className = "btn primary big" }: { className?: string }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    check().then((yes) => live && setSignedIn(yes));
    return () => {
      live = false;
    };
  }, []);
  return signedIn ? (
    <Link className={className} href="/dashboard" prefetch={false}>
      Open NextSet
    </Link>
  ) : (
    <a className={className} href="/api/oauth/start">
      Connect Hevy
    </a>
  );
}
