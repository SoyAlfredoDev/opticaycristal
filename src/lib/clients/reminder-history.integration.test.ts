// @vitest-environment node
import {PGlite} from "@electric-sql/pglite";
import {createHash,randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {it,expect,vi,beforeAll,afterAll} from "vitest";
import {addReminderEvent,reminderHistory,recordRun,scanReminders,lastReminderRun} from "./reminder-history";
import {protectClientValue} from "./privacy";

const db=new PGlite();
const query=async (sql:string,params?:unknown[])=>{
  const r=await db.query(sql,params);
  return {...r,rowCount:r.rows.length};
};
vi.mock("./db",()=>({clientTable:(name:string)=>name,clientPool:()=>({query,
  connect:async()=>({query,release:()=>{}})})}));

beforeAll(async()=>{
  vi.stubEnv("CLIENT_DATA_KEY",randomBytes(32).toString("base64"));
  await db.exec("CREATE SCHEMA qa;SET search_path=qa;");
  for (const f of ["001-customers","002-sales","003-audit","010-payment-commitments","035-installment-reminders","036-whatsapp-reminders","036-whatsapp-reminders"]) {
    await db.exec(await readFile("sql/clients/"+f+".sql","utf8"));
  }
  await db.exec("CREATE TABLE oc_client_webpay(sale_id text,state text)");
  const phone="+56900000000";
  await query(`INSERT INTO oc_client_user(id,name,email,"firstName","lastName","rutCipher","rutHash","whatsappCipher","whatsappVerified")
    VALUES('u','Prueba','sin-envio@example.invalid','Prueba','QA','qa','qa',$1,true)`,[protectClientValue(phone,"whatsapp")]);
  await db.exec(`INSERT INTO oc_client_products VALUES('p','Lentes',10000,'qa',now());
    INSERT INTO oc_client_sales(id,user_id,request_key,request_data,product_id,product_name,quantity,protected_cost,total,net,vat,deposit,credit,remaining,tier_code,max_percent,max_amount,installment_count,identity_checked,commitment_version,created_by)
    VALUES('s','u','k','{}','p','Prueba',1,10000,30000,25210,4790,18000,12000,11000,'start',40,20000,1,true,'qa','qa');
    INSERT INTO oc_client_installments(id,sale_id,number,due_date,amount,paid) VALUES('i','s',1,'2026-12-21',12000,1000)`);
  const body=JSON.stringify({customer:{whatsapp:phone},sale:{id:"s"},installments:[{number:1,amount:12000,dueDate:"2026-12-21"}]});
  await query("INSERT INTO oc_client_commitments(sale_id,user_id,version,payload_enc,content_hash,prepared_by) VALUES('s','u','qa',$1,$2,'qa')",
    [protectClientValue(body,"contract-document"),createHash("sha256").update(body).digest("hex")]);
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-12-21T13:00:00Z"));
},30000);
afterAll(async()=>{vi.useRealTimers();vi.unstubAllEnvs();await db.close()});

it("guarda la comprobación sin generar una gestión de cliente",async()=>{
  await recordRun("check");
  expect((await lastReminderRun())?.mode).toBe("check");
  expect(await reminderHistory("u")).toHaveLength(0);
});
it("revalida WhatsApp, pago, pausa y versión, persiste el resultado y evita duplicados",async()=>{
  const inspect=async()=>scanReminders(new Date(),true);
  const first=(await inspect()).list![0];
  expect(first.installments[0].balance).toBe(11000);
  await db.exec('UPDATE oc_client_user SET "whatsappVerified"=false');
  expect((await inspect()).reviewable).toBe(0);
  await db.exec('UPDATE oc_client_user SET "whatsappVerified"=true');
  await db.exec("INSERT INTO oc_client_webpay VALUES('s','confirming')");
  expect((await inspect()).reviewable).toBe(0);
  await db.exec("UPDATE oc_client_webpay SET state='cancelled'");
  const h=await addReminderEvent("u","admin","hold",null,"");
  expect((await inspect()).reviewable).toBe(0);
  const resumed=await addReminderEvent("u","admin","resume",null,h.id);
  const reserve=(id:string,version:string)=>addReminderEvent("u","optica-cuotas","reserve",null,id,version);
  await expect(reserve("",first.version)).rejects.toThrow();
  await db.exec("UPDATE oc_client_installments SET paid=2000;UPDATE oc_client_sales SET remaining=10000");
  await expect(reserve(resumed.id,first.version)).rejects.toThrow();
  const current=(await inspect()).list![0];
  const reserved=await reserve(current.lastId,current.version);
  expect((await inspect()).reviewable).toBe(0);
  await expect(reserve(current.lastId,current.version)).rejects.toThrow();
  const sent=await addReminderEvent("u","optica-cuotas","sent",null,reserved.id);
  expect((await reminderHistory("u"))[0]).toMatchObject({kind:"sent",id:sent.id,automatic:true,numbers:"1"});
  await expect(addReminderEvent("u","optica-cuotas","sent",null,reserved.id)).rejects.toThrow();
  expect((await inspect()).reviewable).toBe(0);
  await addReminderEvent("u","admin","promise","2026-12-28",sent.id);
  vi.setSystemTime(new Date("2026-12-28T13:00:00Z"));
  expect((await inspect()).reviewable).toBe(0);
  vi.setSystemTime(new Date("2026-12-29T13:00:00Z"));
  expect((await inspect()).reviewable).toBe(1);
  await db.exec("UPDATE oc_client_installments SET paid=12000;UPDATE oc_client_sales SET remaining=0");
  expect((await inspect()).reviewable).toBe(0);
});
