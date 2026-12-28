/** 
 * verify-brand.mts
 * solenos brand system — wordmark, colors, placement, copy rules.
 */

import fs from "node:fs";
import path from "node:path";

import {
  BRAND_COLORS,
  BRAND_NAME,
  BRAND_PLACEMENT,
  BRAND_PROHIBITED,
  BRAND_TAGLINE,
} from "../src/lib/brand";

const root = process.cwd();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

console.log("=== solenos Brand System ===\n");

assert(BRAND_NAME === "solenos", "lowercase brand name");
assert(BRAND_TAGLINE === "The care journey, remembered.", "official tagline");
assert(BRAND_COLORS.slate === "#3D4543", "slate color");
assert(BRAND_COLORS.sage === "#7D8B75", "sage color");
assert(BRAND_PLACEMENT.care_records === false, "no logo in care records");
console.log("✓ brand contract");

const wordmark = path.join(root, "src/components/brand/SolenosWordmark.tsx");
const loading = path.join(root, "src/components/brand/BrandLoading.tsx");
const launch = path.join(root, "src/components/brand/SolenosLaunchExperience.tsx");
const launchCss = path.join(root, "src/app/launch-experience.css");
const globals = path.join(root, "src/app/globals.css");
const icon = path.join(root, "src/app/icon.tsx");
const appleIcon = path.join(root, "src/app/apple-icon.tsx");
const manifestPath = path.join(root, "public/manifest.webmanifest");
const og = path.join(root, "src/app/opengraph-image.tsx");

assert(fs.existsSync(wordmark), "SolenosWordmark component");
assert(fs.existsSync(loading), "BrandLoading component");
assert(fs.existsSync(launch), "global signature launch component");
assert(fs.existsSync(launchCss), "signature launch styles");
assert(fs.existsSync(icon), "PWA icon route");
assert(fs.existsSync(appleIcon), "Apple touch icon route");
assert(fs.existsSync(manifestPath), "PWA manifest");
assert(fs.existsSync(og), "opengraph image route");

const iconSource = fs.readFileSync(icon, "utf8");
const appleIconSource = fs.readFileSync(appleIcon, "utf8");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
  name?: string;
  short_name?: string;
  display?: string;
  background_color?: string;
  theme_color?: string;
  icons?: Array<{ src?: string; sizes?: string; type?: string; purpose?: string }>;
};

assert(iconSource.includes("width: 512, height: 512"), "512px PWA icon");
assert(appleIconSource.includes("width: 180, height: 180"), "180px Apple touch icon");
assert(iconSource.includes("background: BRAND_COLORS.sage") && iconSource.includes('stroke="#FFFFFF"'), "PWA icon uses sage background and white archive");
assert(appleIconSource.includes("background: BRAND_COLORS.sage") && appleIconSource.includes('stroke="#FFFFFF"'), "Apple icon uses sage background and white archive");
assert(manifest.name === "SolenOS" && manifest.short_name === "SolenOS", "PWA app name");
assert(manifest.display === "standalone", "PWA standalone display");
assert(manifest.background_color === BRAND_COLORS.paper, "PWA launch background uses official paper color");
assert(manifest.theme_color === BRAND_COLORS.slate, "PWA browser chrome uses official slate color");
assert(manifest.icons?.some((item) => item.src === "/icon" && item.sizes === "512x512" && item.purpose === "any"), "PWA any-purpose icon");
assert(manifest.icons?.some((item) => item.src === "/icon" && item.sizes === "512x512" && item.purpose === "maskable"), "PWA maskable icon");
const androidBackground = fs.readFileSync(path.join(root, "android/app/src/main/res/values/ic_launcher_background.xml"), "utf8");
const androidAdaptive = fs.readFileSync(path.join(root, "android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml"), "utf8");
const androidForeground = fs.readFileSync(path.join(root, "android/app/src/main/res/drawable/ic_launcher_foreground.xml"), "utf8");
const androidLegacy = fs.readFileSync(path.join(root, "android/app/src/main/res/mipmap-anydpi/ic_launcher.xml"), "utf8");
assert(androidBackground.includes("#7D8B75"), "Android launcher background uses official sage");
assert(androidAdaptive.includes("@drawable/ic_launcher_foreground"), "Android adaptive icon uses archive foreground");
assert(androidForeground.includes("#FFFFFFFF") && androidForeground.includes("M13,72V42"), "Android adaptive foreground preserves white Living Archive paths");
assert(androidLegacy.includes("#FF7D8B75") && androidLegacy.includes("#FFFFFFFF"), "Android legacy vector uses sage background and white archive");
console.log("✓ PWA and Apple installation assets");

