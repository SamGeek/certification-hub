export type PublicCertification = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string | null;
  level: string | null;
  freeQuestionQuota: number;
  completePriceMinor: string | null;
  currency: string | null;
  availabilityMode: string;
  publishedAt: string | null;
  provider: { code: string; name: string };
};

export type CatalogueMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type CatalogueResult = {
  data: PublicCertification[];
  meta: CatalogueMeta;
};

export type PublicQuestion = {
  id: string;
  type: string;
  questionText: string;
  answerOptions: Array<{ optionKey: string | null; optionText: string }>;
  explanationText: string | null;
};

export type PublicQuestionResult = {
  data: PublicQuestion[];
  meta: CatalogueMeta;
};

export type CatalogueQuery = {
  page?: number;
  limit?: number;
  q?: string;
  provider?: string;
  level?: string;
  sortOrder?: "ASC" | "DESC";
};

export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type ApiRequestOptions = {
  method?: string;
  params?: CatalogueQuery;
  body?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function apiUrl(path: string, params?: CatalogueQuery): URL {
  const setting = typeof window === "undefined" && process.env.API_SERVER_BASE_URL
    ? "API_SERVER_BASE_URL"
    : "NEXT_PUBLIC_API_BASE_URL";
  const baseUrl = setting === "API_SERVER_BASE_URL"
    ? process.env.API_SERVER_BASE_URL
    : process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) {
    throw new ApiError(`${setting} is not configured`);
  }

  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new ApiError(`${setting} is not a valid URL`);
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new ApiError(`${setting} is not a valid URL`);
  }

  let url: URL;
  try {
    url = new URL(path, base.origin);
  } catch {
    throw new ApiError("Invalid API endpoint");
  }
  if (
    url.origin !== base.origin
    || (url.pathname !== "/api/certifications" && !url.pathname.startsWith("/api/certifications/"))
  ) {
    throw new ApiError("Invalid API endpoint");
  }

  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

async function request(path: string, options: ApiRequestOptions = {}): Promise<unknown> {
  const response = await fetch(apiUrl(path, options.params), {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
  }).catch((): never => {
    throw new ApiError("The catalogue API could not be reached");
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 403
        ? "The server denied this administration action"
        : `The catalogue API returned ${response.status}`,
      response.status,
    );
  }

  try {
    return await response.json() as unknown;
  } catch {
    throw new ApiError("The catalogue API returned an invalid response", response.status);
  }
}

function publicCertification(record: unknown): PublicCertification {
  if (!isRecord(record) || !isRecord(record.provider)) {
    throw new ApiError("The catalogue API returned an invalid certification");
  }
  const {
    id,
    code,
    slug,
    name,
    description,
    level,
    freeQuestionQuota,
    completePriceMinor,
    currency,
    availabilityMode,
    publishedAt,
  } = record;
  const { code: providerCode, name: providerName } = record.provider;

  if (
    typeof id !== "string"
    || typeof code !== "string"
    || typeof slug !== "string"
    || typeof name !== "string"
    || (description !== null && typeof description !== "string")
    || (level !== null && typeof level !== "string")
    || typeof freeQuestionQuota !== "number"
    || (completePriceMinor !== null && typeof completePriceMinor !== "string")
    || (currency !== null && typeof currency !== "string")
    || typeof availabilityMode !== "string"
    || (publishedAt !== null && typeof publishedAt !== "string")
    || typeof providerCode !== "string"
    || typeof providerName !== "string"
  ) {
    throw new ApiError("The catalogue API returned an invalid certification");
  }

  return {
    id,
    code,
    slug,
    name,
    description,
    level,
    freeQuestionQuota,
    completePriceMinor,
    currency,
    availabilityMode,
    publishedAt,
    provider: { code: providerCode, name: providerName },
  };
}

function catalogueMeta(value: unknown): CatalogueMeta {
  if (!isRecord(value)) {
    throw new ApiError("The catalogue API returned invalid pagination metadata");
  }
  const { page, limit, total, totalPages } = value;
  if (
    typeof page !== "number"
    || typeof limit !== "number"
    || typeof total !== "number"
    || typeof totalPages !== "number"
  ) {
    throw new ApiError("The catalogue API returned invalid pagination metadata");
  }
  return { page, limit, total, totalPages };
}

export async function searchCertifications(query: CatalogueQuery = {}): Promise<CatalogueResult> {
  const result = await request("/api/certifications", { params: query });
  if (!isRecord(result) || !Array.isArray(result.data)) {
    throw new ApiError("The catalogue API returned an invalid catalogue");
  }
  return {
    data: result.data.map(publicCertification),
    meta: catalogueMeta(result.meta),
  };
}

export async function getCertification(slug: string): Promise<PublicCertification> {
  if (slug === "." || slug === ".." || /[/\\]/.test(slug)) {
    throw new ApiError("Certification not found", 404);
  }
  const record = await request(`/api/certifications/${encodeURIComponent(slug)}`);
  return publicCertification(record);
}

export async function getCertificationQuestions(slug: string, page = 1): Promise<PublicQuestionResult> {
  if (slug === "." || slug === ".." || /[/\\]/.test(slug) || !Number.isSafeInteger(page) || page < 1) {
    throw new ApiError("Invalid question page");
  }
  const result = await request(`/api/certifications/${encodeURIComponent(slug)}/questions`, {
    params: { page },
  });
  if (!isRecord(result) || !Array.isArray(result.data)) {
    throw new ApiError("The catalogue API returned invalid questions");
  }
  const data = result.data.map((item): PublicQuestion => {
    if (!isRecord(item) || !Array.isArray(item.answerOptions)
      || typeof item.id !== "string" || typeof item.type !== "string" || typeof item.questionText !== "string"
      || (item.explanationText !== null && typeof item.explanationText !== "string")) {
      throw new ApiError("The catalogue API returned an invalid question");
    }
    const answerOptions = item.answerOptions.map((option) => {
      if (!isRecord(option)
        || (option.optionKey !== null && typeof option.optionKey !== "string")
        || typeof option.optionText !== "string") {
        throw new ApiError("The catalogue API returned an invalid answer option");
      }
      return {
        optionKey: option.optionKey as string | null,
        optionText: option.optionText,
      };
    });
    return {
      id: item.id,
      type: item.type,
      questionText: item.questionText,
      answerOptions,
      explanationText: item.explanationText,
    };
  });
  return { data, meta: catalogueMeta(result.meta) };
}

export async function submitAdminMutation(
  path: string,
  method: string,
  body: unknown,
): Promise<unknown> {
  return request(path, { method, body });
}
