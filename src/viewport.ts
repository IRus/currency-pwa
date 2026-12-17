export function isTouchWebKit(): boolean {
  return window.CSS?.supports?.("-webkit-touch-callout", "none") === true;
}

/**
 * The keyboard changes how much of the page is visible. Keep the layout at
 * its original height and scroll just the converter if a field is covered.
 */
export function followVisibleViewport(root: HTMLElement): void {
  const viewport = window.visualViewport;
  if (viewport == null) return;

  const style = document.documentElement.style;
  const touchWebKit = isTouchWebKit();
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let adjustment: {from: number, to: number} | undefined;
  let motion: Animation | undefined;
  let focusing: HTMLInputElement | undefined;

  const keyboardIsOpen = () => viewport.height < window.innerHeight - 1;

  const reveal = (field: Element | null) => {
    if (field === focusing || !(field instanceof HTMLInputElement) || !root.contains(field)) return;

    // scrollIntoView can also pan the document. Move just the converter.
    const box = field.getBoundingClientRect();
    const top = root.getBoundingClientRect().top;
    const bottom = top + viewport.height;
    const previous = root.scrollTop;
    if (box.bottom > bottom) root.scrollTop += box.bottom - bottom + 12;
    else if (box.top < top) root.scrollTop -= top - box.top + 12;
    else return;

    if (keyboardIsOpen()) {
      const from = adjustment?.to === previous ? adjustment.from : previous;
      adjustment = {from, to: root.scrollTop};
    }
  };

  const update = (dismissed = false) => {
    if (viewport.scale > 1.01) return;
    const keyboardOpen = keyboardIsOpen();
    const page = root.firstElementChild;
    const animate = touchWebKit && page && !reducedMotion?.matches && (keyboardOpen || adjustment !== undefined);
    const before = animate ? page.getBoundingClientRect().top : 0;
    if (animate) motion?.cancel();

    // Undo our own scroll on dismissal, unless the user has since scrolled.
    if (adjustment && root.scrollTop !== adjustment.to) adjustment = undefined;
    if (adjustment && (!keyboardOpen || dismissed)) {
      root.scrollTop = adjustment.from;
      adjustment = undefined;
    }
    style.setProperty("--viewport", `${Math.round(viewport.height)}px`);
    // As the keyboard retracts the scroll range can shrink in several steps.
    // The browser clamping our position to that range is still our scroll.
    if (adjustment) adjustment.to = root.scrollTop;
    reveal(document.activeElement);

    // iOS reports the new height in a single jump. Ease only the list from
    // its previous position, including when restoring it after dismissal.
    if (animate) {
      const offset = before - page.getBoundingClientRect().top;
      if (Math.abs(offset) > 1) {
        motion = page.animate([{translate: `0 ${offset}px`}, {translate: "0 0"}],
          {duration: 240, easing: "ease-out"});
      }
    }
  };

  // A tap already transfers focus. Calling focus() again during blur can
  // make WebKit pan the entire document. On iOS focus can follow pointerup.
  let pressed: EventTarget | null = null;
  if (touchWebKit) {
    const clearPress = () => { pressed = null; };
    root.addEventListener("pointerdown", event => {
      if (event.isPrimary) pressed = event.target;
    }, true);
    root.addEventListener("pointercancel", clearPress, true);
    root.addEventListener("click", clearPress, true);
  }

  root.addEventListener("focus", event => {
    pressed = null;
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || viewport.scale > 1.01) return;
    if (!touchWebKit) return update();

    // iOS decides whether to center an input while dispatching focus. Keep
    // its focus rectangle offscreen just until the next paint. Its wrapper
    // holds the row in place, and the keyboard can still open normally.
    focusing = field;
    field.style.transform = "translateY(-100vh)";
    requestAnimationFrame(() => {
      field.style.removeProperty("transform");
      if (focusing !== field) return;
      focusing = undefined;
      if (document.activeElement === field) update();
    });
  }, true);

  // The keyboard's Next and Previous buttons start panning before focus.
  // Reveal the destination first and take over the handoff during blur.
  root.addEventListener("blur", event => {
    if (!touchWebKit || viewport.scale > 1.01 || !keyboardIsOpen()) return;
    const next = event.relatedTarget;
    if (!(event.target instanceof HTMLInputElement) || !(next instanceof HTMLInputElement)) return;
    if (next === pressed || next === document.activeElement || !root.contains(next)) return;
    reveal(next);
    next.focus({preventScroll: true});
  }, true);

  // Safari's final resize can arrive half a second after blur. Return the
  // list alongside the keyboard, allowing a direct handoff to another input.
  root.addEventListener("focusout", () => {
    if (touchWebKit && adjustment) requestAnimationFrame(() => {
      if (adjustment && !(document.activeElement instanceof HTMLInputElement)) update(true);
    });
  });
  viewport.addEventListener("resize", () => update());
  update();
}
