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

function PromotionLink({ item, advisorAvailable, stacked = false }: {
  item: Announcement;
  advisorAvailable: boolean;
  stacked?: boolean;
}) {
  const canTryAdvisor = item.id === "asesor-inteligente" && advisorAvailable;
  const href = canTryAdvisor ? "/mi-cuenta/asesor-de-monturas" : item.href;
  const alt = canTryAdvisor ? item.alt + " Probar con mi foto." : item.alt;
  const artwork = `/images/clientes/novedades/${item.id}`;

  return (
    <Link
      href={href}
      target={item.external ? "_blank" : undefined}
      rel={item.external ? "noopener noreferrer" : undefined}
      prefetch={false}
      className={styles.slide}
    >
      <picture>
        {!stacked && <source media="(max-width: 850px)" srcSet={`${artwork}-movil.webp`} width={1080} height={1350} />}
        <img className={styles.banner} src={`${artwork}-escritorio.webp`} alt={alt} width={1600} height={667} loading="lazy" decoding="async" />
      </picture>
    </Link>
  );
}

export function CustomerPromotions({ advisorAvailable = false, stacked = false }: {
  advisorAvailable?: boolean;
  stacked?: boolean;
} = {}) {
  if (stacked) return (
    <section className={styles.stack} aria-labelledby="novedades-title">
      <h2 id="novedades-title">Novedades</h2>
      <ul className={styles.bannerList} role="list">
        {announcements.map(item => (
          <li key={item.id}><PromotionLink item={item} advisorAvailable={advisorAvailable} stacked /></li>
        ))}
      </ul>
    </section>
  );
  return <PromotionCarousel advisorAvailable={advisorAvailable} />;
}

function PromotionCarousel({ advisorAvailable }: { advisorAvailable: boolean }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduce = useSyncExternalStore(subscribeMotion, reducedMotion, serverMotion);
  const current = announcements[index];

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
        <PromotionLink item={current} advisorAvailable={advisorAvailable} />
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
