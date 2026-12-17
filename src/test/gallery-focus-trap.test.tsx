import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTrap } from "@/hooks/use-focus-trap";

function setup() {
  document.body.innerHTML = `
    <button id="thumbnail">Open photo</button>
    <div id="lightbox" role="dialog" aria-modal="true">
      <button id="play">Play</button>
      <button id="close" data-focus-trap-initial>Close</button>
      <button id="prev" disabled>Previous</button>
      <button id="next">Next</button>
    </div>
    <a id="behind" href="/book">Book</a>
  `;
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    thumbnail: byId("thumbnail"),
    lightbox: byId("lightbox"),
    play: byId("play"),
    close: byId("close"),
    next: byId("next"),
    behind: byId("behind"),
  };
}

function pressTab(shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe("Gallery lightbox focus trap", () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("focuses the close button on open and wraps Tab at both ends", () => {
    const { thumbnail, lightbox, play, close, next } = setup();
    thumbnail.focus();
    renderHook(() => useFocusTrap(true, { current: lightbox }));
    expect(document.activeElement).toBe(close);

    // Forward from the last focusable control wraps to the first; the
    // disabled previous button is skipped.
    next.focus();
    expect(pressTab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(play);

    // Backward from the first focusable control wraps to the last.
    expect(pressTab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(next);

    // Mid-dialog Tab is left to the browser.
    close.focus();
    expect(pressTab().defaultPrevented).toBe(false);
  });

  it("pulls focus back inside when it has escaped behind the dialog", () => {
    const { thumbnail, lightbox, play, behind } = setup();
    thumbnail.focus();
    renderHook(() => useFocusTrap(true, { current: lightbox }));
    behind.focus();
    expect(pressTab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(play);
  });

  it("returns focus to the thumbnail on close and stops trapping", () => {
    const { thumbnail, lightbox, next } = setup();
    thumbnail.focus();
    const { rerender } = renderHook(
      ({ active }: { active: boolean }) => useFocusTrap(active, { current: lightbox }),
      { initialProps: { active: true } },
    );
    next.focus();
    rerender({ active: false });
    expect(document.activeElement).toBe(thumbnail);
    expect(pressTab().defaultPrevented).toBe(false);
  });

  it("does nothing while inactive", () => {
    const { thumbnail, lightbox } = setup();
    thumbnail.focus();
    renderHook(() => useFocusTrap(false, { current: lightbox }));
    expect(document.activeElement).toBe(thumbnail);
    expect(pressTab().defaultPrevented).toBe(false);
  });
});
