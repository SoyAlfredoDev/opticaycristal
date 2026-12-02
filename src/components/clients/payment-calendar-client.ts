"use client";
import { SalesRequestError } from "./sales-client";

export const paymentCalendarApi = "/api/admin/clientes/calendario-pagos";

export async function postCalendarPayment(form: FormData) {
  const response = await fetch(paymentCalendarApi, { method: "POST", body: form });
  const result = await response.json();
  if (!response.ok) throw new SalesRequestError(result.error || "No pudimos guardar el registro.", response.status);
  return result;
}
