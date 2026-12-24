import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Measurement } from "./Measurement";
import { track } from "@/lib/marketing/browser";

vi.mock("next/navigation", () => ({ usePathname: () => location.pathname }));
afterEach(() => {
  document.cookie = "oc_medicion_v1=; Path=/; Max-Age=0";
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});
it("solo registra el primer cambio del formulario y nunca comparte campos ni instala el píxel en el portal", () => {
  const send = vi.fn().mockResolvedValue({});
  vi.stubGlobal("fetch",send);
  window.history.replaceState(null,"","/mi-cuenta/registro");
  render(<><Measurement id="123456789" /><form><input name="rut" aria-label="Dato privado" /></form></>);
  const input = screen.getByLabelText("Dato privado");
  fireEvent.input(input, {target:{value:"dato-privado"}});
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Aceptar"));
  fireEvent.input(input);fireEvent.input(input);
  expect(send.mock.calls.map(call => call[1].headers["X-OC-Event"])).toEqual(["PageView","StartRegistration"]);
  expect(JSON.stringify(send.mock.calls)).not.toContain("dato-privado");
  expect(document.querySelector("script[src*=fbevents]")).toBeNull();
});
it("no carga el Pixel al rechazar, ni con una URL sensible y borra identificadores al retirar el permiso", () => {
  window.history.replaceState(null,"","/optica");
  const ui = <Measurement id="123456789" />;
  const view = render(ui);
  fireEvent.click(screen.getByText("Rechazar"));
  expect(document.querySelector("script[src*=fbevents]")).toBeNull();
  function go(url:string) {
    window.history.replaceState(null,"",url);
    view.rerender(<Measurement id="123456789" />);
  }
  go("/privacidad");
  fireEvent.click(screen.getByText("Aceptar"));
  go("/optica?token=no-compartir");
  expect(document.querySelector("script[src*=fbevents]")).toBeNull();
  go("/");
  expect(document.querySelectorAll("script[src*=fbevents]")).toHaveLength(1);
  track("Lead","id-de-solicitud");
  const pixel = (window as Window & {fbq?: {queue:unknown[][]}}).fbq;
  expect(pixel?.queue).toContainEqual(["track","Lead",{},{eventID:"id-de-solicitud"}]);
  go("/privacidad");
  fireEvent.click(screen.getByText("Desactivar"));
  expect(document.cookie).not.toContain("_fbp=");
  expect(pixel?.queue).toContainEqual(["consent","revoke"]);
});
