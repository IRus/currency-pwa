import * as React from "react";
import {useRef} from "react";
import {isTouchWebKit} from "../viewport";
import {useBlurOnOutsidePress} from "./useBlurOnOutsidePress";
import {RowDrag} from "./useRowDrag";

export function Currency({id, currency, value, onDelete, update, selected, drag, position}: {
  readonly id: number,
  readonly currency: string,
  readonly value: string,
  readonly onDelete: (id: number) => void,
  readonly update: (id: number, value: string) => void,
  readonly selected: boolean,
  readonly drag: RowDrag,
  readonly position: number
}) {
  const amountRef = useRef<HTMLInputElement>(null);

  useBlurOnOutsidePress(amountRef);

  const offset = drag.offsetOf(position);

  const classes = ["form-group", "form-group--inline"];
  if (drag.isDragging(position)) classes.push("form-group--dragging");
  if (drag.isSettling()) classes.push("form-group--settling");

  return (
    <div
      className={classes.join(" ")}
      style={offset === 0 ? undefined : {transform: `translateY(${offset}px)`}}>
      <div className="form-control-wrapper">
        <button
          type="button"
          className="currency-code"
          aria-label={`Move ${currency}`}
          // A tap on iOS can still synthesize a click after pointerup and dismiss the keypad.
          onTouchEnd={event => event.preventDefault()}
          {...drag.handleProps(position)}>
          {currency}
        </button>
      </div>
      <div className="form-control-wrapper">
        <input
          ref={amountRef}
          className={selected ? "input input--primary" : "input"}
          type="text"
          inputMode="decimal"
          aria-label={`Amount in ${currency}`}
          value={value}
          // On iOS, let the first tap focus the field and open the keypad together.
          autoFocus={selected && !isTouchWebKit()}
          // Selecting on focus gives the same "start typing and it replaces"
          // feel as clearing the field, without destroying the amount on every
          // subsequent tap — which is what clearing here used to do.
          onFocus={event => {
            const field = event.currentTarget;
            if (!isTouchWebKit()) return field.select();
            // Safari places the caret at the tap after firing focus.
            requestAnimationFrame(() => {
              if (document.activeElement === field) field.select();
            });
          }}
          onChange={event => update(id, event.target.value)}
        />
      </div>
      <div className="form-control-wrapper">
        <button
          type="button"
          aria-label={`Remove ${currency}`}
          onClick={() => onDelete(id)}
          className="btn btn--secondary-light">
          ×
        </button>
      </div>
    </div>
  )
}
