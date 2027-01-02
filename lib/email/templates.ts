// D-016 responsive HTML + plain-text email renderer.
// - Email-client compatible: pure table-based layout, inline styles, MSO
//   conditional comments for Outlook desktop, mobile-safe 600px container.
// - Hotel-branded guest emails NEVER advertise StayPunch360 SaaS products.
// - Strict HTML escaping and safe URL/hex-color validation on every dynamic field.
// - Professional fallback design when optional logo/cover/socials are omitted.

export type HotelBranding = {
  name: string;
  brandColor?: string;
  logoUrl?: string;
  coverPhotoUrl?: string;
  tagline?: string;
  email: string;
  phone?: string;
  address?: string;
  mapsUrl?: string;
  websiteUrl?: string;
  socialLinks?: { label: string; url: string }[];
  checkInTime?: string;
  checkOutTime?: string;
  cancellationPolicy?: string;
  gstin?: string;
  signature?: string;
};

export type EmailDetailRow = [label: string, value: string];

export type RenderBrandedEmailInput = {
  kind: "hotel_guest" | "internal_alert" | "platform";
  preheader?: string;
  eyebrow: string;
  title: string;
  intro: string;
  rows: EmailDetailRow[];
  policyBox?: string;
  cta?: { label: string; url: string };
  secondaryCta?: { label: string; url: string };
  hotel?: HotelBranding;
  includeUnsubscribeNote?: boolean;
  tone?: "default" | "warning" | "success" | "danger";
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function safeUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  if (/[\r\n]/.test(raw)) return undefined;
  try {
    const u = new URL(raw);
    if (["https:", "http:", "mailto:"].includes(u.protocol)) {
      return u.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function safeColor(
  raw: string | undefined,
  fallback = "#1b4d3e",
): string {
  if (!raw) return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : fallback;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "H"
  );
}

const TONE_ACCENTS = {
  default: "#0f172a",
  success: "#166534",
  warning: "#92400e",
  danger: "#991b1b",
} as const;

export function renderBrandedEmail(input: RenderBrandedEmailInput): {
  html: string;
  text: string;
} {
  const isHotel = input.kind === "hotel_guest" && Boolean(input.hotel);
  const accent = isHotel
    ? safeColor(input.hotel!.brandColor, "#1b4d3e")
    : TONE_ACCENTS[input.tone ?? "default"];
  const badgeBg = isHotel
    ? "#f8fafc"
    : input.tone === "warning"
      ? "#fffbeb"
      : input.tone === "danger"
        ? "#fef2f2"
        : input.tone === "success"
          ? "#f0fdf4"
          : "#f8fafc";

  const logoSrc = isHotel ? safeUrl(input.hotel!.logoUrl) : undefined;
  const coverSrc = isHotel ? safeUrl(input.hotel!.coverPhotoUrl) : undefined;
  const websiteHref = isHotel ? safeUrl(input.hotel!.websiteUrl) : undefined;
  const mapsHref = isHotel ? safeUrl(input.hotel!.mapsUrl) : undefined;
  const ctaHref = input.cta ? safeUrl(input.cta.url) : undefined;
  const secondaryHref = input.secondaryCta
    ? safeUrl(input.secondaryCta.url)
    : undefined;

  const fontStack =
    "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  const headerHtml = isHotel
    ? logoSrc
      ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%"><tr>
           <td valign="middle"><img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(input.hotel!.name)}" style="max-height:44px;max-width:190px;display:block;border:0;outline:none;text-decoration:none;" /></td>
           <td align="right" valign="middle" style="font-family:${fontStack};font-size:11px;color:#64748b;">${escapeHtml(input.hotel!.phone ?? "")}</td>
         </tr></table>`
      : `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
           <td width="40" height="40" align="center" valign="middle" bgcolor="${accent}" style="width:40px;height:40px;border-radius:8px;background:${accent};color:#ffffff;font-family:${fontStack};font-weight:700;font-size:14px;">${escapeHtml(initials(input.hotel!.name))}</td>
           <td style="padding-left:12px;font-family:${fontStack};">
             <div style="font-size:17px;font-weight:700;color:#0f172a;line-height:1.25;">${escapeHtml(input.hotel!.name)}</div>
             ${input.hotel!.tagline ? `<div style="font-size:11.5px;color:#64748b;margin-top:2px;">${escapeHtml(input.hotel!.tagline)}</div>` : ""}
           </td>
         </tr></table>`
    : `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
         <td width="34" height="34" align="center" valign="middle" bgcolor="#0f172a" style="width:34px;height:34px;border-radius:7px;background:#0f172a;color:#ffffff;font-family:${fontStack};font-weight:700;font-size:12px;">SP</td>
         <td style="padding-left:10px;font-family:${fontStack};font-size:16px;font-weight:700;color:#0f172a;">StayPunch360</td>
       </tr></table>`;

  const coverHtml = coverSrc
    ? `<tr><td style="padding:0;line-height:0;"><img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(input.hotel!.name)}" width="600" style="width:100%;max-width:600px;height:auto;max-height:200px;object-fit:cover;display:block;border:0;outline:none;text-decoration:none;" /></td></tr>`
    : isHotel
      ? `<tr><td height="4" bgcolor="${accent}" style="height:4px;line-height:4px;font-size:4px;background:${accent};">&nbsp;</td></tr>`
      : `<tr><td height="3" bgcolor="${accent}" style="height:3px;line-height:3px;font-size:3px;background:${accent};">&nbsp;</td></tr>`;

  const rowsHtml = input.rows
    .map(
      ([label, value], i) => `<tr>
        <td width="40%" valign="top" style="padding:10px 12px;${i === input.rows.length - 1 ? "" : "border-bottom:1px solid #e2e8f0;"}font-family:${fontStack};font-size:12.5px;color:#64748b;line-height:1.45;">${escapeHtml(label)}</td>
        <td width="60%" valign="top" style="padding:10px 12px;${i === input.rows.length - 1 ? "" : "border-bottom:1px solid #e2e8f0;"}font-family:${fontStack};font-size:13px;color:#0f172a;font-weight:600;line-height:1.45;">${escapeHtml(value)}</td>
      </tr>`,
    )
    .join("");

  const buttonRow =
    input.cta && ctaHref
      ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;"><tr>
           <td bgcolor="${accent}" style="border-radius:8px;background:${accent};">
             <a href="${escapeHtml(ctaHref)}" style="display:inline-block;padding:12px 22px;font-family:${fontStack};font-size:13.5px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(input.cta.label)}</a>
           </td>
           ${
             input.secondaryCta && secondaryHref
               ? `<td style="padding-left:12px;"><a href="${escapeHtml(secondaryHref)}" style="display:inline-block;padding:11px 16px;font-family:${fontStack};font-size:13px;font-weight:600;color:${accent};text-decoration:none;border:1px solid ${accent};border-radius:8px;">${escapeHtml(input.secondaryCta.label)}</a></td>`
               : ""
           }
         </tr></table>`
      : "";

  const policyHtml = input.policyBox
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;"><tr>
         <td bgcolor="${badgeBg}" style="background:${badgeBg};border-left:3px solid ${accent};padding:11px 14px;font-family:${fontStack};font-size:12.5px;line-height:1.55;color:#334155;">${escapeHtml(input.policyBox)}</td>
       </tr></table>`
    : "";

  const socialHtml =
    isHotel && input.hotel!.socialLinks?.length
      ? input
          .hotel!.socialLinks.map((s) => {
            const href = safeUrl(s.url);
            return href
              ? `<a href="${escapeHtml(href)}" style="color:${accent};text-decoration:none;font-weight:600;">${escapeHtml(s.label)}</a>`
              : "";
          })
          .filter(Boolean)
          .join(" &middot; ")
      : "";

  const footerLinks = isHotel
    ? [
        websiteHref
          ? `<a href="${escapeHtml(websiteHref)}" style="color:${accent};text-decoration:none;font-weight:600;">Website</a>`
          : "",
        mapsHref
          ? `<a href="${escapeHtml(mapsHref)}" style="color:${accent};text-decoration:none;font-weight:600;">Google Maps</a>`
          : "",
        socialHtml,
      ]
        .filter(Boolean)
        .join(" &middot; ")
    : "";

  const footerHtml = isHotel
    ? `<div style="padding:18px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-family:${fontStack};font-size:11.5px;color:#475569;line-height:1.6;">
         <div style="font-weight:700;color:#0f172a;margin-bottom:3px;">${escapeHtml(input.hotel!.name)}</div>
         ${input.hotel!.address ? `<div>${escapeHtml(input.hotel!.address)}</div>` : ""}
         <div>${input.hotel!.phone ? `Phone: ${escapeHtml(input.hotel!.phone)} &middot; ` : ""}Email: ${escapeHtml(input.hotel!.email)}</div>
         ${input.hotel!.gstin ? `<div style="color:#64748b;">GSTIN: ${escapeHtml(input.hotel!.gstin)}</div>` : ""}
         ${footerLinks ? `<div style="margin-top:6px;">${footerLinks}</div>` : ""}
         ${input.hotel!.checkInTime || input.hotel!.checkOutTime ? `<div style="margin-top:6px;color:#64748b;">Check-in: ${escapeHtml(input.hotel!.checkInTime ?? "Standard")} &middot; Check-out: ${escapeHtml(input.hotel!.checkOutTime ?? "Standard")}</div>` : ""}
         <div style="margin-top:6px;color:#64748b;">Replies go directly to ${escapeHtml(input.hotel!.email)}.</div>
         ${input.includeUnsubscribeNote ? `<div style="margin-top:6px;color:#64748b;">To opt out of follow-up or marketing emails, reply with UNSUBSCRIBE.</div>` : ""}
       </div>`
    : `<div style="padding:16px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-family:${fontStack};font-size:11.5px;color:#64748b;line-height:1.55;">
         <strong>StayPunch360</strong> &middot; Hospitality Operations Platform &middot; staypunch360.com<br/>
         Sent from a verified StayPunch360 mailbox. Never share security links or credentials.
       </div>`;

  const signatureHtml =
    isHotel && input.hotel!.signature
      ? `<div style="font-family:${fontStack};font-size:13px;line-height:1.6;color:#334155;white-space:pre-line;margin-top:6px;">${escapeHtml(input.hotel!.signature)}</div>`
      : "";

  const preheaderHtml = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${escapeHtml(input.preheader)}</div>`
    : "";

  const html = `<!DOCTYPE html><html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge"><style>body{margin:0;padding:0;background:#f1f5f9}img{border:0;line-height:100%}table{border-collapse:collapse}@media only screen and (max-width:620px){.sp-wrap{width:100%!important}.sp-pad{padding:18px!important}}</style></head><body style="margin:0;padding:16px 8px;background:#f1f5f9;font-family:${fontStack};color:#0f172a;">
${preheaderHtml}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f1f5f9"><tr><td align="center">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" class="sp-wrap" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
  <tr><td class="sp-pad" style="padding:18px 24px;border-bottom:1px solid #e2e8f0;">${headerHtml}</td></tr>
  ${coverHtml}
  <tr><td class="sp-pad" style="padding:26px 24px 22px;">
    <div style="font-family:${fontStack};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:6px;">${escapeHtml(input.eyebrow)}</div>
    <h1 style="margin:0 0 10px;font-family:${fontStack};font-size:21px;font-weight:700;line-height:1.28;color:#0f172a;">${escapeHtml(input.title)}</h1>
    <p style="margin:0 0 18px;font-family:${fontStack};font-size:14px;line-height:1.62;color:#334155;">${escapeHtml(input.intro)}</p>
    ${rowsHtml ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f8fafc" style="border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;margin-bottom:18px;">${rowsHtml}</table>` : ""}
    ${buttonRow}
    ${policyHtml}
    ${signatureHtml}
  </td></tr>
  <tr><td>${footerHtml}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;

  const textLines: string[] = [
    isHotel ? input.hotel!.name : "StayPunch360",
    "=".repeat(36),
    input.title,
    "",
    input.intro,
  ];
  if (input.rows.length) {
    textLines.push("", ...input.rows.map(([k, v]) => `${k}: ${v}`));
  }
  if (input.cta && ctaHref) {
    textLines.push("", `${input.cta.label}: ${ctaHref}`);
  }
  if (input.secondaryCta && secondaryHref) {
    textLines.push(`${input.secondaryCta.label}: ${secondaryHref}`);
  }
  if (input.policyBox) {
    textLines.push("", input.policyBox);
  }
  if (isHotel) {
    if (input.hotel!.signature) textLines.push("", input.hotel!.signature);
    textLines.push("");
    if (input.hotel!.address) textLines.push(input.hotel!.address);
    if (input.hotel!.phone) textLines.push(`Phone: ${input.hotel!.phone}`);
    if (input.hotel!.gstin) textLines.push(`GSTIN: ${input.hotel!.gstin}`);
    textLines.push(`Reply directly to: ${input.hotel!.email}`);
    if (input.includeUnsubscribeNote) {
      textLines.push(
        "To opt out of follow-up or marketing emails, reply with UNSUBSCRIBE.",
      );
    }
  } else {
    textLines.push(
      "",
      "StayPunch360 · staypunch360.com",
      "Sent from a verified StayPunch360 mailbox. Never share security links or credentials.",
    );
  }

  return { html, text: textLines.join("\n") };
}
