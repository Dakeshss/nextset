/** @type {import('next').NextConfig} */
const securityHeaders = [
  // No other site may frame NextSet (stops click-jacking the Approve/Delete buttons).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://hevy.com; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  // Next packs an image resizer (37 of the server's 49 MB) that NextSet never uses. Without it the server starts faster.
  outputFileTracingExcludes: { "*": ["node_modules/@img/**", "node_modules/sharp/**"] },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The photo reader's engine and models: 5 MB, fetched once and then kept by the phone.
      { source: "/stack/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
    ];
  },
};
export default nextConfig;
