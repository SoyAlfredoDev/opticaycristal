"use client";
import { useRef,useState,type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { durableAction,SalesRequestError,salesAction } from "./sales-client";
import { postCalendarPayment } from "./payment-calendar-client";
import { clp } from "@/lib/clients/types";
import styles from "./ClientSpace.module.css";
export function RecordPayment({ saleId, remaining, collection }: { saleId: string; remaining: number; collection?: { date: string; amount: number } }) {
 const router=useRouter(),pending=useRef<Record<string,unknown>|null>(null),inFlight=useRef(false);
 const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(false),[review,setReview]=useState(false);
 const [interestInfo,setInterestInfo]=useState<{annualRate:number;due:number;signaturePending?:boolean}|null>(null),[interestPaid,setInterestPaid]=useState("0"),[interestWaived,setInterestWaived]=useState("0"),[waiverReason,setWaiverReason]=useState("");
 async function consultInterest(){setBusy(true);setError("");try{const data=await salesAction({action:"interest",saleId,paidOn:date});setInterestInfo(data.interest);setInterestPaid(String(data.interest.due));setInterestWaived("0");setReview(false);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const [amount,setAmount]=useState(collection ? String(collection.amount) : ""),[date,setDate]=useState(collection?.date ?? ""),[reference,setReference]=useState("");
 const [method, setMethod] = useState("cash");
 const [receipt, setReceipt] = useState<File | null>(null);
 const slot = `oc_calendar_payment_${saleId}`;
 async function savePayment(body: Record<string, unknown>) {
   if (!collection) return durableAction(body);
   const form = new FormData();
   form.set("action", "payment");
   form.set("payment", JSON.stringify(body));
   form.set("method", method);
   if (receipt) form.set("receipt", receipt);
   return postCalendarPayment(form);
 }
 async function submit(e: FormEvent) {
   e.preventDefault();
   if (inFlight.current) return;
   if (collection && method === "transfer" && !receipt) {
     setError("Adjunta el comprobante de la transferencia.");
     return;
   }
   if (!review) { setReview(true); return; }
   inFlight.current = true;
   const requestKey = (collection ? sessionStorage.getItem(slot) : null) ?? crypto.randomUUID();
   pending.current ??= {
     action: "payment", saleId, amount: Number(amount), paidOn: date, reference, requestKey,
     ...(interestInfo?.annualRate ? {
       interestAmount: Number(interestPaid), interestWaived: Number(interestWaived),
       waiverReason: Number(interestWaived) > 0 ? waiverReason : undefined,
     } : {}),
   };
   if (collection) sessionStorage.setItem(slot, String(pending.current.requestKey));
   setBusy(true);
   setLocked(true);
   setError("");
   try {
     await savePayment(pending.current);
     if (collection) sessionStorage.removeItem(slot);
     setDone(true);
     router.refresh();
   } catch (cause) {
     setError(cause instanceof Error ? cause.message : "No pudimos guardar el pago.");
     if (cause instanceof SalesRequestError && cause.status < 500 && cause.status !== 401 && cause.status !== 403) {
       if (collection) sessionStorage.removeItem(slot);
       pending.current = null;
       setLocked(false);
       setReview(false);
     }
   } finally {
     inFlight.current = false;
     setBusy(false);
   }
 }
 if(done)return <p role="status">{Number(amount)+Number(interestPaid)===0?"Condonación registrada.":"Pago registrado."}</p>;
 return (
   <form className={`${styles.form} ${styles.section}`} onSubmit={submit}>
     <h3>{collection ? "Registrar abono" : "Registrar pago"}</h3>
     {error && <p role="alert" className={styles.error}>{error}</p>}
     {collection && <label className={styles.field}>Medio de pago
       <select className={styles.input} value={method} disabled={locked || busy} onChange={e => {
         setMethod(e.target.value); setReview(false); setError("");
       }}>
         <option value="cash">Efectivo</option>
         <option value="transfer">Transferencia</option>
       </select>
     </label>}
     <label className={styles.field}>Monto recibido
       <input className={styles.input} type="number" min={interestInfo?.annualRate ? 0 : 1}
         max={remaining} required value={amount} disabled={locked || busy}
         onChange={e => { setAmount(e.target.value); setReview(false); }} />
     </label>
     <label className={styles.field}>Fecha del pago
       <input className={styles.input} type="date" required value={date} disabled={locked || busy}
         onChange={e => {
           setDate(e.target.value); setInterestInfo(null); setInterestPaid("0");
           setInterestWaived("0"); setReview(false);
         }} />
     </label>
     <button className={styles.button} type="button" disabled={!date || busy || locked} onClick={consultInterest}>
       Consultar mora para esta fecha
     </button>
     {interestInfo && <p className={styles.small}>{interestInfo.annualRate
       ? `Mora calculada: ${clp(interestInfo.due)}. Se registra separada del capital; verifica el máximo legal al liquidar.`
       : interestInfo.signaturePending
       ? "La firma del compromiso está pendiente. Puedes registrar un abono a capital sin mora."
       : "Esta venta no tiene interés moratorio aplicable."}</p>}
     {Boolean(interestInfo?.annualRate) && <>
       <label className={styles.field}>Mora recibida
         <input className={styles.input} type="number" min={0} max={interestInfo?.due} value={interestPaid}
           disabled={locked || busy} onChange={e => { setInterestPaid(e.target.value); setReview(false); }} />
       </label>
       <details>
         <summary>Condonar mora</summary>
         <label className={styles.field}>Monto condonado
           <input className={styles.input} type="number" min={0} max={interestInfo?.due} value={interestWaived}
             disabled={locked || busy} onChange={e => { setInterestWaived(e.target.value); setReview(false); }} />
         </label>
         {Number(interestWaived) > 0 && <label className={styles.field}>Motivo de condonación
           <input className={styles.input} value={waiverReason} minLength={3} maxLength={240} required disabled={locked || busy}
             onChange={e => { setWaiverReason(e.target.value); setReview(false); }} />
         </label>}
       </details>
     </>}
     <label className={styles.field}>{collection ? "Referencia del pago" : "Referencia o comprobante"}
       <input className={styles.input} required maxLength={160} value={reference} disabled={locked || busy}
         onChange={e => { setReference(e.target.value); setReview(false); }} />
       <span className={styles.small}>Visible para el cliente.</span>
     </label>
     {collection && <label className={styles.field}>Comprobante {method === "transfer" ? "obligatorio" : "opcional"}
       <input className={styles.input} type="file" accept=".pdf,.jpg,.jpeg,.png" required={method === "transfer"}
         disabled={locked || busy} onChange={e => { setReceipt(e.target.files?.[0] ?? null); setReview(false); setError(""); }} />
       <span className={styles.small}>PDF, JPG o PNG. Máximo 3 MB.</span>
     </label>}
     {review && <div className={styles.reviewBox}>
       <strong>{clp(Number(amount) + Number(interestPaid))}</strong>
       <p>Capital: {clp(Number(amount))}{Number(interestPaid) > 0 && <> · Mora recibida: {clp(Number(interestPaid))}</>}
         {Number(interestWaived) > 0 && <> · Mora condonada: {clp(Number(interestWaived))}</>}</p>
       <p>{date.split("-").reverse().join("/")} · {reference}</p>
       {collection && <p>{method === "transfer" ? "Transferencia" : "Efectivo"}{receipt && <> · {receipt.name}</>}</p>}
     </div>}
     <button className={styles.button} disabled={busy}>
       {busy ? "Guardando…" : locked ? "Reintentar el mismo pago" : review ? "Confirmar pago" : "Revisar pago"}
     </button>
   </form>
 );
}
