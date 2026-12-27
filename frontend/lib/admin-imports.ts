export type AdminCertification = {
  id: string;
  code: string;
  name: string;
  status: string;
  provider: { name: string };
};

export type AdminPackage = {
  id: string;
  versionLabel: string;
  status: string;
  createdAt?: string;
  _count?: { documents: number; questions: number };
};

export type ImportQuestion = {
  id?: string;
  sourceFilename?: string;
  sourcePageStart: number | null;
  sourcePageEnd: number | null;
  sourcePageNumber?: number;
  sourcePageId?: string;
  idempotencyKey?: string;
  type: string;
  questionText: string;
  reviewStatus: "NEEDS_REVIEW" | "APPROVED" | "REJECTED";
  answerOptions: Array<{
    id?: string;
    optionKey: string | null;
    optionText: string;
    isCorrect: boolean | null;
  }>;
  explanationText: string | null;
  warnings: Array<{
    id: string;
    severity: string;
    code: string;
    message: string;
    resolvedAt: string | null;
  }>;
};

export type ImportPage = {
  id: string;
  pageNumber: number;
  method: string;
  status: string;
  confidence: string | null;
  warningCodes: string[];
  text: string | null;
};

export type ImportFile = {
  id?: string;
  batchId?: string;
  filename: string;
  sizeBytes?: string;
  status: string;
  retryCount?: number;
  pagesTotal: number | null;
  pagesProcessed?: number;
  questionsDetected: number;
  questionsAccepted: number;
  warningsCount: number;
  errorSummary: string | null;
  pages?: ImportPage[];
  questions?: ImportQuestion[];
  warnings?: ImportQuestion["warnings"];
};

export type ImportGroupSummary = {
  id: string;
  createdAt: string;
  status: string;
  deletionPending?: boolean;
  certification: { id: string; code: string; name: string };
  contentPackage: { id: string; versionLabel: string; status: string };
  files: ImportFile[];
};

export type ImportGroupDetails = ImportGroupSummary;

export type ReviewQuestionInput = {
  id?: string;
  sourcePageId?: string;
  idempotencyKey?: string;
  reviewStatus: ImportQuestion["reviewStatus"];
  questionText: string;
  answerOptions: Array<{
    optionKey?: string | null;
    optionText: string;
    isCorrect?: boolean | null;
  }>;
  explanationText?: string | null;
};

export class ImportApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ImportApiError";
    this.status = status;
  }
}

export function proposeVersionLabel(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(".", "-");
}

export async function uploadToVersion(
  certificationId: string,
  packageId: string,
  versionLabel: string,
  files: File[],
  onCreated: (created: AdminPackage) => void,
) {
  const fileError = validateImportFiles(files);
  if (fileError) throw new ImportApiError(fileError, 400);
  if (!certificationId) throw new ImportApiError("Choisissez une certification.", 400);
  if (!packageId) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(versionLabel)) {
      throw new ImportApiError("Identifiant de version invalide (1 à 40 caractères : lettres, chiffres, point, tiret ou souligné).", 400);
    }
    let created: AdminPackage;
    try {
      created = await createImportPackage({ certificationId, versionLabel });
    } catch (cause) {
      if (cause instanceof ImportApiError && cause.status === 409) {
        throw new ImportApiError("Cet identifiant de version existe déjà pour cette certification. Choisissez une autre version ou modifiez l’identifiant.", 409);
      }
      throw cause;
    }
    onCreated(created);
    packageId = created.id;
  }
  return uploadImportFiles(packageId, files);
}

