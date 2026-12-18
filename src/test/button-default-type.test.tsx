import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";

afterEach(cleanup);

describe("Button default type", () => {
  it("defaults to type=button so it cannot submit an enclosing form", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button>Pick a date</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Pick a date" });
    expect(button.getAttribute("type")).toBe("button");
    button.click();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps an explicit type=submit", () => {
    render(<Button type="submit">Send</Button>);
    expect(screen.getByRole("button", { name: "Send" }).getAttribute("type")).toBe("submit");
  });

  it("does not put a type attribute on an asChild link", () => {
    render(
      <Button asChild>
        <a href="/rooms">Rooms</a>
      </Button>,
    );
    expect(screen.getByRole("link", { name: "Rooms" }).getAttribute("type")).toBeNull();
  });
});
