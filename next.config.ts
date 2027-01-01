import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Netlify deployment — output is handled by the Next.js adapter.
  // Keep the backend image allowlist aligned with the registered Railway domain.
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "solenosbackend-production.up.railway.app",
      },
    ],
  },

  webpack: (config, { isServer }) => {
    // Living Care Record persistence uses Node fs on the server only.
    // Client imports of shared spine modules must not crash on node:fs / fs.
    if (!isServer) {
      config.resolve = config.resolve ?? {};
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
      };
    }
    return config;
  },
};

export default nextConfig;
