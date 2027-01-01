export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.EMAIL_WORKER_ENABLED === "true" &&
    process.env.EMAIL_SENDING_ENABLED === "true" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { startMailWorker } = await import("./lib/email/background");
    startMailWorker();
  }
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
