import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ResendVerificationForm, requestVerificationEmail } from "../app/components/AuthForms";
import LoginPage from "../app/login/page";
import ResendVerificationPage from "../app/resend-verification/page";
import { authRequest, AuthApiError } from "../lib/auth-api";
import { safeLoginDestination } from "../lib/auth-redirect";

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

test("login destination accepts only safe same-origin paths", () => {
  assert.equal(safeLoginDestination("/admin/question-builder"), "/admin/question-builder");
  assert.equal(safeLoginDestination("/admin/question-builder?tab=drafts#latest"), "/admin/question-builder?tab=drafts#latest");
  for (const destination of [
    undefined,
    ["//attacker.example"],
    "https://attacker.example",
    "//attacker.example",
    "/\\attacker.example",
    "/%2f%2fattacker.example",
    "/%zz",
    "/login",
  ]) {
    assert.equal(safeLoginDestination(destination), "/");
  }
});

test("login page passes a validated requested destination to the login form", async () => {
  const page = await LoginPage({ searchParams: Promise.resolve({ returnTo: "/admin/question-builder" }) }) as unknown as {
    props: { children: Array<{ props?: { returnTo?: string } }> };
  };
  const form = page.props.children.find((child) => child?.props?.returnTo !== undefined);
  assert.equal(form?.props?.returnTo, "/admin/question-builder");

  const unsafePage = await LoginPage({ searchParams: Promise.resolve({ returnTo: "https://attacker.example" }) }) as unknown as {
    props: { children: Array<{ props?: { returnTo?: string } }> };
  };
  const unsafeForm = unsafePage.props.children.find((child) => child?.props?.returnTo !== undefined);
  assert.equal(unsafeForm?.props?.returnTo, "/");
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

test("login links to the dedicated resend form with accessible email and loading controls", async () => {
  const page = await LoginPage({ searchParams: Promise.resolve({}) }) as unknown as {
    props: { children: Array<{ type?: unknown; props?: { children?: { props?: { href?: string } } } }> };
  };
  assert.ok(!page.props.children.some((child) => child?.type === ResendVerificationForm));
  const resendPage = ResendVerificationPage() as { props: { children: Array<{ type?: unknown }> } };
  assert.ok(resendPage.props.children.some((child) => child?.type === ResendVerificationForm));
  const link = page.props.children.find((child) => child?.props?.children?.props?.href === "/resend-verification");
  assert.ok(link);
  const markup = renderToStaticMarkup(<ResendVerificationForm />);
  assert.match(markup, /Renvoyer l’email de vérification/);
  assert.match(markup, /type="email"/);
  assert.match(markup, /required=""/);
  assert.match(markup, /aria-busy="false"/);
});

test("verification resend submits only the email and always shows a generic confirmation", async () => {
  await withApi(async (url, options) => {
    assert.equal(String(url), "https://api.example.test/api/auth/resend-verification");
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("X-Requested-With"), "certification-hub");
    assert.deepEqual(JSON.parse(String(options?.body)), { email: "pending@example.test" });
    return Response.json({ message: "Different server response" });
  }, async () => {
    assert.equal(
      await requestVerificationEmail("pending@example.test"),
      "Si un compte peut recevoir un email de vérification, un message sera envoyé.",
    );
  });
});

test("verification resend surfaces request failures", async () => {
  await withApi(async () => Response.json({ message: "Service unavailable" }, { status: 503 }), async () => {
    await assert.rejects(requestVerificationEmail("user@example.test"), (error) => {
      assert.ok(error instanceof AuthApiError);
      assert.equal(error.status, 503);
      assert.equal(error.message, "Service unavailable");
      return true;
    });
  });
});
