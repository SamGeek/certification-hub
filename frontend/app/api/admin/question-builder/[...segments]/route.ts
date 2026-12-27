import { NextRequest } from "next/server";

type RouteContext = { params: Promise<{ segments: string[] }> };

function isLoopbackHost(host: string | null): boolean {
  return Boolean(host && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host));
}

function proxy(request: NextRequest, context: RouteContext): Promise<Response> | Response {
  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (!isLoopbackHost(host) || (forwardedHost !== null && !isLoopbackHost(forwardedHost))) {
    return Response.json({ message: "Question Builder local indisponible." }, { status: 404 });
  }
  if (process.env.NODE_ENV !== "development") {
    return Response.json({ message: "Question Builder réservé au développement." }, { status: 404 });
  }
  return context.params.then(async (params) => {
    const segments = params.segments;
    if (segments.length === 0 || segments.length > 5 || segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))) {
      return Response.json({ message: "Invalid administration endpoint" }, { status: 404 });
    }
    const backend = process.env.ADMIN_API_BASE_URL ?? "http://127.0.0.1:3000";
    let base: URL;
    try { base = new URL(backend); } catch { return Response.json({ message: "Invalid backend configuration" }, { status: 404 }); }
    if (base.protocol !== "http:" || !["localhost", "127.0.0.1", "::1", "backend"].includes(base.hostname)) {
      return Response.json({ message: "Invalid backend configuration" }, { status: 404 });
    }
    const origin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");
    if (origin && origin !== `${new URL(request.url).protocol}//${host}`) {
      return Response.json({ message: "Invalid origin" }, { status: 403 });
    }
    if (fetchSite && fetchSite !== "same-origin") {
      return Response.json({ message: "Invalid cross-origin request" }, { status: 403 });
    }
    const target = new URL(`/api/admin/question-builder/${segments.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, base);
    const headers = new Headers();
    for (const name of ["cookie", "x-csrf-token", "content-type", "content-length"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("x-requested-with", "certification-hub");
    try {
      const response = await fetch(target, {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        cache: "no-store",
        redirect: "manual",
        ...(["GET", "HEAD"].includes(request.method) ? {} : { duplex: "half" }),
      } as RequestInit);
      return new Response(response.body, {
        status: response.status,
        headers: new Headers({
          "cache-control": "no-store",
          "content-type": response.headers.get("content-type") ?? "application/json",
        }),
      });
    } catch {
      return Response.json({ message: "Question Builder API inaccessible" }, { status: 502 });
    }
  });
}

export async function GET(request: NextRequest, context: RouteContext) { return proxy(request, context); }
export async function POST(request: NextRequest, context: RouteContext) { return proxy(request, context); }
export async function PUT(request: NextRequest, context: RouteContext) { return proxy(request, context); }
export async function DELETE(request: NextRequest, context: RouteContext) { return proxy(request, context); }
