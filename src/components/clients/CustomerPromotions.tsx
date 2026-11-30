"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { storeMapUrl } from "@/components/site/content";
import styles from "./CustomerPromotions.module.css";

type Announcement = {
  id: string;
  label: string;
  alt: string;
  href: string;
  external?: boolean;
};

const announcements: readonly Announcement[] = [
  {
    id: "visitanos-en-la-optica",
    label: "Visítanos en la óptica",
    alt: "Visítanos en Óptica & Cristal, Huérfanos 713, local 18, Santiago Centro. Cómo llegar.",
    href: storeMapUrl("directions"),
    external: true,
  },
  {
    id: "recomienda-la-optica",
    label: "Recomienda la óptica",
    alt: "Recomienda la óptica y gana 15 % en saldo de la primera compra de tu referido. Ver mis referidos.",
    href: "/mi-cuenta/referidos",
  },
  {
    id: "asesor-inteligente",
    label: "Asesor Inteligente",
    alt: "Asesor Inteligente. Tu foto. Tres monturas. Mira cómo te quedan antes de elegir.",
    href: "/#asesor-de-monturas",
  },
];

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeMotion(onChange: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const reducedMotion = () => window.matchMedia(motionQuery).matches;
const serverMotion = () => true;

export function CustomerPromotions({ advisorAvailable = false }: { advisorAvailable?: boolean } = {}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduce = useSyncExternalStore(subscribeMotion, reducedMotion, serverMotion);
  const current = announcements[index];
  const canTryAdvisor = current.id === "asesor-inteligente" && advisorAvailable;
  const href = canTryAdvisor ? "/mi-cuenta/asesor-de-monturas" : current.href;
  const alt = canTryAdvisor ? current.alt + " Probar con mi foto." : current.alt;
  const artwork = `/images/clientes/novedades/${current.id}`;

  useEffect(() => {
    if (!playing || reduce || hovered || focused) return;
    const timer = window.setInterval(() => setIndex(value => (value + 1) % announcements.length), 8000);
    return () => window.clearInterval(timer);
  }, [playing, reduce, hovered, focused]);

  return (
    <section
      className={styles.carousel}
      aria-label="Novedades de la óptica"
      aria-roledescription="carrusel"
      onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    >
      <div role="group" aria-roledescription="anuncio" aria-label={`${index + 1} de ${announcements.length}: ${current.label}`}>
        <Link
          href={href}
          target={current.external ? "_blank" : undefined}
          rel={current.external ? "noopener noreferrer" : undefined}
          prefetch={false}
          className={styles.slide}
        >
          <picture>
            <source media="(max-width: 850px)" srcSet={`${artwork}-movil.webp`} width={1080} height={1350} />
            <img className={styles.banner} src={`${artwork}-escritorio.webp`} alt={alt} width={1600} height={667} loading="lazy" decoding="async" />
          </picture>
        </Link>
      </div>
      <div className={styles.controls}>
        <div className={styles.selectors}>
          {announcements.map((item, position) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Mostrar anuncio ${position + 1}: ${item.label}`}
              aria-pressed={index === position}
              onClick={() => { setIndex(position); setPlaying(false); }}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
        {!reduce && (
          <button type="button" className={styles.playback} onClick={() => setPlaying(value => !value)}>
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {playing ? "Pausar" : "Reanudar"}
          </button>
        )}
      </div>
    </section>
  );
}
