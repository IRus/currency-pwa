import * as React from "react";
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {CurrencyPicker} from "./CurrencyPicker";

const currencies = ["USD", "EUR", "BYN", "PLN", "SEK", "AUD"];

function field(): HTMLInputElement {
  return screen.getByLabelText("Currency to add") as HTMLInputElement;
}

function options(): Array<string> {
  return screen.queryAllByRole("option").map(option => option.textContent ?? "");
}

function open(onPick = vi.fn(), onCancel = vi.fn()) {
  render(<CurrencyPicker currencies={currencies} onPick={onPick} onCancel={onCancel}/>);
  return {onPick, onCancel};
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("opens empty on the whole list", () => {
  open();

  expect(field().value).toBe("");
  expect(options()).toHaveLength(currencies.length);
});

it("fits the results on the roomier side of the field as the page scrolls and the keyboard opens", () => {
  const viewport = Object.assign(new EventTarget(), {height: 349, offsetTop: 0});
  vi.stubGlobal("visualViewport", viewport);
  open();
  const picker = field().parentElement!;
  const bounds = vi.spyOn(picker, "getBoundingClientRect");
  bounds.mockReturnValue(new DOMRect(0, 173, 300, 44));
  fireEvent(window, new Event("resize"));
  expect(picker.dataset.placement).toBe("above");
  expect(picker.style.getPropertyValue("--picker-space")).toBe("173px");

  bounds.mockReturnValue(new DOMRect(0, 60, 300, 44));
  fireEvent.scroll(picker.parentElement!);
  expect(picker.dataset.placement).toBe("below");
  expect(picker.style.getPropertyValue("--picker-space")).toBe("245px");

  viewport.height = 160;
  viewport.dispatchEvent(new Event("resize"));
  expect(picker.dataset.placement).toBe("above");
  expect(picker.style.getPropertyValue("--picker-space")).toBe("60px");
});

it("brings the first match back into view after scrolling and filtering", () => {
  open();
  const list = screen.getByRole("listbox");
  list.scrollTop = 90;
  fireEvent.change(field(), {target: {value: "dollar"}});
  expect(list.scrollTop).toBe(0);
});

it("narrows the list by code", async () => {
  const user = userEvent.setup();
  open();

  await user.keyboard("se");

  expect(options()).toEqual(["SEKSwedish Krona"]);
});

it("narrows the list by currency name", async () => {
  const user = userEvent.setup();
  open();

  await user.keyboard("polish");

  expect(options()).toEqual(["PLNPolish Złoty"]);
});

// Nobody types ł to find the złoty.
it("narrows the list by a name spelled without its diacritics", async () => {
  const user = userEvent.setup();
  open();

  await user.keyboard("zloty");

  expect(options()).toEqual(["PLNPolish Złoty"]);
});

it("says so when nothing matches", async () => {
  const user = userEvent.setup();
  open();

  await user.keyboard("qqq");

  expect(options()).toEqual([]);
  expect(screen.getByText("No match")).toBeDefined();
});

it("picks what was typed with Enter", async () => {
  const user = userEvent.setup();
  const {onPick, onCancel} = open();

  await user.keyboard("kron{Enter}");

  expect(onPick).toHaveBeenCalledWith("SEK", true);
  expect(onCancel).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(field());
});

it("picks nothing with Enter when nothing matches", async () => {
  const user = userEvent.setup();
  const {onPick} = open();

  await user.keyboard("qqq{Enter}");

  expect(onPick).not.toHaveBeenCalled();
});

it("walks the list with the arrow keys", async () => {
  const user = userEvent.setup();
  const {onPick} = open();

  await user.keyboard("{ArrowDown}{Enter}");

  expect(onPick).toHaveBeenCalledWith("EUR", true);
});

it("picks with the pointer", async () => {
  const user = userEvent.setup();
  const {onPick, onCancel} = open();

  await user.click(screen.getByText("BYN"));

  expect(onPick).toHaveBeenCalledWith("BYN", false);
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(field());
});

it("accepts a click without a preceding mouse press", () => {
  const {onPick} = open();
  fireEvent.click(screen.getByText("EUR"));
  expect(onPick).toHaveBeenCalledWith("EUR", false);
});

it.each([1, 2])("ignores mouse button %i on an option", button => {
  const {onPick, onCancel} = open();
  const option = screen.getByText("EUR");
  fireEvent.mouseDown(option, {button});
  fireEvent.mouseUp(option, {button});

  expect(onPick).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field());
});

it("stays open when the press lands between two options", async () => {
  const user = userEvent.setup();
  const {onPick, onCancel} = open();

  await user.click(screen.getByRole("listbox"));

  expect(onCancel).not.toHaveBeenCalled();
  expect(onPick).not.toHaveBeenCalled();
});

it("gives up on Escape", async () => {
  const user = userEvent.setup();
  const {onPick, onCancel} = open();

  await user.keyboard("zlo{Escape}");

  expect(onCancel).toHaveBeenCalledExactlyOnceWith(true);
  expect(onPick).not.toHaveBeenCalled();
});

// Safari on iOS holds the focus when the tap has nothing focusable under it,
// so the press itself has to close the picker; waiting for blur never happens.
it("gives up on an outside press that leaves the field focused", () => {
  const {onPick, onCancel} = open();

  fireEvent.pointerDown(document.body);

  expect(onCancel).toHaveBeenCalledExactlyOnceWith(false);
  expect(onPick).not.toHaveBeenCalled();
});
