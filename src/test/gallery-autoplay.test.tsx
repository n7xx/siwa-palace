import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGalleryAutoplay } from "@/hooks/use-gallery-autoplay";

describe("Enlarged gallery autoplay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("only advances automatically after the guest starts playback and continues across images", () => {
    const advance = vi.fn();
    const { result, rerender } = renderHook(
      ({ index }) => useGalleryAutoplay({ open: true, index, count: 3, advance }),
      { initialProps: { index: 0 } },
    );
    act(() => vi.advanceTimersByTime(8000));
    expect(advance).not.toHaveBeenCalled();
    act(() => result.current.toggle());
    act(() => vi.advanceTimersByTime(2500));
    expect(advance).toHaveBeenCalledTimes(1);
    rerender({ index: 1 });
    act(() => vi.advanceTimersByTime(2500));
    expect(advance).toHaveBeenCalledTimes(2);
    act(() => result.current.pause());
    act(() => vi.advanceTimersByTime(8000));
    expect(advance).toHaveBeenCalledTimes(2);
  });

  it("stops on close and does not restart when a photo is reopened", () => {
    const advance = vi.fn();
    const { result, rerender } = renderHook(
      ({ open }) => useGalleryAutoplay({ open, index: 0, count: 3, advance }),
      { initialProps: { open: true } },
    );
    act(() => result.current.toggle());
    rerender({ open: false });
    act(() => vi.advanceTimersByTime(8000));
    expect(advance).not.toHaveBeenCalled();
    rerender({ open: true });
    expect(result.current.playing).toBe(false);
    act(() => vi.advanceTimersByTime(8000));
    expect(advance).not.toHaveBeenCalled();
  });

  it("does not play a single photo or an empty gallery", () => {
    const advance = vi.fn();
    const { result, rerender } = renderHook(
      ({ count }) => useGalleryAutoplay({ open: true, index: 0, count, advance }),
      { initialProps: { count: 1 } },
    );
    act(() => result.current.toggle());
    act(() => vi.advanceTimersByTime(8000));
    expect(result.current.playing).toBe(false);
    expect(advance).not.toHaveBeenCalled();
    rerender({ count: 0 });
    act(() => vi.advanceTimersByTime(8000));
    expect(advance).not.toHaveBeenCalled();
  });
});
