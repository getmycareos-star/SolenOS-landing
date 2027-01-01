import assert from "node:assert/strict";
import fs from "node:fs";

const config = fs.readFileSync("netlify.toml", "utf8");
const apiClient = fs.readFileSync("src/api/client.ts", "utf8");
const nextConfig = fs.readFileSync("next.config.ts", "utf8");
const globalHeaders = config.match(/\[\[headers\]\]\s*for = "\/\*"\s*\[headers\.values\]([\s\S]*?)(?=\n\[\[|$)/)?.[1] ?? "";

for (const [name, value] of [
  ["X-Frame-Options", "DENY"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
  ["X-Permitted-Cross-Domain-Policies", "none"],
]) {
  assert.ok(
    globalHeaders.includes(`${name} = "${value}"`),
    `global Netlify security headers must include ${name}`,
  );
}

assert.ok(
  globalHeaders.includes('X-Frame-Options = "DENY"'),
  "the application must not be embeddable in an attacker-controlled frame",
);

assert.match(nextConfig, /poweredByHeader:\s*false/);

const cookiePolicy = apiClient.match(/function shouldUseHttpOnlyBrowserSession\(\): boolean \{([\s\S]*?)\n\}/)?.[1] ?? "";
assert.ok(
  cookiePolicy.includes('return hostname === "solenosai.netlify.app";'),
  "only the canonical production origin may receive ambient HttpOnly browser-session cookies",
);
assert.doesNotMatch(
  cookiePolicy,
  /--solenosai|\.test\(hostname\)/,
  "Netlify deploy previews must not inherit production cookie authority",
);

assert.match(
  apiClient,
  /shouldUseHttpOnlyBrowserSession\(\) && window\.localStorage\.getItem\(ANONYMOUS_COOKIE_MODE_KEY\)/,
  "the cookie sentinel must not be used outside the canonical production origin",
);
assert.match(
  apiClient,
  /storedCookieMode && !shouldUseHttpOnlyBrowserSession\(\)[\s\S]*?throw new Error/,
  "stale production-cookie state on a preview must fail closed rather than silently create another care record",
);
console.log("PASS: global Netlify security headers enforce HSTS, clickjacking/MIME protections, strict referrer policy and disabled unused browser capabilities.");
