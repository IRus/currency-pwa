import * as React from "react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {Currencies} from "./Currencies";

const rates = {EUR: 1, USD: 1.1, BYN: 3.5};

function amountField(currency: string): HTMLInputElement {
  return screen.getByLabelText(`Amount in ${currency}`) as HTMLInputElement;
}

function codes(): Array<string> {
  return screen.getAllByRole("button", {name: /^Move /}).map(handle => handle.textContent ?? "");
}

function handle(currency: string): HTMLElement {
  return screen.getByRole("button", {name: `Move ${currency}`});
}

// A press on the grip deliberately leaves the focus alone, so the keyboard path
// is reached the way a keyboard reaches it.
function focusHandle(currency: string): HTMLElement {
  const grip = handle(currency);
  grip.focus();
  return grip;
}

beforeEach(() => {
  localStorage.clear();
});

// Auto-cleanup only registers itself when the runner exposes globals, and this
// config keeps them off.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ROW_HEIGHT = 48;

// jsdom checks pointer capture against its connected mouse. Synthetic
// events default to id 0, which does not identify that mouse.
function mouseAt(clientY: number) {
  return {pointerId: 1, pointerType: "mouse", isPrimary: true, clientY};
}

/**
 * jsdom lays nothing out, and the drag reads the rows it is about to move. This
 * stacks every element on its siblings so the arithmetic has something to work
 * with.
 */
function layOutRows() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const index = Array.from(this.parentElement?.children ?? []).indexOf(this);
    const top = index * ROW_HEIGHT;
    return {
      top, bottom: top + ROW_HEIGHT, height: ROW_HEIGHT,
      left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({})
    } as DOMRect;
  });
}

function rowOf(currency: string): HTMLElement {
  return handle(currency).closest(".form-group--inline") as HTMLElement;
}

it("waits for the first tap on iOS and selects the amount after Safari positions the caret", () => {
  vi.stubGlobal("CSS", {supports: (key: string) => key === "-webkit-touch-callout"});
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
  render(<Currencies rates={rates}/>);
  const field = amountField("USD");
  expect(document.activeElement).toBe(document.body);
  expect(field.classList.contains("input--primary")).toBe(true);
  field.focus();
  field.setSelectionRange(0, 0);
  for (const frame of frames) frame(0);
  expect(document.activeElement).toBe(field);
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);
});

it("keeps the entered amount when another field is tapped", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  await user.clear(amountField("USD"));
  await user.type(amountField("USD"), "1500");
  expect(amountField("USD").value).toBe("1500");

  await user.click(amountField("EUR"));

  expect(amountField("USD").value).toBe("1500");
});

// iOS holds the focus when the tap has nothing focusable under it, which left
// the keyboard covering half the card.
it("lets go of the amount field on a press outside it", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  await user.click(amountField("BYN"));
  expect(document.activeElement).toBe(amountField("BYN"));

  fireEvent.pointerDown(document.body);

  expect(document.activeElement).not.toBe(amountField("BYN"));
});

// iOS swallows the tap's own focus when the field it lands on was blurred a
// moment earlier, which cost the user a second tap on every other row.
it("leaves the focus alone when the press lands on another field", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  await user.click(amountField("USD"));

  fireEvent.pointerDown(amountField("EUR"));

  expect(document.activeElement).toBe(amountField("USD"));
});

// Taking the grip moves a row, not the cursor. Pulling the focus onto a button
// made iOS dismiss the keyboard and scroll the button into view on every press.
it("leaves the focus alone when the grip is pressed", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  await user.click(amountField("USD"));

  fireEvent.pointerDown(handle("EUR"), mouseAt(24));

  expect(document.activeElement).toBe(amountField("USD"));
});

it("never renders or persists NaN while a decimal is typed", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  await user.clear(amountField("USD"));
  await user.type(amountField("USD"), "0.5");

  expect(amountField("USD").value).toBe("0.5");
  expect(amountField("EUR").value).not.toContain("NaN");
  expect(localStorage.getItem("currency_data")).not.toContain("NaN");
});

it("hides a stored currency that today's rates no longer price", () => {
  localStorage.setItem("currency_data", JSON.stringify([
    {currency: "XXX", value: "100"},
    {currency: "EUR", value: "0"}
  ]));

  render(<Currencies rates={rates}/>);

  expect(screen.queryByLabelText("Amount in XXX")).toBeNull();
  expect(amountField("EUR").value).not.toContain("NaN");
  expect(localStorage.getItem("currency_data")).not.toContain("NaN");
});

