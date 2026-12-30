import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const collectNamedFiles = (directory: string, pattern: RegExp): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectNamedFiles(absolute, pattern);
    return entry.isFile() && pattern.test(entry.name)
      ? [path.relative(root, absolute).replaceAll("\\", "/")]
      : [];
  });
const navigation = read("src/lib/workspace-navigation.ts");
const shell = read("src/components/app-shell/AppShell.tsx");
const workspaceLayout = read("src/app/workspace/layout.tsx");
const workspaceShell = read("src/components/app-shell/WorkspaceShellContent.tsx");
const firstUseOrientation = read("src/components/onboarding/FirstUseOrientation.tsx");
assert.ok(workspaceShell.includes('getJSON("/care-profile")') && workspaceShell.includes("Care for {recipientName}"), "the persistent workspace context must identify the active care recipient from the authorized server profile");
assert.ok(workspaceShell.includes('addEventListener("personIdChanged", refreshForPersonChange)'), "the visible recipient identity must refresh and clear when the active care record changes");
assert.ok(workspaceShell.includes("!entryReady ? (") && workspaceShell.includes("Checking saved care information…"), "the persistent workspace header must not show an empty record before the server confirms the care state");
assert.ok(firstUseOrientation.includes("if (!entryReady || recordLoadError) return;") && firstUseOrientation.includes("[entryReady, load, recordLoadError]") && firstUseOrientation.includes("if (!entryReady) return null;"), "first-use profile loading waits for the authorized workspace session without duplicating its loading message");
const workspaceContext = read("src/lib/workspace-context.tsx");
const apiClient = read("src/api/client.ts");
const breadcrumbs = read("src/components/app-shell/WorkspaceRouteBreadcrumbs.tsx");
const home = read("src/app/workspace/page.tsx");
const caregiverStartHere = read("src/components/app-shell/CaregiverStartHere.tsx");
const caregiverStartHereStyles = read("src/components/app-shell/CaregiverStartHere.module.css");
const addUpdate = read("src/app/workspace/daily-care/page.tsx");
const careInformation = read("src/app/workspace/care-continuity/page.tsx");
  "src/app/workspace/care-continuity/changes/page.tsx",
  "src/app/workspace/care-continuity/clarification/page.tsx",
const documents = read("src/app/workspace/documents/page.tsx");
const history = read("src/app/workspace/timeline/page.tsx");
const appointments = read("src/app/workspace/appointments/page.tsx");
const reminders = read("src/app/workspace/reminders/page.tsx");
const handoffs = read("src/app/workspace/handoffs/page.tsx");
const featureIntroduction = read("src/components/ui/FeatureIntroduction.tsx");
const needsAttention = read("src/app/workspace/open-loops/page.tsx");
  "src/app/workspace/plugins/page.tsx",
const companion = read("src/components/workflows/AICompanion.tsx");
const notifications = read("src/app/workspace/notifications/page.tsx");
const notificationCenter = read("src/components/mvp-workspace/NotificationsCenter.tsx");
const settings = read("src/app/workspace/settings/page.tsx");
const freshnessReview = read("src/components/EvidenceReviewPanel.tsx");
const conflictReview = read("src/components/ConflictResolutionPanel.tsx");
const claimReview = read("src/components/ClaimAssessmentPanel.tsx");
const currentUnderstanding = read("src/components/mvp-workspace/LCRCurrentUnderstanding.tsx");
const careRecordOverview = read("src/components/app-shell/CareRecordOverview.tsx");
const caregiverLanguage = read("src/lib/caregiver-language.ts");
const clarificationPage = read("src/app/workspace/care-continuity/clarification/page.tsx");
const questionNav = read("src/components/mvp-workspace/CareInformationQuestionNav.tsx");
const more = read("src/app/workspace/more/page.tsx");
const legacyRecord = read("src/app/workspace/record/page.tsx");
const legacyContinuity = read("src/app/workspace/continuity/page.tsx");
const community = read("src/app/workspace/community/page.tsx");
const featureFlags = read("src/lib/feature-flags.ts");
const legacySettings = read("src/app/settings/page.tsx");
const legacyRedirect = read("src/lib/legacy-route-redirect.ts");

