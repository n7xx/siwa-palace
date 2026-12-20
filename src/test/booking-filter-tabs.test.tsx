import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Segmented } from "@/components/admin/DashboardUI";
import { I18nProvider } from "@/lib/i18n";

afterEach(cleanup);

describe("booking filter tabs", () => {
  it("is the quiet modern segmented control with subtly clearer labels and counts", () => {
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
    expect(group.className).toContain("rounded-full");
    expect(group.className).toContain("border-border");
    expect(group.className).toContain("bg-card");
    expect(group.className).not.toContain("border-foreground/25");
    expect(group.className).not.toContain("shadow-inner");
    expect(group.className).toContain("overflow-x-auto");
    expect(group.className).toContain("[scrollbar-width:none]");
    expect(group.className).toContain("[&::-webkit-scrollbar]:hidden");
    expect(group.className).toContain("md:flex-wrap");
    expect(group.className).not.toContain("border-2");

    const active = screen.getByRole("button", { name: "All: 25" });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.className).toContain("bg-foreground");
    expect(active.className).toContain("hover:bg-foreground/90");
    expect(active.className).toContain("text-background");
    expect(active.className).toContain("text-[13.5px]");
    expect(active.className).toContain("font-bold");
    expect(active.className).toContain("h-10");
    expect(active.className).not.toContain("ring-1");
    expect(active.className).toContain("rounded-full");
    expect(active.querySelector("span:last-child")?.className).toContain("bg-background/20");
    expect(active.querySelector("span:last-child")?.textContent).toContain("25");

    const attention = screen.getByRole("button", { name: "Awaiting deposit: 4" });
    expect(attention.className).toContain("text-foreground/80");
    expect(attention.className).not.toContain("text-muted-foreground");
    expect(attention.className).toContain("font-semibold");
    expect(attention.className).not.toContain(" ring-1 ");
    expect(attention.className).not.toContain("shadow-sm");
    expect(attention.querySelector("span:first-child")?.className).toContain("bg-amber-400");
    expect(attention.querySelector("span:last-child")?.className).toContain("bg-amber-400/25");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-amber-800");
    expect(attention.querySelector("span:last-child")?.className).toContain("dark:text-amber-200");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-[11.5px]");
    expect(attention.querySelector("span:last-child")?.className).toContain("font-extrabold");

    const success = screen.getByRole("button", { name: "Deposit paid: 1" });
    expect(success.querySelector("span:first-child")?.className).toContain("bg-emerald-400");
    expect(success.querySelector("span:last-child")?.className).toContain("bg-emerald-400/25");
    expect(success.querySelector("span:last-child")?.className).toContain("text-emerald-800");
    expect(success.querySelector("span:last-child")?.className).toContain("dark:text-emerald-200");

    const inactive = screen.getByRole("button", { name: "Confirmed: 11" });
    expect(inactive.className).toContain("text-foreground/80");
    expect(inactive.className).toContain("hover:bg-foreground/10");
    expect(inactive.className).toContain("hover:ring-1");
    expect(inactive.className).toContain("hover:ring-inset");
    expect(inactive.className).toContain("hover:ring-foreground/10");
    expect(inactive.className).toContain("focus-visible:bg-foreground/10");
    expect(inactive.className).toContain("focus-visible:text-foreground");
    expect(inactive.className).toContain("hover:text-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("bg-foreground/10");
    expect(inactive.querySelector("span:last-child")?.className).toContain("text-foreground");
  });
});
