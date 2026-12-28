import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const appShell = readFileSync(resolve(root, "src/components/app-shell/AppShell.tsx"), "utf8");
const prompt = readFileSync(resolve(root, "src/components/app-shell/CaregiverInstallPrompt.tsx"), "utf8");
const styles = readFileSync(resolve(root, "src/components/app-shell/CaregiverInstallPrompt.module.css"), "utf8");
const caregiverImagePath = resolve(root, "public/images/hero-caregiving-fallback.svg");

assert.match(appShell, /beforeinstallprompt/, "the browser install event must remain captured");
assert.match(appShell, /<CaregiverInstallPrompt/, "the branded caregiver prompt must be mounted in the app shell");
assert.match(appShell, /handleInstallPromptConsumed/, "the install event lifecycle must be connected to the prompt");

for (const question of ["What's happening?", "What changed?", "What deserves attention?", "What should I ask?"]) {
  assert.ok(prompt.includes(question), `the caregiver message must include: ${question}`);
}

assert.match(prompt, /SolenosWordmark/, "the official SolenOS wordmark must be used");
assert.match(prompt, /LivingArchiveMark/, "the official SolenOS brand mark must be used");
assert.match(prompt, /role="dialog"/, "the install experience must expose dialog semantics");
assert.match(prompt, /aria-modal="true"/, "the install dialog must be modal to assistive technology");
assert.match(prompt, /promptEvent\.prompt\(\)/, "the install CTA must invoke the browser's deferred install event");
assert.match(prompt, /promptEvent\.userChoice/, "the browser's install decision must be awaited");
assert.match(prompt, /appinstalled/, "successful browser installation must be observed");
assert.match(prompt, /14 \* 24 \* 60 \* 60 \* 1000/, "dismissal must have a finite cooldown");
assert.match(prompt, /\/images\/hero-caregiving-fallback\.svg/, "the caregiver image must be served from the local application");
assert.ok(existsSync(caregiverImagePath), "the locally bundled caregiver image must exist");
assert.match(prompt, /Caring for someone you love is a lot to carry/, "the headline must state the caregiver burden clearly");
assert.equal((prompt.match(/What.s happening\?|What changed\?|What deserves attention\?|What should I ask\?/g) ?? []).length, 4, "the four caregiver questions must appear once each");
assert.doesNotMatch(prompt, /images\.openai\.com/, "the install experience must not depend on the external image host");
assert.match(styles, /@media \(max-width: 720px\)/, "the prompt must adapt to mobile screens");
assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/, "reduced-motion preferences must be respected");
assert.match(styles, /:focus-visible/, "interactive controls must have visible keyboard focus");

console.log("PASS: caregiver installation prompt copy, branding, browser install lifecycle, dismissal behavior and responsive accessibility contract.");
