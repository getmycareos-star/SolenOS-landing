/**
 * verify-ops-console.mts — smoke checks for Ops Console contracts.
 */

import "./_verify-env.mts";
import fs from "node:fs";
import path from "node:path";

import {
  assertMetricsAccess,
  assertOpsAccess,
  insertSolenEvent,
  isOpsEventName,
  OPS_EVENT_NAMES,
  resetSolenEventsMemoryForTests,
  getMemorySolenEvents,
} from "../src/lib/ops-console";
import { OPS_CONSOLE } from "../src/lib/solenos-layers/architecture-map";
import { learningReviewConsoleAvailable } from "../src/lib/ops-console/learning-review-access";

const root = process.cwd();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main(): Promise<void> {
  assert(OPS_CONSOLE.notANewPillar === true, "Ops Console is not a product pillar");
  assert(OPS_CONSOLE.status === "PARTIAL", "durable Ops Console telemetry is not verified");
  assert(OPS_CONSOLE.clientIngestion.includes("DISABLED"), "browser telemetry must remain disabled");
  assert(!fs.existsSync(path.join(root, "src/app/api/track/route.ts")), "no unsupported browser telemetry route");
  const clientTelemetry = fs.readFileSync(path.join(root, "src/lib/trackEvent.ts"), "utf8");
  assert(clientTelemetry.includes("Intentionally no network request"), "browser telemetry must remain disabled until a scoped backend endpoint exists");
  assert(fs.existsSync(path.join(root, "db/migrations/075_solen_ops_events.sql")), "durable Ops Console events migration");
  assert(fs.existsSync(path.join(root, "src/app/ops/page.tsx")), "ops page");
  assert(fs.existsSync(path.join(root, "src/app/metrics/page.tsx")), "metrics page");
  assert(fs.existsSync(path.join(root, "public/robots.txt")), "robots.txt");
  const robots = fs.readFileSync(path.join(root, "public/robots.txt"), "utf8");
  assert(robots.includes("Disallow: /ops"), "robots disallow ops");
  assert(robots.includes("Disallow: /metrics"), "robots disallow metrics");

  assert(isOpsEventName("care_record_viewed"), "continuity event registered");
  assert(OPS_EVENT_NAMES.includes("return_visit"), "return_visit required");

  const previousNodeEnvForPersistence = process.env.NODE_ENV;
  const previousDatabaseUrlForPersistence = process.env.DATABASE_URL;
  process.env.NODE_ENV = "production";
  delete process.env.DATABASE_URL;
  resetSolenEventsMemoryForTests();
  const productionWithoutDatabase = await insertSolenEvent({
    user_id: "verify_user",
    event_name: "page_view",
    session_id: "verify_production_session",
    metadata: {},
  });
  assert(productionWithoutDatabase.success === false && productionWithoutDatabase.persistence_status === "not_persisted", "production ops telemetry must fail closed without PostgreSQL");
  assert(getMemorySolenEvents().length === 0, "production ops telemetry must never fall back to process memory");
  if (previousNodeEnvForPersistence === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnvForPersistence;
  if (previousDatabaseUrlForPersistence === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrlForPersistence;

  resetSolenEventsMemoryForTests();
  await insertSolenEvent({
    user_id: "verify_user",
    event_name: "page_view",
    session_id: "verify_session",
    metadata: { page: "/welcome" },
  });
  assert(getMemorySolenEvents().length === 1, "memory insert works without DATABASE_URL");

  const prevOps = process.env.OPS_SECRET;
  const prevMet = process.env.METRICS_SECRET;
  process.env.OPS_SECRET = "a".repeat(32);
  process.env.METRICS_SECRET = "b".repeat(32);
  assert(assertOpsAccess("a".repeat(32)), "ops key match");
  assert(!assertOpsAccess("wrong"), "ops key reject");
  assert(assertMetricsAccess("b".repeat(32)), "metrics key match");
  assert(!assertMetricsAccess("a".repeat(32)), "metrics key isolation");
  process.env.OPS_SECRET = prevOps;
  process.env.METRICS_SECRET = prevMet;

  const previousContext = process.env.CONTEXT;
  const previousConsoleEnabled = process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.CONTEXT = "deploy-preview";
  process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED = "true";
  assert(!learningReviewConsoleAvailable(new Request("https://deploy-preview--solenos.netlify.app/api/ops/learning-review/aggregates")), "deploy previews must not expose reviewer console APIs");
  process.env.CONTEXT = "production";
  process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED = "false";
  assert(!learningReviewConsoleAvailable(new Request("https://solenosai.netlify.app/api/ops/learning-review/aggregates")), "reviewer console is disabled by default in production");
  process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED = "true";
  assert(learningReviewConsoleAvailable(new Request("https://solenosai.netlify.app/api/ops/learning-review/aggregates")), "explicit production enablement permits reviewer console");
  if (previousContext === undefined) delete process.env.CONTEXT;
  else process.env.CONTEXT = previousContext;
  if (previousConsoleEnabled === undefined) delete process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED;
  else process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED = previousConsoleEnabled;
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;

  const loginRoute = fs.readFileSync(path.join(root, "src/app/api/ops/learning-review/session/route.ts"), "utf8");
  const proxyRoute = fs.readFileSync(path.join(root, "src/app/api/ops/learning-review/[...resource]/route.ts"), "utf8");
  const reviewPage = fs.readFileSync(path.join(root, "src/app/ops/learning-review/page.tsx"), "utf8");
  assert(loginRoute.includes("httpOnly: true") && loginRoute.includes('sameSite: "strict"'), "reviewer session must be HttpOnly and SameSite strict");
  assert(loginRoute.includes("sameOrigin(request)") && loginRoute.includes("learningReviewConsoleAvailable(request)"), "reviewer login must enforce origin and deployment gates");
  assert(proxyRoute.includes("const token = jar.get(COOKIE)?.value"), "reviewer credential must be read only server-side");
  assert(proxyRoute.includes("function allowed") && proxyRoute.includes("sameOrigin(request)"), "reviewer proxy must enforce endpoint allowlist and CSRF origin checks");
  assert(proxyRoute.includes('"decisions"') && proxyRoute.includes("/api/v1/learning/decisions/"), "decision API must be explicitly allowlisted and routed to the governed backend");
  assert(proxyRoute.includes('["aggregate", "decisions/assess"]'), "legacy direct proposal creation must not be exposed through the reviewer proxy");
  assert(proxyRoute.includes("execution-plan") && proxyRoute.includes("release-approval") && proxyRoute.includes("rollback"), "implementation, release and rollback routes must be explicitly allowlisted");
  assert(proxyRoute.includes('"profile"') && loginRoute.includes("/api/v1/learning/reviewer/profile"), "reviewer profile must be verified server-side");
  assert(reviewPage.includes('reviewerRole === "reviewer" || reviewerRole === "admin"'), "read-only reviewers must not see mutation controls");
  assert(!reviewPage.includes("localStorage") && !reviewPage.includes("sessionStorage") && !reviewPage.includes("NEXT_PUBLIC_"), "reviewer token must not enter browser storage or public env");
  assert(reviewPage.includes("Submit verification") && reviewPage.includes("Recompute aggregates"), "reviewer console must expose guarded review operations");
  assert(reviewPage.includes("Accept priority") && reviewPage.includes("Create controlled proposal") && reviewPage.includes("decisions/assess"), "reviewer console must expose decision assessment, disposition and proposal conversion");
  assert(reviewPage.includes("Matched task failure rate") && reviewPage.includes("A matched, privacy-thresholded task denominator is unavailable"), "decision cards must show measured task denominators or explicitly withhold failure rates");
  assert(reviewPage.includes("Median task elapsed time") && reviewPage.includes("not active caregiver effort"), "reviewer console must label elapsed time as a wall-clock proxy, not caregiver effort");
  assert(reviewPage.includes("Create execution plan") && reviewPage.includes("Record implementation evidence") && reviewPage.includes("Authorize release") && reviewPage.includes("Verify rollback"), "reviewer console must expose the gated implementation, release and rollback lifecycle");
  assert(proxyRoute.includes("decisions/memory") && reviewPage.includes("Improvement memory"), "reviewer console must expose prior intervention outcome memory");
  assert(!reviewPage.includes("async function createImprovement") && reviewPage.includes("createDecisionProposal") && reviewPage.includes("/decisions/"), "production proposals must originate from accepted evidence-ranked decisions");
  assert(reviewPage.includes("success_criteria") && reviewPage.includes("baseline_metrics") && reviewPage.includes("stop_conditions"), "decision-derived proposals must capture measurable outcomes and guardrails");
  assert(reviewPage.includes('autoComplete="off"'), "reviewer credentials must not be offered as reusable browser passwords");

  console.log("verify:ops-console OK");
}

void main();
