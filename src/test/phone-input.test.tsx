import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneInput } from "@/components/PhoneInput";
import { I18nProvider } from "@/lib/i18n";

afterEach(cleanup);

function renderPhone(value: string, onChange = vi.fn()) {
  const view = render(
    <I18nProvider>
      <label htmlFor="phone">Phone</label>
      <PhoneInput id="phone" country="" value={value} onChange={onChange} />
    </I18nProvider>,
  );
  return { ...view, onChange, input: screen.getByLabelText("Phone") as HTMLInputElement };
}

describe("PhoneInput international acceptance", () => {
  it("accepts a pasted +201207861308 without doubling the Egypt code", () => {
    const { input, onChange } = renderPhone("");
    fireEvent.change(input, { target: { value: "+201207861308" } });
    expect(onChange).toHaveBeenCalledWith("+201207861308");
  });

  it("accepts the local form and stores the same E.164 value", () => {
    const { input, onChange } = renderPhone("");
    fireEvent.change(input, { target: { value: "01207861308" } });
    expect(onChange).toHaveBeenCalledWith("+201207861308");
  });

  it("shows the local part and Egypt code for a stored E.164 value", () => {
    const { input } = renderPhone("+201207861308");
    expect(input.value).toBe("1207861308");
    expect(screen.getByText("+20")).toBeTruthy();
  });

  it("moves the picker to a pasted foreign calling code", () => {
    const { input, onChange, rerender } = renderPhone("");
    fireEvent.change(input, { target: { value: "+442071234567" } });
    expect(onChange).toHaveBeenCalledWith("+442071234567");
    rerender(
      <I18nProvider>
        <label htmlFor="phone">Phone</label>
        <PhoneInput id="phone" country="" value="+442071234567" onChange={onChange} />
      </I18nProvider>,
    );
    expect((screen.getByLabelText("Phone") as HTMLInputElement).value).toBe("2071234567");
    expect(screen.getByText("+44")).toBeTruthy();
  });
});
