// Defense in depth for untrusted OTA and payment input. Never include the
// rejected value, key or object in a diagnostic. Provider-side suppression
// remains essential because rejection happens after transport.
const forbidden =
  /^(?:raw)?(?:card|cardtype|cardbrand|carddata|carddetails|cardholder(?:name)?|cardnumber|creditcard(?:number|details)?|debitcard(?:number)?|pan|primaryaccountnumber|cvv2?|cvc2?|cidcode|securitycode|cardsecuritycode|cardverification(?:value|code)|cardexpiry|expirydate|expirationdate|expirationmonth|expirationyear|track[12](?:data)?|pinblock|cardpin|vcc(?:number|details)?|virtual(?:credit)?card(?:number|details)?|isvirtualcard|isvirtual|isvcc|pcicardtokenref|cardtoken|cardtokenref)$/;
const numberPattern =
  /(?:^|[^a-zA-Z0-9])(?:[0-9][ -]?){12,18}[0-9](?![a-zA-Z0-9])/;
const labels =
  /\b(?:cvv2?|cvc2?|card security code|card pin)\s*[:= -]?\s*\d{3,6}\b|\b(?:virtual[ _-]?(?:credit[ _-]?)?card|vcc)\b/i;
export function containsCardData(value: unknown, depth = 0): boolean {
  if (depth > 24) return true;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint"
  ) {
    const text = String(value)
      .normalize("NFKC")
      .replace(/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/gi, "");
    return (
      numberPattern.test(text) ||
      labels.test(text) ||
      /\d{6}\*{6}\d{4}/.test(text)
    );
  }
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (
      normalized === "externalrevisionseq" &&
      typeof item === "number" &&
      Number.isSafeInteger(item)
    )
      return false;
    if (item == null || item === "" || item === false) return false;
    if (
      forbidden.test(normalized) ||
      /(?:cvv2?|cvc2?|cardnumber|virtualcard|vccnumber|cardtype|cardbrand|cardtoken|cardpan|cardsecuritycode)$/.test(
        normalized,
      ) ||
      numberPattern.test(key)
    )
      return true;
    return containsCardData(item, depth + 1);
  });
}

export function guardedWorkspaceResource(resource: string) {
  return /^(?:guests$|guest-notes$|group-bookings$|payment-|refunds$|folio-|reservations(?:$|-)|channel-inbound)/.test(
    resource,
  );
}
