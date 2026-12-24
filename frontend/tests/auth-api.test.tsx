import assert from "node:assert/strict";
import { test } from "node:test";
import { authRequest, AuthApiError } from "../lib/auth-api";

async function withApi(fetchImplementation: typeof fetch, run: () => Promise<void>) {
  const previousBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  const previousFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test/";
  globalThis.fetch = fetchImplementation;
  try { await run(); } finally {
    globalThis.fetch = previousFetch;
    if (previousBaseUrl === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousBaseUrl;
  }
}

test("login sends credentialed same-site request with the backend request marker", async () => {
  await withApi(async (url, options) => {
    assert.equal(String(url), "https://api.example.test/api/auth/login");
    assert.equal(options?.method, "POST");
    assert.equal(options?.credentials, "include");
    assert.equal(options?.cache, "no-store");
    assert.equal(new Headers(options?.headers).get("X-Requested-With"), "certification-hub");
    assert.deepEqual(JSON.parse(String(options?.body)), { email: "user@example.test", password: "example-password" });
    return Response.json({ csrfToken: "opaque-token" });
  }, async () => {
    const result = await authRequest("/api/auth/login", { email: "user@example.test", password: "example-password" });
    assert.equal(result.csrfToken, "opaque-token");
  });
});

test("authentication errors preserve HTTP status and backend message", async () => {
  await withApi(async () => Response.json({ message: "Invalid or expired token" }, { status: 400 }), async () => {
    await assert.rejects(authRequest("/api/auth/verify-email", { token: "invalid" }), (error) => {
      assert.ok(error instanceof AuthApiError);
      assert.equal(error.status, 400);
      assert.equal(error.message, "Invalid or expired token");
      return true;
    });
  });
});

test("authentication helper rejects endpoints outside the explicit allowlist", async () => {
  await withApi(async () => assert.fail("A request must not be made"), async () => {
    await assert.rejects(authRequest("/api/admin/imports", {}), AuthApiError);
  });
});

test("registration and logout use fixed endpoints and logout sends the session CSRF token", async () => {
  let calls = 0;
  await withApi(async (url, options) => {
    calls++;
    assert.equal(options?.credentials, "include");
    assert.equal(new Headers(options?.headers).get("X-Requested-With"), "certification-hub");
    if (calls === 1) {
      assert.equal(String(url), "https://api.example.test/api/auth/register");
      return Response.json({ message: "If eligible, you will receive an email." });
    }
    assert.equal(String(url), "https://api.example.test/api/auth/logout");
    assert.equal(new Headers(options?.headers).get("X-CSRF-Token"), "session-csrf");
    return Response.json({ message: "Logged out" });
  }, async () => {
    await authRequest("/api/auth/register", {
      email: "user@example.test",
      displayName: "User",
      password: "example-password",
    });
    await authRequest("/api/auth/logout", {}, "session-csrf");
  });
  assert.equal(calls, 2);
});
