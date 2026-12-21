import "server-only";
import type { PoolClient } from "pg";
import { createHash } from "node:crypto";
import { clientPool, clientTable as t } from "./db";
import { clientFingerprint, revealClientValue } from "./privacy";
import { canRecord, isDue, localDay, type ReminderEvent, type EventKind } from "./reminder-policy";

type Reader = Pick<PoolClient, "query">;
const zone = "America/Santiago";
const bot = "optica-cuotas";
const log = () => t("oc_client_reminders");
const runs = () => t("oc_client_reminder_runs");
const time = (d: Date) => new Intl.DateTimeFormat("en-GB",{ timeZone:zone,hour:"2-digit",hourCycle:"h23" }).format(d);

export async function lastReminderRun() {
  return (await clientPool().query<{mode:string;moment:string}>(`
    SELECT mode, to_char(checked_at AT TIME ZONE 'America/Santiago','DD/MM/YYYY HH24:MI') AS moment
    FROM ${runs()} ORDER BY checked_at DESC LIMIT 1`)).rows[0] ?? null;
}

export async function recordRun(mode:"check"|"daily") {
  const result = await clientPool().query(`INSERT INTO ${runs()}(mode) VALUES($1)
    ON CONFLICT(local_day,mode) DO UPDATE SET checked_at=now() RETURNING mode, local_day::text AS day`,[mode]);
  return result.rows[0];
}

export async function reminderHistory(user:string, db:Reader=clientPool()) {
  return (await db.query<ReminderEvent & {time:string;id:string;automatic:boolean;numbers:string|null}>(`
    SELECT r.id::text,kind,local_day::text AS day,promise_until::text AS until, actor=$2 AS automatic,
      to_char(created_at AT TIME ZONE 'America/Santiago','HH24:MI') AS time,
      (SELECT string_agg(x->>'number',', ') FROM jsonb_array_elements(r.installments) x) AS numbers
    FROM ${log()} r WHERE user_id=$1 ORDER BY r.id DESC`,[user,bot])).rows;
}

type Due = { sale:string; number:number; due:string; amount:number; paid:number; remaining:number;
  payload_enc:string; content_hash:string; phone:string; first:string; blocked:boolean };
async function pending(db:Reader, user:string, now:Date, lock=false) {
  const day=localDay(now);
  const rows=(await db.query<Due>(`
    SELECT s.id AS sale,s.remaining,i.number,i.due_date::text AS due,i.amount,i.paid,
      u."whatsappCipher" AS phone,u."firstName" AS first,c.payload_enc,c.content_hash,
      EXISTS (SELECT 1 FROM ${t("oc_client_webpay")} w WHERE w.sale_id=s.id
        AND w.state IN ('quoted','creating','ready','confirming','unknown','review')) AS blocked
    FROM ${t("oc_client_sales")} s JOIN ${t("oc_client_user")} u ON u.id=s.user_id
      JOIN ${t("oc_client_installments")} i ON s.id=i.sale_id
      JOIN ${t("oc_client_commitments")} c ON c.sale_id=s.id AND c.user_id=u.id
    WHERE s.user_id=$1 AND u."whatsappVerified" AND s.identity_checked
      AND s.status='active' AND s.remaining>0 AND i.amount>i.paid
    ORDER BY i.due_date,s.id,i.number ${lock ? "FOR SHARE OF s,i,u,c" : ""}`,[user])).rows;
  const due=rows.filter(r=>isDue(day,r.due,r.amount,r.paid));
  if (!due.length || rows.some(r=>r.blocked || r.sale!==rows[0].sale) ||
    rows.reduce((total,r)=>total+r.amount-r.paid,0)!==rows[0].remaining) return null;
  const first=due[0];
  const phone=revealClientValue(first.phone,"whatsapp").replace(/[ ()-]/g,"");
  const document=revealClientValue(first.payload_enc,"contract-document");
  if (!/^\+569\d{8}$/.test(phone) || createHash("sha256").update(document).digest("hex")!==first.content_hash) return null;
  // Also exclude a shared contact when the other credit is not due today.
  const others=await db.query<{phone:string}>(`SELECT u."whatsappCipher" AS phone
    FROM ${t("oc_client_user")} u WHERE u.id<>$1 AND EXISTS
    (SELECT 1 FROM ${t("oc_client_sales")} s WHERE s.user_id=u.id AND s.status='active' AND s.remaining>0)`,[user]);
  if (others.rows.some(r=>revealClientValue(r.phone,"whatsapp").replace(/[ ()-]/g,"")===phone)) return null;
  const agreement=JSON.parse(document);
  if (agreement.sale?.id!==first.sale || agreement.customer?.whatsapp?.replace(/[ ()-]/g,"")!==phone ||
      !rows.every(r=>agreement.installments?.some((i:{number:number;dueDate:string;amount:number})=>
        i.number===r.number && i.dueDate===r.due && i.amount===r.amount))) return null;
  const installments=due.map(r=>({sale:r.sale,number:r.number,due:r.due,balance:r.amount-r.paid}));
  const version=clientFingerprint(JSON.stringify([day,user,phone,first.first,installments]),"reminder-review");
  return { first:first.first,phone,installments,version };
}

