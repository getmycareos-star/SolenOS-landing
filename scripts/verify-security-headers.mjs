import assert from "node:assert/strict";
import fs from "node:fs";

const config = fs.readFileSync("netlify.toml", "utf8");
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
console.log("PASS: global Netlify security headers enforce HSTS, clickjacking/MIME protections, strict referrer policy and disabled unused browser capabilities.");
