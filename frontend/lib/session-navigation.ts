export type NavigationSession = {
  email: string;
  csrfToken?: string;
  permissions: string[];
};

const authChanged = "certification-hub:auth-changed";

export function notifySessionChange() {
  window.dispatchEvent(new Event(authChanged));
  try {
    localStorage.setItem(authChanged, `${Date.now()}-${Math.random()}`);
  } catch {
    // Same-tab updates still work when storage is unavailable.
  }
}

export async function fetchNavigationSession(): Promise<NavigationSession | null | undefined> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) return undefined;
  try {
    const response = await fetch(new URL("/api/auth/me", baseUrl), {
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 401) return null;
    if (!response.ok) return undefined;
    const identity = await response.json() as Partial<NavigationSession> | null;
    if (!identity || typeof identity.email !== "string") return undefined;
    return {
      email: identity.email,
      csrfToken: typeof identity.csrfToken === "string" ? identity.csrfToken : undefined,
      permissions: Array.isArray(identity.permissions)
        ? identity.permissions.filter((permission): permission is string => typeof permission === "string")
        : [],
    };
  } catch {
    return undefined;
  }
}

export function monitorNavigationSession(
  update: (session: NavigationSession | null | undefined) => void,
  browser: Window = window,
  page: Document = document,
) {
  let active = true;
  let generation = 0;
  const refresh = () => {
    const current = ++generation;
    void fetchNavigationSession().then((session) => {
      if (active && current === generation) update(session);
    });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === authChanged) refresh();
  };
  const onVisibilityChange = () => {
    if (page.visibilityState === "visible") refresh();
  };
  refresh();
  browser.addEventListener(authChanged, refresh);
  browser.addEventListener("focus", refresh);
  browser.addEventListener("storage", onStorage);
  page.addEventListener("visibilitychange", onVisibilityChange);
  const timer = browser.setInterval(refresh, 30_000);
  return () => {
    active = false;
    browser.clearInterval(timer);
    browser.removeEventListener(authChanged, refresh);
    browser.removeEventListener("focus", refresh);
    browser.removeEventListener("storage", onStorage);
    page.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
