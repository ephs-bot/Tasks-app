"use client";

import { useEffect, useRef } from "react";

/** Anything taller than this along the bottom is taken for a keyboard. Less is only its row of suggestions. */
const KEYBOARD = 120;
/** Keys that only a real keyboard sends to a page. */
const REAL_KEYS = /^(Shift|Control|Alt|Meta|Escape|Arrow(Up|Down|Left|Right))$/;

/**
 * Keeps the app above the on-screen keyboard, which Safari on iPad and iPhone lays over the page without telling CSS.
 * The app itself always fills the window, and only its contents move, so its background is behind whatever is left over.
 *
 * Safari also gets this wrong: it can go on reporting a keyboard that has closed, or one that never opened because a real
 * keyboard is attached (webkit.org/b/247410). So its word is checked against what the person does.
 */
export function useShownHeight(background: string) {
  const app = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Shows wherever the app doesn't reach, such as when a page is pulled past its end.
    if (app.current) document.documentElement.style.backgroundColor = getComputedStyle(app.current).backgroundColor;
  }, [background]);

  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let realKeyboard = false;
    let last = "";
    let timers: ReturnType<typeof setTimeout>[] = [];

    const fit = () => {
      const box = app.current;
      // Someone zoomed in with their fingers is looking around, not typing.
      if (!box || view.scale > 1.01) return;
      box.style.minHeight = `${view.height}px`;
      let above = view.offsetTop;
      let below = Math.max(0, box.offsetHeight - above - view.height);
      // Safari has moved the page to clear a keyboard, so there is one on the screen.
      if (above > 0) realKeyboard = false;
      const writing = !!document.activeElement?.matches("input, textarea");
      if (above + below > KEYBOARD && (realKeyboard || !writing)) above = below = 0;

      const now = [above, below, box.offsetHeight].join();
      if (now === last) return;
      last = now;
      box.style.paddingTop = `${above}px`;
      box.style.paddingBottom = `${below}px`;
      box.toggleAttribute("data-short", box.offsetHeight - above - below < 460);
      if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.scrollIntoView({ block: "nearest" });
    };
    // Safari can announce a change before its numbers are right, or not announce it at all, so look again a little later.
    const later = () => {
      timers.forEach(clearTimeout);
      timers = [100, 400, 1000].map((wait) => setTimeout(fit, wait));
    };
    const changed = () => {
      fit();
      later();
    };
    const noKeyboardThere = () => {
      realKeyboard = true;
      fit();
    };
    const onKey = (event: KeyboardEvent) => REAL_KEYS.test(event.key) && noKeyboardThere();
    // A touch or a pointer where the keyboard is said to be would never reach the page if it were there.
    const onPointer = (event: PointerEvent) => event.clientY > view.offsetTop + view.height + 8 && noKeyboardThere();

    changed();
    const stop = new AbortController();
    const { signal } = stop;
    view.addEventListener("resize", changed, { signal });
    view.addEventListener("scroll", changed, { signal });
    window.addEventListener("resize", changed, { signal });
    window.addEventListener("pageshow", changed, { signal });
    document.addEventListener("visibilitychange", changed, { signal });
    // Not at once: moving things during a tap could make it miss.
    document.addEventListener("focusin", later, { signal });
    document.addEventListener("focusout", later, { signal });
    document.addEventListener("keydown", onKey, { signal, capture: true });
    document.addEventListener("pointerdown", onPointer, { signal, capture: true });
    document.addEventListener("pointermove", onPointer, { signal, capture: true });
    return () => {
      stop.abort();
      timers.forEach(clearTimeout);
    };
  }, []);
  return app;
}
