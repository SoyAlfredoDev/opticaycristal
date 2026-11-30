import { test, expect } from "@playwright/test";

// Use an operator-provided local session; never put credentials or session files in Git.
const sessionFile = process.env.CUSTOMER_E2E_STORAGE_STATE;
test.use({ storageState: sessionFile });
test.skip(!sessionFile, "Requiere CUSTOMER_E2E_STORAGE_STATE con una sesión de cliente local.");

test("cada enlace cambia la URL y el contenido; soporta historial y recarga", async ({ page }, testInfo) => {
  const homeTitle = testInfo.project.name === "mobile" ? "Mi cuenta" : /^Hola,/;
  await page.goto("/mi-cuenta");
  await expect(page.getByRole("heading", { name: homeTitle, level: 1 })).toBeVisible();
  const nav = page.getByRole("navigation", { name: testInfo.project.name === "mobile" ? "Navegación móvil" : "Mi espacio", exact: true });
  const screens = [
    { name: "Cuotas", path: "/mi-cuenta/cuotas", title: "Mis cuotas" },
    { name: "Compras", path: "/mi-cuenta/compras", title: "Mis compras" },
    { name: "La óptica", path: "/mi-cuenta/la-optica", title: "La óptica" },
    { name: "Perfil", path: "/mi-cuenta/perfil", title: "Mi perfil" },
  ];
  for (const screen of screens) {
    await nav.getByRole("link", { name: screen.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${screen.path}$`));
    await expect(page.getByRole("heading", { name: screen.title, exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: screen.name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: homeTitle, level: 1 })).toHaveCount(0);
  }
  await page.goBack();
  await expect(page.getByRole("heading", { name: "La óptica", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Mi perfil", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mi perfil", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Mis tickets de ayuda" }).click();
  await expect(page).toHaveURL(/\/mi-cuenta\/soporte$/);
  await expect(page.getByRole("heading", { name: "Soporte", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Inicio", exact: true }).click();
  await expect(page.getByRole("heading", { name: homeTitle, level: 1 })).toBeVisible();
});

test("el Inicio móvil alterna las pestañas y apila las tres novedades enlazadas", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "El selector corresponde al diseño móvil.");
  await page.goto("/mi-cuenta");
  const credit = page.getByRole("tab", { name: "Crédito" });
  const activity = page.getByRole("tab", { name: "Actividad" });
  const news = page.getByRole("tab", { name: "Novedades" });

  await expect(credit).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Tu financiamiento" })).toBeVisible();
  await activity.tap();
  await expect(page.getByRole("heading", { name: "Tu actividad" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tu financiamiento" })).toHaveCount(0);
  await activity.press("ArrowRight");
  await expect(news).toBeFocused();
  await expect(news).toHaveAttribute("aria-selected", "true");

  const panel = page.getByRole("tabpanel", { name: "Novedades" });
  const artwork = await panel.getByRole("img").evaluateAll(images => images.map(image => {
    const rect = image.getBoundingClientRect();
    return { x: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width };
  }));
  expect(artwork).toHaveLength(3);
  expect(artwork[0].width).toBeGreaterThan(0);
  for (let i = 1; i < artwork.length; i++) {
    expect(artwork[i].x).toBeCloseTo(artwork[0].x);
    expect(artwork[i].width).toBeCloseTo(artwork[0].width);
    expect(artwork[i].top).toBeGreaterThan(artwork[i - 1].bottom);
  }

  const visit = panel.getByRole("link", { name: /Huérfanos 713/ });
  await expect(visit).toHaveAttribute("href", /google\.com\/maps\/dir\/.*destination=/);
  await expect(visit).toHaveAttribute("target", "_blank");
  await expect(panel.getByRole("link", { name: /Asesor Inteligente/ })).toHaveAttribute("href", /asesor-de-monturas/);
  await panel.getByRole("link", { name: /15 % en saldo/ }).tap();
  await expect(page.getByRole("heading", { name: "Recomienda y gana saldo" })).toBeVisible();
});
