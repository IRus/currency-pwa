import * as React from "react";
import {useEffect, useId, useLayoutEffect, useRef, useState} from "react";
import {currencyNames} from "./CurrencyNames";
import {useBlurOnOutsidePress} from "./useBlurOnOutsidePress";

/**
 * Picks the currency for a new row by typing at it.
 *
 * A native <select> is fine for the thirty codes a central bank publishes and
 * hopeless for the hundred and seventy fixer.io does: finding SEK means
 * scrolling past everything. This is a text field in front of the same list —
 * type "kron", "SEK" or "swed" and the list narrows.
 */
export function CurrencyPicker({currencies, onPick, onCancel}: {
  readonly currencies: ReadonlyArray<string>,
  readonly onPick: (currency: string, viaKeyboard: boolean) => void,
  readonly onCancel: (viaKeyboard: boolean) => void
}) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);

  const listId = `${useId()}-currencies`;
  const listRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closing = useRef(false);

  const matches = match(currencies, query);
  const active = matches[highlighted];

  useBlurOnOutsidePress(inputRef, rootRef);

  useLayoutEffect(() => {
    // Measure the slot, since iOS briefly moves the input itself during focus.
    const picker = rootRef.current!;
    const viewport = window.visualViewport;
    function place(event?: Event) {
      if (event?.target === listRef.current) return;
      const box = picker.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const above = box.top - top;
      const below = top + (viewport?.height ?? window.innerHeight) - box.bottom;
      picker.dataset.placement = below > above ? "below" : "above";
      picker.style.setProperty("--picker-space", `${Math.max(above, below)}px`);
    }

    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, []);

  useEffect(() => {
    const list = listRef.current;
    const option = list?.children[highlighted];
    if (list == null || !(option instanceof HTMLElement)) return;

    // Scrolled by hand rather than with scrollIntoView, which also scrolls the
    // page: a walk down the list would drag the card out from under the field.
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;

    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [highlighted, query]);

  function moveHighlight(step: number) {
    if (matches.length === 0) return;
    setHighlighted((highlighted + step + matches.length) % matches.length);
  }

  function close(code: string | undefined, viaKeyboard: boolean) {
    // Removing the focused field skips focusout on iOS. Blur it first so the
    // list can return with the keyboard, without cancelling this selection.
    closing.current = true;
    inputRef.current?.blur();
    closing.current = false;
    if (code === undefined) onCancel(viaKeyboard);
    else onPick(code, viaKeyboard);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        moveHighlight(-1);
        break;
      case "Enter":
        event.preventDefault();
        if (active !== undefined) close(active, true);
        break;
      case "Escape":
        event.preventDefault();
        close(undefined, true);
        break;
    }
  }

  return (
    <div className="picker" ref={rootRef}>
      <input
        ref={inputRef}
        className="picker__input"
        type="text"
        role="combobox"
        aria-label="Currency to add"
        aria-expanded={true}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active !== undefined ? `${listId}-${active}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus
        placeholder="Code or name"
        value={query}
        onBlur={() => {
          // Let Tab choose its next target before the field is removed.
          if (!closing.current) onCancel(false);
        }}
        onChange={event => {
          setQuery(event.target.value);
          setHighlighted(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul
        className="picker__list"
        id={listId}
        role="listbox"
        ref={listRef}
        // The list is a wide target with gaps between its options; a press that
        // lands in one must not blur the field and take the list away.
        onMouseDown={event => event.preventDefault()}>
        {matches.map((code, index) =>
          <li
            key={code}
            id={`${listId}-${code}`}
            role="option"
            aria-selected={index === highlighted}
            className={index === highlighted ? "picker__option picker__option--active" : "picker__option"}
            onClick={event => {
              if (event.button === 0) close(code, false);
            }}
            onMouseEnter={() => setHighlighted(index)}>
            <span className="picker__code">{code}</span>
            <span className="picker__name">{currencyNames[code] ?? ""}</span>
          </li>
        )}
        {matches.length === 0 && <li className="picker__empty">No match</li>}
      </ul>
    </div>
  );
}

/**
 * Codes that start with what was typed come first, then anything whose name
 * contains it, so "us" leads with USD and still offers the Australian dollar
 * further down.
 */
function match(currencies: ReadonlyArray<string>, query: string): Array<string> {
  const needle = fold(query).trim();
  if (needle === "") return [...currencies];

  const byCode: Array<string> = [];
  const byName: Array<string> = [];

  for (const code of currencies) {
    if (code.toLowerCase().startsWith(needle)) byCode.push(code);
    else if ((foldedNames.get(code) ?? "").includes(needle)) byName.push(code);
  }

  return [...byCode, ...byName];
}

/**
 * Nobody reaches for the ł key to find the Polish złoty. Accents come off with
 * NFD, but a stroked letter is a letter in its own right and decomposes into
 * itself, so those are spelled out.
 */
const strokes: Record<string, string> = {"ł": "l", "đ": "d", "ʻ": ""};

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[łđʻ]/g, character => strokes[character] ?? character);
}

const foldedNames = new Map(
  Object.entries(currencyNames).map(([code, name]) => [code, fold(name)])
);