it("reprices the rows against a table that replaces the one it started with", () => {
  const {rerender} = render(<Currencies rates={rates}/>);

  // 1 USD, the default first row, is 3.5/1.1 rubles at the first table.
  expect(amountField("BYN").value).toBe("3.18");

  rerender(<Currencies rates={{EUR: 1, USD: 1.1, BYN: 7}}/>);

  expect(amountField("USD").value).toBe("1");
  expect(amountField("BYN").value).toBe("6.36");
});

it("hides rows the replacing table cannot price and keeps the rest", () => {
  const {rerender} = render(<Currencies rates={rates}/>);

  rerender(<Currencies rates={{EUR: 1, USD: 1.1}}/>);

  expect(screen.queryByLabelText("Amount in BYN")).toBeNull();
  expect(amountField("USD").value).toBe("1");
  expect(amountField("EUR").value).toBe("0.91");
});

it("brings a row back when a table that prices it returns", () => {
  const {rerender} = render(<Currencies rates={rates}/>);

  rerender(<Currencies rates={{EUR: 1, USD: 1.1}}/>);
  expect(screen.queryByLabelText("Amount in BYN")).toBeNull();

  rerender(<Currencies rates={rates}/>);

  expect(amountField("BYN").value).toBe("3.18");
});

it("brings back a row added at another table, not just the defaults", async () => {
  const user = userEvent.setup();
  const {rerender} = render(<Currencies rates={{...rates, PLN: 4.3}}/>);

  await user.click(screen.getByRole("button", {name: "Add currency"}));
  await user.click(screen.getByRole("option", {name: /PLN/}));
  expect(amountField("PLN")).toBeDefined();

  rerender(<Currencies rates={{EUR: 1, USD: 1.1}}/>);
  rerender(<Currencies rates={{...rates, PLN: 4.3}}/>);

  // Still 1 USD driving, as it was before the detour.
  expect(amountField("PLN").value).toBe("3.91");
  expect(amountField("BYN").value).toBe("3.18");
});

it("keeps the rows of a table that prices none of them", () => {
  localStorage.setItem("currency_data", JSON.stringify([
    {currency: "BYN", value: "100", selected: true}
  ]));
  const {rerender} = render(<Currencies rates={{EUR: 1, USD: 1.1}}/>);

  // Nothing of the stored selection survives here, so the card falls back to
  // what this table can show.
  expect(amountField("USD").value).toBe("1");

  rerender(<Currencies rates={rates}/>);

  expect(amountField("BYN").value).toBe("3.18");
});

it("shows only the rows this table can price", () => {
  localStorage.setItem("currency_data", JSON.stringify([
    {currency: "XXX", value: "1"},
    {currency: "USD", value: "1", selected: true}
  ]));

  render(<Currencies rates={rates}/>);

  expect(screen.queryByText("XXX")).toBeNull();
  expect(screen.getByText("USD")).toBeDefined();
});

it("offers only the currencies no row is using yet", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={{...rates, PLN: 4.3}}/>);

  await user.click(screen.getByRole("button", {name: "Add currency"}));

  // USD, EUR and BYN are the three default rows, so only PLN is left to add.
  expect(screen.queryAllByRole("option").map(option => option.textContent))
    .toEqual(["PLNPolish Złoty"]);
});

// USD, EUR and BYN are the three default rows, and this table quotes nothing
// else, so there is nothing left to add.
it("hides the button when every currency is already a row", () => {
  render(<Currencies rates={rates}/>);

  expect(screen.queryByRole("button", {name: "Add currency"})).toBeNull();
});

it("returns focus to Add currency on Escape", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={{...rates, PLN: 4.3}}/>);

  await user.click(screen.getByRole("button", {name: "Add currency"}));
  expect(screen.getByLabelText("Currency to add")).toBeDefined();

  await user.keyboard("{Escape}");

  expect(document.activeElement).toBe(screen.getByRole("button", {name: "Add currency"}));
});

it("returns focus to Add currency or the last added row after Enter", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={{...rates, PLN: 4.3, SEK: 11}}/>);

  await pickCurrency(user, "PLN");
  expect(document.activeElement).toBe(screen.getByText("Add currency"));
  await user.keyboard("{Enter}SEK{Enter}");
  expect(document.activeElement).toBe(handle("SEK"));
});

