import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: () => ({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      items: [],
      allocations: [],
      eligiblePayments: [
        {
          payment_id: "pay-1",
          reservation_reference: "SP-TEST1",
          guest_name: "بودا",
          payment_reference: "TAB:123456",
          remaining_minor: 27360,
          created_at: "2026-12-20T00:00:00.000Z",
        },
      ],
      summary: {
        currency: "USD",
        verifiedMinor: 27360,
        allocatedMinor: 0,
        outstandingMinor: 27360,
        grossReceivedMinor: 0,
        feeMinor: 0,
        netReceivedMinor: 0,
        unallocatedReceiptMinor: 0,
      },
    },
  }),
}));

vi.mock("@/lib/backend/roles", () => ({
  useStaffRole: () => ({ isAdmin: true }),
}));

import { TabLedgerPanel } from "@/components/admin/TabLedgerPanel";

afterEach(cleanup);

describe("premium Tab matching cards", () => {
  it("keeps checkbox, hierarchy, remaining amount, and match amount compact and clear", () => {
    const { container } = render(
      <I18nProvider>
        <TabLedgerPanel />
      </I18nProvider>,
    );

    const card = container.querySelector<HTMLElement>("[data-tab-allocation-card]");
    expect(card).not.toBeNull();
    expect(card?.dataset["selected"]).toBe("false");
    expect(card?.style.display).toBe("flex");
    expect(card?.style.flexWrap).toBe("wrap");
    expect(card?.style.padding).toBe("0.75rem");
    expect(card?.className).toContain("rounded-[1.15rem]");
    expect(card?.textContent).toContain("بودا");
    expect(card?.textContent).toContain("SP-TEST1");
    expect(card?.textContent).toContain("Tab 123456");

    const checkbox = screen.getByRole("checkbox");
    expect(checkbox.className).toContain("sr-only");
    expect(checkbox.closest("label")?.className).toContain("size-11");
    expect(checkbox.closest("label")?.className).toContain("focus-within:ring-4");

    const amount = screen.getByLabelText(/Match amount SP-TEST1|مبلغ المطابقة SP-TEST1/);
    expect(amount).toHaveProperty("disabled", true);
    expect(amount.className).toContain("!rounded-xl");
    expect(amount.className).toContain("font-extrabold");
    expect((amount as HTMLElement).style.height).toBe("2.75rem");

    fireEvent.click(checkbox);
    expect(card?.dataset["selected"]).toBe("true");
    expect(card?.className).toContain("border-emerald-500/70");
    expect(card?.className).toContain("ring-emerald-500/25");
    expect(amount).toHaveProperty("disabled", false);
    expect(amount).toHaveProperty("value", "273.60");
    expect(container.querySelector("[data-selected-count]")?.textContent).toContain("1");
  });

  it("enables save when gross uses a thousands separator and reference is present", () => {
    const { container } = render(
      <I18nProvider>
        <TabLedgerPanel />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    const gross = container.querySelector<HTMLInputElement>("[data-tab-gross]");
    expect(gross).not.toBeNull();
    fireEvent.change(gross!, { target: { value: "1,273.60" } });
    fireEvent.change(screen.getByLabelText(/Tab payout reference|مرجع صرف Tab/), {
      target: { value: "PAYOUT-1" },
    });
    const save = screen.getByRole("button", { name: /Save receipt|حفظ الاستلام/ });
    expect(save).toHaveProperty("disabled", false);
    expect(container.querySelector("[data-save-blockers]")).toBeNull();
  });

  it("auto-match without a gross fills it and explains the missing reference", () => {
    const { container } = render(
      <I18nProvider>
        <TabLedgerPanel />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Auto-match oldest first|مطابقة تلقائية/ }));
    const gross = container.querySelector<HTMLInputElement>("[data-tab-gross]");
    expect(gross).toHaveProperty("value", "273.60");
    expect(container.querySelector("[data-save-blockers]")?.textContent).toMatch(
      /payout reference|مرجع صرف/,
    );
    fireEvent.change(screen.getByLabelText(/Tab payout reference|مرجع صرف Tab/), {
      target: { value: "PAYOUT-2" },
    });
    expect(screen.getByRole("button", { name: /Save receipt|حفظ الاستلام/ })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
