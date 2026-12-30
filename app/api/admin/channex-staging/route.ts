import {
  checkOrigin,
  requireAdmin,
  responseError,
} from "../../../../lib/security";
import {
  actionSchema,
  stagingAdmin,
} from "../../../../lib/s4/channex-staging-admin";
import { Failure } from "../../../../lib/s4/channex-staging";
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const actor = await requireAdmin();
    const { action } = actionSchema.parse(await req.json());
    if (!process.env.CHANNEX_STAGING_API_KEY?.trim())
      return Response.json(
        { error: "Staging key is not configured" },
        { status: 503 },
      );
    try {
      const result = await stagingAdmin(actor.id, action);
      return Response.json(result, {
        status: "verified" in result && !result.verified ? 502 : 200,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (e) {
      return Response.json(
        {
          error: "Staging request failed",
          status: e instanceof Failure ? e.status : 500,
        },
        { status: 502 },
      );
    }
  } catch (e) {
    return responseError(e);
  }
}
