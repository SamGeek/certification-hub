const fallbackDestination = "/";
const redirectOrigin = "https://certification-hub.invalid";

export function safeLoginDestination(value?: string | string[] | null): string {
  if (
    typeof value !== "string"
    || !value.startsWith("/")
    || value.startsWith("//")
    || value.includes("\\")
    || /[\u0000-\u001f\u007f]/.test(value)
    || /%(?![0-9a-f]{2})/i.test(value)
  ) return fallbackDestination;

  try {
    const destination = new URL(value, redirectOrigin);
    const decodedPath = decodeURIComponent(destination.pathname);
    if (
      destination.origin !== redirectOrigin
      || destination.username
      || destination.password
      || !decodedPath.startsWith("/")
      || decodedPath.startsWith("//")
      || decodedPath.includes("\\")
      || decodedPath === "/login"
    ) return fallbackDestination;
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return fallbackDestination;
  }
}
