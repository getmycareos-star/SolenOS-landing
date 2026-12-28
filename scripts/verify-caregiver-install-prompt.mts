import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const appShell = readFileSync(resolve(root, "src/components/app-shell/AppShell.tsx"), "utf8");
const prompt = readFileSync(resolve(root, "src/components/app-shell/CaregiverInstallPrompt.tsx"), "utf8");
const styles = readFileSync(resolve(root, "src/components/app-shell/CaregiverInstallPrompt.module.css"), "utf8");
const landingPage = readFileSync(resolve(root, "src/app/page.tsx"), "utf8");
const landingLink = readFileSync(resolve(root, "src/components/public/LandingStartLink.tsx"), "utf8");
const manifest = readFileSync(resolve(root, "public/manifest.webmanifest"), "utf8");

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
assert.match(prompt, /Caring for someone you love is a lot to carry/, "the headline must state the caregiver burden clearly");
assert.equal((prompt.match(/What.s happening\?|What changed\?|What deserves attention\?|What should I ask\?/g) ?? []).length, 4, "the four caregiver questions must appear once each");
assert.doesNotMatch(prompt, /<img\b|imagePanel|CARE_GIVER_IMAGE|CAREGIVER_IMAGE_URL/i, "the install experience must contain no image or image panel");
assert.doesNotMatch(styles, /imagePanel/, "the install experience must not reserve layout space for imagery");
assert.match(landingLink, /solenos_landing_completed/, "choosing the Care Record must persist the landing-page completion state");
assert.match(landingLink, /window\.location\.replace\(href\)/, "the Care Record CTA must replace the landing-page history entry");
assert.match(landingPage, /cookies\(\)/, "the landing route must read the persisted completion cookie");
assert.match(landingPage, /redirect\("\/workspace\?enter=1"\)/, "returning caregivers must be redirected into the workspace");
assert.match(landingPage, /params\.enter === "1"/, "existing PWA start URLs must bypass the marketing page even before manifest metadata refreshes");
assert.match(manifest, /"start_url":\s*"\/workspace\?enter=1"/, "the installed PWA must launch directly into the workspace");
assert.match(styles, /@media \(max-width: 720px\)/, "the prompt must adapt to mobile screens");
assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/, "reduced-motion preferences must be respected");
assert.match(styles, /:focus-visible/, "interactive controls must have visible keyboard focus");

console.log("PASS: caregiver installation prompt copy, branding, browser install lifecycle, dismissal behavior and responsive accessibility contract.");
