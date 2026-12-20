import { NextResponse } from "next/server";
import { getBackendOrigin } from "@/lib/backend-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


async function proxySituation(request: Request): Promise<Response> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.toLowerCase().startsWith("bearer ")) {
    return NextResponse.json(
      { detail: "Your access to SolenOS could not be confirmed. Refresh the page and try again." },
      { status: 401 },
    );
  }

  let target: URL;
  try {
    const incoming = new URL(request.url);
    target = new URL(`/api/situation${incoming.search}`, getBackendOrigin());
  } catch (error) {
    return NextResponse.json(
      { detail: "The care service is not available right now. No update was sent. Try again later." },
      { status: 503 },
    );
  }

  const headers = new Headers({
    Authorization: authorization,
    Accept: request.headers.get("accept") || "application/json",
  });
  // Forward only the request context required for backend HttpOnly-cookie
  // authentication. The cookie is host-only at the browser and never exposed
  // to JavaScript; this server route relays it to the canonical API.
  const cookie = request.headers.get("cookie");
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  if (fetchSite) headers.set("Sec-Fetch-Site", fetchSite);
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
    const responseHeaders = new Headers();
    const upstreamContentType = upstream.headers.get("content-type");
    const disposition = upstream.headers.get("content-disposition");
    if (upstreamContentType) responseHeaders.set("content-type", upstreamContentType);
    if (disposition) responseHeaders.set("content-disposition", disposition);
    responseHeaders.set("cache-control", "no-store");
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { detail: "The SolenOS backend could not be reached. No successful save is claimed." },
      { status: 502 },
    );
  }
}

export async function GET(request: Request) {
  return proxySituation(request);
}

export async function POST(request: Request) {
  return proxySituation(request);
}

export async function PATCH(request: Request) {
  return proxySituation(request);
}
