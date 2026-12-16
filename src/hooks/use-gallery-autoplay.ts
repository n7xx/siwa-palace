import { useEffect, useState } from "react";

/** Playback is opt-in, stops on dismissal, and never advances in a hidden tab. */
export function useGalleryAutoplay({
  open,
  index,
  count,
  advance,
}: {
  open: boolean;
  index: number | null;
  count: number;
  advance: () => void;
}) {
  const [enabled, setEnabled] = useState(false);
  const playing = open && count > 1 && enabled;

  useEffect(() => {
    if (!open || count < 2) setEnabled(false);
  }, [open, count]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setEnabled(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (!playing || document.hidden) return;
    const timer = window.setTimeout(advance, 2500);
    return () => window.clearTimeout(timer);
  }, [playing, index, advance]);

  return {
    playing,
    toggle: () => setEnabled((current) => !current),
    pause: () => setEnabled(false),
  };
}
