import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Segmented } from "@/components/admin/DashboardUI";
import { I18nProvider } from "@/lib/i18n";

afterEach(cleanup);

describe("booking filter tabs", () => {
  it("uses one scrollable row with solid high-contrast states and readable count badges", () => {
    render(
      <I18nProvider>
        <Segmented
          label="Booking status"
          value=""
          onChange={vi.fn()}
          options={[
            { value: "", label: "All", count: 25 },
            { value: "awaiting", label: "Awaiting deposit", count: 4, tone: "attention" },
            { value: "paid", label: "Deposit paid", count: 1, tone: "success" },
            { value: "confirmed", label: "Confirmed", count: 11 },
          ]}
        />
      </I18nProvider>,
    );

    const group = screen.getByRole("group", { name: "Booking status" });
    expect(group.className).toContain("flex-nowrap");
    expect(group.className).toContain("overflow-x-auto");
    expect(group.className).not.toContain("flex-wrap");

    const active = screen.getByRole("button", { name: "All: 25" });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.className).toContain("bg-primary");
    expect(active.className).toContain("text-primary-foreground");
    expect(active.querySelector("span:last-child")?.className).toContain("bg-primary-foreground");

    const attention = screen.getByRole("button", { name: "Awaiting deposit: 4" });
    expect(attention.className).toContain("bg-amber-200");
    expect(attention.className).toContain("text-amber-950");
    expect(attention.querySelector("span:last-child")?.className).toContain("bg-amber-950");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-amber-100");

    const success = screen.getByRole("button", { name: "Deposit paid: 1" });
    expect(success.className).toContain("bg-emerald-200");
    expect(success.className).toContain("text-emerald-950");
    expect(success.querySelector("span:last-child")?.className).toContain("bg-emerald-950");

    const inactive = screen.getByRole("button", { name: "Confirmed: 11" });
    expect(inactive.className).toContain("bg-card");
    expect(inactive.className).toContain("text-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("bg-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("text-background");
  });
});
