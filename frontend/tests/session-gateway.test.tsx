import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/gateway/[...segments]/route";
import { checkBuilderAccess } from "../lib/builder-access";

test("cross-host login retains host-only HttpOnly cookies for SSR and backend authorization", async () => {
  const previousBackend = process.env.API_SERVER_BASE_URL;
  const previousFetch = globalThis.fetch;
  process.env.API_SERVER_BASE_URL = "https://api.example.test";
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://api.example.test/api/auth/login");
      assert.equal(new Headers(init?.headers).get("origin"), "https://app.example.test");
      const headers = new Headers();
      headers.append("set-cookie", "ch_session=opaque; Path=/; HttpOnly; Secure; SameSite=Lax");
      headers.append("set-cookie", "ch_csrf=csrf; Path=/; HttpOnly; Secure; SameSite=Lax");
      return Response.json({ csrfToken: "csrf" }, { headers });
    };
    const login = await POST(new NextRequest("https://app.example.test/api/gateway/auth/login", {
      method: "POST",
      headers: { host: "app.example.test", origin: "https://app.example.test", "content-type": "application/json" },
      body: "{}",
    }), { params: Promise.resolve({ segments: ["auth", "login"] }) });
    assert.deepEqual(login.headers.getSetCookie(), [
      "ch_session=opaque; Path=/; HttpOnly; Secure; SameSite=Lax",
      "ch_csrf=csrf; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);

    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://api.example.test/api/auth/me");
      assert.match(new Headers(init?.headers).get("cookie") ?? "", /ch_session=opaque/);
      return Response.json({ permissions: ["content:edit"], csrfToken: "csrf" });
    };
    const me = await GET(new NextRequest("https://app.example.test/api/gateway/auth/me", {
      headers: { host: "app.example.test", cookie: "ch_session=opaque; ch_csrf=csrf" },
    }), { params: Promise.resolve({ segments: ["auth", "me"] }) });
    assert.equal(me.status, 200);
    assert.equal(await checkBuilderAccess("opaque"), "allowed");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousBackend === undefined) delete process.env.API_SERVER_BASE_URL;
    else process.env.API_SERVER_BASE_URL = previousBackend;
  }
});

test("SSR distinguishes missing and invalid sessions, forbidden users and backend errors", async () => {
  const previousBackend = process.env.API_SERVER_BASE_URL;
  const previousFetch = globalThis.fetch;
  process.env.API_SERVER_BASE_URL = "https://api.example.test";
  try {
    globalThis.fetch = async () => assert.fail("Missing cookie must not call backend");
    assert.equal(await checkBuilderAccess(undefined), "login");
    for (const [status, expected] of [[401, "login"], [403, "denied"]] as const) {
      globalThis.fetch = async () => new Response(null, { status });
      assert.equal(await checkBuilderAccess("opaque"), expected);
    }
    globalThis.fetch = async () => Response.json({ permissions: ["account:read"] });
    assert.equal(await checkBuilderAccess("opaque"), "denied");
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(checkBuilderAccess("opaque"), /Unable to verify/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousBackend === undefined) delete process.env.API_SERVER_BASE_URL;
    else process.env.API_SERVER_BASE_URL = previousBackend;
  }
});

test("gateway rejects cross-origin requests, arbitrary endpoints and unconfigured backends", async () => {
  const previousBackend = process.env.API_SERVER_BASE_URL;
  const previousAdmin = process.env.ADMIN_API_BASE_URL;
  delete process.env.API_SERVER_BASE_URL;
  delete process.env.ADMIN_API_BASE_URL;
  try {
    const context = { params: Promise.resolve({ segments: ["auth", "login"] }) };
    const request = (origin: string) => new NextRequest("https://app.example.test/api/gateway/auth/login", {
      method: "POST", headers: { host: "app.example.test", origin }, body: "{}",
    });
    assert.equal((await POST(request("https://attacker.example"), context)).status, 403);
    assert.equal((await POST(request("https://app.example.test"), context)).status, 503);
    assert.equal((await GET(new NextRequest("https://app.example.test/api/gateway/admin/users", {
      headers: { host: "app.example.test" },
    }), { params: Promise.resolve({ segments: ["admin", "users"] }) })).status, 404);
  } finally {
    if (previousBackend === undefined) delete process.env.API_SERVER_BASE_URL;
    else process.env.API_SERVER_BASE_URL = previousBackend;
    if (previousAdmin === undefined) delete process.env.ADMIN_API_BASE_URL;
    else process.env.ADMIN_API_BASE_URL = previousAdmin;
  }
});
