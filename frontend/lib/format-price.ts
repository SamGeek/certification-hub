export function formatPrice(
  minorUnits: string | null,
  currency: string | null,
  locale = "fr-FR",
): string {
  if (minorUnits === null || currency === null) {
    return "Non renseigné";
  }
  if (!/^\d+$/.test(minorUnits)) {
    throw new RangeError("Price must be a non-negative integer string");
  }

  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
  } catch {
    return "Non renseigné";
  }
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 0;
  const amount = BigInt(minorUnits);
  const factor = 10n ** BigInt(digits);
  const whole = amount / factor;
  const fraction = (amount % factor).toString().padStart(digits, "0");
  const parts = formatter
    .formatToParts(whole)
    .filter((part) => part.type !== "decimal" && part.type !== "fraction");
  const lastNumberPart = parts.reduce(
    (last, part, index) => (part.type === "integer" || part.type === "group" ? index : last),
    -1,
  );

  if (digits === 0) {
    return parts.map((part) => part.value).join("");
  }

  const decimal = new Intl.NumberFormat(locale)
    .formatToParts(1.1)
    .find((part) => part.type === "decimal")?.value;
  const localizedFraction = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: digits,
    maximumFractionDigits: 0,
    useGrouping: false,
  }).format(Number(fraction));

  parts.splice(
    lastNumberPart + 1,
    0,
    { type: "decimal", value: decimal ?? "." },
    { type: "fraction", value: localizedFraction },
  );
  return parts.map((part) => part.value).join("");
}