async function eligible(db:Reader,user:string,now:Date) {
  const day=localDay(now);
  const history=await reminderHistory(user,db);
  const email=(await db.query<{day:string;state:string}>(`SELECT state,
    (updated_at AT TIME ZONE 'America/Santiago')::date::text AS day FROM ${t("oc_client_installment_reminders")}
    WHERE customer_id=$1 AND state IN ('processing','accepted','review')
    AND updated_at >= now()-interval '8 days'`,[user])).rows;
  if (email.some(e=>e.state!=="accepted")) return false;
  return canRecord([...history,...email.map(e=>({day:e.day,kind:"other" as const,until:null}))],{kind:"reserve",day,until:null});
}

export async function scanReminders(now=new Date(),details=false) {
  const day=localDay(now), pool=clientPool();
  const candidates=(await pool.query<{id:string}>(`SELECT DISTINCT s.user_id AS id
    FROM ${t("oc_client_sales")} s JOIN ${t("oc_client_installments")} i ON i.sale_id=s.id
    WHERE s.status='active' AND s.remaining>0 AND i.amount>i.paid AND
      (i.due_date<=$1::date OR i.due_date=$1::date+3) ORDER BY id`,[day])).rows;
  const list=[];
  for (const {id} of candidates) {
    if (!await eligible(pool,id,now)) continue;
    const item=await pending(pool,id,now);
    if(item) list.push({id,...item,lastId:(await reminderHistory(id,pool))[0]?.id??""});
  }
  return {day, candidates:candidates.length,reviewable:list.length,
    ...(details && time(now)==="10" ? {list} : {})};
}

export async function addReminderEvent(user:string,actor:string,kind:EventKind,
  until:string|null,lastId:string,version?:string) {
  const db=await clientPool().connect();
  try {
    await db.query("BEGIN");
    const locked=await db.query(`SELECT id FROM ${t("oc_client_user")} WHERE id=$1 FOR UPDATE`,[user]);
    if (!locked.rowCount) throw Error("Cliente no disponible");
    const rows=await reminderHistory(user,db);
    const now=new Date(), day=localDay(now);
    if((rows[0]?.id??"")!==lastId || !canRecord(rows,{kind,day,until})) throw Error("Revisar historial");
    let items=null;
    if(kind==="reserve"){
      if(actor!==bot || time(now)!=="10" || !await eligible(db,user,now)) throw Error("Revisión pendiente");
      const current=await pending(db,user,now,true);
      if (!current || current.version!==version) throw Error("Datos desactualizados");
      items=JSON.stringify(current.installments);
    }
    if(kind==="sent" || kind==="failed"){
      const reservation=rows.find(e=>e.kind==="reserve");
      if(!reservation || (actor===bot && reservation.id!==lastId)) throw Error("Comprobar reserva");
      const original=await db.query(`SELECT installments FROM ${log()} WHERE id=$1 AND user_id=$2`,[reservation.id,user]);
      items=JSON.stringify(original.rows[0].installments);
    }
    const result=await db.query(`INSERT INTO ${log()}(user_id,actor,kind,local_day,promise_until,installments)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id::text,kind`,[user,actor,kind,day,until,items]);
    await db.query("COMMIT");
    return result.rows[0];
  } catch(error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {db.release();}
}
