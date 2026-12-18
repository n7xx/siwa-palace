import { useState, type Dispatch, type SetStateAction } from "react";

/**
 * Dirty-aware form sync for dashboard editors.
 *
 * Realtime refetches replace the store object wholesale, so a plain
 * `useEffect(() => setForm(serverValue), [serverValue])` erases whatever
 * the admin is typing whenever any other change lands. This module
 * three-way merges instead: fields the admin has not touched since the
 * last server value (`base`) follow the new server value, fields they
 * edited keep their local value.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function formValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => formValuesEqual(v, b[i]))
    );
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => k in b && formValuesEqual(a[k], b[k]))
  );
}

/**
 * Merge a fresh server value into a local form value.
 * `base` is the server value the local edits started from.
 */
export function mergeDirtyValue<T>(base: T, local: T, incoming: T): T {
  if (formValuesEqual(local, base)) return incoming;
  if (formValuesEqual(local, incoming)) return local;
  if (isRecord(base) && isRecord(local) && isRecord(incoming)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(incoming), ...Object.keys(local)])) {
      out[key] = mergeDirtyValue(base[key], local[key], incoming[key]);
    }
    return out as T;
  }
  // Edited scalar/array: the admin's in-progress value wins over the refetch.
  return local;
}

const clone = <T>(v: T): T => (v === null || typeof v !== "object" ? v : structuredClone(v));

/**
 * Local form state that follows server refreshes without clobbering edits.
 * Returns [value, setValue, dirty, markClean]; call markClean after a
 * successful save so server-normalized values can flow back in.
 * `resetKey` (e.g. the edited record id) discards local edits outright.
 */
export function useSyncedForm<T>(
  incoming: T,
  resetKey?: string,
): [T, Dispatch<SetStateAction<T>>, boolean, () => void] {
  const [value, setValue] = useState<T>(() => clone(incoming));
  const [base, setBase] = useState<T>(() => clone(incoming));
  const [key, setKey] = useState(resetKey);

  // Adjust state during render (React's derived-state pattern): the merge
  // is applied before commit, so a refetch never paints over typed input.
  if (key !== resetKey) {
    setKey(resetKey);
    setBase(clone(incoming));
    setValue(clone(incoming));
  } else if (!formValuesEqual(incoming, base)) {
    const merged = mergeDirtyValue(base, value, clone(incoming));
    setBase(clone(incoming));
    if (!formValuesEqual(merged, value)) setValue(merged);
  }

  const dirty = !formValuesEqual(value, base);
  const markClean = () => setBase(clone(value));
  return [value, setValue, dirty, markClean];
}
