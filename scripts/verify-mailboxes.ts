import { mailboxes, mailboxProvider } from "../lib/email/routing";
for (const box of mailboxes) {
  try {
    const provider = mailboxProvider(box);
    try {
      await provider.verify?.();
      console.log(box, "SMTP authentication passed");
    } finally {
      provider.close?.();
    }
  } catch {
    console.error(box, "SMTP configuration or authentication failed");
    process.exitCode = 1;
  }
}
