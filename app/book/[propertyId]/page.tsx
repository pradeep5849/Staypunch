import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { BookingEngineClient } from "../../../components/booking-engine-client";
import { transaction } from "../../../lib/db";
import { formatMinorCurrency } from "../../../lib/global/currency";
import { addCalendarDays } from "../../../lib/global/time";
import { formatSettlementDisclosure } from "../../../lib/s2/payments-folio";
import { actor, propertyAccess } from "../../../lib/security";

export const dynamic = "force-dynamic";

export default async function HostedBookingPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{
    checkIn?: string;
    checkOut?: string;
    displayCurrency?: string;
    embed?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    ref?: string;
  }>;
}) {
  const u = await actor();
  if (!u) redirect("/login");

  const rawId = (await params).propertyId;
  const parsed = z.string().uuid().safeParse(rawId);
  if (!parsed.success) notFound();

  const sp = await searchParams;
  const embedMode = sp.embed === "1" || sp.embed === "true";

  const data = await transaction(u.id, async (db) => {
    let accessRole = "viewer";
    try {
      const acc = await propertyAccess(db, u, parsed.data, "property.read");
      accessRole = acc.role;
    } catch {
      return null;
    }
    const prop = (
      await db.query(
        "SELECT *, to_char(current_business_date,'YYYY-MM-DD') AS business_date_iso FROM properties WHERE id=$1",
        [parsed.data],
      )
    ).rows[0];
    if (!prop) return null;

    const rooms = (
      await db.query(
        `SELECT id,name,category_kind,capacity,units,base_occupancy,
                max_adults,max_children,max_infants,max_extra_beds
         FROM room_types WHERE property_id=$1 ORDER BY name`,
        [prop.id],
      )
    ).rows;
    const hasRates = (
      await db.query(
        "SELECT to_regclass('public.rate_plans') IS NOT NULL AS ok",
      )
    ).rows[0]?.ok;
    const ratePlans = hasRates
      ? (
          await db.query(
            "SELECT * FROM rate_plans WHERE property_id=$1 AND is_active=true ORDER BY base_rate_minor ASC",
            [prop.id],
          )
        ).rows
      : [];
    const hasPackages = (
      await db.query("SELECT to_regclass('public.packages') IS NOT NULL AS ok")
    ).rows[0]?.ok;
    const packages = hasPackages
      ? (
          await db.query(
            "SELECT id,rate_plan_id,code,name,currency_code,to_char(start_date,'YYYY-MM-DD') AS start_iso,to_char(end_date,'YYYY-MM-DD') AS end_iso FROM packages WHERE property_id=$1 AND is_active=true ORDER BY code",
            [prop.id],
          )
        ).rows
      : [];
    const hasImages = (
      await db.query(
        "SELECT to_regclass('public.property_images') IS NOT NULL AS ok",
      )
    ).rows[0]?.ok;
    const images = hasImages
      ? (
          await db.query(
            "SELECT id,room_type_id,url,alt_text,is_primary FROM property_images WHERE property_id=$1 ORDER BY is_primary DESC, sort_order, created_at DESC LIMIT 20",
            [prop.id],
          )
        ).rows
      : [];
    return { prop, rooms, ratePlans, packages, images, accessRole };
  });

  if (!data) notFound();

  const settlementCurrency = (data.prop.currency_code || "USD").toUpperCase();
  const displayCurrency = (
    sp.displayCurrency || settlementCurrency
  ).toUpperCase();
  const locale = data.prop.locale || "en";
  const disclosure = formatSettlementDisclosure({
    settlementCurrencyCode: settlementCurrency,
    settlementAmountMinor: BigInt(0),
    displayCurrencyCode: displayCurrency,
    displayAmountMinor: BigInt(0),
    fxRateSnapshot:
      displayCurrency === settlementCurrency ? "1.000000" : "indicative",
  });

  const baseDate =
    data.prop.business_date_iso || new Date().toISOString().slice(0, 10);
  const initialCheckIn =
    sp.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(sp.checkIn)
      ? sp.checkIn
      : addCalendarDays(baseDate, 1);
  const initialCheckOut =
    sp.checkOut &&
    /^\d{4}-\d{2}-\d{2}$/.test(sp.checkOut) &&
    sp.checkOut > initialCheckIn
      ? sp.checkOut
      : addCalendarDays(initialCheckIn, 2);

  const writable = ["owner", "manager"].includes(data.accessRole);
  const attribution: Record<string, string> = {};
  if (sp.utm_source) attribution.utm_source = sp.utm_source;
  if (sp.utm_medium) attribution.utm_medium = sp.utm_medium;
  if (sp.utm_campaign) attribution.utm_campaign = sp.utm_campaign;
  if (sp.ref) attribution.ref = sp.ref;

  return (
    <div
      className="container"
      style={{
        padding: embedMode ? "1rem" : "2rem 1rem",
        maxWidth: "980px",
        margin: "0 auto",
      }}
    >
      <header style={{ marginBottom: "1.25rem" }}>
        <p className="badge teal">
          Direct Booking Engine · Pay at Property &amp; Sandbox Checkout · Live
          Payment Gateway Disabled
        </p>
        <h1>
          {data.prop.name} —{" "}
          {embedMode ? "Direct Booking Widget" : "Direct Booking Engine"}
        </h1>
        <p className="muted">
          {data.prop.address} · Timezone: {data.prop.timezone || "UTC"} ·
          Authoritative settlement currency: {settlementCurrency}
        </p>
        {!embedMode && (
          <p>
            <Link href="/app/reservations" className="btn">
              ← Back to Reservations Workspace
            </Link>
          </p>
        )}
      </header>

      <main className="stack-lg">
        <BookingEngineClient
          property={{
            id: data.prop.id,
            name: data.prop.name,
            address: data.prop.address ?? "",
            timezone: data.prop.timezone || "UTC",
            defaultHoldTtlMinutes: Number(
              data.prop.default_hold_ttl_minutes ?? 15,
            ),
            checkInTime: String(data.prop.check_in_time ?? "15:00:00").slice(
              0,
              5,
            ),
            checkOutTime: String(data.prop.check_out_time ?? "11:00:00").slice(
              0,
              5,
            ),
            policies: (data.prop.policies ?? {}) as Record<string, unknown>,
          }}
          rooms={data.rooms.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            category_kind: String(r.category_kind ?? "room"),
            capacity: Number(r.capacity ?? 2),
            units: Number(r.units ?? 1),
            base_occupancy: Number(r.base_occupancy ?? 2),
            max_adults: Number(r.max_adults ?? r.capacity ?? 2),
            max_children: Number(r.max_children ?? 0),
            max_infants: Number(r.max_infants ?? 0),
            max_extra_beds: Number(r.max_extra_beds ?? 0),
          }))}
          ratePlans={data.ratePlans.map((rp) => ({
            id: String(rp.id),
            room_type_id: String(rp.room_type_id),
            code: String(rp.code),
            name: String(rp.name),
            currency_code: String(rp.currency_code),
            pricing_mode: String(rp.pricing_mode ?? "tax_exclusive"),
            pricing_basis: String(rp.pricing_basis ?? "per_room"),
            meal_plan: String(rp.meal_plan ?? "room_only"),
            base_rate_minor: String(rp.base_rate_minor),
          }))}
          packages={data.packages.map((pk) => ({
            id: String(pk.id),
            rate_plan_id: String(pk.rate_plan_id),
            code: String(pk.code),
            name: String(pk.name),
            currency_code: String(pk.currency_code),
            start_iso: String(pk.start_iso),
            end_iso: String(pk.end_iso),
          }))}
          images={data.images.map((im) => ({
            id: String(im.id),
            room_type_id: im.room_type_id ? String(im.room_type_id) : null,
            url: String(im.url),
            alt_text: String(im.alt_text ?? ""),
            is_primary: Boolean(im.is_primary),
          }))}
          settlementCurrency={settlementCurrency}
          locale={locale}
          initialCheckIn={initialCheckIn}
          initialCheckOut={initialCheckOut}
          embedMode={embedMode}
          writable={writable}
          attribution={attribution}
        />

        <section className="panel" aria-labelledby="s2-settlement-heading">
          <h2 id="s2-settlement-heading">
            Settlement currency &amp; attribution clarity (C-09, C-10)
          </h2>
          <p>{disclosure.disclosureText}</p>
          <p className="muted">
            Campaign UTM attribution:{" "}
            {sp.utm_source || sp.utm_campaign || sp.ref
              ? `source=${sp.utm_source ?? "direct"} · medium=${sp.utm_medium ?? "none"} · campaign=${sp.utm_campaign ?? "none"} · referral=${sp.ref ?? "none"}`
              : "direct (no UTM parameters supplied)"}
          </p>
        </section>

        <section className="panel" aria-labelledby="s2-compare-heading">
          <h2 id="s2-compare-heading">
            Room &amp; rate catalogue summary (C-02, C-03)
          </h2>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Room and rate catalogue summary"
          >
            <table>
              <thead>
                <tr>
                  <th>Accommodation</th>
                  <th>Category</th>
                  <th>Occupancy</th>
                  <th>Active Rate Plans</th>
                </tr>
              </thead>
              <tbody>
                {data.rooms.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      No room categories configured yet.
                    </td>
                  </tr>
                ) : (
                  data.rooms.map((rm) => {
                    const plans = data.ratePlans.filter(
                      (rp) => rp.room_type_id === rm.id,
                    );
                    return (
                      <tr key={rm.id}>
                        <td>{rm.name}</td>
                        <td>{rm.category_kind}</td>
                        <td>Up to {rm.capacity} guests</td>
                        <td>
                          {plans.length === 0
                            ? "No active rate plan"
                            : plans
                                .map(
                                  (rp) =>
                                    `${rp.name} (${formatMinorCurrency(BigInt(rp.base_rate_minor), rp.currency_code, locale)} / night · ${rp.meal_plan})`,
                                )
                                .join(" · ")}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel" aria-labelledby="s2-gate-heading">
          <h2 id="s2-gate-heading">
            Release &amp; payment safety notice (D-012)
          </h2>
          <p className="muted">
            Public anonymous checkout and live PSP payment processing remain
            disabled until the Booking Engine and Payments &amp; Refunds modules
            pass formal release gates and separate provider approval.
          </p>
        </section>
      </main>
    </div>
  );
}
