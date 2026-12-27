export type BuilderCertification = {
  id: string;
  code: string;
  name: string;
  status: string;
  provider: { name: string };
};

export type BuilderOption = {
  id?: string;
  optionKey: string | null;
  optionText: string;
  isCorrect: boolean;
};

export type BuilderQuestion = {
  id: string;
  questionText: string;
  reviewStatus: "NEEDS_REVIEW" | "APPROVED" | "REJECTED";
  displayOrder: number;
  answerOptions: BuilderOption[];
  explanationText: string | null;
};

export type BuilderPackage = {
  id: string;
  certificationId: string;
  certification: { id: string; code: string; name: string };
  versionLabel: string;
  status: string;
  questions: BuilderQuestion[];
};

export type ExtractedQuestion = {
  questionText: string;
  answerOptions: Array<{ optionKey: string | null; optionText: string; isCorrect: boolean }>;
  explanationText: string | null;
  uncertain: boolean;
};

export class BuilderApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "BuilderApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers = new Headers(init?.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
    let auth: Response;
    try {
      auth = await fetch("/api/gateway/auth/me", { credentials: "include", cache: "no-store" });
    } catch {
      throw new BuilderApiError("Impossible de vérifier la session.", 0);
    }
    if (!auth.ok) throw new BuilderApiError(auth.status === 401 ? "Votre session a expiré." : "Impossible de vérifier la session.", auth.status);
    const identity = await auth.json().catch(() => null) as { csrfToken?: unknown } | null;
    if (!identity || typeof identity.csrfToken !== "string") throw new BuilderApiError("Session invalide.", 401);
    headers.set("X-CSRF-Token", identity.csrfToken);
  }
  let response: Response;
  try {
    response = await fetch(`/api/admin/question-builder${path}`, {
      ...init,
      method,
      headers,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new BuilderApiError("Le serveur Question Builder est inaccessible.", 0);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
    throw new BuilderApiError(
      Array.isArray(body?.message) ? body.message.join(", ") : body?.message ?? `Erreur ${response.status}`,
      response.status,
    );
  }
  return await response.json() as T;
}

function json(method: "POST" | "PUT", value: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(value) };
}

export const listBuilderCertifications = () => request<BuilderCertification[]>("/certifications");
export const listBuilderPackages = (certificationId: string) =>
  request<Array<{ id: string; versionLabel: string; status: string }>>(`/packages?certificationId=${encodeURIComponent(certificationId)}`);
export const createBuilderPackage = (certificationId: string, versionLabel: string) =>
  request<{ id: string; versionLabel: string; status: string }>("/packages", json("POST", { certificationId, versionLabel }));
export const getBuilderPackage = (packageId: string) => request<BuilderPackage>(`/packages/${encodeURIComponent(packageId)}`);
export const addBuilderQuestion = (packageId: string, question: unknown) =>
  request<BuilderQuestion>(`/packages/${encodeURIComponent(packageId)}/questions`, json("POST", question));
export const updateBuilderQuestion = (packageId: string, questionId: string, question: unknown) =>
  request<BuilderQuestion>(`/packages/${encodeURIComponent(packageId)}/questions/${encodeURIComponent(questionId)}`, json("PUT", question));
export const deleteBuilderQuestion = (packageId: string, questionId: string) =>
  request<unknown>(`/packages/${encodeURIComponent(packageId)}/questions/${encodeURIComponent(questionId)}`, { method: "DELETE" });
export const reorderBuilderQuestions = (packageId: string, questionIds: string[]) =>
  request<unknown>(`/packages/${encodeURIComponent(packageId)}/reorder`, json("PUT", { questionIds }));
export const validateBuilderPackage = (packageId: string) =>
  request<BuilderPackage>(`/packages/${encodeURIComponent(packageId)}/validate`, json("POST", {}));
export const publishBuilderPackage = (packageId: string) =>
  request<{ id: string; status: string }>(`/packages/${encodeURIComponent(packageId)}/publish`, json("POST", {}));
export const extractBuilderText = (text: string) =>
  request<ExtractedQuestion>("/extract-text", json("POST", { text }));
export const extractBuilderImage = (file: File) => {
  const form = new FormData();
  form.append("image", file);
  return request<ExtractedQuestion>("/extract-image", { method: "POST", body: form });
};
