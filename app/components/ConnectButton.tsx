"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/** "Connect Hevy", or "Open dashboard" once we know this browser is signed in. */
export default function ConnectButton() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => live && setSignedIn(!!r?.signedIn))
      .catch(() => {}); // keep "Connect Hevy": it works either way
    return () => {
      live = false;
    };
  }, []);
  return signedIn ? (
    <Link className="btn primary big" href="/dashboard" prefetch={false}>
      Open dashboard
    </Link>
  ) : (
    <a className="btn primary big" href="/api/oauth/start">
      Connect Hevy
    </a>
  );
}
