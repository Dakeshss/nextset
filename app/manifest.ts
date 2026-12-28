import type { MetadataRoute } from "next";

/** Lets lifters add NextSet to their home screen, where it opens like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NextSet for Hevy",
    short_name: "NextSet",
    description: "Your next weights and reps, already in your Hevy routine.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
