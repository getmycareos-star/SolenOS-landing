import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const component = read("src/components/app-shell/TaskAdaptiveNavigation.tsx");
const home = read("src/app/workspace/page.tsx");
const quickUpdate = read("src/app/workspace/daily-care/page.tsx");
const evidence = read("src/app/workspace/care-continuity/clarification/page.tsx");
const appointment = read("src/app/workspace/appointments/page.tsx");
const handoff = read("src/app/workspace/handoffs/page.tsx");

for (const route of [
  "/workspace/daily-care",
  "/workspace/care-continuity/clarification",
  "/workspace/appointments",
  "/workspace/handoffs",
]) {
  assert.ok(component.includes(`href: "${route}"`), `task route must target the existing workflow: ${route}`);
}
assert.match(home, /TaskAdaptiveNavigation variant="launch"/);
assert.match(quickUpdate, /TaskAdaptiveNavigation activeTask="quick-update" variant="switch"/);
assert.match(evidence, /TaskAdaptiveNavigation activeTask="evidence" variant="switch"/);
assert.match(appointment, /TaskAdaptiveNavigation activeTask="appointment" variant="switch"/);
assert.match(handoff, /TaskAdaptiveNavigation activeTask="handoff" variant="switch"/);
assert.match(component, /aria-current=\{isCurrent \? "page" : undefined\}/);
assert.match(component, /Choose what you need right now/);
assert.doesNotMatch(component, /localStorage|sessionStorage|lastSeen|lastActive|inactivity|idleTime|capacity|emotional|burden|engagementScore/i,
  "task navigation must not infer caregiver capacity, willingness or emotional state");
assert.doesNotMatch(component, /useCaregiverAdaptationPolicy|useAdaptationPolicy/);
assert.match(component, /The Living Care Record and its evidence remain the source of truth/);
console.log("Task-adaptive navigation contract checks passed.");
