export type Provider = { id: string; code: string; name: string };
export const certificationCodePattern = String.raw`[A-Z0-9][A-Z0-9._\x2d]*`;
export type CertificationInput = {
  providerId: string;
  code: string;
  slug: string;
  name: string;
  description?: string;
  level?: string;
  freeQuestionQuota: number;
  completePriceMinor?: string;
  currency?: string;
};

const draftStorageKey = "certification-hub:pending-certification";
const attemptStorageKey = "certification-hub:certification-attempt";
const certificationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readPendingAttempt(storage?: Storage): CertificationInput | null {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(attemptStorageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const input = value as Record<string, unknown>;
    if (typeof input.providerId !== "string" || typeof input.code !== "string"
      || typeof input.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)
      || typeof input.name !== "string" || typeof input.freeQuestionQuota !== "number"
      || ["description", "level", "completePriceMinor", "currency"].some(
        (key) => input[key] !== undefined && typeof input[key] !== "string",
      )) return null;
    return input as CertificationInput;
  } catch {
    return null;
  }
}

export function savePendingAttempt(input: CertificationInput, storage?: Storage): boolean {
  try {
    (storage ?? window.sessionStorage).setItem(attemptStorageKey, JSON.stringify(input));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingAttempt(storage?: Storage): void {
  try { (storage ?? window.sessionStorage).removeItem(attemptStorageKey); } catch { /* Storage may be unavailable. */ }
}

export function readPendingDraft(storage?: Storage): string | null {
  try {
    const id = (storage ?? window.sessionStorage).getItem(draftStorageKey);
    return id && certificationIdPattern.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function savePendingDraft(id: string, storage?: Storage): boolean {
  try {
    (storage ?? window.sessionStorage).setItem(draftStorageKey, id);
    return true;
  } catch {
    return false;
  }
}

export function clearPendingDraft(storage?: Storage): void {
  try { (storage ?? window.sessionStorage).removeItem(draftStorageKey); } catch { /* Storage may be unavailable. */ }
}

export class AdminCertificationError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = "AdminCertificationError";
  }
}

function apiBase(): URL {
  const value = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!value) throw new AdminCertificationError("L’URL de l’API n’est pas configurée.");
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
    return url;
  } catch {
    throw new AdminCertificationError("L’URL de l’API est invalide.");
  }
}