export function validateImportFiles(files: File[]): string | null {
  if (files.length < 1 || files.length > 5) return "Sélectionnez entre 1 et 5 fichiers PDF.";
  if (files.some((file) => !file.name.toLowerCase().endsWith(".pdf") || file.type !== "application/pdf")) {
    return "Seuls les fichiers PDF sont acceptés.";
  }
  if (files.some((file) => file.size === 0 || file.size > 50 * 1024 * 1024)) {
    return "Chaque PDF doit être non vide et ne pas dépasser 50 Mio.";
  }
  return null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers = new Headers(init?.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
    if (!baseUrl) throw new ImportApiError("L’URL de l’API n’est pas configurée.", 0);
    let response: Response;
    try {
      response = await fetch(new URL("/api/auth/me", baseUrl), {
        credentials: "include",
        cache: "no-store",
      });
    } catch {
      throw new ImportApiError("Impossible de vérifier la session.", 0);
    }
    if (!response.ok) {
      throw new ImportApiError("Votre session a expiré. Connectez-vous de nouveau.", response.status);
    }
    const identity = await response.json().catch(() => null) as { csrfToken?: unknown } | null;
    if (!identity || typeof identity.csrfToken !== "string") {
      throw new ImportApiError("La session ne permet pas cette opération. Connectez-vous de nouveau.", 401);
    }
    headers.set("X-CSRF-Token", identity.csrfToken);
  }

  let response: Response;
  try {
    response = await fetch(`/api/admin/imports${path}`, {
      ...init,
      method,
      headers,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new ImportApiError("The local import API could not be reached", 0);
  }

  if (!response.ok) {
    let message = `The import API returned ${response.status}`;
    try {
      const body = await response.json() as { message?: string | string[] };
      if (typeof body.message === "string") message = body.message;
      else if (Array.isArray(body.message)) message = body.message.join(", ");
    } catch {
      // The status remains useful when the server does not return JSON.
    }
    throw new ImportApiError(message, response.status);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new ImportApiError("The import API returned an invalid response", response.status);
  }
}

function jsonBody(value: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  };
}

export function listImportCertifications(): Promise<AdminCertification[]> {
  return request("/certifications");
}

export function listImportPackages(certificationId: string): Promise<AdminPackage[]> {
  return request(`/packages?certificationId=${encodeURIComponent(certificationId)}`);
}

export function listOrphanPackages(certificationId: string): Promise<AdminPackage[]> {
  return request(`/certifications/${encodeURIComponent(certificationId)}/orphan-packages`);
}

export function deleteOrphanPackage(packageId: string): Promise<{ id: string; status: string }> {
  return request(`/packages/${encodeURIComponent(packageId)}`, { method: "DELETE" });
}

export function createImportPackage(input: {
  certificationId: string;
  versionLabel: string;
}): Promise<AdminPackage> {
  return request("/packages", jsonBody(input));
}

export function uploadImportFiles(packageId: string, files: File[]): Promise<{
  id: string;
  status: string;
  files: Array<{ batchId: string; filename: string }>;
}> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  return request(`/packages/${encodeURIComponent(packageId)}/files`, {
    method: "POST",
    body: form,
  });
}

export function listImportGroups(certificationId?: string): Promise<ImportGroupSummary[]> {
  const query = certificationId ? `?certificationId=${encodeURIComponent(certificationId)}` : "";
  return request(`/batches${query}`);
}

export function getImportGroup(groupId: string): Promise<ImportGroupDetails> {
  return request(`/batches/${encodeURIComponent(groupId)}`);
}

export function deleteImportGroup(groupId: string): Promise<{ id: string; status: string }> {
  return request(`/batches/${encodeURIComponent(groupId)}`, { method: "DELETE" });
}

export function retryImportGroup(groupId: string): Promise<{ id: string; status: string; queuedFiles: number }> {
  return request(`/batches/${encodeURIComponent(groupId)}/retry`, { method: "POST" });
}

export function saveImportReview(groupId: string, data: {
  questions: ReviewQuestionInput[];
  resolvedWarningIds: string[];
  reviewedPageResultIds: string[];
}): Promise<ImportGroupDetails> {
  return request(`/batches/${encodeURIComponent(groupId)}/review`, jsonBody(data));
}

export function validateImportGroup(groupId: string): Promise<ImportGroupDetails> {
  return request(`/batches/${encodeURIComponent(groupId)}/validate`, { method: "POST" });
}

export function publishImportPackage(packageId: string): Promise<{ id: string; status: string }> {
  return request(`/packages/${encodeURIComponent(packageId)}/publish`, { method: "POST" });
}
