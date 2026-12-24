export class AuthApiError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = "AuthApiError";
  }
}

const allowedPaths = new Set([
  "/api/auth/register",
  "/api/auth/resend-verification",
  "/api/auth/login",
  "/api/auth/verify-email",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/logout",
]);

export async function authRequest(
  path: string,
  body: Record<string, string>,
  csrfToken?: string,
): Promise<{ message?: string; csrfToken?: string }> {
  if (!allowedPaths.has(path)) throw new AuthApiError("Endpoint d’authentification invalide.");

  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) throw new AuthApiError("L’URL de l’API n’est pas configurée.");

  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new AuthApiError("L’URL de l’API est invalide.");
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new AuthApiError("L’URL de l’API est invalide.");
  }

  const url = new URL(path, base.origin);
  if (url.origin !== base.origin) throw new AuthApiError("Endpoint d’API invalide.");

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "X-Requested-With": "certification-hub",
          ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthApiError("Impossible de joindre le serveur. Réessayez plus tard.");
  }

  const payload = await response.json().catch(() => null) as unknown;
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null
      && "message" in payload && typeof payload.message === "string"
      ? payload.message
      : "La demande n’a pas pu être traitée.";
    throw new AuthApiError(message, response.status);
  }
  return typeof payload === "object" && payload !== null
    ? payload as { message?: string }
    : {};
}
