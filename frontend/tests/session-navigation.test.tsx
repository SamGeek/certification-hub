import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionNavigation } from "../app/components/SessionControls";
import { fetchNavigationSession, monitorNavigationSession, NavigationSession } from "../lib/session-navigation";

test("navigation only shows administration for content permissions and login for guests", () => {
  const render = (session: NavigationSession | null | undefined) =>
    renderToStaticMarkup(<SessionNavigation session={session} message="" logout={() => {}} />);
  assert.match(render(null), /Connexion/);
  assert.doesNotMatch(render(undefined), /Connexion|Administration/);
  const user = render({ email: "user@example.test", permissions: ["account:read"] });
  assert.match(user, /user@example.test/);
  assert.match(user, /Déconnexion/);
  assert.doesNotMatch(user, /Connexion|Administration/);
  for (const permissions of [["content:edit"], ["account:read", "content:edit", "admin:access"]]) {
    const markup = render({ email: "editor@example.test", permissions });
    assert.match(markup, /Administration/);
    assert.doesNotMatch(markup, /Connexion/);
  }
});

test("session lookup handles expiry, missing CSRF, and failures without granting permissions", async () => {
  const previousFetch = globalThis.fetch;
  const previousBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.example.test/api/auth/me");
      assert.equal(init?.credentials, "include");
      assert.equal(init?.cache, "no-store");
      return Response.json({ email: "user@example.test", permissions: ["account:read", 42] });
    };
    assert.deepEqual(await fetchNavigationSession(), {
      email: "user@example.test", csrfToken: undefined, permissions: ["account:read"],
    });
    globalThis.fetch = async () => new Response(null, { status: 401 });
    assert.equal(await fetchNavigationSession(), null);
    globalThis.fetch = async () => new Response(null, { status: 503 });
    assert.equal(await fetchNavigationSession(), undefined);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousBase;
  }
});

test("session monitor refreshes on auth, focus, visibility, cross-tab changes and polling, ignoring stale responses", async () => {
  const previousFetch = globalThis.fetch;
  const previousBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
  const pending: Array<(response: Response) => void> = [];
  globalThis.fetch = () => new Promise<Response>((resolve) => pending.push(resolve));
  let interval: () => void = () => {};
  const browser = Object.assign(new EventTarget(), {
    setInterval: (callback: () => void) => { interval = callback; return 1; },
    clearInterval: () => {},
  });
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const states: Array<NavigationSession | null | undefined> = [];
  const stop = monitorNavigationSession((session) => states.push(session), browser as unknown as Window, page as unknown as Document);
  const flush = async () => { await new Promise((resolve) => setImmediate(resolve)); };
  try {
    browser.dispatchEvent(new Event("certification-hub:auth-changed"));
    pending[1](Response.json({ email: "new@example.test", permissions: ["content:edit"] }));
    await flush();
    pending[0](Response.json({ email: "old@example.test", permissions: [] }));
    await flush();
    assert.equal(states.length, 1);
    assert.equal(states[0]?.email, "new@example.test");
    browser.dispatchEvent(new Event("focus"));
    pending[2](new Response(null, { status: 401 }));
    await flush();
    assert.equal(states[1], null);
    page.dispatchEvent(new Event("visibilitychange"));
    browser.dispatchEvent(Object.assign(new Event("storage"), { key: "certification-hub:auth-changed" }));
    interval();
    assert.equal(pending.length, 6);
    pending[5](Response.json({ email: "editor@example.test", permissions: [] }));
    await flush();
    assert.deepEqual(states[2]?.permissions, []);
    stop();
    browser.dispatchEvent(new Event("focus"));
    assert.equal(pending.length, 6);
  } finally {
    stop();
    globalThis.fetch = previousFetch;
    if (previousBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousBase;
  }
});
