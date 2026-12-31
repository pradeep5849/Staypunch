export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.CHANNEX_STAGING_ENABLED === "true" &&
    process.env.CHANNEX_STAGING_ACTOR_ID &&
    process.env.CHANNEX_STAGING_BINDING
  ) {
    const { startRecovery } = await import("./lib/s4/staging-recovery");
    startRecovery();
  }
}