it("lets Tab and Shift+Tab move past the picker as it closes", async () => {
  const user = userEvent.setup();
  render(<><Currencies rates={{...rates, PLN: 4.3}}/><button>After</button></>);
  await user.click(screen.getByText("Add currency"));
  await user.tab();
  expect(document.activeElement).toBe(screen.getByText("After"));
  await user.click(screen.getByText("Add currency"));
  await user.tab({shift: true});
  expect(document.activeElement).toBe(screen.getByLabelText("Remove BYN"));
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("lets an outside press move focus directly from the picker to an amount", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={{...rates, PLN: 4.3}}/>);
  await user.click(screen.getByText("Add currency"));
  await user.click(amountField("EUR"));
  expect(document.activeElement).toBe(amountField("EUR"));
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("keeps the last visible row when the others are only hidden", async () => {
  const user = userEvent.setup();
  const {rerender} = render(<Currencies rates={rates}/>);

  rerender(<Currencies rates={{USD: 1.1}}/>);

  await user.click(screen.getByLabelText("Remove USD"));

  expect(amountField("USD")).toBeDefined();
});

it("keeps driving from the row the amount was typed into after the table changes", async () => {
  const user = userEvent.setup();
  const {rerender} = render(<Currencies rates={rates}/>);

  await user.clear(amountField("BYN"));
  await user.type(amountField("BYN"), "70");

  rerender(<Currencies rates={{EUR: 1, USD: 1.1, BYN: 7}}/>);

  expect(amountField("BYN").value).toBe("70");
  expect(amountField("EUR").value).toBe("10.00");
});

it("moves a row down with the keyboard", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  expect(codes()).toEqual(["USD", "EUR", "BYN"]);

  focusHandle("USD");
  await user.keyboard("{ArrowDown}");

  expect(codes()).toEqual(["EUR", "USD", "BYN"]);
});

it("moves a row up with the keyboard", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  focusHandle("BYN");
  await user.keyboard("{ArrowUp}{ArrowUp}");

  expect(codes()).toEqual(["BYN", "USD", "EUR"]);
});

it("stops at the ends instead of wrapping around", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  focusHandle("USD");
  await user.keyboard("{ArrowUp}");

  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
});

// The row travels with the key, so the next press has to move the same row.
it("keeps the grip under the finger after a move", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  focusHandle("USD");
  await user.keyboard("{ArrowDown}");

  expect(document.activeElement).toBe(handle("USD"));
});

it("carries the amounts along untouched", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  const before = amountField("BYN").value;

  focusHandle("BYN");
  await user.keyboard("{ArrowUp}");

  expect(amountField("BYN").value).toBe(before);
  expect(amountField("USD").value).toBe("1");
});

it("remembers the order across a reload", async () => {
  const user = userEvent.setup();
  const {unmount} = render(<Currencies rates={rates}/>);

  focusHandle("BYN");
  await user.keyboard("{ArrowUp}{ArrowUp}");
  unmount();

  render(<Currencies rates={rates}/>);

  expect(codes()).toEqual(["BYN", "USD", "EUR"]);
});

// The positions are counted over the visible rows, so a row this table cannot
// price must not swallow a step.
it("moves past a row the table cannot price", async () => {
  const user = userEvent.setup();
  localStorage.setItem("currency_data", JSON.stringify([
    {currency: "USD", value: "1", selected: true},
    {currency: "XXX", value: "1"},
    {currency: "EUR", value: "0"}
  ]));
  render(<Currencies rates={rates}/>);

  expect(codes()).toEqual(["USD", "EUR"]);

  focusHandle("USD");
  await user.keyboard("{ArrowDown}");

  expect(codes()).toEqual(["EUR", "USD"]);
});

it.each([
  ["USD", 24, 47, ["USD", "EUR", "BYN"]],
  ["USD", 24, 49, ["EUR", "USD", "BYN"]],
  ["USD", 24, 72, ["EUR", "USD", "BYN"]],
  ["USD", 24, 120, ["EUR", "BYN", "USD"]],
  ["BYN", 120, 72, ["USD", "BYN", "EUR"]],
  ["BYN", 120, 24, ["BYN", "USD", "EUR"]]
] as const)("drops %s from %i at the nearest row to %i", (currency, from, to, expected) => {
  layOutRows();
  render(<Currencies rates={rates}/>);
  const grip = handle(currency);
  fireEvent.pointerDown(grip, mouseAt(from));
  fireEvent.pointerUp(grip, mouseAt(to));
  expect(codes()).toEqual(expected);
});

