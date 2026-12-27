import { NextRequest } from "next/server";

type RouteContext = { params: Promise<{ segments: string[] }> };

const authPosts = new Set(["register", "resend-verification", "login", "verify-email", "forgot-password", "reset-password", "logout"]);

function allowed(method: string, segments: string[]): boolean {
  const path = segments.join("/");
  if (method === "GET" && path === "auth/me") return true;
  if (method === "POST" && segments.length === 2 && segments[0] === "auth" && authPosts.has(segments[1])) return true;
  if (path === "admin/providers") return method === "GET" || method === "POST";
  if (path === "admin/certifications/catalogue-settings") return method === "GET" || method === "PATCH";
  if (/^admin\/certifications\/by-slug\/[a-z0-9-]+$/.test(path)) return method === "GET";
  if (path === "certifications") return method === "POST";
  return method === "PATCH" && /^certifications\/[0-9a-f-]+(?:\/publication)?$/i.test(path);
}

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host");
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!host || (forwardedHost !== null && forwardedHost !== host)
    || (origin && origin !== new URL(request.url).origin)
    || (request.method !== "GET" && !origin)
    || (fetchSite && fetchSite !== "same-origin")) {
    return Response.json({ message: "Invalid request origin" }, { status: 403 });
  }
  const { segments } = await context.params;
  if (segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment)) || !allowed(request.method, segments)) {
    return Response.json({ message: "Invalid endpoint" }, { status: 404 });
  }
  const backend = process.env.API_SERVER_BASE_URL ?? process.env.ADMIN_API_BASE_URL;
  let base: URL;
  try {
    if (!backend) throw new Error();
    base = new URL(backend);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash
      || (base.protocol === "http:" && !["localhost", "127.0.0.1", "::1", "[::1]", "backend"].includes(base.hostname))
      || (process.env.NODE_ENV === "production" && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(base.hostname))) throw new Error();
  } catch {
    return Response.json({ message: "Backend API is not configured" }, { status: 503 });
  }
  const target = new URL(`/api/${segments.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, base);
  const headers = new Headers();
  for (const name of ["cookie", "x-csrf-token", "content-type", "origin"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("x-requested-with", "certification-hub");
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
    if (pathSetsCookies(segments, request.method)) {
      for (const cookie of response.headers.getSetCookie()) {
        if (/^ch_(?:session|csrf)=/i.test(cookie) && !/;\s*domain\s*=/i.test(cookie)) {
          responseHeaders.append("set-cookie", cookie);
        }
      }
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    return Response.json({ message: "Backend API inaccessible" }, { status: 502 });
  }
}

function pathSetsCookies(segments: string[], method: string): boolean {
  return method === "POST" && segments[0] === "auth" && ["login", "logout"].includes(segments[1]);
}

export async function GET(request: NextRequest, context: RouteContext) { return proxy(request, context); }
export async function POST(request: NextRequest, context: RouteContext) { return proxy(request, context); }
export async function PATCH(request: NextRequest, context: RouteContext) { return proxy(request, context); }
