import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formValuesEqual, mergeDirtyValue, useSyncedForm } from "@/lib/admin-form-sync";

describe("mergeDirtyValue", () => {
  it("takes the server value when nothing was edited", () => {
    expect(mergeDirtyValue({ a: 1, b: 2 }, { a: 1, b: 2 }, { a: 9, b: 8 })).toEqual({
      a: 9,
      b: 8,
    });
  });

  it("keeps edited fields and refreshes untouched ones, including nested", () => {
    const base = { tax: 10, contact: { email: "a@x", phone: "1" }, rates: { USD: 50 } };
    const local = { tax: 12, contact: { email: "a@x", phone: "2" }, rates: { USD: 50 } };
    const incoming = { tax: 11, contact: { email: "b@x", phone: "3" }, rates: { USD: 51 } };
    expect(mergeDirtyValue(base, local, incoming)).toEqual({
      tax: 12,
      contact: { email: "b@x", phone: "2" },
      rates: { USD: 51 },
    });
  });

  it("keeps an edited scalar (reservation notes) over a refetch", () => {
    expect(mergeDirtyValue("old", "typing…", "someone else saved")).toBe("typing…");
    expect(mergeDirtyValue("old", "old", "someone else saved")).toBe("someone else saved");
  });

  it("converges when the server echoes the local edit back", () => {
    expect(mergeDirtyValue({ a: 1 }, { a: 2 }, { a: 2 })).toEqual({ a: 2 });
  });

  it("compares values deeply regardless of key order", () => {
    expect(formValuesEqual({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(formValuesEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe("useSyncedForm", () => {
  it("does not clobber typed fields on a realtime refresh", () => {
    const { result, rerender } = renderHook(
      ({ server }: { server: { email: string; phone: string } }) => useSyncedForm(server),
      { initialProps: { server: { email: "a@x", phone: "1" } } },
    );
    act(() => result.current[1]({ email: "typed@x", phone: "1" }));
    expect(result.current[2]).toBe(true);
    // Realtime refetch: phone changed elsewhere, email still the old value.
    rerender({ server: { email: "a@x", phone: "9" } });
    expect(result.current[0]).toEqual({ email: "typed@x", phone: "9" });
    expect(result.current[2]).toBe(true);
  });

  it("follows the server while clean and after markClean", () => {
    const { result, rerender } = renderHook(
      ({ server }: { server: { name: string } }) => useSyncedForm(server),
      { initialProps: { server: { name: "one" } } },
    );
    rerender({ server: { name: "two" } });
    expect(result.current[0]).toEqual({ name: "two" });
    act(() => result.current[1]({ name: "mine" }));
    act(() => result.current[3]());
    expect(result.current[2]).toBe(false);
    rerender({ server: { name: "normalized" } });
    expect(result.current[0]).toEqual({ name: "normalized" });
  });

  it("starts from null and adopts the first loaded value (emails form)", () => {
    const { result, rerender } = renderHook(
      ({ server }: { server: { enabled: boolean } | null }) => useSyncedForm(server),
      { initialProps: { server: null as { enabled: boolean } | null } },
    );
    expect(result.current[0]).toBeNull();
    rerender({ server: { enabled: true } });
    expect(result.current[0]).toEqual({ enabled: true });
    act(() => result.current[1]({ enabled: false }));
    rerender({ server: { enabled: true } });
    expect(result.current[0]).toEqual({ enabled: false });
  });

  it("discards edits when the reset key changes (another reservation)", () => {
    const { result, rerender } = renderHook(
      ({ notes, id }: { notes: string; id: string }) => useSyncedForm(notes, id),
      { initialProps: { notes: "first", id: "r1" } },
    );
    act(() => result.current[1]("unsaved draft"));
    rerender({ notes: "second", id: "r2" });
    expect(result.current[0]).toBe("second");
    expect(result.current[2]).toBe(false);
  });
});
