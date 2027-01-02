import { NextResponse } from "next/server";
import { z } from "zod";
import { transaction } from "../../../../../../lib/db";
import { renderPrintableSaasInvoiceHtml } from "../../../../../../lib/billing/service";
import {
  HttpError,
  requireActor,
  responseError,
} from "../../../../../../lib/security";

export async function GET(
  _req: Request,
  context: { params: Promise<{ invoiceId: string }> },
) {
  try {
    const user = await requireActor();
    const { invoiceId } = await context.params;
    const validId = z.string().uuid().parse(invoiceId);

    return await transaction(user.id, async (db) => {
      const res = await db.query(
        `SELECT i.*, p.name AS property_name
         FROM saas_subscription_invoices i
         JOIN properties p ON p.id = i.property_id
         WHERE i.id = $1`,
        [validId],
      );
      const invoice = res.rows[0];
      if (!invoice) throw new HttpError(404, "Invoice not found");

      if (user.platform_role !== "super_admin") {
        const mem = (
          await db.query(
            "SELECT 1 FROM memberships WHERE user_id=$1 AND property_id=$2",
            [user.id, invoice.property_id],
          )
        ).rows[0];
        if (!mem) throw new HttpError(403, "Forbidden");
      }

      const html = renderPrintableSaasInvoiceHtml(
        invoice,
        String(invoice.property_name ?? "Property"),
      );
      return new NextResponse(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    });
  } catch (err) {
    return responseError(err);
  }
}
