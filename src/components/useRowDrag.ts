import * as React from "react";
import {RefObject, useEffect, useLayoutEffect, useRef, useState} from "react";

type Drag = {
  readonly from: number,
  readonly to: number,
  readonly offset: number
};

type Measurements = {
  readonly pointerId: number,
  readonly from: number,
  readonly y: number,
  readonly middles: ReadonlyArray<number>,
  readonly pitch: number
};

export type RowDrag = {
  readonly offsetOf: (position: number) => number,
  readonly isDragging: (position: number) => boolean,
  readonly isSettling: () => boolean,
  readonly handleProps: (position: number) => {
    readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void,
    readonly onPointerMove: (event: React.PointerEvent<HTMLElement>) => void,
    readonly onPointerUp: (event: React.PointerEvent<HTMLElement>) => void,
    readonly onPointerCancel: (event: React.PointerEvent<HTMLElement>) => void,
    readonly onLostPointerCapture: (event: React.PointerEvent<HTMLElement>) => void,
    readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  }
};

/**
 * Reorders rows by dragging one of them.
 *
 * The rows are measured once, when the drag starts, and everything after that
 * is a transform on top of that first layout. Nothing reflows while a finger is
 * moving, and the drop is a single reorder of the data.
 */
export function useRowDrag(
  containerRef: RefObject<HTMLElement | null>,
  rowSelector: string,
  rowOrder: string,
  onDrop: (from: number, to: number) => void
): RowDrag {
  const measurements = useRef<Measurements | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  // What is left of the drag once the rows have been reordered: for one frame
  // the moved row is drawn where the finger let it go rather than in its new
  // slot, and only then does it ease the last few pixels home. Without that
  // frame the transform and the slot change together and the row jumps a whole
  // row height before sliding back.
  const [settling, setSettling] = useState<{position: number, offset: number} | null>(null);

  // A source change can unmount the grip before it receives pointercancel.
  // A completed drop has already cleared its measurements before this runs.
  useLayoutEffect(() => {
    if (measurements.current !== null) stop();
  }, [rowOrder]);

  useEffect(() => {
    if (settling === null) return;
    const frame = requestAnimationFrame(() => setSettling(null));
    return () => cancelAnimationFrame(frame);
  }, [settling]);

  function measure(from: number, {pointerId, clientY}: React.PointerEvent): Measurements | null {
    const rows = containerRef.current?.querySelectorAll(rowSelector);
    if (rows === undefined || rows.length < 2) return null;

    const rects = Array.from(rows, row => row.getBoundingClientRect());
    const middles = rects.map(rect => rect.top + rect.height / 2);

    return {pointerId, from, y: clientY, middles, pitch: middles[1] - middles[0]};
  }

  // Read from the pointer, never from the last committed move: a quick lift can
  // beat the final pointermove into the state.
  function landing(from: number, clientY: number, measured: Measurements): {to: number, offset: number} {
    const offset = clientY - measured.y;
    const centre = measured.middles[from] + offset;

    // Cross into the next slot halfway between centers, even on a quick lift.
    const {middles} = measured;
    let to = from;
    while (to < middles.length - 1 && centre > (middles[to] + middles[to + 1]) / 2) to++;
    while (to > 0 && centre < (middles[to - 1] + middles[to]) / 2) to--;

    return {to, offset};
  }

  function step(position: number, by: number) {
    const target = position + by;
    const rows = containerRef.current?.querySelectorAll(rowSelector);
    if (rows === undefined || target < 0 || target >= rows.length) return;
    onDrop(position, target);
  }

  function stop() {
    measurements.current = null;
    setDrag(null);
  }

  function cancel(event: React.PointerEvent) {
    if (event.pointerId === measurements.current?.pointerId) stop();
  }

  return {
    offsetOf(position) {
      if (settling !== null) return position === settling.position ? settling.offset : 0;
      if (drag === null) return 0;
      if (position === drag.from) return drag.offset;

      const pitch = measurements.current?.pitch ?? 0;
      if (drag.from < drag.to && position > drag.from && position <= drag.to) return -pitch;
      if (drag.to < drag.from && position >= drag.to && position < drag.from) return pitch;
      return 0;
    },

    isDragging(position) {
      return drag !== null && drag.from === position;
    },

    isSettling() {
      return settling !== null;
    },

    handleProps(position) {
      return {
        onPointerDown(event) {
          if (event.button !== 0 || !event.isPrimary || measurements.current !== null) return;
          // Without this the press starts a text selection, and on a touch
          // screen the drag scrolls the page instead of moving the row. It also
          // leaves the focus where it was: pulling it onto the grip dismissed
          // the keyboard and had the phone scroll the button into view.
          event.preventDefault();
          const measured = measure(position, event);
          if (measured === null) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);

          setSettling(null);
          measurements.current = measured;
        },

        onPointerMove(event) {
          const measured = measurements.current;
          if (measured?.pointerId !== event.pointerId || measured.from !== position) return;

          // A finger can drift a few pixels during a tap on the code.
          if (drag === null && Math.abs(event.clientY - measured.y) < 5) return;
          setDrag({from: position, ...landing(position, event.clientY, measured)});
        },

        onPointerUp(event) {
          const measured = measurements.current;
          if (measured?.pointerId !== event.pointerId || measured.from !== position) return;

          const {to, offset} = landing(position, event.clientY, measured);
          stop();
          if (to !== position) {
            onDrop(position, to);
            setSettling({position: to, offset: offset - (measured.middles[to] - measured.middles[position])});
          }
        },

        // The browser took the gesture over, so the row goes back where it was.
        onPointerCancel: cancel,
        onLostPointerCapture: cancel,

        onKeyDown(event) {
          if (event.key === "ArrowUp") {
            event.preventDefault();
            step(position, -1);
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            step(position, 1);
          }
        }
      };
    }
  };
}
