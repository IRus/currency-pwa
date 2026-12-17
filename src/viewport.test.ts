import {afterEach, expect, it, vi} from "vitest";
import {followVisibleViewport} from "./viewport";

function rect(top: number, height: number) {
  return new DOMRect(0, top, 100, height);
}

function setup(height = 714) {
  const viewport = Object.assign(new EventTarget(), {height, scale: 1, offsetTop: 0});
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("innerHeight", height);

  const root = document.createElement("div");
  const page = document.createElement("div");
  const field = document.createElement("input");
  page.append(field);
  root.append(page);
  document.body.append(root);
  root.getBoundingClientRect = () => rect(0, height);
  page.getBoundingClientRect = () => rect(-root.scrollTop, 850);
  field.getBoundingClientRect = () => rect(300 - root.scrollTop, 32);
  field.scrollIntoView = vi.fn();
  followVisibleViewport(root);

  return {
    root, page, field,
    resize(to: number, zoom = 1) {
      viewport.height = to;
      viewport.scale = zoom;
      viewport.dispatchEvent(new Event("resize"));
    },
    slide(to: number) {
      viewport.offsetTop = to;
      viewport.dispatchEvent(new Event("scroll"));
    }
  };
}

function setupSafari(reduced = false) {
  vi.stubGlobal("CSS", {supports: (key: string) => key === "-webkit-touch-callout"});
  vi.stubGlobal("matchMedia", () => ({matches: reduced}));
  const callbacks: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => callbacks.push(fn));
  const screen = setup(781);
  const cancel = vi.fn();
  screen.page.animate = vi.fn(() => ({cancel} as unknown as Animation));
  return {
    ...screen, cancel,
    paint() {
      for (const fn of callbacks.splice(0)) fn(0);
    }
  };
}

function published(name = "--viewport"): string {
  return document.documentElement.style.getPropertyValue(name);
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--viewport");
  document.documentElement.style.removeProperty("--viewport-top");
});

it("publishes the visible height straight away and follows the keyboard", () => {
  const screen = setup(812);
  expect(published()).toBe("812px");
  screen.resize(476);
  expect(published()).toBe("476px");
});

it("does nothing where the browser reports no visual viewport", () => {
  vi.stubGlobal("visualViewport", undefined);
  followVisibleViewport(document.body);
  expect(published()).toBe("");
});

it("leaves a visible amount still through keyboard opening, switching fields and dismissal", () => {
  const {root, field, resize} = setup();
  const next = document.createElement("input");
  next.getBoundingClientRect = () => rect(354, 32);
  root.append(next);
  const scroll = vi.spyOn(root, "scrollTop", "set");
  field.focus();
  resize(410);
  next.focus();
  resize(410);
  next.blur();
  resize(714);

  expect(field.scrollIntoView).not.toHaveBeenCalled();
  expect(scroll).not.toHaveBeenCalled();
  expect(published()).toBe("714px");
});

it("scrolls only the converter once when the keyboard covers an amount", () => {
  const {root, field, resize} = setup();
  field.getBoundingClientRect = () => rect(470 - root.scrollTop, 32);
  field.focus();

  resize(410);
  expect(root.scrollTop).toBe(104);
  resize(410);
  expect(root.scrollTop).toBe(104);
  expect(field.scrollIntoView).not.toHaveBeenCalled();
});

it("reveals a newly focused field above the scrolled area while the keyboard stays open", () => {
  const {root, field, resize} = setup();
  resize(410);
  root.scrollTop = 320;
  field.focus();
  expect(root.scrollTop).toBe(288);
});

it("returns a long page to its previous position after several keyboard resizes", () => {
  const {root, field, resize} = setup();
  root.scrollTop = 90;
  field.getBoundingClientRect = () => rect(640 - root.scrollTop, 32);
  field.focus();
  resize(450);
  resize(410);
  expect(root.scrollTop).toBe(274);
  field.blur();
  resize(714);
  expect(root.scrollTop).toBe(90);
});

it("keeps a manual scroll made after the keyboard opened", () => {
  const {root, field, resize} = setup();
  field.focus();
  resize(250);
  root.scrollTop = 180;
  field.blur();
  resize(714);
  expect(root.scrollTop).toBe(180);
});

it("restores the original position when a closing keyboard gradually reduces the scroll range", () => {
  const {root, field, resize} = setup(349);
  let position = 0;
  Object.defineProperty(root, "scrollTop", {
    get: () => Math.min(position, 420 - parseInt(published())),
    set: (value: number) => { position = value; }
  });
  field.focus();
  resize(126);
  expect(root.scrollTop).toBe(218);
  field.blur();
  resize(260);
  expect(root.scrollTop).toBe(160);
  resize(349);
  expect(root.scrollTop).toBe(0);
});

it("keeps the page fixed when Safari reports a pan and a late scroll on dismissal", () => {
  const {root, field, page, slide, resize, paint} = setupSafari();
  field.focus();
  expect(field.style.transform).toBe("translateY(-100vh)");
  paint();
  expect(field.style.transform).toBe("");
  resize(458);
  slide(159);
  expect(published("--viewport-top")).toBe("");
  expect(published()).toBe("458px");
  expect(root.scrollTop).toBe(0);
  field.blur();
  resize(781);
  slide(0);
  expect(published("--viewport-top")).toBe("");
  expect(page.animate).not.toHaveBeenCalled();
});

