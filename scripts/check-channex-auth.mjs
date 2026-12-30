// Standalone GET only. No package installation, PMS session or database.
const key = process.env.CHANNEX_STAGING_API_KEY;
if (
  !key?.trim() ||
  Object.keys(process.env).some(
    (k) => k.includes("DATABASE_URL") || k === "PGHOST",
  )
) {
  console.error("Missing staging secret or unexpected database configuration.");
  process.exitCode = 1;
} else {
  try {
    const response = await fetch(
      "https://staging.channex.io/api/v1/properties?pagination[limit]=1",
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "user-api-key": key, Accept: "application/json" },
      },
    );
    console.log("Channex staging GET /properties HTTP", response.status);
    if (response.status !== 200) throw new Error();
    const result = await response.json();
    if (
      !Array.isArray(result.data) ||
      result.data.length > 1 ||
      !Number.isInteger(result.meta?.total)
    )
      throw new Error();
    console.log("Staging authentication and properties response verified.");
  } catch {
    console.error(
      "Authentication or response validation failed. Body withheld.",
    );
    process.exitCode = 1;
  }
}
