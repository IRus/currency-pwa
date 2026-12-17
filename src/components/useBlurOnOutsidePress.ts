import {RefObject, useEffect} from "react";

/**
 * Safari on iOS keeps an input focused when the tap lands on something that
 * cannot take focus. Blur never arrives, so the keyboard stays up and whatever
 * hangs off the field stays open. Pass a root to keep presses on the field's
 * own popup from counting as outside.
 */
export function useBlurOnOutsidePress(
  inputRef: RefObject<HTMLInputElement | null>,
  rootRef?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    function press(event: PointerEvent) {
      // The grip keeps focus in the amount and Add hands it to the picker.
      // An open picker must still close on a press outside its popup.
      if (event.defaultPrevented && rootRef === undefined) return;
      const input = inputRef.current;
      if (input === null || document.activeElement !== input) return;

      const root = rootRef?.current ?? input;
      if (root.contains(event.target as Node)) return;

      // A press on another field moves the focus by itself. Blurring first is
      // what iOS reads as the field being dismissed, and it then swallows the
      // focus the tap was about to give — so the field needed a second tap.
      const target = event.target;
      if (target instanceof Element && target.closest(TAKES_FOCUS) !== null) return;

      input.blur();
    }

    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [inputRef, rootRef]);
}

const TAKES_FOCUS = "input, textarea, select, [contenteditable]";