it("waits for the real field position if the keyboard opens during focus", () => {
  const {root, field, page, resize, paint} = setupSafari();
  field.getBoundingClientRect = () => rect(field.style.transform ? -170 : 651 - root.scrollTop, 34);
  field.focus();
  resize(458);
  expect(root.scrollTop).toBe(0);
  paint();
  expect(root.scrollTop).toBe(239);
  expect(page.animate).toHaveBeenCalledWith(
    [{translate: "0 239px"}, {translate: "0 0"}], expect.anything());
  field.blur();
  resize(781);
  expect(root.scrollTop).toBe(0);
  expect(page.animate).toHaveBeenLastCalledWith(
    [{translate: "0 -239px"}, {translate: "0 0"}], expect.anything());
});

it("restores both inputs after rapid focus changes and reveals only the latest one", () => {
  const {root, field, page, paint, resize} = setupSafari();
  const next = document.createElement("input");
  page.append(next);
  next.getBoundingClientRect = () => rect(371, 34);
  field.getBoundingClientRect = () => rect(651, 34);
  resize(458);
  field.focus();
  next.focus();
  paint();
  expect(field.style.transform).toBe("");
  expect(next.style.transform).toBe("");
  expect(root.scrollTop).toBe(0);
  expect(page.animate).not.toHaveBeenCalled();
});

it("returns the list on blur before Safari's late resize, but never between two fields", () => {
  const {root, field, page, resize, paint} = setupSafari();
  const next = document.createElement("input");
  page.append(next);
  field.getBoundingClientRect = () => rect(651 - root.scrollTop, 34);
  next.getBoundingClientRect = () => rect(595 - root.scrollTop, 34);
  field.focus();
  paint();
  resize(458);
  expect(root.scrollTop).toBe(239);

  field.blur();
  next.focus();
  paint();
  expect(root.scrollTop).toBe(239);
  next.blur();
  paint();
  expect(root.scrollTop).toBe(0);
  expect(published()).toBe("458px");
  resize(781);
  expect(root.scrollTop).toBe(0);
  expect(page.animate).toHaveBeenCalledTimes(2);
});

it("lets a direct tap switch iOS fields without focusing the destination twice", () => {
  const {root, field, page, resize, paint} = setupSafari();
  const next = document.createElement("input");
  page.append(next);
  next.getBoundingClientRect = () => rect(427 - root.scrollTop, 34);
  field.focus();
  paint();
  resize(458);

  const focus = vi.spyOn(next, "focus");
  next.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, isPrimary: true}));
  next.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, isPrimary: true}));
  next.focus();
  next.click();
  paint();
  expect(focus).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(next);
  expect(root.scrollTop).toBe(15);

  // The keyboard's Previous and Next buttons still need the early handoff.
  field.focus();
  paint();
  focus.mockClear();
  next.focus();
  expect(focus).toHaveBeenCalledWith({preventScroll: true});
});

it("does not mistake a cancelled touch for a tap during keyboard navigation", () => {
  const {field, page, resize, paint} = setupSafari();
  const next = document.createElement("input");
  page.append(next);
  field.focus();
  paint();
  resize(458);
  next.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, isPrimary: true}));
  next.dispatchEvent(new PointerEvent("pointercancel", {bubbles: true, isPrimary: true}));
  const focus = vi.spyOn(next, "focus");
  next.focus();
  expect(focus).toHaveBeenCalledWith({preventScroll: true});
});

it("reveals the next keyboard destination before Safari can pan the document", () => {
  const {root, field, page, resize, paint} = setupSafari();
  const next = document.createElement("input");
  page.append(next);
  next.getBoundingClientRect = () => rect(427 - root.scrollTop, 34);
  field.focus();
  paint();
  resize(458);

  const focus = vi.spyOn(next, "focus");
  next.focus();
  expect(focus).toHaveBeenCalledWith({preventScroll: true});
  expect(root.scrollTop).toBe(15);
  paint();
  expect(document.activeElement).toBe(next);
  expect(root.scrollTop).toBe(15);
  next.blur();
  paint();
  expect(root.scrollTop).toBe(0);
});

it("does not undo a manual scroll when the iOS keypad is dismissed", () => {
  const {root, field, resize, paint} = setupSafari();
  field.focus();
  paint();
  resize(250);
  root.scrollTop = 56;
  field.blur();
  paint();
  resize(781);
  expect(root.scrollTop).toBe(56);
});

it("respects reduced motion while revealing a covered input", () => {
  const {root, field, page, resize, paint} = setupSafari(true);
  field.focus();
  paint();
  resize(250);
  expect(root.scrollTop).toBe(94);
  field.blur();
  resize(781);
  expect(root.scrollTop).toBe(0);
  expect(page.animate).not.toHaveBeenCalled();
});

it("ignores pinch zoom and overscroll", () => {
  const {root, field, resize, slide} = setup();
  slide(-20);
  expect(published("--viewport-top")).toBe("");
  resize(300, 2.4);
  slide(140);
  field.focus();

  expect(published()).toBe("714px");
  expect(published("--viewport-top")).toBe("");
  expect(root.scrollTop).toBe(0);
});
