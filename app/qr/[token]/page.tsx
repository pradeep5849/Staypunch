import { notFound } from "next/navigation";
import { transaction } from "../../../lib/db";
import { verifyAndLoadGuestPortal } from "../../../lib/s3/operations-service";
import { QrGuestPortalClient } from "../../../components/qr-guest-portal";

export const dynamic = "force-dynamic";

export default async function QrGuestPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const portal = await transaction(null, async (db) => {
    const ready = (
      await db.query(
        "SELECT to_regclass('public.guest_service_tokens') IS NOT NULL AS ok",
      )
    ).rows[0]?.ok;
    if (!ready) return null;
    const loaded = await verifyAndLoadGuestPortal(db, token);
    if (!loaded) return null;
    return loaded;
  });
  if (!portal) notFound();

  return (
    <main className="container" style={{ padding: "32px 16px" }}>
      <header style={{ marginBottom: 24 }}>
        <p className="eyebrow">
          QR Guest Services Preview · Coming Soon · Scoped to Active Stay
        </p>
        <h1>
          Welcome, {portal.context.guest_first_name} — Room{" "}
          {portal.context.unit_label}
        </h1>
        <p className="muted">
          {portal.context.property_name} · Confirmation{" "}
          {portal.context.confirmation_code} · Stay active through{" "}
          {String(portal.context.check_out_date).slice(0, 10)}
        </p>
      </header>
      <QrGuestPortalClient
        token={token}
        initialRequests={portal.requests.map((r) => ({
          id: r.id,
          category: r.category,
          priority: r.priority,
          status: r.status,
          title: r.title,
          details: r.details,
          guest_messages: Array.isArray(r.guest_messages)
            ? r.guest_messages
            : [],
        }))}
      />
    </main>
  );
}