it("drops a dragged row where it was let go", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerMove(grip, mouseAt(24 + ROW_HEIGHT + 2));
  fireEvent.pointerUp(grip, mouseAt(24 + ROW_HEIGHT + 2));

  expect(codes()).toEqual(["EUR", "USD", "BYN"]);
});

// A quick lift can beat the last pointermove into the state, so the drop is
// read off the release itself.
it("drops where the finger was lifted, not where it last reported", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerUp(grip, mouseAt(24 + 2 * ROW_HEIGHT + 2));

  expect(codes()).toEqual(["EUR", "BYN", "USD"]);
});

// The row is redrawn where the finger left it and only then eases home, so the
// reorder never shows as a jump of a whole row height.
it("lands where the finger let go before easing into the slot", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerUp(grip, mouseAt(24 + ROW_HEIGHT + 2));

  expect(rowOf("USD").style.transform).toBe("translateY(2px)");
  expect(rowOf("USD").className).toContain("form-group--settling");
});

it("carries the row under the finger and steps the others aside", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerMove(grip, mouseAt(24 + ROW_HEIGHT + 2));

  expect(rowOf("USD").style.transform).toBe(`translateY(${ROW_HEIGHT + 2}px)`);
  expect(rowOf("EUR").style.transform).toBe(`translateY(-${ROW_HEIGHT}px)`);
  expect(rowOf("BYN").style.transform).toBe("");
});

it("puts the row back when the browser takes the gesture over", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerMove(grip, mouseAt(24 + ROW_HEIGHT + 2));
  fireEvent.pointerCancel(grip, mouseAt(24 + ROW_HEIGHT + 2));

  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
  expect(rowOf("USD").style.transform).toBe("");
});

it("clears the drag when switching sources hides the captured row", () => {
  layOutRows();
  const {rerender} = render(<Currencies rates={rates}/>);
  const grip = handle("BYN");
  fireEvent.pointerDown(grip, mouseAt(120));
  fireEvent.pointerMove(grip, mouseAt(24));
  expect(rowOf("EUR").style.transform).not.toBe("");

  rerender(<Currencies rates={{EUR: 1, USD: 1.1}}/>);
  expect(rowOf("EUR").style.transform).toBe("");
  fireEvent.pointerMove(handle("USD"), mouseAt(72));
  expect(rowOf("USD").style.transform).toBe("");
});

it("cancels the drag if pointer capture is lost before release", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);
  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerMove(grip, mouseAt(80));
  fireEvent.lostPointerCapture(grip, mouseAt(80));
  expect(rowOf("EUR").style.transform).toBe("");
  fireEvent.pointerUp(grip, mouseAt(80));
  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
});

it("ignores another pointer while dragging", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);
  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  const other = {pointerId: 2, pointerType: "touch", isPrimary: false, clientY: 120};
  fireEvent.pointerDown(handle("BYN"), other);
  fireEvent.pointerMove(grip, other);
  fireEvent.pointerCancel(grip, other);
  fireEvent.pointerUp(grip, other);
  expect(rowOf("USD").style.transform).toBe("");
  fireEvent.pointerUp(grip, mouseAt(76));
  expect(codes()).toEqual(["EUR", "USD", "BYN"]);
});

it("ignores a secondary-button drag", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);
  const grip = handle("USD");
  fireEvent.pointerDown(grip, {...mouseAt(24), button: 2});
  fireEvent.pointerUp(grip, {...mouseAt(80), button: 2});
  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
});

it("stays put when the row is let go where it started", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);

  const grip = handle("USD");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerMove(grip, mouseAt(30));
  fireEvent.pointerUp(grip, mouseAt(30));

  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
});

it("puts the grip in the tab order ahead of the amount", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={rates}/>);

  // The card opens with the driving amount focused, so the grip is one step back.
  expect(document.activeElement).toBe(amountField("USD"));

  await user.tab({shift: true});

  expect(document.activeElement).toBe(handle("USD"));
});

it("suppresses the extra tap Safari sends after releasing a grip", () => {
  render(<Currencies rates={rates}/>);
  const grip = handle("EUR");
  fireEvent.pointerDown(grip, mouseAt(24));
  fireEvent.pointerUp(grip, mouseAt(24));
  const tap = new Event("touchend", {bubbles: true, cancelable: true});
  fireEvent(grip, tap);
  expect(tap.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(amountField("USD"));
});

it("still closes an open picker when a drag starts", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={{...rates, PLN: 4.3}}/>);
  await user.click(screen.getByText("Add currency"));
  fireEvent.pointerDown(handle("USD"), mouseAt(24));
  expect(screen.queryByRole("combobox")).toBeNull();
});

