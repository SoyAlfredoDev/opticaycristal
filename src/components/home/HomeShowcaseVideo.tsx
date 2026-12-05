"use client";

import { useEffect, useRef } from "react";
import styles from "@/components/site/Site.module.css";

const videoSource = "/videos/secuencia-optica.mp4";

export function HomeShowcaseVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof IntersectionObserver === "undefined") return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let playOnEntry = true;

    const updatePlayback = () => {
      if (!visible || document.hidden) {
        // Only resume a video that this effect paused, not one the visitor paused.
        if (!video.paused) {
          video.pause();
          playOnEntry = true;
        }
        return;
      }

      if (!playOnEntry || video.ended || motion.matches) return;
      playOnEntry = false;
      if (video.paused) void video.play().catch(() => undefined);
    };

    const observer = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting ?? false;
      updatePlayback();
    }, { rootMargin: "0px 0px -64px 0px" });
    observer.observe(video);
    document.addEventListener("visibilitychange", updatePlayback);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", updatePlayback);
    };
  }, []);

  return (
    <section id="video-de-la-optica">
      <video
        ref={videoRef}
        className={styles.homeShowcaseVideo}
        controls
        muted
        playsInline
        preload="none"
        poster="/images/home/secuencia-optica-portada.webp"
        width={1920}
        height={1080}
        aria-label="Video de Óptica & Cristal"
      >
        <source src={videoSource} type="video/mp4" />
        <a href={videoSource}>Abrir el video de Óptica &amp; Cristal</a>
      </video>
    </section>
  );
}
