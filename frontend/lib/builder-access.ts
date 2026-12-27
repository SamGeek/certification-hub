export async function checkBuilderAccess(sessionCookie: string | undefined): Promise<"login" | "denied" | "allowed"> {
  if (!sessionCookie) return "login";
  const backend = process.env.API_SERVER_BASE_URL ?? process.env.ADMIN_API_BASE_URL;
  if (!backend) throw new Error("Backend API is not configured");
  const url = new URL("/api/auth/me", backend);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
    || (url.protocol === "http:" && !["localhost", "127.0.0.1", "::1", "[::1]", "backend"].includes(url.hostname))
    || (process.env.NODE_ENV === "production" && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname))) {
    throw new Error("Invalid backend configuration");
  }
  const response = await fetch(url, {
    headers: { cookie: `ch_session=${encodeURIComponent(sessionCookie)}` },
    cache: "no-store",
    redirect: "manual",
  });
  if (response.status === 401) return "login";
  if (response.status === 403) return "denied";
  if (!response.ok) throw new Error("Unable to verify session");
  const identity = await response.json() as { permissions?: unknown };
  return Array.isArray(identity.permissions) && identity.permissions.includes("content:edit") ? "allowed" : "denied";
}
