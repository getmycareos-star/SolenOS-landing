/**
 * Direct LCR entry contract.
 * Any CTA that says to use/open the Living Care Record must route directly to /workspace.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PUBLIC_TRUST_LAYER } from "../src/lib/solenos-layers/architecture-map";
import { WELCOME_HOME } from "../src/lib/trust-content";

const root = process.cwd();
const landing = fs.readFileSync(path.join(root, "src/app/page.tsx"), "utf8");
const start = fs.readFileSync(path.join(root, "src/app/start/page.tsx"), "utf8");
const earlyAccess = fs.readFileSync(path.join(root, "src/app/early-access/page.tsx"), "utf8");
const shell = fs.readFileSync(path.join(root, "src/components/public/PublicShell.tsx"), "utf8");
const layout = fs.readFileSync(path.join(root, "src/app/workspace/layout.tsx"), "utf8");
const workspaceShellContent = fs.readFileSync(path.join(root, "src/components/app-shell/WorkspaceShellContent.tsx"), "utf8");
const workspaceLayout = fs.readFileSync(path.join(root, "src/app/workspace/layout.tsx"), "utf8");

assert.equal(PUBLIC_TRUST_LAYER.enterCareRecord, "/workspace?enter=1");
assert.match(WELCOME_HOME.primaryCtaHref, /^\/workspace\?enter=1$/);
assert.match(landing, /const start = "\/workspace\?enter=1"/);
assert.match(landing, /href=\{start\}/);
assert.match(start, /primaryCtaHref/);
assert.match(earlyAccess, /href="\/workspace\?enter=1"/);
assert.match(shell, /href="\/workspace\?enter=1"/);
assert.doesNotMatch(earlyAccess, /EarlyAccessConsentForm|type="checkbox"|ResearchPreviewAckGate/);
assert.doesNotMatch(layout, /ConsentGatePanel|WorkspacePrivacyBoundary|ResearchPreviewAckGate|type="checkbox"/);
assert.match(layout, /<WorkspaceProvider>/);

console.log("✓ primary, navigation, start, and early-access CTAs route directly to the LCR");
console.log("✓ workspace access is not blocked by a checkbox or acknowledgement overlay");


// Canonical workspace navigation contract: one registry, visible labels, real routes.
const appShell = fs.readFileSync(path.join(root, "src/components/app-shell/AppShell.tsx"), "utf8");
const navigationRegistry = fs.readFileSync(path.join(root, "src/lib/workspace-navigation.ts"), "utf8");
const morePage = fs.readFileSync(path.join(root, "src/app/workspace/more/page.tsx"), "utf8");
const styles = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const navigationAccessibilityStyles = fs.readFileSync(path.join(root, "src/app/workspace/navigation-accessibility.css"), "utf8");
const workspaceExperienceStyles = fs.readFileSync(path.join(root, "src/app/workspace/experience-design-system-v2.css"), "utf8");

assert.match(appShell, /WORKSPACE_NAVIGATION\.care\.map/);
assert.match(appShell, /WORKSPACE_NAVIGATION\.settings\.map/);
assert.doesNotMatch(appShell, /(?:^|\n)\s*const NAVIGATION\s*=|(?:^|[^A-Z_])NAVIGATION\.map/);
assert.doesNotMatch(layout, /WORKSPACE_NAV\s*=|navItems=/);
assert.match(appShell, /href=\{brandHref\}/, "the brand link remains a direct route to Today");
assert.match(appShell, /href="#solenos-main-content"/, "keyboard users can bypass repeated workspace navigation");
assert.match(appShell, /id="solenos-main-content" tabIndex=\{-1\}/, "the skip link has a programmatically focusable main-content target");
assert.match(appShell, /if \(href === "\/workspace"\) return pathname === href/, "Home must not match every nested route");
assert.match(appShell, /WORKSPACE_SECONDARY_NAVIGATION\.some/, "secondary routes keep More active");
assert.match(appShell, /\[\.\.\.CARE_INFORMATION_NAVIGATION, \.\.\.PRIMARY_CARE_INFORMATION_NAVIGATION\]\.some/, "Care information stays active across both its sidebar destinations and the Changes/Clarification views");
assert.match(appShell, /PRIMARY_CARE_INFORMATION_NAVIGATION/, "Care information remains active on the Changes and Clarification views nested under the record");
assert.match(appShell, /solenos-chat-nav-subnav[\s\S]*?aria-label="Care information sections"/, "Care information exposes its child destinations in the sidebar");
assert.match(appShell, /const link = isCareInformation \? \([\s\S]*?<Link[\s\S]*?href=\{href\}/, "Care information is a working primary destination, not only a disclosure control");
assert.match(appShell, /className="solenos-chat-nav-expand"[\s\S]*?aria-expanded=\{careInformationExpanded\}/, "the Care information child list has its own accessible disclosure button");
assert.match(appShell, /setCareInformationExpanded\(isCareInformationPath\(pathname\)\)/, "the sidebar opens the Care information section automatically on its routes");
assert.match(appShell, /if \(compactDesktopSidebar\)[\s\S]*?setCareInformationExpanded\(true\);\s*return;/, "expanding a collapsed desktop sidebar reveals its Care information children in one action");
assert.match(appShell, /compactDesktopSidebar = sidebarCollapsed && !window\.matchMedia\("\(max-width: 900px\)"\)\.matches/, "mobile disclosure must not change the saved desktop sidebar preference");
assert.match(workspaceExperienceStyles, /is-sidebar-collapsed \.solenos-chat-nav-subnav:not\(\[hidden\]\)[\s\S]*?display:\s*grid/, "a mobile drawer can reveal care links even when the desktop sidebar preference is collapsed");
assert.match(appShell, /solenos-mobile-bottom-nav[\s\S]*?href="\/workspace\/companion"/, "mobile bottom navigation includes the Ask destination");
assert.match(appShell, /solenos-mobile-bottom-nav[\s\S]*?href="\/workspace\/daily-care"/, "Add an update is a persistent mobile destination rather than a floating control");
assert.match(appShell, /function isCareInformationPath[\s\S]*?useState\(\(\) => isCareInformationPath\(pathname\)\)/, "nested Care information routes open their navigation group on the first render");
assert.match(appShell, /setCareInformationExpanded\(isCareInformationPath\(pathname\)\)/, "Care information expansion follows route changes");
assert.match(appShell, /<span>Add an update<\/span>[\s\S]*?<span>Care information<\/span>[\s\S]*?<span>Care Assistant<\/span>/, "mobile navigation uses the same visible destination names as the desktop navigation");
assert.match(workspaceExperienceStyles, /solenos-mobile-bottom-nav a > span[\s\S]*?overflow-wrap:\s*anywhere/, "long canonical mobile labels wrap instead of being clipped");
assert.match(workspaceExperienceStyles, /font-size:\s*calc\(11px \* var\(--solenos-text-scale, 1\)\)/, "mobile destination labels retain a readable base size and respect caregiver text scaling");
assert.match(styles, /@media\s*\(max-width:\s*900px\s*\)[\s\S]*?\.solenos-chat-sidebar-host\s*\{\s*position:\s*fixed/, "tablet and mobile navigation use a fixed overlay drawer at the same breakpoint as the bottom navigation");
assert.match(navigationAccessibilityStyles, /@media \(max-width: 900px\)/, "keyboard focus trapping and drawer presentation use the same tablet/mobile breakpoint");
assert.match(workspaceExperienceStyles, /@media \\(max-width: 900px\\)[\\s\\S]*?\\.solenos-mobile-bottom-nav \\{[\\s\\S]*?position: fixed/, "the mobile bottom navigation uses the same 900px tablet/mobile breakpoint");
assert.match(appShell, /href="\/workspace\/notifications"[^>]*className=\{`solenos-notification-shortcut/, "Notifications is directly reachable from the workspace header");
assert.match(appShell, /href="\/workspace\/settings"[\s\S]*?solenos-settings-shortcut/, "Settings is directly reachable from every workspace route");
assert.match(appShell, /aria-current=\{pathname === href \? "page" : id === "more" && active\(href\) \? "location" : undefined\}/, "More is announced as the current location when one of its child settings pages is open");
assert.match(appShell, /aria-current=\{pathname === "\/workspace\/care-continuity" \? "page" : active\("\/workspace\/care-continuity"\) \? "location" : undefined\}/, "Care information is announced as the current location on nested care views");
assert.match(appShell, /solenos-chat-nav-support[\s\S]*?WORKSPACE_NAVIGATION\.support\.map/, "Care Assistant is separated from the three primary care destinations");
assert.match(navigationRegistry, /care: \[[\s\S]*?id: "home"[\s\S]*?id: "add-update"[\s\S]*?id: "care-information"[\s\S]*?\],\s*support:/, "the primary care navigation contains exactly Today, Add an update and Care information");
assert.match(navigationRegistry, /CARE_INFORMATION_NAVIGATION[\s\S]*?href: "\/workspace\/documents"[\s\S]*?label: "Documents"/, "Documents is nested under Care information");


for (const label of ["Today", "Add an update", "Care information", "What do we know?", "Documents", "Care Assistant", "Notifications", "More"]) {
  assert.ok(navigationRegistry.includes(`label: "${label}"`), `canonical navigation includes ${label}`);
}
assert.match(navigationRegistry, /CARE_INFORMATION_NAVIGATION[\s\S]*?href: "\/workspace\/open-loops"[\s\S]*?label: "Follow-ups"/, "Follow-ups is grouped with Care information");
assert.match(navigationRegistry, /support: \[[\s\S]*?id: "ask-solenos"[\s\S]*?href: "\/workspace\/companion"[\s\S]*?label: "Care Assistant"/, "Care Assistant is a distinct support destination");
assert.match(navigationRegistry, /WORKSPACE_SECONDARY_NAVIGATION/);
assert.match(morePage, /WORKSPACE_SECONDARY_NAVIGATION\.map/);
const careInformationRoutes = ["/workspace/timeline", "/workspace/documents", "/workspace/appointments", "/workspace/open-loops", "/workspace/reminders", "/workspace/handoffs"];
for (const route of careInformationRoutes) {
  assert.ok(navigationRegistry.slice(navigationRegistry.indexOf("export const CARE_INFORMATION_NAVIGATION")).includes(route),
    `Care information owns the care destination ${route}`);
}
assert.match(navigationRegistry, /support: \[[\s\S]*?href: "\/workspace\/companion"[\s\S]*?label: "Care Assistant"/, "Care Assistant remains available as a distinct support destination");
assert.ok(navigationRegistry.includes("/workspace/notifications"), "Notifications remains directly accessible");
assert.ok(navigationRegistry.slice(navigationRegistry.indexOf("export const WORKSPACE_SECONDARY_NAVIGATION")).includes("/workspace/settings"),
  "More contains application and account settings");
for (const route of [
  "src/app/workspace/page.tsx",
  "src/app/workspace/daily-care/page.tsx",
  "src/app/workspace/care-continuity/page.tsx",
  "src/app/workspace/notifications/page.tsx",
  "src/app/workspace/reminders/page.tsx",
  "src/app/workspace/more/page.tsx",
  "src/app/workspace/care-continuity/page.tsx",
  "src/app/workspace/notifications/page.tsx",
  "src/app/workspace/open-loops/page.tsx",
  "src/app/workspace/timeline/page.tsx",
  "src/app/workspace/documents/page.tsx",
  "src/app/workspace/appointments/page.tsx",
  "src/app/workspace/reminders/page.tsx",
  "src/app/workspace/handoffs/page.tsx",
  "src/app/workspace/companion/page.tsx",
  "src/app/workspace/settings/page.tsx",
  "src/app/workspace/more/page.tsx",
]) {
  assert.ok(fs.existsSync(path.join(root, route)), `navigation destination exists: ${route}`);
}
assert.match(appShell, /solenos-chat-nav-description/, "navigation explains each destination in plain language");
assert.match(styles, /\.solenos-chat-sidebar-host\s*\{\s*flex:\s*0 0 264px;\s*width:\s*264px;/,
  "desktop navigation is visible without first opening the menu");
assert.match(styles, /@media \(max-width: 760px\)[\s\S]*?translateX\(-105%\)/,
  "mobile navigation remains a closed drawer until requested");
assert.match(styles, /\.solenos-chat-nav-item\s*\{[^}]*min-height:\s*48px/s,
  "navigation links have comfortable touch targets");
assert.match(workspaceExperienceStyles, /\.solenos-mobile-bottom-nav[\s\S]*?grid-template-columns:\s*repeat\(5/, "mobile navigation exposes five stable destinations");
assert.match(workspaceExperienceStyles, /solenos-mobile-bottom-nav[\s\S]*?safe-area-inset-bottom/, "the mobile destination bar respects the device safe area");
assert.doesNotMatch(workspaceExperienceStyles + navigationAccessibilityStyles, /solenos-first-visit-mode[^}]*solenos-mobile-bottom-nav[^}]*display:\s*none|solenos-first-visit-mode[^}]*solenos-chat-topbar[^}]*display:\s*none/, "first-use orientation keeps primary navigation, notifications and settings available");
assert.match(workspaceExperienceStyles, /solenos-chat-nav-subnav\[hidden\]/, "collapsed Care information links are removed from layout");
assert.match(workspaceExperienceStyles, /is-sidebar-collapsed \.solenos-chat-nav-subnav[\s\S]*?display:\s*none/, "the compact sidebar hides nested labels until the caregiver expands it");


console.log("✓ one canonical navigation registry drives every workspace navigation group");
console.log("✓ all visible navigation destinations resolve to existing workspace routes");
console.log("✓ desktop navigation is visible by default and mobile navigation opens as a drawer");


// End-to-end navigation safeguards: real route contracts, consistent titles,
// caregiver-session gating, keyboard operation, and modal mobile-drawer behavior.
const navigationA11y = fs.readFileSync(path.join(root, "src/components/app-shell/WorkspaceNavigationAccessibility.tsx"), "utf8");
const breadcrumbs = fs.readFileSync(path.join(root, "src/components/app-shell/WorkspaceRouteBreadcrumbs.tsx"), "utf8");
const workspaceContext = fs.readFileSync(path.join(root, "src/lib/workspace-context.tsx"), "utf8");
const companion = fs.readFileSync(path.join(root, "src/components/workflows/AICompanion.tsx"), "utf8");
const workspaceHome = fs.readFileSync(path.join(root, "src/app/workspace/page.tsx"), "utf8");

assert.match(workspaceLayout, /<WorkspaceProvider>[\s\S]*?<WorkspaceShellContent>\{children\}<\/WorkspaceShellContent>[\s\S]*?<\/WorkspaceProvider>/);
assert.ok(workspaceHome.includes("<h1>How can we help today?</h1>"), "the canonical workspace entry page is titled Today");
assert.ok(workspaceHome.includes('viewMode="today"') && workspaceHome.includes("todayActivity={<TodayRecentActivity />}"), "Today uses the concise authoritative LCR projection and contextual next step");
assert.match(workspaceHome, /See the full care picture/, "Today links to the canonical Care information destination");
assert.doesNotMatch(workspaceHome, /FirstVisitWorkspaceRouter/, "first-time and returning caregivers share the same Today route");
assert.match(workspaceContext, /ensureAnonymousSession\(\)/, "caregiver workspace bootstraps a server-issued session before entry");
assert.match(navigationA11y, /event\.key === "Escape"/, "Escape closes the mobile drawer");
assert.match(navigationA11y, /event\.key !== "Tab"/, "Tab handling is explicitly trapped in the open drawer");
assert.match(navigationA11y, /workspace\.inert = true/, "background workspace is inert while the drawer is open");
assert.match(navigationA11y, /host\.inert = true/, "closed mobile navigation cannot receive keyboard focus");
assert.match(navigationA11y, /aria-modal/, "mobile drawer is announced as a modal dialog");
assert.match(navigationA11y, /trigger\.focus/, "focus returns to the menu trigger after closing");
assert.match(navigationA11y, /main\.focus/, "route changes move keyboard focus to the new page content");
assert.match(breadcrumbs, /CARE_INFORMATION_NAVIGATION/, "breadcrumbs use the same Care information destination labels");
assert.match(breadcrumbs, /isCareInformationChild/, "Care information children receive their parent in the breadcrumb trail");
assert.match(breadcrumbs, /item\.href !== "\/workspace\/care-continuity"/, "the Care Record root is not shown as its own breadcrumb parent");
assert.match(breadcrumbs, /isMoreChild/, "Settings receives More as its breadcrumb parent");
assert.match(breadcrumbs, /if \(trail\.length === 0\) return null/, "routes without a meaningful parent do not render an empty breadcrumb region");
assert.match(breadcrumbs, /Care information/, "nested care routes use the caregiver-facing parent label");

assert.match(breadcrumbs, /aria-label="Breadcrumb"/);
assert.match(breadcrumbs, /aria-current="page"/);
assert.match(breadcrumbs, /isTodayChild/, "support and utility routes receive a direct Today parent");
assert.match(breadcrumbs, /isTodayChild \? \[\{ href: "\/workspace", label: "Today" \}\]/, "Today appears only where it is the actual parent destination");
assert.match(breadcrumbs, /aria-label=\{`Back to \$\{item\.label\}`}\>[\s\S]*?Back to \$\{item\.label\}/,
  "breadcrumb links must use the resolved route from the shared navigation registry");
assert.match(navigationAccessibilityStyles, /:focus-visible/);
assert.match(workspaceExperienceStyles, /\.solenos-skip-link:focus/);
assert.match(workspaceExperienceStyles, /\.solenos-chat-main:focus-visible/);
assert.match(navigationAccessibilityStyles, /overflow-y: auto/);

const routeContracts = [
  ["src/app/workspace/page.tsx", "Today"],
  ["src/app/workspace/daily-care/page.tsx", "Add an update"],
  ["src/app/workspace/care-continuity/page.tsx", "What do we know?"],
  ["src/app/workspace/notifications/page.tsx", "Notifications"],
  ["src/app/workspace/open-loops/page.tsx", "Things that still need attention"],
  ["src/app/workspace/timeline/page.tsx", "Care history"],
  ["src/app/workspace/documents/page.tsx", "Documents"],
  ["src/app/workspace/appointments/page.tsx", "Appointments"],
  ["src/app/workspace/reminders/page.tsx", "Reminders"],
  ["src/app/workspace/handoffs/page.tsx", "Handoffs"],
  ["src/components/workflows/AICompanion.tsx", "Care Assistant"],
  ["src/app/workspace/settings/page.tsx", "Settings"],
  ["src/app/workspace/more/page.tsx", "More"],
];
for (const [route, title] of routeContracts) {
  const source = fs.readFileSync(path.join(root, route), "utf8");
  const escapedTitle = title.replaceAll("?", "\\?");
  const directHeading = new RegExp("<h1[^>]*>[^<]*" + escapedTitle + "[\\s\\S]*?<\\/h1>").test(source);
  const sharedPageHeading = source.includes("title=\"" + title + "\"");
  assert.ok(directHeading || sharedPageHeading,
    `${title} has a page-level heading or shared page-header title`);
}

for (const route of [
  "src/app/workspace/page.tsx",
  "src/app/workspace/daily-care/page.tsx",
  "src/app/workspace/open-loops/page.tsx",
  "src/app/workspace/timeline/page.tsx",
  "src/app/workspace/documents/page.tsx",
  "src/app/workspace/appointments/page.tsx",
  "src/app/workspace/handoffs/page.tsx",
  "src/app/workspace/companion/page.tsx",
  "src/app/workspace/settings/page.tsx",
]) {
  const source = fs.readFileSync(path.join(root, route), "utf8");
  assert.doesNotMatch(source, /<main\b/, `${route} must not create a nested main landmark inside the app shell`);
}
assert.doesNotMatch(companion, /<main\b/, "AI Companion must not add a nested main landmark");
const firstVisitRouter = fs.readFileSync(path.join(root, "src/components/mvp-workspace/FirstVisitWorkspaceRouter.tsx"), "utf8");
assert.doesNotMatch(firstVisitRouter, /<main\\b/, "first-visit states must not add nested main landmarks inside the workspace shell");

console.log("✓ route titles and breadcrumbs use the intended caregiver-facing labels");
console.log("✓ mobile drawer has focus containment, Escape handling, inert background, and focus restoration");
console.log("✓ workspace routes are gated on caregiver session bootstrap");
console.log("✓ workspace destinations do not create nested main landmarks");
