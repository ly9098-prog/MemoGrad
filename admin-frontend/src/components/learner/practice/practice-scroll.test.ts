import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollPracticeElementIntoView } from "./practice-scroll";

class ElementStub {
  scrollTop = 0;
  scrollTo = vi.fn();
  parentElement: ElementStub | null = null;
  overflowY = "visible";
  scrollMarginTop = "0px";
  top = 0;
  getBoundingClientRect() { return { top: this.top }; }
}

function environment(reducedMotion = false) {
  const windowScroll = vi.fn();
  vi.stubGlobal("HTMLElement", ElementStub);
  vi.stubGlobal("window", {
    scrollY: 300, scrollTo: windowScroll,
    getComputedStyle: (element: ElementStub) => element,
    matchMedia: () => ({ matches: reducedMotion }),
  });
  return windowScroll;
}

afterEach(() => vi.unstubAllGlobals());

describe("practice anchor scrolling", () => {
  it("targets the nested admin scroll container and leaves room for the review toolbar", () => {
    const windowScroll = environment();
    const shell = new ElementStub();
    shell.overflowY = "auto"; shell.scrollTop = 400; shell.top = 20;
    const wrapper = new ElementStub(); wrapper.parentElement = shell;
    const question = new ElementStub();
    question.parentElement = wrapper; question.top = 620; question.scrollMarginTop = "84px";
    scrollPracticeElementIntoView(question as unknown as HTMLElement);
    expect(shell.scrollTo).toHaveBeenCalledWith({ top: 916, behavior: "smooth" });
    expect(windowScroll).not.toHaveBeenCalled();
  });

  it("supports window scrolling with reduced motion", () => {
    const windowScroll = environment(true);
    const question = new ElementStub(); question.top = 500; question.scrollMarginTop = "16px";
    scrollPracticeElementIntoView(question as unknown as HTMLElement);
    expect(windowScroll).toHaveBeenCalledWith({ top: 784, behavior: "auto" });
  });

  it("ignores missing targets and clamps positions to the beginning", () => {
    const windowScroll = environment();
    scrollPracticeElementIntoView(null);
    expect(windowScroll).not.toHaveBeenCalled();
    const question = new ElementStub(); question.top = -800;
    scrollPracticeElementIntoView(question as unknown as HTMLElement);
    expect(windowScroll).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });
});
