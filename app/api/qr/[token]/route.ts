import { transaction } from "../../../../lib/db";
import {
  hashQrServiceToken,
  submitGuestPortalRequest,
  verifyAndLoadGuestPortal,
} from "../../../../lib/s3/operations-service";
import {
  checkOrigin,
  HttpError,
  rateLimit,
  responseError,
} from "../../../../lib/security";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    const data = await transaction(null, (db) =>
      verifyAndLoadGuestPortal(db, token),
    );
    if (!data) {
      throw new HttpError(404, "Guest service link is invalid or expired");
    }
    return Response.json(data);
  } catch (e) {
    return responseError(e);
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    checkOrigin(req);
    const { token } = await params;
    const body = await req.json();
    const requestRecord = await transaction(null, async (db) => {
      await rateLimit(db, `qr-portal:${hashQrServiceToken(token)}`, 20, 600);
      return submitGuestPortalRequest(db, token, body);
    });
    return Response.json({ ok: true, request: requestRecord });
  } catch (e) {
    return responseError(e);
  }
}
