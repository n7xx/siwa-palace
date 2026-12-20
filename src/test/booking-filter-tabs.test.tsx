import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Segmented } from "@/components/admin/DashboardUI";
import { I18nProvider } from "@/lib/i18n";

afterEach(cleanup);

describe("booking filter tabs", () => {
  it("makes hover, focus, and selected tabs unmistakable and distinct", () => {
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
    expect(group.className).toContain("admin-segmented-scroll");
    expect(group.className).toContain("rounded-[1.35rem]");
    expect(group.className).toContain("p-2");
    expect(group.className).toContain("border-foreground/15");
    expect(group.className).toContain("bg-muted/70");
    expect(group.className).toContain("gap-1.5");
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
    expect(active.className).toContain("hover:bg-foreground");
    expect(active.className).toContain("ring-2");
    expect(active.className).toContain("ring-foreground/25");
    expect(active.className).not.toContain("scale-");
    expect(active.className).not.toContain("-translate-y");
    expect(active.className).not.toContain("shadow");
    expect(active.className).toContain("text-background");
    expect(active.className).toContain("text-[13.5px]");
    expect(active.className).toContain("font-extrabold");
    expect(active.className).toContain("h-11");
    expect(active.className).not.toContain("hover:bg-primary");
    expect(active.className).toContain("rounded-full");
    expect(active.className).toContain("border-foreground");
    expect(active.querySelector("span:last-child")?.className).toContain("bg-background/25");
    expect(active.querySelector("span:last-child")?.textContent).toContain("25");
    expect(active.dataset["active"]).toBe("true");
    expect(active.style.backgroundColor).toBe("rgb(248, 250, 252)");
    expect(active.style.color).toBe("rgb(17, 24, 39)");
    expect(active.style.borderColor).toBe("#ffffff");
    expect(active.style.boxShadow).toContain("#f59e0b");
    expect(active.style.transform).toBe("");
    expect(active.querySelector('[data-active-check="true"]')?.textContent).toBe("✓");
    expect((active.querySelector("span:last-child") as HTMLElement).style.backgroundColor).toBe(
      "rgb(17, 24, 39)",
    );
    expect((active.querySelector("span:last-child") as HTMLElement).style.color).toBe(
      "rgb(255, 255, 255)",
    );

    const attention = screen.getByRole("button", { name: "Awaiting deposit: 4" });
    expect(attention.className).toContain("bg-card");
    expect(attention.className).toContain("border-foreground/20");
    expect(attention.className).toContain("text-foreground");
    expect(attention.className).not.toContain("text-foreground/80");
    expect(attention.className).not.toContain("text-muted-foreground");
    expect(attention.className).toContain("font-bold");
    expect(attention.className).not.toContain("shadow");
    expect(attention.querySelector("span:first-child")?.className).toContain("bg-amber-500");
    expect(attention.querySelector("span:last-child")?.className).toContain("bg-amber-400/40");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-amber-900");
    expect(attention.querySelector("span:last-child")?.className).toContain("dark:text-amber-100");
    expect(attention.querySelector("span:last-child")?.className).toContain("text-[11.5px]");
    expect(attention.querySelector("span:last-child")?.className).toContain("font-extrabold");

    const success = screen.getByRole("button", { name: "Deposit paid: 1" });
    expect(success.querySelector("span:first-child")?.className).toContain("bg-emerald-500");
    expect(success.querySelector("span:last-child")?.className).toContain("bg-emerald-400/40");
    expect(success.querySelector("span:last-child")?.className).toContain("text-emerald-900");
    expect(success.querySelector("span:last-child")?.className).toContain("dark:text-emerald-100");

    const inactive = screen.getByRole("button", { name: "Confirmed: 11" });
    expect(inactive.className).toContain("bg-card");
    expect(inactive.className).toContain("border-foreground/20");
    expect(inactive.className).not.toContain("shadow");
    expect(inactive.className).toContain("text-foreground");
    expect(inactive.className).toContain("hover:bg-primary");
    expect(inactive.className).toContain("hover:text-primary-foreground");
    expect(inactive.className).toContain("hover:border-primary");
    expect(inactive.className).toContain("hover:ring-2");
    expect(inactive.className).toContain("hover:ring-primary/30");
    expect(inactive.className).not.toContain("hover:-translate-y");
    expect(inactive.className).not.toContain("hover:scale");
    expect(inactive.className).not.toContain("hover:shadow");
    expect(inactive.className).toContain("focus-visible:bg-primary");
    expect(inactive.className).toContain("focus-visible:text-primary-foreground");
    expect(inactive.className).toContain("focus-visible:ring-2");
    expect(inactive.className).toContain("focus-visible:ring-primary/40");
    expect(inactive.className).not.toContain("bg-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain("bg-foreground/15");
    expect(inactive.querySelector("span:last-child")?.className).toContain("text-foreground");
    expect(inactive.querySelector("span:last-child")?.className).toContain(
      "group-hover:bg-primary-foreground/25",
    );
    expect(inactive.querySelector("span:last-child")?.className).toContain(
      "group-hover:text-primary-foreground",
    );
    expect(inactive.dataset["active"]).toBeUndefined();
    expect(inactive.style.backgroundColor).toBe("");
    expect(inactive.querySelector('[data-active-check="true"]')).toBeNull();

    fireEvent.mouseEnter(inactive);
    expect(inactive.dataset["hovered"]).toBe("true");
    expect(inactive.style.backgroundColor).toBe("rgb(245, 158, 11)");
    expect(inactive.style.color).toBe("rgb(17, 24, 39)");
    expect(inactive.style.borderColor).toBe("#fbbf24");
    expect(inactive.style.boxShadow).toContain("#111827");
    expect((inactive.querySelector("span:nth-last-child(2)") as HTMLElement).style.color).toBe(
      "rgb(17, 24, 39)",
    );
    expect((inactive.querySelector("span:last-child") as HTMLElement).style.backgroundColor).toBe(
      "rgb(17, 24, 39)",
    );
    expect((inactive.querySelector("span:last-child") as HTMLElement).style.color).toBe(
      "rgb(255, 255, 255)",
    );

    fireEvent.mouseLeave(inactive);
    expect(inactive.dataset["hovered"]).toBeUndefined();
    expect(inactive.style.backgroundColor).toBe("");

    fireEvent.focus(inactive);
    expect(inactive.dataset["hovered"]).toBe("true");
    expect(inactive.style.backgroundColor).toBe("rgb(245, 158, 11)");
    expect(inactive.style.color).toBe("rgb(17, 24, 39)");
    fireEvent.blur(inactive);
    expect(inactive.dataset["hovered"]).toBeUndefined();
  });
});
