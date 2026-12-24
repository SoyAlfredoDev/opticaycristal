export const preference = "oc_medicion_v1";
export const registerPath = "/mi-cuenta/registro";
export const publicPaths = ["/", "/optica"];
export const optInPaths = [...publicPaths, registerPath, "/mi-cuenta/ingresar", "/credito-directo"];
export const clickPattern = /^[A-Za-z0-9_-]{10,500}$/;

export function cookieValue(cookies: string, name: string) {
  return cookies.split(";").map(part => part.trim()).find(part => part.startsWith(name + "="))?.slice(name.length + 1);
}
