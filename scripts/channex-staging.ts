import { open } from "node:fs/promises";
import { StagingClient } from "../lib/s4/channex-staging";

async function main() {
  const key = process.env.CHANNEX_STAGING_API_KEY;
  if (!key) {
    console.error("CHANNEX_STAGING_API_KEY unavailable");
    process.exitCode = 1;
    return;
  }
  const client = new StagingClient(() => key);
  const action = process.argv[2];
  if (action === "check") {
    await client.request("properties?pagination[limit]=1");
    console.log("Staging properties request succeeded");
  } else if (action === "provision") {
    // Leave a durable lock even after timeout. Never replay ambiguous creates.
    const lock = await open(".channex-provision.lock", "wx", 0o600);
    await lock.close();
    console.log(JSON.stringify(await client.provision()));
  } else throw new Error();
}
main().catch(() => {
  console.error(
    "Staging operation failed. Inspect staging before retrying any creation.",
  );
  process.exitCode = 1;
});
