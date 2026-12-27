const maxPriceMinor = 9223372036854775807n;

function fractionDigits(currency: string): number | null {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 0;
  } catch {
    return null;
  }
}

export function amountToMinorUnits(amount: string, currency: string): string | null {
  const normalized = amount.trim().replace(",", ".");
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(normalized)) return null;
  const digits = fractionDigits(currency);
  if (digits === null) return null;
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > digits) return null;
  const minor = BigInt(whole) * 10n ** BigInt(digits)
    + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  return minor <= maxPriceMinor ? minor.toString() : null;
}

export function minorUnitsToAmount(minorUnits: string | null, currency: string): string {
  if (minorUnits === null) return "";
  if (!/^\d+$/.test(minorUnits)) throw new RangeError("Price must be a non-negative integer string");
  const digits = fractionDigits(currency);
  if (digits === null) return "";
  const amount = BigInt(minorUnits);
  const factor = 10n ** BigInt(digits);
  const whole = amount / factor;
  const fraction = (amount % factor).toString().padStart(digits, "0");
  return digits ? `${whole},${fraction}` : whole.toString();
}