const expectedPageFiles = [
  "src/app/about/page.tsx",
  "src/app/capabilities/page.tsx",
  "src/app/contact/page.tsx",
  "src/app/early-access/page.tsx",
  "src/app/help/page.tsx",
  "src/app/how-it-works/page.tsx",
  "src/app/invite/caregiver/page.tsx",
  "src/app/metrics/page.tsx",
  "src/app/mission/page.tsx",
  "src/app/ops/clarity/page.tsx",
  "src/app/ops/devtools/page.tsx",
  "src/app/ops/learning-review/page.tsx",
  "src/app/ops/page.tsx",
  "src/app/our-story/page.tsx",
  "src/app/page.tsx",
  "src/app/privacy/page.tsx",
  "src/app/settings/page.tsx",
  "src/app/share/page.tsx",
  "src/app/start/page.tsx",
  "src/app/support/page.tsx",
  "src/app/team/page.tsx",
  "src/app/terms/page.tsx",
  "src/app/welcome/page.tsx",
  "src/app/why-solenos/page.tsx",
  "src/app/workspace/appointments/page.tsx",
  "src/app/workspace/care-continuity/page.tsx",
  "src/app/workspace/community/page.tsx",
  "src/app/workspace/companion/page.tsx",
  "src/app/workspace/continuity/page.tsx",
  "src/app/workspace/daily-care/page.tsx",
  "src/app/workspace/documents/page.tsx",
  "src/app/workspace/handoffs/page.tsx",
  "src/app/workspace/more/page.tsx",
  "src/app/workspace/notifications/page.tsx",
  "src/app/workspace/open-loops/page.tsx",
  "src/app/workspace/page.tsx",
  "src/app/workspace/record/page.tsx",
  "src/app/workspace/reminders/page.tsx",
  "src/app/workspace/settings/page.tsx",
  "src/app/workspace/timeline/page.tsx",
].sort();
const actualPageFiles = collectNamedFiles(path.join(root, "src", "app"), /^page\.(tsx|ts|jsx|js)$/).sort();
assert.deepEqual(actualPageFiles, expectedPageFiles, "every App Router page must have an explicit route inventory entry");
assert.equal(actualPageFiles.length, 43, "the inspected application page inventory contains 43 routes");
const expectedRouteHandlers = [
  "src/app/api/analyze/route.ts",
  "src/app/api/extract/route.ts",
  "src/app/api/ops/learning-review/[...resource]/route.ts",
  "src/app/api/ops/learning-review/session/route.ts",
  "src/app/api/share-intake/route.ts",
  "src/app/api/situation/route.ts",
  "src/app/share-target/route.ts",
].sort();
const actualRouteHandlers = collectNamedFiles(path.join(root, "src", "app"), /^route\.(ts|js)$/).sort();
assert.deepEqual(actualRouteHandlers, expectedRouteHandlers, "all App Router handlers remain accounted for");

const routes = [
  ["/workspace", "src/app/workspace/page.tsx"],
  ["/workspace/daily-care", "src/app/workspace/daily-care/page.tsx"],
  ["/workspace/care-continuity", "src/app/workspace/care-continuity/page.tsx"],
  ["/workspace/documents", "src/app/workspace/documents/page.tsx"],
  ["/workspace/timeline", "src/app/workspace/timeline/page.tsx"],
  ["/workspace/appointments", "src/app/workspace/appointments/page.tsx"],
  ["/workspace/reminders", "src/app/workspace/reminders/page.tsx"],
  ["/workspace/open-loops", "src/app/workspace/open-loops/page.tsx"],
  ["/workspace/handoffs", "src/app/workspace/handoffs/page.tsx"],
  ["/workspace/companion", "src/app/workspace/companion/page.tsx"],
  ["/workspace/notifications", "src/app/workspace/notifications/page.tsx"],
  ["/workspace/more", "src/app/workspace/more/page.tsx"],
  ["/workspace/settings", "src/app/workspace/settings/page.tsx"],
  ["/workspace/record", "src/app/workspace/record/page.tsx"],
  ["/workspace/continuity", "src/app/workspace/continuity/page.tsx"],
  ["/workspace/community", "src/app/workspace/community/page.tsx"],
  ["/settings", "src/app/settings/page.tsx"],
] as const;
for (const [route, file] of routes) {
  assert.ok(fs.existsSync(path.join(root, file)), `${route} resolves to an existing page`);
}

for (const label of ["Today", "Add an update", "Care information", "What do we know?", "Documents", "Care Assistant", "Notifications", "More"]) {
  assert.ok(navigation.includes(`label: "${label}"`), `${label} has a canonical navigation label`);
}
for (const [route, label] of [
  ["/workspace/timeline", "What happened?"],
  ["/workspace/appointments", "Appointments"],
  ["/workspace/open-loops", "What needs following up?"],
  ["/workspace/reminders", "Reminders"],
  ["/workspace/handoffs", "Handoffs"],
] as const) {
  const routeIndex = navigation.indexOf(`href: "${route}"`);
  assert.ok(routeIndex >= 0, `${route} exists in the navigation registry`);
  assert.ok(navigation.slice(routeIndex, routeIndex + 220).includes(`label: "${label}"`), `${route} has the expected caregiver label`);
}