const globalsCss = fs.readFileSync(globals, "utf8");
assert(globalsCss.includes("--solenos-slate"), "slate CSS token");
assert(globalsCss.includes("--solenos-sage"), "sage CSS token");
assert(globalsCss.includes(".solenos-wordmark"), "wordmark styles");
assert(globalsCss.includes("letterpress") || globalsCss.includes("text-shadow"), "inset effect");
console.log("✓ brand CSS tokens and wordmark styles");

const layout = fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
assert(layout.includes("title: BRAND_NAME") || layout.includes("BRAND_NAME"), "metadata uses brand name");
assert(layout.includes("openGraph"), "openGraph metadata");
assert(layout.includes('url: "/apple-icon"'), "Apple touch icon metadata");
assert(layout.includes("appleWebApp"), "Apple standalone web app metadata");
assert(layout.includes("SolenosLaunchExperience"), "launch experience mounted in the root layout");
console.log("✓ layout metadata and global launch integration");

const launchSource = fs.readFileSync(launch, "utf8");
const launchStyles = fs.readFileSync(launchCss, "utf8");
assert(launchSource.includes("LivingArchiveMark") && launchSource.includes("SolenosWordmark"), "launch uses official archive mark and wordmark components");
assert(launchSource.includes("BRAND_TAGLINE"), "launch uses official tagline constant");
assert(launchStyles.includes("pointer-events: none"), "launch layer never blocks workspace interaction");
assert(launchStyles.includes("prefers-reduced-motion: reduce"), "launch respects reduced motion");
assert(launchStyles.includes("solenos-launch-exit"), "launch self-dismisses without client JavaScript");
assert(!launchStyles.includes("infinite"), "launch motion is one-shot, not a perpetual loader");
console.log("✓ signature launch behavior and accessibility");

const page = fs.readFileSync(path.join(root, "src/app/page.tsx"), "utf8");
assert(page.includes("SolenosWordmark"), "header wordmark");
assert(!page.includes("<h1>SolenOS</h1>"), "no mixed-case header");
console.log("✓ landing header wordmark");

const sidebar = fs.readFileSync(path.join(root, "src/components/ui-runtime/Sidebar.tsx"), "utf8");
assert(sidebar.includes("SolenosWordmark"), "sidebar wordmark");
assert(sidebar.includes("solenos is not:"), "lowercase about copy");
console.log("✓ sidebar placement");

const continuity = fs.readFileSync(path.join(root, "src/components/ContinuityPrompt.tsx"), "utf8");
assert(continuity.includes("SolenosWordmark"), "auth prompt wordmark");
console.log("✓ auth continuity prompt");

const componentsDir = path.join(root, "src/components");
function scanForProhibited(dir: string): string[] {
  const hits: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hits.push(...scanForProhibited(full));
    } else if (entry.name.endsWith(".tsx")) {
      const text = fs.readFileSync(full, "utf8");
      if (/\bSolenOS\b/.test(text) && !full.includes("OutputRenderer")) {
        hits.push(full);
      }
    }
  }
  return hits;
}

const prohibitedInComponents = scanForProhibited(componentsDir);
assert(prohibitedInComponents.length === 0, `no prohibited mixed-case in UI components: ${prohibitedInComponents.join(", ")}`);
console.log("✓ no prohibited mixed-case in UI components");

assert(BRAND_PROHIBITED.includes("SolenOS"), "prohibited list includes SolenOS");
console.log("✓ brand prohibited list");

console.log("\n=== All brand checks passed ===\n");
