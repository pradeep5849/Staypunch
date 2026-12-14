// Full ISO 4217 currency validation, currency-specific minor-unit precision, and exact integer formatting/parsing.

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  "BHD",
  "IQD",
  "JOD",
  "KWD",
  "LYD",
  "OMR",
  "TND",
]);

const FOUR_DECIMAL_CURRENCIES = new Set(["CLF", "UYW"]);

let cachedCurrencies: Set<string> | null = null;

function supportedCurrencies(): Set<string> {
  if (cachedCurrencies) return cachedCurrencies;
  const intlWithValues = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  const values = intlWithValues.supportedValuesOf?.("currency") ?? [];
  const set = new Set<string>(values.map((c) => c.toUpperCase()));
  for (const code of [
    ...ZERO_DECIMAL_CURRENCIES,
    ...THREE_DECIMAL_CURRENCIES,
    ...FOUR_DECIMAL_CURRENCIES,
  ]) {
    set.add(code);
  }
  cachedCurrencies = set;
  return set;
}

export function listIso4217Currencies(): string[] {
  return [...supportedCurrencies()].sort();
}

export function isValidIso4217Currency(code: string): boolean {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) return false;
  return supportedCurrencies().has(normalized);
}

export function currencyMinorUnits(code: string): 0 | 2 | 3 | 4 {
  const normalized = code.trim().toUpperCase();
  if (!isValidIso4217Currency(normalized)) {
    throw new Error(`Unsupported ISO 4217 currency code: ${code}`);
  }
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) return 3;
  if (FOUR_DECIMAL_CURRENCIES.has(normalized)) return 4;
  try {
    const digits = new Intl.NumberFormat("en", {
      style: "currency",
      currency: normalized,
    }).resolvedOptions().maximumFractionDigits;
    if (digits === 0 || digits === 2 || digits === 3 || digits === 4) {
      return digits;
    }
  } catch {
    // Fallback to standard 2 minor units if runtime lacks formatting data.
  }
  return 2;
}

export function parseMajorToMinor(
  majorInput: string | number,
  currencyCode: string,
): bigint {
  const minorUnits = currencyMinorUnits(currencyCode);
  const raw =
    typeof majorInput === "number"
      ? majorInput.toFixed(minorUnits)
      : majorInput.trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new Error(`Invalid monetary amount: ${majorInput}`);
  }
  const [, sign, wholePart, fracPart = ""] = match;
  if (fracPart.length > minorUnits) {
    throw new Error(
      `Amount ${majorInput} exceeds ${minorUnits} minor unit decimal places for ${currencyCode.toUpperCase()}`,
    );
  }
  const paddedFrac = fracPart.padEnd(minorUnits, "0");
  const combined = BigInt(`${wholePart}${paddedFrac}`);
  return sign === "-" ? -combined : combined;
}

export function minorToMajorString(
  amountMinor: bigint | number | string,
  currencyCode: string,
): string {
  const minorUnits = currencyMinorUnits(currencyCode);
  const value =
    typeof amountMinor === "bigint" ? amountMinor : BigInt(amountMinor);
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const prefix = negative ? "-" : "";
  if (minorUnits === 0) return `${prefix}${abs.toString()}`;
  const scale = BigInt(10 ** minorUnits);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(minorUnits, "0");
  return `${prefix}${whole.toString()}.${frac}`;
}

export function formatMinorCurrency(
  amountMinor: bigint | number | string,
  currencyCode: string,
  locale = "en",
): string {
  const normalized = currencyCode.trim().toUpperCase();
  const minorUnits = currencyMinorUnits(normalized);
  const value =
    typeof amountMinor === "bigint" ? amountMinor : BigInt(amountMinor);
  const majorStr = minorToMajorString(value, normalized);
  const numeric = Number(majorStr);
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: normalized,
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  });
  if (Number.isSafeInteger(Number(value))) {
    return formatter.format(numeric);
  }
  return `${normalized} ${majorStr}`;
}
