import { describe,it,expect } from "vitest";
import { canRecord,isDue,localDay,type ReminderEvent } from "./reminder-policy";
const day = "2026-12-21";
const reserve: ReminderEvent = {kind:"reserve",day,until:null};
const contact = (date:string):ReminderEvent => ({kind:"sent",day:date,until:null});
describe("recordatorios de cuotas",()=>{
  it("calendario local de Santiago",()=>expect(localDay(new Date("2026-12-22T01:30Z"))).toBe(day));
  it("incluye el aviso previo, el vencimiento y la mora anterior",()=>{
    for(const due of ["2026-12-24",day,"2026-10-21"])expect(isDue(day,due,100,80)).toBe(true);
    for(const due of ["2026-12-25","2026-12-23","2026-12-22"])expect(isDue(day,due,100,0)).toBe(false);
    expect(isDue(day,day,100,100)).toBe(false);
  });
  it("deja dos días entre gestiones y limita todos los canales",()=>{
    expect(canRecord([contact("2026-12-20")],reserve)).toBe(false);
    expect(canRecord([contact("2026-12-19")],reserve)).toBe(true);
    expect(canRecord([contact("2026-12-19"),{...contact("2026-12-16"),kind:"other"}],reserve)).toBe(false);
    expect(canRecord([contact("2026-12-19"),contact("2026-12-14")],reserve)).toBe(true);
    expect(canRecord([],{...reserve,day:"2026-12-20"})).toBe(false);
  });
  it("respeta la promesa inclusive y rechaza plazos mayores de siete días",()=>{
    const promise:ReminderEvent={...reserve,kind:"promise",until:"2026-12-28"};
    expect(canRecord([],promise)).toBe(true);
    expect(canRecord([],{...promise,until:"2026-12-29"})).toBe(false);
    expect(canRecord([promise],{...reserve,day:"2026-12-28"})).toBe(false);
    expect(canRecord([promise],{...reserve,day:"2026-12-29"})).toBe(true);
  });
  it("bloquea duplicados, reservas inciertas y comprobantes pendientes",()=>{
    expect(canRecord([{...reserve,day:"2026-11-01"}],reserve)).toBe(false);
    expect(canRecord([{...reserve,kind:"failed"},reserve],reserve)).toBe(false);
    expect(canRecord([],{...reserve,kind:"sent"})).toBe(false);
    expect(canRecord([reserve],{...reserve,kind:"sent"})).toBe(true);
    expect(canRecord([{...reserve,kind:"hold"}],reserve)).toBe(false);
    expect(canRecord([{...reserve,kind:"resume"},{...reserve,kind:"hold"}],reserve)).toBe(true);
  });
});
