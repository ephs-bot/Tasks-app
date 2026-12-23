"use client";

import { useEffect, useRef } from "react";

/**
 * Fits the app to the part of the screen that can be seen. Safari on iPad and iPhone lays the
 * on-screen keyboard over the page without telling CSS, which would cover the writing line.
 */
export function useShownHeight() {
  const app = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      // Someone zoomed in with their fingers is looking around, not typing.
      if (!app.current || view.scale > 1.01) return;
      app.current.style.height = `${view.height}px`;
      app.current.style.transform = view.offsetTop ? `translateY(${view.offsetTop}px)` : "";
      app.current.toggleAttribute("data-short", view.height < 460);
      if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.scrollIntoView({ block: "nearest" });
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);
  return app;
}