const moreDestinations = navigation.slice(navigation.indexOf("export const WORKSPACE_SECONDARY_NAVIGATION"));
assert.ok(moreDestinations.includes('href: "/workspace/settings"'));
for (const route of ["/workspace/timeline", "/workspace/documents", "/workspace/appointments", "/workspace/open-loops", "/workspace/reminders", "/workspace/handoffs", "/workspace/companion"]) {
  assert.ok(!moreDestinations.includes(`href: "${route}"`), `More does not own ${route}`);
}
assert.ok(shell.includes("PRIMARY_CARE_INFORMATION_NAVIGATION"), "the Care information parent remains active on its child routes");
assert.ok(workspaceLayout.includes("<WorkspaceProvider>") && workspaceLayout.includes("<WorkspaceShellContent>"), "every workspace route shares the authenticated workspace provider and shell");
assert.ok(workspaceLayout.includes("<WorkspaceProvider>") && workspaceLayout.includes("<WorkspaceShellContent>{children}</WorkspaceShellContent>"), "the workspace layout mounts the application shell inside the shared session and care-scope provider without adding an onboarding wall");
assert.ok(workspaceContext.includes("ensureAnonymousSession()") && workspaceContext.includes('getJSON('), "workspace bootstrap uses the server-issued caregiver session and authorized record read");
assert.ok(workspaceContext.includes('addEventListener("personIdChanged", refreshForPersonChange)'), "the shared workspace projection refreshes when the active caregiver or care recipient changes");
assert.ok(workspaceContext.includes("scopeRefreshVersionRef") && workspaceContext.includes("setRuntime({ ...createEmptyUiRuntimeState()"), "a scope change clears prior-person content and rejects stale refresh responses");
assert.ok(workspaceContext.includes("setHasCareHistory(false)") && workspaceContext.includes("setEntryReady(false)"), "the previous recipient’s history-exists flag is cleared before the next recipient loads");

assert.ok(workspaceContext.includes("Legacy browser caches do not") && workspaceContext.includes("setRuntime({"), "legacy browser cache cannot repopulate caregiver-visible care information");
assert.ok(apiClient.includes('Authorization: `Bearer ${token}`') && apiClient.includes("personIdChanged"), "API requests retain bearer authorization and active care-recipient change signalling");

assert.ok(shell.includes("solenos-chat-nav-subnav") && shell.includes("aria-expanded={careInformationExpanded}"), "desktop and mobile menus expose an accessible expandable Care information hierarchy");
assert.ok(shell.includes("solenos-mobile-bottom-nav") && shell.includes("href=\"/workspace/daily-care\"") && shell.includes("href=\"/workspace/companion\""), "mobile navigation exposes Today, Add an update, Care information, Care Assistant and More");
assert.ok(!shell.includes("solenos-mobile-add-update"), "Add an update is not rendered as a floating control over care content");
assert.ok(shell.includes("solenos-notification-shortcut"), "Notifications remains directly accessible from the workspace header");
assert.ok(shell.includes("solenos-settings-shortcut") && shell.includes('href="/workspace/settings"'), "Settings remains directly accessible from the persistent workspace header");
assert.ok(shell.includes("solenos-chat-nav-support") && navigation.includes("support:"), "Care Assistant is outside the three primary care destinations but remains directly reachable");
assert.ok(shell.includes('getJSON("/notifications/unread-count")') && shell.includes("unreadNotificationCount"), "the header notification indicator reads the authenticated unread count");
assert.ok(shell.includes("solenos:notifications-updated") && notificationCenter.includes('new Event("solenos:notifications-updated")'), "marking a notification read refreshes the global unread indicator");


assert.ok(breadcrumbs.includes("CARE_INFORMATION_NAVIGATION"), "breadcrumbs share the canonical care destination labels");