async function request(path: string, method = "GET", body?: unknown): Promise<unknown> {
  const base = apiBase();
  const headers = new Headers();
  if (method !== "GET") {
    let session: Response;
    try {
      session = await fetch(new URL("/api/auth/me", base.origin), { credentials: "include", cache: "no-store" });
    } catch {
      throw new AdminCertificationError("Impossible de vérifier la session. Réessayez.", 0);
    }
    if (!session.ok) throw statusError(session.status);
    const identity = await session.json().catch(() => null) as { csrfToken?: unknown } | null;
    if (!identity || typeof identity.csrfToken !== "string" || !identity.csrfToken) {
      throw new AdminCertificationError("Session invalide : reconnectez-vous.", 401);
    }
    headers.set("X-CSRF-Token", identity.csrfToken);
    headers.set("X-Requested-With", "certification-hub");
    headers.set("content-type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(new URL(path, base.origin), {
      method, headers, credentials: "include", cache: "no-store",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new AdminCertificationError("Impossible de joindre le serveur.", 0);
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw statusError(response.status);
    const payload = await response.json().catch(() => null) as { message?: unknown } | null;
    const message = typeof payload?.message === "string" ? payload.message
      : Array.isArray(payload?.message) && payload.message.every((item: unknown) => typeof item === "string")
        ? payload.message.join(", ") : `La demande a échoué (${response.status}).`;
    throw new AdminCertificationError(message, response.status);
  }
  try {
    return await response.json() as unknown;
  } catch {
    throw new AdminCertificationError("Réponse invalide du serveur.", null);
  }
}

function statusError(status: number): AdminCertificationError {
  if (status === 401) return new AdminCertificationError("Session expirée ou invalide : reconnectez-vous.", status);
  if (status === 403) return new AdminCertificationError("Accès refusé, vérifiez vos permissions ou la configuration.", status);
  return new AdminCertificationError(`La demande a échoué (${status}).`, status);
}

function provider(value: unknown): Provider {
  if (typeof value !== "object" || value === null || !("id" in value) || !("code" in value) || !("name" in value)
    || typeof value.id !== "string" || !value.id || typeof value.code !== "string" || typeof value.name !== "string") {
    throw new AdminCertificationError("Réponse provider invalide.");
  }
  return { id: value.id, code: value.code, name: value.name };
}

export async function listProviders(): Promise<Provider[]> {
  const result = await request("/api/admin/providers");
  if (!Array.isArray(result)) throw new AdminCertificationError("Liste de providers invalide.");
  return result.map(provider);
}

export async function createProvider(code: string, name: string): Promise<Provider> {
  return provider(await request("/api/admin/providers", "POST", { code, name }));
}

export async function createCertification(input: CertificationInput): Promise<{ id: string }> {
  const result = await request("/api/certifications", "POST", input);
  if (typeof result !== "object" || result === null || !("id" in result) || typeof result.id !== "string" || !result.id) {
    throw new AdminCertificationError("Réponse de création invalide.");
  }
  return { id: result.id };
}

export type CatalogueSettings = { defaultPriceMinor: string | null; defaultCurrency: string | null };

export async function getCatalogueSettings(): Promise<CatalogueSettings> {
  const value = await request("/api/admin/certifications/catalogue-settings");
  if (typeof value !== "object" || value === null) throw new AdminCertificationError("Configuration tarifaire invalide.");
  const record = value as Record<string, unknown>;
  if ((record.defaultPriceMinor !== null && typeof record.defaultPriceMinor !== "string")
    || (record.defaultCurrency !== null && typeof record.defaultCurrency !== "string")) {
    throw new AdminCertificationError("Configuration tarifaire invalide.");
  }
  return {
    defaultPriceMinor: record.defaultPriceMinor as string | null,
    defaultCurrency: record.defaultCurrency as string | null,
  };
}

export async function updateCatalogueSettings(defaultPriceMinor: string | null, defaultCurrency: string | null): Promise<void> {
  await request("/api/admin/certifications/catalogue-settings", "PATCH", { defaultPriceMinor, defaultCurrency });
}

export type RecoverableCertification = {
  id: string; slug: string; code: string; name: string; providerId: string; status: string;
  description: string | null; level: string | null; freeQuestionQuota: number;
  completePriceMinor: string | null; currency: string | null; availabilityMode: string;
};

export type CertificationUpdate = {
  code: string; slug: string; name: string; description: string | null; level: string | null;
  freeQuestionQuota: number; completePriceMinor?: string | null; currency?: string | null; availabilityMode: string;
};

export async function updateCertification(id: string, input: CertificationUpdate): Promise<void> {
  if (!certificationIdPattern.test(id)) throw new AdminCertificationError("Identifiant de certification invalide.");
  await request(`/api/certifications/${id}`, "PATCH", input);
}

export async function findCertificationBySlug(slug: string): Promise<RecoverableCertification> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new AdminCertificationError("Slug invalide.");
  const value = await request(`/api/admin/certifications/by-slug/${encodeURIComponent(slug)}`);
  if (typeof value !== "object" || value === null) throw new AdminCertificationError("Réponse de recherche invalide.");
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !certificationIdPattern.test(record.id)
    || typeof record.slug !== "string" || typeof record.code !== "string"
    || typeof record.name !== "string" || typeof record.providerId !== "string"
    || typeof record.status !== "string" || typeof record.availabilityMode !== "string"
    || typeof record.freeQuestionQuota !== "number"
    || !["description", "level", "completePriceMinor", "currency"].every(
      (key) => record[key] === null || typeof record[key] === "string",
    )) {
    throw new AdminCertificationError("Réponse de recherche invalide.");
  }
  return record as RecoverableCertification;
}

export function matchesCertificationAttempt(input: CertificationInput, record: RecoverableCertification): boolean {
  return input.slug === record.slug && input.code === record.code
    && input.name === record.name && input.providerId === record.providerId && record.status === "DRAFT"
    && (input.description ?? null) === record.description && (input.level ?? null) === record.level
    && input.freeQuestionQuota === record.freeQuestionQuota
    && (input.completePriceMinor ?? null) === record.completePriceMinor && (input.currency ?? null) === record.currency
    && record.availabilityMode === "FREE_ONLY";
}

export async function publishCertification(id: string): Promise<void> {
  if (!certificationIdPattern.test(id)) {
    throw new AdminCertificationError("Identifiant de certification invalide.");
  }
  await request(`/api/certifications/${id}/publication`, "PATCH", { status: "PUBLISHED" });
}
