import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Segmented } from "@/components/admin/DashboardUI";
import { I18nProvider } from "@/lib/i18n";

afterEach(cleanup);

describe("booking filter tabs", () => {
  it("is a modern high-contrast segmented control with readable labels and solid count pills", () => {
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
    expect(group.className).toContain("rounded-[1.75rem]");
    expect(group.className).toContain("border-foreground/25");
    expect(group.className).toContain("bg-muted");
    expect(group.className).toContain("overflow-x-auto");
    expect(group.className).toContain("[scrollbar-width:none]");
    expect(group.className).toContain("[&::-webkit-scrollbar]:hidden");
    expect(group.className).toContain("md:flex-wrap");
    expect(group.className).not.toContain("border-2");

    const active = screen.getByRole("button", { name: "All: 25" });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.className).toContain("bg-primary");
    expect(active.className).toContain("text-primary-foreground");
    expect(active.className).toContain("text-sm");
    expect(active.className).toContain("sm:text-[15px]");
    expect(active.className).toContain("font-extrabold");
    expect(active.className).toContain("h-11");
    expect(active.className).toContain("rounded-full");
    expect(active.querySelector("span:last-child")?.className).toContain("bg-primary-foreground");
    expect(active.querySelector("span:last-child")?.textContent).toContain("25");

    const attention = screen.getByRole("button", { name: "Awaiting deposit: 4" });
    expect(attention.className).toContain("text-foreground");
    expect(attention.className).not.toContain("text-muted-foreground");
    expect(attention.className).toContain("font-bold");
    expect(attention.querySelector("span:first-child")?.className).toContain("bg-amber-400");
    expect(attention.querySelector("span:last-child")?.className).toContain("bg-amber-400");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-amber-950");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-xs");
    expect(attention.querySelector("span:last-child")?.className).toContain("font-extrabold");

    const success = screen.getByRole("button", { name: "Deposit paid: 1" });
    expect(success.querySelector("span:first-child")?.className).toContain("bg-emerald-400");
    expect(success.querySelector("span:last-child")?.className).toContain("bg-emerald-400");
    expect(success.querySelector("span:last-child")?.className).toContain("text-emerald-950");

    const inactive = screen.getByRole("button", { name: "Confirmed: 11" });
    expect(inactive.className).toContain("bg-card/70");
    expect(inactive.className).toContain("hover:bg-card");
    expect(inactive.className).toContain("hover:text-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("bg-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("text-background");
  });
});