// With these rates, 1 BYN rounds to 0.31 USD and 50 IDR rounds to 0.00 USD.
// Converting back through that rounded first row changes the original amount.
const precisionRates = {EUR: 1, USD: 1.144001, BYN: 3.741249, PLN: 4.255541, JPY: 163.231772, IDR: 18651.851852};

async function pickCurrency(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.click(screen.getByText("Add currency"));
  await user.keyboard(code + "{Enter}");
}

for (const action of ["add", "remove"]) {
  it.each([["BYN", "1"], ["JPY", "1"], ["IDR", "50"]])(
    `preserves the input in %s when using ${action} on another row`,
    async (currency, amount) => {
      const user = userEvent.setup();
      const {unmount} = render(<Currencies rates={precisionRates}/>);
      if (currency !== "BYN") await pickCurrency(user, currency);
      fireEvent.change(amountField(currency), {target: {value: amount}});

      if (action === "add") await pickCurrency(user, "PLN");
      else await user.click(screen.getByLabelText("Remove EUR"));

      expect(amountField(currency).value).toBe(amount);
      unmount();
      render(<Currencies rates={precisionRates}/>);
      expect(amountField(currency).value).toBe(amount);
      expect(document.activeElement).toBe(amountField(currency));
    }
  );
}

it("prices a new row from the exact amount, even after reordering", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={precisionRates}/>);
  fireEvent.change(amountField("BYN"), {target: {value: "1"}});
  focusHandle("EUR");
  await user.keyboard("{ArrowUp}");
  await pickCurrency(user, "PLN");
  expect(amountField("PLN").value).toBe("1.14");
  expect(amountField("BYN").value).toBe("1");
});

it("keeps a comma and trailing zeroes when another row is removed", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={precisionRates}/>);
  fireEvent.change(amountField("BYN"), {target: {value: "1,0000"}});
  await user.click(screen.getByLabelText("Remove EUR"));
  expect(amountField("BYN").value).toBe("1,0000");
  expect(amountField("USD").value).toBe("0.31");
});

it("falls back to the first visible row if the edited currency itself is removed", async () => {
  const user = userEvent.setup();
  render(<Currencies rates={precisionRates}/>);
  fireEvent.change(amountField("BYN"), {target: {value: "1"}});
  await user.click(screen.getByLabelText("Remove BYN"));
  await pickCurrency(user, "PLN");
  expect(amountField("USD").value).toBe("0.31");
  expect(amountField("PLN").value).toBe("1.15");
});

it("retains the edited currency across an addition and a source change", async () => {
  const user = userEvent.setup();
  const {rerender} = render(<Currencies rates={precisionRates}/>);
  fireEvent.change(amountField("BYN"), {target: {value: "1"}});
  await pickCurrency(user, "PLN");
  rerender(<Currencies rates={{...precisionRates, BYN: 2, PLN: 5}}/>);
  expect(amountField("BYN").value).toBe("1");
  expect(amountField("PLN").value).toBe("2.50");
});

it("keeps a tap with a little finger movement from lifting a currency row", () => {
  layOutRows();
  render(<Currencies rates={rates}/>);
  const grip = handle("EUR");
  fireEvent.pointerDown(grip, mouseAt(72));
  fireEvent.pointerMove(grip, mouseAt(75));
  expect(rowOf("EUR").className).not.toContain("form-group--dragging");
  expect(rowOf("EUR").style.transform).toBe("");
  fireEvent.pointerUp(grip, mouseAt(75));
  expect(document.activeElement).toBe(amountField("USD"));
  expect(codes()).toEqual(["USD", "EUR", "BYN"]);
});

it("leaves the keyboard open when the only visible grip is tapped", () => {
  render(<Currencies rates={{USD: 1}}/>);
  fireEvent.pointerDown(handle("USD"), mouseAt(24));
  expect(document.activeElement).toBe(amountField("USD"));
});

it("moves focus directly from an amount to currency search without an intervening blur", () => {
  render(<Currencies rates={{...rates, PLN: 4.3}}/>);
  const add = screen.getByRole("button", {name: "Add currency"});
  fireEvent.pointerDown(add);
  expect(document.activeElement).toBe(amountField("USD"));
  fireEvent.click(add);
  expect(document.activeElement).toBe(screen.getByRole("combobox"));
});
