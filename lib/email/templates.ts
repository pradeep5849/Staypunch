// D-016 responsive HTML + plain-text email renderer.
// - Hotel-branded guest emails NEVER advertise StayPunch360 SaaS products.
// - Strict HTML escaping and safe URL validation for all dynamic fields.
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
  signature?: string;
};

export type EmailDetailRow = [label: string, value: string];

export type RenderBrandedEmailInput = {
  kind: "hotel_guest" | "internal_alert" | "platform";
  eyebrow: string;
  title: string;
  intro: string;
  rows: EmailDetailRow[];
  policyBox?: string;
  cta?: { label: string; url: string };
  hotel?: HotelBranding;
  includeUnsubscribeNote?: boolean;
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

export function renderBrandedEmail(input: RenderBrandedEmailInput): {
  html: string;
  text: string;
} {
  const isHotel = input.kind === "hotel_guest" && input.hotel;
  const accent = isHotel
    ? safeColor(input.hotel!.brandColor, "#1b4d3e")
    : "#0f172a";

  const logoSrc = isHotel ? safeUrl(input.hotel!.logoUrl) : undefined;
  const coverSrc = isHotel ? safeUrl(input.hotel!.coverPhotoUrl) : undefined;
  const websiteHref = isHotel ? safeUrl(input.hotel!.websiteUrl) : undefined;
  const mapsHref = isHotel ? safeUrl(input.hotel!.mapsUrl) : undefined;
  const ctaHref = input.cta ? safeUrl(input.cta.url) : undefined;

  const headerHtml = isHotel
    ? logoSrc
      ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(input.hotel!.name)}" style="max-height:42px;max-width:180px;display:block;border:0;" />`
      : `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
           <td style="width:38px;height:38px;border-radius:8px;background:${accent};color:#ffffff;font-weight:700;font-size:14px;text-align:center;vertical-align:middle;">${escapeHtml(initials(input.hotel!.name))}</td>
           <td style="padding-left:12px;">
             <div style="font-size:17px;font-weight:700;color:#0f172a;line-height:1.2;">${escapeHtml(input.hotel!.name)}</div>
             ${input.hotel!.tagline ? `<div style="font-size:11.5px;color:#64748b;margin-top:2px;">${escapeHtml(input.hotel!.tagline)}</div>` : ""}
           </td>
         </tr></table>`
    : `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
         <td style="width:32px;height:32px;border-radius:7px;background:${accent};color:#ffffff;font-weight:700;font-size:12px;text-align:center;vertical-align:middle;">SP</td>
         <td style="padding-left:10px;font-size:16px;font-weight:700;color:#0f172a;">StayPunch360</td>
       </tr></table>`;

  const coverHtml = coverSrc
    ? `<tr><td><img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(input.hotel!.name)}" style="width:100%;max-height:180px;object-fit:cover;display:block;border:0;" /></td></tr>`
    : "";

  const rowsHtml = input.rows
    .map(
      ([label, value], i) => `<tr>
        <td style="padding:9px 12px;${i === input.rows.length - 1 ? "" : "border-bottom:1px solid #e2e8f0;"}font-size:12.5px;color:#64748b;width:40%;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:9px 12px;${i === input.rows.length - 1 ? "" : "border-bottom:1px solid #e2e8f0;"}font-size:13px;color:#0f172a;font-weight:600;vertical-align:top;">${escapeHtml(value)}</td>
      </tr>`,
    )
    .join("");

  const ctaHtml =
    input.cta && ctaHref
      ? `<div style="margin:0 0 18px;">
           <a href="${escapeHtml(ctaHref)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-size:13.5px;font-weight:600;padding:11px 20px;border-radius:8px;">${escapeHtml(input.cta.label)}</a>
         </div>`
      : "";

  const policyHtml = input.policyBox
    ? `<div style="font-size:12.5px;line-height:1.55;color:#475569;background:#f8fafc;border-left:3px solid ${accent};padding:10px 12px;margin:0 0 18px;">${escapeHtml(input.policyBox)}</div>`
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
    ? `<div style="padding:18px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-size:11.5px;color:#475569;line-height:1.6;">
         <div style="font-weight:700;color:#0f172a;margin-bottom:3px;">${escapeHtml(input.hotel!.name)}</div>
         ${input.hotel!.address ? `<div>${escapeHtml(input.hotel!.address)}</div>` : ""}
         <div>${input.hotel!.phone ? `Phone: ${escapeHtml(input.hotel!.phone)} &middot; ` : ""}Email: ${escapeHtml(input.hotel!.email)}</div>
         ${footerLinks ? `<div style="margin-top:6px;">${footerLinks}</div>` : ""}
         ${input.hotel!.checkInTime || input.hotel!.checkOutTime ? `<div style="margin-top:6px;color:#64748b;">Check-in: ${escapeHtml(input.hotel!.checkInTime ?? "Standard")} &middot; Check-out: ${escapeHtml(input.hotel!.checkOutTime ?? "Standard")}</div>` : ""}
         <div style="margin-top:6px;color:#64748b;">Replies go directly to ${escapeHtml(input.hotel!.email)}.</div>
         ${input.includeUnsubscribeNote ? `<div style="margin-top:6px;color:#64748b;">To opt out of follow-up emails, reply with UNSUBSCRIBE.</div>` : ""}
       </div>`
    : `<div style="padding:16px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;line-height:1.55;">
         StayPunch360 Platform Notification &middot; staypunch360.com<br/>
         Sent from a verified StayPunch360 mailbox. Do not share security links or tokens.
       </div>`;

  const signatureHtml =
    isHotel && input.hotel!.signature
      ? `<div style="font-size:13px;line-height:1.6;color:#334155;white-space:pre-line;">${escapeHtml(input.hotel!.signature)}</div>`
      : "";

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:16px 24px;border-bottom:1px solid #e2e8f0;">${headerHtml}</td></tr>
  ${coverHtml}
  <tr><td style="padding:24px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:6px;">${escapeHtml(input.eyebrow)}</div>
    <h1 style="margin:0 0 10px;font-size:21px;line-height:1.25;color:#0f172a;">${escapeHtml(input.title)}</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(input.intro)}</p>
    ${rowsHtml ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;margin-bottom:18px;border-collapse:separate;">${rowsHtml}</table>` : ""}
    ${ctaHtml}
    ${policyHtml}
    ${signatureHtml}
  </td></tr>
  <tr><td>${footerHtml}</td></tr>
</table></body></html>`;

  const textLines: string[] = [
    isHotel ? input.hotel!.name : "StayPunch360",
    input.title,
    input.intro,
    ...input.rows.map(([k, v]) => `${k}: ${v}`),
  ];
  if (input.policyBox) textLines.push(input.policyBox);
  if (input.cta && ctaHref) textLines.push(`${input.cta.label}: ${ctaHref}`);
  if (isHotel) {
    if (input.hotel!.signature) textLines.push(input.hotel!.signature);
    if (input.hotel!.address) textLines.push(input.hotel!.address);
    textLines.push(`Reply directly to: ${input.hotel!.email}`);
    if (input.includeUnsubscribeNote) {
      textLines.push("To opt out of follow-up emails, reply with UNSUBSCRIBE.");
    }
  }

  return { html, text: textLines.join("\n") };
}
