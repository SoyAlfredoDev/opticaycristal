import { customerAdminSession } from "@/lib/clients/admin";
import { addReminderEvent, reminderHistory } from "@/lib/clients/reminder-history";
import { labels, type EventKind } from "@/lib/clients/reminder-policy";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import styles from "./ClientSpace.module.css";

export async function ReminderHistory({user,failed}:{user:string;failed:boolean}) {
  const staff = await customerAdminSession();
  if (staff?.role !== "administrator" || !staff.staffId) return null;
  const rows = await reminderHistory(user).catch(() => null);
  if (!rows) return <p role="alert">Historial no disponible. No enviar recordatorios.</p>;
  const lastId = rows[0]?.id ?? "";
  async function record(form: FormData) {
    "use server";
    const current = await customerAdminSession();
    if (current?.role !== "administrator" || !current.staffId) throw Error("Acceso restringido");
    const path = "/admin/clientes/" + encodeURIComponent(user);
    const kind = String(form.get("kind")) as EventKind;
    if(kind==="reserve") throw Error("Reserva exclusiva del agente");
    try {
      await addReminderEvent(user,current.staffId,kind,String(form.get("until") || "") || null,lastId);
    } catch {
      redirect(path + "?gestion=error#recordatorios");
    }
    revalidatePath(path);
    redirect(path + "#recordatorios");
  }
  return <section id="recordatorios" className={styles.panel}>
    <h2>Historial de recordatorios</h2>
    <p className={styles.small}>Registro interno. Guardar una gestión no envía mensajes ni modifica pagos.</p>
    {failed && <p role="alert">No se guardó la gestión. Revisa el saldo, la fecha y el historial antes de continuar. Comprueba si ya hay otra gestión registrada.</p>}
    <form action={record} className={styles.section}>
      <label className={styles.field}>Gestión
        <select className={styles.input} name="kind" required defaultValue="">
          <option value="" disabled>Selecciona una gestión</option>
          {Object.entries(labels).filter(([key])=>key!=="reserve").map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className={styles.field}>Fecha solo para promesas (máximo 7 días corridos)
        <input type="date" name="until" className={styles.input}/>
      </label>
      <button className={styles.button} type="submit">Guardar gestión</button>
    </form>
    {rows.length === 0 ? <p>Sin gestiones registradas.</p> :
      <ol>{rows.map(r=><li key={r.id}><time>{r.day} · {r.time}</time> — {labels[r.kind]} ({r.automatic ? "Agente" : "Administración"}){r.numbers && " · Cuota " + r.numbers}{r.until && " hasta el " + r.until}</li>)}</ol>}
  </section>;
}
