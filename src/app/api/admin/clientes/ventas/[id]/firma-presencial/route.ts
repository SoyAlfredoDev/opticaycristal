import { customerAdminSession } from "@/lib/clients/admin";
import { privateJson, readClientBody, sameClientOrigin } from "@/lib/clients/http";
import { changeSaleState, SaleError } from "@/lib/clients/sales";

export const runtime = "nodejs";

// The signed PDF permits 2 MB of binary data plus Base64 and form metadata.
const MAX_CONFIRMATION_REQUEST_BYTES = 2_700_000;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await customerAdminSession();
  if (!staff) return privateJson({ error: "Acceso restringido." }, 401);
  if (!sameClientOrigin(request)) return privateJson({ error: "Origen no permitido." }, 403);
  const { id } = await params;

  let raw: unknown;
  try {
    raw = await readClientBody(request, MAX_CONFIRMATION_REQUEST_BYTES);
  } catch {
    return privateJson({ error: "No pudimos leer la confirmación. Revisa que el PDF firmado no supere 2 MB." }, 400);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return privateJson({ error: "Datos de firma no válidos." }, 400);
  }

  try {
    return privateJson({ id: await changeSaleState({ ...raw, action: "sign", saleId: id }, staff.u) });
  } catch (error) {
    if (error instanceof SaleError) return privateJson({ error: error.message }, 400);
    return privateJson({ error: "No pudimos confirmar la firma. Inténtalo nuevamente." }, 503);
  }
}
