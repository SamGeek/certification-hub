import { NextRequest } from "next/server";

type RouteContext = { params: Promise<{ segments: string[] }> };

function isLoopbackHost(host: string | null): boolean {
  return Boolean(host && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host));
}

function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const isRead = request.method === "GET" || request.method === "HEAD";
  const host = request.headers.get("host");
  const expectedOrigin = `${new URL(request.url).protocol}//${host}`;
  return (isRead && !origin || origin === expectedOrigin)
    && (!fetchSite || fetchSite === "same-origin");
}

function localConfiguration() {
  const backend = process.env.ADMIN_API_BASE_URL ?? "http://127.0.0.1:3000";
  if (process.env.NODE_ENV !== "development") {
    return null;
  }

  try {
    const url = new URL(backend);
    // "backend" is the fixed Docker Compose service name, not a user-controlled host.
    const allowedHosts = ["localhost", "127.0.0.1", "::1", "backend"];
    if (
      url.protocol !== "http:"
      || !allowedHosts.includes(url.hostname)
      || url.username
      || url.password
    ) {
      return null;
    }
    return { backend: url };
  } catch {
    return null;
  }
}

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const config = localConfiguration();
  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (
    !config
    || !isLoopbackHost(host)
    || (forwardedHost !== null && !isLoopbackHost(forwardedHost))
    || !isSameOriginRequest(request)
  ) {
    return Response.json({ message: "Import local indisponible : utilisez l’adresse localhost du frontend en mode développement et configurez ADMIN_API_BASE_URL vers le backend local." }, { status: 404 });
  }

  const { segments } = await context.params;
  if (
    segments.length === 0
    || segments.length > 4
    || segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))
  ) {
    return Response.json({ message: "Invalid administration endpoint" }, { status: 404 });
  }

  const target = new URL(
    `/api/admin/imports/${segments.map(encodeURIComponent).join("/")}${new URL(request.url).search}`,
    config.backend,
  );
  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const csrf = request.headers.get("x-csrf-token");
  if (csrf) headers.set("x-csrf-token", csrf);
  headers.set("x-requested-with", "certification-hub");
  const origin = request.headers.get("origin");
  if (origin) headers.set("origin", origin);
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const contentLength = request.headers.get("content-length");
  if (contentLength) headers.set("content-length", contentLength);

  try {
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : request.body,
      cache: "no-store",
      redirect: "manual",
      ...(request.method === "GET" ? {} : { duplex: "half" }),
    } as RequestInit);
    const responseHeaders = new Headers({
      "cache-control": "no-store",
      "content-type": response.headers.get("content-type") ?? "application/json",
    });
    return new Response(response.body, {
      status: response.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json({ message: "The local import API could not be reached" }, { status: 502 });
  }
}

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}
