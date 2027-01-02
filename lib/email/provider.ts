export type DeliveryMessage = {
  id: string;
  mailbox?: import("./routing").Mailbox;
  brand?: string;
  replyTo?: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
};
export type DeliveryReceipt = {
  outcome: "accepted" | "simulated";
  receipt: string;
};
export interface EmailProvider {
  send(message: DeliveryMessage): Promise<DeliveryReceipt>;
  verify?(): Promise<void>;
  prepare?(message: DeliveryMessage): Promise<void>;
  close?(): void;
}
export class DeliveryError extends Error {
  constructor(
    public code: string,
    public permanent = false,
    public haltBatch = false,
  ) {
    super(code);
  }
}
export class TestEmailProvider implements EmailProvider {
  messages = new Map<string, DeliveryMessage>();
  async send(message: DeliveryMessage): Promise<DeliveryReceipt> {
    this.messages.set(message.id, message);
    return { outcome: "simulated", receipt: `test:${message.id}` };
  }
}
