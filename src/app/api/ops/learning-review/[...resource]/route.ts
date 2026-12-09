import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getBackendOrigin } from "@/lib/backend-origin";
import { learningReviewConsoleAvailable } from "@/lib/ops-console/learning-review-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "solenos_learning_reviewer_session";
const ID = /^[A-Za-z0-9_-]{1,80}$/;

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return origin === new URL(request.url).origin && (!fetchSite || fetchSite === "same-origin");
}

function allowed(method: string, parts: string[]): boolean {
  const path = parts.join("/");
  if (method === "GET") {
    return ["profile", "aggregates", "improvements", "signals", "feedback", "decisions", "decisions/memory"].includes(path) ||
      (parts.length === 3 && parts[0] === "improvements" && ID.test(parts[1]) && parts[2] === "execution-plan");
  }
  if (method === "POST") return ["aggregate", "decisions/assess"].includes(path) ||
    (parts.length === 3 && parts[0] === "decisions" && ID.test(parts[1]) && parts[2] === "proposal") ||
    (parts.length === 3 && parts[0] === "improvements" && ID.test(parts[1]) &&
      ["execution-plan", "implementation", "release-approval"].includes(parts[2]));
  if (method === "PATCH") {
    return (
      (parts.length === 2 && ["feedback", "signals", "improvements", "decisions"].includes(parts[0]) && ID.test(parts[1])) ||
      (parts.length === 3 && parts[0] === "improvements" && ID.test(parts[1]) && parts[2] === "rollback") ||
      (parts.length === 3 && parts[0] === "improvements" && ID.test(parts[1]) && parts[2] === "design")
    );
  }
  return false;
}

async function proxy(request: Request, context: { params: Promise<{ resource: string[] }> }) {
  if (!learningReviewConsoleAvailable(request)) return NextResponse.json({ detail: "Reviewer console is disabled in this deployment." }, { status: 404 });
  if (request.method !== "GET" && !sameOrigin(request)) {
    return NextResponse.json({ detail: "Cross-origin reviewer actions are not allowed." }, { status: 403 });
  }
  const { resource } = await context.params;
  if (!Array.isArray(resource) || !allowed(request.method, resource)) {
    return NextResponse.json({ detail: "Reviewer endpoint is not available through this console." }, { status: 404 });
  }
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return NextResponse.json({ detail: "Reviewer session has expired." }, { status: 401 });

  try {
    const incoming = new URL(request.url);
    const decisionSuffix = resource.slice(1).map(encodeURIComponent).join("/");
    const upstreamPath = resource[0] === "decisions"
      ? `/api/v1/learning/decisions${decisionSuffix ? `/${decisionSuffix}` : ""}`
      : `/api/v1/learning/reviewer/${resource.map(encodeURIComponent).join("/")}`;
    const target = new URL(`${upstreamPath}${incoming.search}`, getBackendOrigin());
    const headers = new Headers({
      "X-SolenOS-Learning-Reviewer-Token": token,
      Accept: "application/json",
    });
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("Content-Type", contentType);
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const type = upstream.headers.get("content-type");
    if (type) responseHeaders.set("Content-Type", type);
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: responseHeaders });
  } catch {
    return NextResponse.json({ detail: "Reviewer service could not be reached." }, { status: 502 });
  }
}

export async function GET(request: Request, context: { params: Promise<{ resource: string[] }> }) {
  return proxy(request, context);
}
export async function POST(request: Request, context: { params: Promise<{ resource: string[] }> }) {
  return proxy(request, context);
}
export async function PATCH(request: Request, context: { params: Promise<{ resource: string[] }> }) {
  return proxy(request, context);
}
