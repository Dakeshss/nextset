import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "NextSet - automatic progressive overload for Hevy",
  description: "NextSet writes your next session's weights and reps into your own Hevy routines after every workout. Pick a progression rule per exercise, undo anything.",
};

export const viewport: Viewport = { themeColor: "#0b0d10", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
      </head>
      <body>
        <header className="top">
          <div className="wrap">
            <Link href="/" className="logo">
              <span className="mark">↑</span> NextSet
            </Link>
            <nav className="links">
              {/* Personal pages: loading them ahead of a click only wastes server time. */}
              <Link href="/dashboard" prefetch={false}>Dashboard</Link>
              <Link href="/progress" prefetch={false}>Progress</Link>
              <Link href="/privacy">Privacy</Link>
            </nav>
          </div>
        </header>
        <main>
          <div className="wrap">{children}</div>
        </main>
        <footer>
          <div className="wrap">
            NextSet is an independent project built on the Hevy API. It is not made or endorsed by Hevy. ·{" "}
            <Link href="/privacy">Privacy</Link> ·{" "}
            <a href="https://github.com/Dakeshss/nextset" target="_blank" rel="noreferrer">
              Source on GitHub
            </a>{" "}
            · <a href="https://github.com/Dakeshss/nextset/issues" target="_blank" rel="noreferrer">Feedback</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
