import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerPromotions } from "./CustomerPromotions";

function motion(reduce = false) {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Anuncios del cliente", () => {
  it("rota entre la visita, los referidos y el asesor y vuelve al inicio", () => {
    motion();
    vi.useFakeTimers();
    render(<CustomerPromotions />);
    const visit = screen.getByRole("link", { name: /Huérfanos 713/ });
    expect(visit).toHaveAttribute("href", expect.stringContaining("maps/dir/"));
    expect(visit).toHaveAttribute("target", "_blank");

    act(() => { vi.advanceTimersByTime(8000); });
    expect(screen.getByRole("link", { name: /15 % en saldo/ })).toHaveAttribute("href", "/mi-cuenta/referidos");

    act(() => { vi.advanceTimersByTime(8000); });
    expect(screen.getByRole("link", { name: /Asesor Inteligente/ })).toHaveAttribute("href", "/#asesor-de-monturas");

    act(() => { vi.advanceTimersByTime(8000); });
    expect(screen.getByRole("link", { name: /Huérfanos 713/ })).toBeVisible();
  });

  it("ofrece las dos versiones de cada banner y abre el asesor si está disponible", () => {
    motion();
    render(<CustomerPromotions advisorAvailable />);
    const banners = [
      { label: "Visítanos en la óptica", id: "visitanos-en-la-optica" },
      { label: "Recomienda la óptica", id: "recomienda-la-optica" },
      { label: "Asesor Inteligente", id: "asesor-inteligente" },
    ];
    banners.forEach(({ label, id }, index) => {
      fireEvent.click(screen.getByRole("button", { name: `Mostrar anuncio ${index + 1}: ${label}` }));
      const image = screen.getByRole("img");
      expect(image).toHaveAttribute("src", `/images/clientes/novedades/${id}-escritorio.webp`);
      const source = image.closest("picture")?.querySelector("source");
      expect(source).toHaveAttribute("media", "(max-width: 850px)");
      expect(source).toHaveAttribute("srcset", `/images/clientes/novedades/${id}-movil.webp`);
    });
    expect(screen.getByRole("link", { name: /Probar con mi foto/ })).toHaveAttribute("href", "/mi-cuenta/asesor-de-monturas");
  });

  it("muestra los tres enlaces juntos cuando se apilan las novedades", () => {
    render(<CustomerPromotions stacked />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute("href", expect.stringContaining("maps/dir/"));
    expect(links[1]).toHaveAttribute("href", "/mi-cuenta/referidos");
    expect(links[2]).toHaveAttribute("href", "/#asesor-de-monturas");
    expect(screen.getAllByRole("img").every(image => image.getAttribute("src")?.endsWith("-escritorio.webp"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Pausar" })).not.toBeInTheDocument();
  });

  it("permite pausar y seleccionar un anuncio sin que cambie solo", () => {
    motion();
    vi.useFakeTimers();
    render(<CustomerPromotions />);
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    act(() => { vi.advanceTimersByTime(16000); });
    expect(screen.getByRole("link", { name: /Huérfanos 713/ })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Mostrar anuncio 2: Recomienda la óptica" }));
    act(() => { vi.advanceTimersByTime(16000); });
    expect(screen.getByRole("link", { name: /15 % en saldo/ })).toBeVisible();
  });

  it("respeta movimiento reducido y permite navegar manualmente", () => {
    motion(true);
    vi.useFakeTimers();
    render(<CustomerPromotions />);
    act(() => { vi.advanceTimersByTime(24000); });
    expect(screen.getByRole("link", { name: /Huérfanos 713/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Pausar" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mostrar anuncio 2: Recomienda la óptica" }));
    expect(screen.getByRole("link", { name: /15 % en saldo/ })).toBeVisible();
  });

  it("detiene la rotación mientras el foco del teclado está dentro del carrusel", () => {
    motion();
    vi.useFakeTimers();
    render(<CustomerPromotions />);
    fireEvent.focus(screen.getByRole("link", { name: /Huérfanos 713/ }));
    act(() => { vi.advanceTimersByTime(16000); });
    expect(screen.getByRole("link", { name: /Huérfanos 713/ })).toBeVisible();
  });
});