for (const [source, expected, label] of [
  [home, "<h1>Today</h1>", "Today"],
  [addUpdate, "<h1>Add an update</h1>", "Add an update"],
  [careInformation, "<h1>What do we know?</h1>", "What do we know?"],
  [appointments, 'title="Appointments"', "Appointments"],
  [reminders, 'title="Reminders"', "Reminders"],
  [handoffs, 'title="Handoffs"', "Handoffs"],
  [needsAttention, 'title="Things that still need attention"', "Follow-ups"],
  [companion, '<h1 className="companion-page-title">Care Assistant</h1>', "Care Assistant"],
  [more, "<h1>More</h1>", "More"],
] as const) {
  assert.ok(source.includes(expected), `${label} page heading matches its caregiver-facing route purpose`);
}
assert.ok(careInformation.includes('<CareInformationQuestionNav activeId="current-understanding" />') && questionNav.includes("PRIMARY_CARE_INFORMATION_NAVIGATION.map"), "Care information presents the five caregiver questions through one shared navigation component");
assert.ok(careInformation.includes('CARE_INFORMATION_NAVIGATION.filter((item) => ["documents", "appointments", "reminders", "care-sharing"].includes(item.id))'), "specific care tools remain available separately without competing with the five primary questions");
const primaryNavigation = navigation.slice(navigation.indexOf("export const PRIMARY_CARE_INFORMATION_NAVIGATION"), navigation.indexOf("/** Care-related destinations"));
for (const question of ["What do we know?", "What happened?", "What has changed?", "What are we unsure about?", "What needs following up?"]) {
  assert.ok(primaryNavigation.includes(`label: "${question}"`), `${question} is a primary care-record destination`);
}
assert.equal((primaryNavigation.match(/    id: /g) || []).length, 5, "the primary care-record navigation has exactly five destinations");
assert.ok(history.includes('id="care-changes"') && history.includes('window.location.hash !== "#care-changes"'), "the Changes destination opens the existing saved change history rather than a separate record");
assert.ok(careInformation.includes("Care summary updated") && !careInformation.includes("<span>Updated {formatLastUpdated"), "the date label describes the summary timestamp rather than implying every care record was updated");
assert.ok(home.includes('viewMode="today"'), "Today uses the concise current-care projection");
assert.ok(appointments.includes('addEventListener("personIdChanged", resetAppointmentWorkspace)') && appointments.includes("<AppointmentWorkspace key={scopeEpoch}"), "appointment drafts and in-flight workspace state are discarded when the active care recipient changes");
assert.ok(careInformation.includes("<LCRCurrentUnderstanding />"), "Care information retains the complete care-record view");
assert.ok(handoffs.includes('titleId="care-handoffs-title"'), "Handoffs exposes the stable heading ID through the shared feature introduction");
assert.ok(featureIntroduction.includes("<h1 id={titleId}>{title}</h1>"), "the shared feature introduction renders its supplied title as the page heading");
for (const [source, label] of [[appointments, "Appointments"], [reminders, "Reminders"], [handoffs, "Handoffs"], [needsAttention, "Follow-ups"]] as const) {
  assert.ok(source.includes("<FeatureIntroduction"), `${label} uses the shared feature heading and primary action`);
}
assert.ok(documents.includes('title="Documents"'), "Documents remains a directly reachable workspace page through the shared feature heading");
assert.ok(history.includes("Care history"), "the history route retains its distinct historical responsibility");
assert.ok(history.includes('import { RecordState }') && history.includes('kind="loading"') && history.includes('kind="error"') && history.includes('kind={events.length > 0'), "Care history uses the shared loading, error and empty-state component instead of parallel page-specific messages");
assert.ok(history.includes("return !safeDate(event.occurred_at)"), "a missing or invalid event timestamp is never silently replaced with the time the record was saved");
assert.ok(history.includes('addEventListener("personIdChanged", clearPreviousCareRecipient)') && history.includes("historyRequestSequenceRef") && history.includes("historyScopeSequenceRef"), "Care history clears prior-recipient events and invalidates in-flight reads and corrections on a scope change");
assert.ok(!history.includes(': typeof row.recorded_at === "string" ? row.recorded_at : null,'), "the timeline mapping keeps event time separate from record time");
assert.ok(!history.includes(': typeof row.scheduled_at === "string" ? row.scheduled_at\n            : typeof row.uploaded_at === "string" ? row.uploaded_at : null,'), "a document upload timestamp must never be substituted for the time a care event happened");

