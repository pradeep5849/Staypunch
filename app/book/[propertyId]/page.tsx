import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { transaction } from "../../../lib/db";
import { formatMinorCurrency } from "../../../lib/global/currency";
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
  const data = await transaction(u.id, async (db) => {
    try {
      await propertyAccess(db, u, parsed.data, "property.read");
    } catch {
      return null;
    }
    const prop = (
      await db.query("SELECT * FROM properties WHERE id=$1", [parsed.data])
    ).rows[0];
    if (!prop) return null;

    const rooms = (
      await db.query(
        "SELECT id,name,category_kind,capacity,units,base_occupancy FROM room_types WHERE property_id=$1 ORDER BY name",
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
            "SELECT id,room_type_id,code,name,currency_code,pricing_mode,meal_plan,base_rate_minor FROM rate_plans WHERE property_id=$1 AND is_active=true ORDER BY base_rate_minor ASC",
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
            "SELECT id,code,name,currency_code,to_char(start_date,'YYYY-MM-DD') AS start_iso,to_char(end_date,'YYYY-MM-DD') AS end_iso FROM packages WHERE property_id=$1 AND is_active=true ORDER BY code",
            [prop.id],
          )
        ).rows
      : [];
    return { prop, rooms, ratePlans, packages };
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

  return (
    <div
      className="container"
      style={{ padding: "2rem 1rem", maxWidth: "960px", margin: "0 auto" }}
    >
      <header style={{ marginBottom: "1.5rem" }}>
        <p className="badge teal">
          Booking Engine Preview · Coming Soon · Live Payments Disabled
        </p>
        <h1>{data.prop.name} — Direct Booking Preview</h1>
        <p className="muted">
          {data.prop.address} · Timezone: {data.prop.timezone || "UTC"} ·
          Authoritative settlement currency: {settlementCurrency}
        </p>
        <p>
          <Link href="/app/reservations" className="btn">
            ← Back to Reservations Workspace
          </Link>
        </p>
      </header>

      <main className="stack-lg">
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
            Room &amp; rate comparison (C-02, C-03)
          </h2>
          <div className="table-wrap">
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

        <section className="panel" aria-labelledby="s2-upsells-heading">
          <h2 id="s2-upsells-heading">
            Available packages &amp; upsells (C-02)
          </h2>
          {data.packages.length === 0 ? (
            <p className="muted">
              No packages configured yet. Add packages under Rates to display
              upsells here.
            </p>
          ) : (
            <ul>
              {data.packages.map((pkg) => (
                <li key={pkg.id}>
                  <strong>{pkg.name}</strong> ({pkg.code}) · {pkg.currency_code}{" "}
                  · {pkg.start_iso} → {pkg.end_iso}
                </li>
              ))}
            </ul>
          )}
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
