import "server-only";
import { clientFingerprint } from "@/lib/clients/privacy";

// A reminder groups installments for one account and due date. The reference never grants access.
export function reminderReference(customerId: string, dueDate: string) {
  return clientFingerprint(JSON.stringify([customerId, dueDate]), "webpay-reminder");
}
