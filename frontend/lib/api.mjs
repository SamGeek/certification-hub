const certificationPath = "/api/certifications";

export class ApiError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function apiUrl(path, params) {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) {
    throw new ApiError("NEXT_PUBLIC_API_BASE_URL is not configured");
  }

  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new ApiError("NEXT_PUBLIC_API_BASE_URL is not a valid URL");
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new ApiError("NEXT_PUBLIC_API_BASE_URL is not a valid URL");
  }

  let url;
  try {
    url = new URL(path, base.origin);
  } catch {
    throw new ApiError("Invalid API endpoint");
  }
  if (
    url.origin !== base.origin
    || (url.pathname !== certificationPath && !url.pathname.startsWith(`${certificationPath}/`))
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

async function request(path, options = {}) {
  const response = await fetch(apiUrl(path, options.params), {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
  }).catch(() => {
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
    return await response.json();
  } catch {
    throw new ApiError("The catalogue API returned an invalid response", response.status);
  }
}

function publicCertification(record) {
  return {
    id: record.id,
    code: record.code,
    slug: record.slug,
    name: record.name,
    description: record.description,
    level: record.level,
    freeQuestionQuota: record.freeQuestionQuota,
    completePriceMinor: record.completePriceMinor,
    currency: record.currency,
    availabilityMode: record.availabilityMode,
    publishedAt: record.publishedAt,
    provider: { code: record.provider.code, name: record.provider.name },
  };
}

export async function searchCertifications(params = {}) {
  const result = await request(certificationPath, { params });
  return {
    data: result.data.map(publicCertification),
    meta: result.meta,
  };
}

export async function getCertification(slug) {
  if (slug === "." || slug === ".." || /[/\\]/.test(slug)) {
    throw new ApiError("Certification not found", 404);
  }
  const record = await request(`${certificationPath}/${encodeURIComponent(slug)}`);
  return publicCertification(record);
}

export async function submitAdminMutation(path, method, body) {
  return request(path, { method, body });
}