assert.ok(history.includes("updateHistoryUrl") && history.includes('params.get("filter")') && history.includes('params.get("q")'), "Care history preserves its search and filters when a caregiver opens a source and returns");
assert.ok(history.includes('id: "appointments", label: "Appointments"') && history.includes('filter === "appointments"') && history.includes('return "Appointment"'), "Care history has a separate Appointments filter");
assert.ok(history.includes("reported_by_label?: string | null") && history.includes("observer_label?: string | null") && history.includes("First noticed by") && history.includes("Reported by"), "Care history keeps the original reporter and first observer as distinct people");
assert.ok(history.includes("Saved by") && history.includes("recorded_by_caregiver_id"), "Care history identifies the recorder separately from the reporter and observer");
assert.ok(careRecordOverview.includes("Reported by:") && careRecordOverview.includes("First noticed by:") && careRecordOverview.includes("Saved by:"), "the secondary Care Record overview preserves reporter, observer and recorder as separate roles");
assert.ok(careRecordOverview.includes("That does not mean there are no care needs") && careRecordOverview.includes("This does not mean nothing has changed"), "empty Care Record and change-history states do not imply that no care needs or changes exist");
assert.ok(careRecordOverview.includes('window.addEventListener("personIdChanged"') && careRecordOverview.includes("requestSequenceRef.current += 1") && careRecordOverview.includes("getCaregiverId() === caregiverId"), "the secondary Care Record overview clears and rejects stale responses when caregiver or recipient identity changes");
assert.ok(careRecordOverview.includes("response.person_id !== personId") && careRecordOverview.includes("We couldn’t confirm whose care information this is"), "a mismatched care-record response fails closed instead of appearing as an empty record");
assert.ok(!/reported_by_label:\s*\[\s*row\.reported_by_label,\s*row\.observer_label/.test(history), "observer attribution must not be silently substituted for reporter attribution");
assert.ok(history.includes("Saved by") && history.includes("<dt>Source</dt>"), "Care history keeps the recorder separate from the source");
assert.ok(history.includes("Open original file"), "document-backed history entries expose a direct source link");
assert.ok(history.includes('event.source_type === "evidence"') && history.includes("encodeURIComponent(event.id)"), "document drill-down uses the exact evidence event identity rather than an unrelated evidence list entry");
assert.ok(history.includes("HistoryDrawer") && history.includes("Browse all saved records"), "Care history retains the full source-aware history explorer as a secondary view");
assert.ok(documents.includes('get("evidenceId")') && documents.includes("openOriginal(matchingDocument)"), "Documents opens the exact source selected from Care history");
assert.ok(documents.includes("previewRequestSequenceRef") && documents.includes("requestPersonId === getPersonId()") && documents.includes("requestCaregiverId === getCaregiverId()"), "an in-flight document preview cannot cross a caregiver or care-recipient switch");
assert.ok(documents.includes("documentSessionEpochRef.current += 1") && documents.includes("loadedDocumentScopeRef.current = null") && documents.includes("setDocuments([])"), "Documents clears the previous recipient's local file list before awaiting the next session");
assert.ok(documents.includes("<DocumentIntelligenceReview key={documentSessionEpochRef.current}"), "document extraction and review state is remounted for the new recipient rather than briefly showing the previous recipient's analyses");
assert.ok(documents.includes("if (!isCurrentScope()) return;") && documents.includes("requestEpoch === documentSessionEpochRef.current"), "a document upload started for one recipient cannot continue updating another recipient's screen");
assert.ok(documents.includes("openDocumentFilePicker") && documents.includes("consumeFileSelectionScope()") && documents.includes("The active care record changed while you were choosing a file"), "a file selected after the active care recipient changes is not attached to the new record by accident");

assert.ok(documents.includes("const requestKey = `${requestPersonId}:${requestCaregiverId}:${requestedEvidenceId}`") && documents.includes("requestedEvidenceIdRef.current = null"), "document deep links are scoped to the active caregiver and care recipient and reset when no source is requested");

assert.ok(documents.includes("if (!isCurrentRequest()) return;"), "a stale source-document response is discarded before it can become visible");
assert.ok(documents.includes("setHistoryReturnTo(null)"), "a previous Care history return link cannot leak into a later direct Documents visit");

assert.ok(history.includes("returnTo=") && history.includes("historyPath(filter, appliedQuery)"), "opening a source document carries the current Care history search and filter context");
assert.ok(documents.includes("parsedReturnTo.pathname === \"/workspace/timeline\"") && documents.includes("Back to Care history"), "Documents only offers a same-origin return to the Care history destination");

assert.ok(notifications.includes("<NotificationsCenter />"), "Notifications renders a dedicated inbox rather than redirecting into Settings");
assert.ok(notificationCenter.includes("/notifications?limit=100&offset=0") && notificationCenter.includes("/notifications/unread-count"), "the notification inbox reads its authenticated feed and unread count");
assert.ok(notificationCenter.includes("inboxActiveScopeRef") && notificationCenter.includes("inboxActiveScopeRef.current === scopeSequence"), "simultaneous focus and visibility refresh triggers are coalesced within the active care-record scope");
assert.ok(notificationCenter.includes('"/read"') && !notificationCenter.includes('postJSON("/open-loops"') && !notificationCenter.includes('patchJSON("/open-loops"'), "reading a notification changes only notification read state");
assert.ok(notificationCenter.includes('addEventListener("personIdChanged", resetForCareRecipientChange)') && notificationCenter.includes("scopeSequenceRef.current += 1") && notificationCenter.includes("setNotifications([])"), "the notification inbox and preferences clear and reload for the active care recipient");
assert.ok(needsAttention.includes("/open-loops") && !needsAttention.includes('postJSON("/notifications"') && !needsAttention.includes('patchJSON("/notifications"'), "Needs attention owns unresolved care matter state independently of the notification inbox");

assert.ok(settings.includes('role="tablist"') && settings.includes('role="tabpanel"'), "Settings groups its destinations into four clear categories");
assert.ok(settings.includes("ArrowRight") && settings.includes("ArrowLeft") && settings.includes("settings-tab-") && settings.includes("aria-labelledby"), "Settings tabs support keyboard navigation and label their active panel");
assert.ok(settings.includes('activeCategory === "personal"') && settings.includes('activeCategory === "access"') && settings.includes('activeCategory === "privacy"'), "Settings mounts only the selected category");
assert.ok(settings.includes('categoryForSection') && settings.includes('"settings-caregiver-preferences": "personal"') && settings.includes('"settings-security": "access"'), "legacy Settings deep links select the correct category");
assert.ok(settings.includes('label: "Personal"') && settings.includes('label: "Notifications"') && settings.includes('label: "Access"') && settings.includes('label: "Privacy & help"'), "Settings exposes four concise caregiver categories");
assert.ok(freshnessReview.includes("SolenOS manages these schedules") && freshnessReview.includes('href="/workspace/settings#settings-help"') && freshnessReview.includes('href="/workspace/documents"'), "missing freshness policies explain the managed boundary and provide real help and source-review paths");
assert.ok(!freshnessReview.includes("createFreshnessPolicy") && !freshnessReview.includes("freshnessDomain") && !freshnessReview.includes("Save review schedule"), "caregivers cannot author internal freshness policies from Care Continuity");
assert.ok(clarificationPage.includes('current-care?limit_per_source=50&source=assertions') && clarificationPage.includes("careFacts={careFacts}"), "the clarification view loads saved source reports for conflict review");
assert.ok(clarificationPage.includes('addEventListener("personIdChanged", loadScopedPerson)') && clarificationPage.includes("const requestId = ++requestSequence") && clarificationPage.includes("setCareFacts([])"), "the clarification view clears and reloads source reports when the active care recipient changes");
assert.ok(navigation.includes('href: "/workspace/care-continuity/changes"') && navigation.includes('href: "/workspace/care-continuity/clarification"'), "Changes and clarification each open their own caregiver-facing view");
assert.ok(conflictReview.includes("source_assertion_ids") && conflictReview.includes("Reports that do not match"), "conflict review displays linked source reports separately when available");
assert.ok(conflictReview.includes("Neither is treated as correct just because it is newer or appears more often"), "conflict review never chooses a winner by date or frequency");
assert.ok(conflictReview.includes("individual reports are not available in the current care summary"), "missing linked report details are disclosed instead of fabricated");
assert.ok(conflictReview.includes("No notes or documents are saved yet") && conflictReview.includes('href="/workspace/documents"'), "Conflict review explains missing evidence and links to the real document intake");
assert.ok(claimReview.includes("No saved notes or documents are available to support this review") && claimReview.includes("There is no other saved care detail to connect yet") && claimReview.includes("Refresh saved care details"), "Claim review explains missing evidence and provides a refresh path for newly added related care details");
assert.ok(freshnessReview.includes("freshnessPolicyLabel") && freshnessReview.includes("Treat as historical after"), "Freshness policy choices display the saved policy domain and review boundaries");
assert.ok(currentUnderstanding.includes('id="lcr-current-understanding-heading"') && currentUnderstanding.includes("What we know about their care"), "the main care picture uses a plain-language caregiver heading");
assert.ok(currentUnderstanding.includes("This does not mean there are no care needs") && currentUnderstanding.includes("Nothing has been saved here yet"), "an empty Care Record is explicitly distinguished from an absence of care needs");
assert.ok(careInformation.indexOf("<LCRCurrentUnderstanding />") < careInformation.indexOf("<CareResponsibilitiesPanel />") && careInformation.indexOf("<LCRCurrentUnderstanding />") < careInformation.indexOf("<MedicationContinuityPanel />"), "the current care picture appears before secondary coordination panels");
assert.ok(currentUnderstanding.includes('caregiver_reported: "Reported"') && currentUnderstanding.includes('inferred: "Suggested by saved information"') && currentUnderstanding.includes('uncertain: "Not yet clear"'), "the current care picture uses plain-language information states");
assert.ok(currentUnderstanding.includes("reported_by_label?: string | null") && currentUnderstanding.includes("item.reported_by_label"), "a named reporter is shown when the saved record provides one");
assert.ok(currentUnderstanding.includes("caregiverSafeAssistantText(observation.observer_label)"), "a named observer is shown instead of hiding their identity behind another-caregiver wording");
assert.ok(currentUnderstanding.includes("observer_caregiver_id?: string | null") && currentUnderstanding.includes("First noticed by:"), "the LCR shows the observer separately from the original reporter and recorder");
for (const [state, label] of [
  ["reported: \"Reported\"", "reported information is labelled plainly"],
  ["verified: \"Confirmed by another saved source\"", "checked information is not described as an unsupported medical conclusion"],
  ["inferred: \"Suggested by saved information\"", "suggested information is distinguished from a report"],
  ["uncertain: \"Not yet clear\"", "uncertain information is described in plain language"],
  ["conflicting: \"Reports do not match\"", "conflicting information is described plainly"],
] as const) assert.ok(caregiverLanguage.includes(state), label);
assert.ok(currentUnderstanding.includes('href="/workspace/settings#settings-caregivers"'), "Unavailable caregiver assignments link directly to caregiver access settings");
assert.ok(currentUnderstanding.includes("assignableCaregiversLoading") && currentUnderstanding.includes("Checking which caregivers can take this step") && currentUnderstanding.includes("assignableCaregiversError") && currentUnderstanding.includes("You remain responsible for this step") && currentUnderstanding.includes("No other caregiver is available"), "Suggested follow-up distinguishes caregiver loading, request failure and a genuinely empty assignment list");
assert.ok(currentUnderstanding.includes("setAssignableCaregivers([])") && currentUnderstanding.includes("setAssignableCaregiversLoading(true)") && currentUnderstanding.includes("setAssignableCaregiversError(null)"), "caregiver assignment choices are cleared and reloaded when the active care record changes");
assert.ok(settings.includes('href="/workspace/notifications"'), "Settings links to the separate notification destination");
assert.ok(notificationCenter.includes("/read"), "marking a notification read uses its own notification endpoint");
assert.ok(needsAttention.includes("/open-loops?limit="), "Needs attention retrieves persisted follow-ups from their own service");
assert.ok(navigation.includes("Notifications") && navigation.includes("Follow-ups"), "notifications and unresolved matters have distinct caregiver labels");
assert.ok(navigation.includes('href: "/workspace/documents"') && navigation.indexOf('href: "/workspace/documents"') > navigation.indexOf("export const CARE_INFORMATION_NAVIGATION"), "Documents belongs inside Care information, not at the top navigation level");

assert.ok(legacyRecord.includes("redirect") && legacyRecord.includes("/workspace/care-continuity"), "the legacy full-record route preserves a safe Care information destination");
assert.ok(legacyContinuity.includes("redirect") && legacyContinuity.includes("/workspace/care-continuity"), "the legacy continuity route returns to the caregiver-facing Care information destination");
assert.ok(featureFlags.includes("community: false") && featureFlags.includes("professionalCommunity: false"), "Community remains explicitly disabled");
assert.ok(community.includes("redirect") && community.includes("/workspace"), "the disabled Community route fails closed");
assert.ok(legacySettings.includes("redirect") && legacySettings.includes("/workspace/settings"), "the legacy Settings route preserves its destination");

assert.ok(legacyRedirect.includes("query.append(key, item)") && legacyRedirect.includes("query.set(key, value)"), "legacy route redirects preserve repeated and single query parameters");
assert.ok(legacyRecord.includes("searchParams: Promise<LegacySearchParams>") && legacyRecord.includes("preserveLegacySearchParams"), "the legacy record route preserves deep-link context");
assert.ok(legacyContinuity.includes("searchParams: Promise<LegacySearchParams>") && legacyContinuity.includes("preserveLegacySearchParams"), "the legacy continuity route preserves deep-link context");
assert.ok(legacySettings.includes("searchParams: Promise<LegacySearchParams>") && legacySettings.includes("preserveLegacySearchParams"), "the legacy Settings route preserves section context");

assert.ok(handoffs.includes("CaregiverHandoverInbox"), "incoming family responsibility handovers are available within Care handoffs");
assert.ok(!more.includes("CaregiverHandoverInbox"), "More remains limited to application and account management");
assert.ok(handoffs.includes("<CaregiverHandoverInbox key={scopeEpoch}"), "incoming care handovers are part of Care handoffs");
assert.ok(handoffs.includes("setScopeEpoch((value) => value + 1)") && handoffs.includes("<CaregiverHandoverInbox key={scopeEpoch}") && handoffs.includes("key={scopeEpoch}"), "handoff inbox and sharing data are reloaded rather than retained across care-recipient changes");
assert.ok(reminders.includes('href="/workspace/care-continuity"'), "Reminders returns to the Care information destination");
assert.ok(reminders.includes('addEventListener("personIdChanged", refreshForSessionChange)') && reminders.includes("scopeSequenceRef.current += 1") && reminders.includes("setReminders([])"), "Reminders clears previous-recipient data and reloads on an active care-record change");
assert.ok(reminders.includes("isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)"), "reminder writes and feedback remain bound to the initiating caregiver and care recipient");

assert.ok(home.includes("<CaregiverStartHere />"), "Today presents caregiver intentions before the detailed care projection");
assert.ok(caregiverStartHere.includes('href="/workspace/daily-care"') && caregiverStartHere.includes("Tell us what is happening"), "the primary Today action opens the existing natural-language capture workflow");
assert.ok(caregiverStartHere.includes('href="/workspace/care-continuity"') && caregiverStartHere.includes("Understand the care picture"), "care understanding remains reachable through a plain-language intention");
assert.ok(caregiverStartHere.includes('href="/workspace/appointments"') && caregiverStartHere.includes("Prepare for an appointment"), "appointment preparation remains reachable through a caregiver intention");
assert.ok(caregiverStartHere.includes('href="/workspace/handoffs"') && caregiverStartHere.includes("Help someone take over care"), "care handoffs remain reachable through a caregiver intention");
assert.ok(caregiverStartHere.includes('href="/workspace/documents"') && caregiverStartHere.includes("Find or add a document"), "document retrieval and intake remain directly reachable");
assert.ok(caregiverStartHere.includes('href="/workspace/companion"') && caregiverStartHere.includes("Ask the Care Assistant"), "record questions remain directly reachable without becoming the primary entry point");
assert.ok(caregiverStartHereStyles.includes("@media (max-width: 640px)") && caregiverStartHereStyles.includes("grid-template-columns: 1fr"), "the caregiver entry surface collapses to a single readable column on mobile");
assert.ok(!home.includes("TaskAdaptiveNavigation"), "Today does not repeat the task-switcher beneath the caregiver-first entry surface");
assert.ok(!more.includes("HistoryDrawer") && !more.includes("Recent care history"), "More does not duplicate core care browsing");
assert.ok(addUpdate.includes('href="/workspace/documents"'), "document upload remains discoverable from Add an update");
assert.ok(addUpdate.includes("Upload a medical document"), "medical document upload is a visible Add an update action");
assert.match(addUpdate, /useState<CaptureMode \| null>\("update"\)/, "Daily Care opens the natural-language update path immediately without an extra workflow-selection step");
assert.match(addUpdate, /captureMode === "update" \? "Describe what happened" : "What would you like to add\?"/, "the Daily Care heading must describe the active task instead of asking the caregiver to choose again");
assert.match(addUpdate, /visibleCaptureOptions\.length > 1 && <Button variant="secondary" onClick=\{returnToChoices\}>Other ways to add<\/Button>/, "the back-to-choices control must disappear when adaptation leaves no real alternative");
assert.match(addUpdate, /Write what you noticed or what happened\. You do not need to choose a category\./, "the Daily Care introduction must remove unnecessary category-selection language");
assert.match(addUpdate, /NaturalLanguageDailyUpdate adaptationVersion=\{profileVersion\}/, "the default capture path uses the existing durable natural-language update workflow");
assert.match(addUpdate, /className="daily-care-supporting-tools"/, "secondary care tools must be grouped behind a clear disclosure");
assert.match(addUpdate, /supportingToolsOpen && \(/, "secondary care tools must mount only when the caregiver opens the disclosure");
assert.ok(addUpdate.indexOf("supportingToolsOpen && (") < addUpdate.indexOf("<CareResponsibilitiesPanel />") && addUpdate.indexOf("supportingToolsOpen && (") < addUpdate.indexOf("<DailyCareRecentDocuments />"), "background responsibility and document queries must not run on the primary capture path");
assert.match(addUpdate, /You do not need to complete them to add a care update/, "secondary care tools must not look like required steps in the capture workflow");
assert.ok(!navigation.toLowerCase().includes("community"), "the disabled Community feature remains absent from navigation");

console.log("Caregiver information architecture contract checks passed.");
