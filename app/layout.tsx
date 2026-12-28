import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// One family for everything. Set wide it looks like the lettering cast into a weight plate.
const archivo = localFont({
  src: "../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
  variable: "--archivo",
  display: "swap",
});

const title = "NextSet: never work out what to lift next";
const description = "Save a workout in Hevy and NextSet writes your next weights and reps into that routine, with a note saying why. Free, no Hevy Pro needed.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "https://nextset-hevy.netlify.app"),
  title,
  description,
  applicationName: "NextSet",
  appleWebApp: { capable: true, title: "NextSet", statusBarStyle: "black-translucent" },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192" }], apple: "/apple-touch-icon.png" },
  openGraph: { title, description, images: ["/og.png"], type: "website" },
  twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
};

export const viewport: Viewport = { themeColor: "#000000", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>{children}</body>
    </html>
  );
}
