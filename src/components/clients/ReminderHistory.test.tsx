import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ReminderHistory } from "./ReminderHistory";
const { session, history } = vi.hoisted(() => ({ session: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/clients/admin", () => ({ customerAdminSession: session }));
vi.mock("@/lib/clients/reminder-history", () => ({ reminderHistory: history, addReminderEvent: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const render = async () => renderToStaticMarkup(await ReminderHistory({ user: "qa", failed: false }));
it("protege el historial de clientes", async () => {
  for (const staff of [null, {role:"seller",staffId:"qa"}, {role:"administrator"}]) {
    session.mockResolvedValue(staff);
    expect(await render()).toBe("");
  }
  expect(history).not.toHaveBeenCalled();
});
it("muestra la gestión y la cuota solo a administración", async () => {
  session.mockResolvedValue({role:"administrator",staffId:"qa"});
  history.mockResolvedValue([{ id:"1",kind:"sent",day:"2026-12-21",time:"10:02",automatic:true,numbers:"2" }]);
  const html = await render();
  expect(html).toContain("WhatsApp enviado (Agente) · Cuota 2");
  expect(html).toContain("Guardar gestión");
  expect(html).not.toContain('value="reserve"');
  history.mockRejectedValue(new Error());
  expect(await render()).toContain("No enviar recordatorios");
});
