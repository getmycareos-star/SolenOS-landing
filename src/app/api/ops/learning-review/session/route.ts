import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getBackendOrigin } from "@/lib/backend-origin";
import { learningReviewConsoleAvailable } from "@/lib/ops-console/learning-review-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "solenos_learning_reviewer_session";
const COOKIE_PATH = "/api/ops/learning-review";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return origin === new URL(request.url).origin && (!fetchSite || fetchSite === "same-origin");
}

export async function POST(request: Request) {
  if (!learningReviewConsoleAvailable(request)) return NextResponse.json({ detail: "Reviewer console is disabled in this deployment." }, { status: 404 });
  if (!sameOrigin(request)) {
    return NextResponse.json({ detail: "Cross-origin reviewer login is not allowed." }, { status: 403 });
  }
  let body: { token?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid login request." }, { status: 400 });
  }
  if (typeof body.token !== "string" || body.token.length < 32 || body.token.length > 512) {
    return NextResponse.json({ detail: "Enter a valid reviewer credential." }, { status: 400 });
  }
  try {
    const upstream = await fetch(new URL("/api/v1/learning/reviewer/aggregates", getBackendOrigin()), {
      method: "GET",
      headers: { "X-SolenOS-Learning-Reviewer-Token": body.token, Accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: upstream.status === 401 || upstream.status === 403 ? "Reviewer credential was rejected." : "Reviewer service is unavailable." },
        { status: upstream.status === 401 || upstream.status === 403 ? upstream.status : 503 },
      );
    }
    const jar = await cookies();
    jar.set(COOKIE, body.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: COOKIE_PATH,
      maxAge: 60 * 60 * 8,
    });
    return NextResponse.json({ authenticated: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ detail: "Reviewer service could not be reached." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!learningReviewConsoleAvailable(request)) return NextResponse.json({ detail: "Reviewer console is disabled in this deployment." }, { status: 404 });
  if (!sameOrigin(request)) {
    return NextResponse.json({ detail: "Cross-origin logout is not allowed." }, { status: 403 });
  }
  const jar = await cookies();
  jar.set(COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: COOKIE_PATH,
    maxAge: 0,
  });
  return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
}
