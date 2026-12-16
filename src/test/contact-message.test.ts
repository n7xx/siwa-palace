import { describe, expect, it } from "vitest";
import { contactMessageSchema } from "@/lib/contact-message";

const valid = {
  name: "Guest",
  email: "guest@example.com",
  phone: "+20 123 456",
  subject: "Visit enquiry",
  message: "Please share details about arriving at the lodge.",
};
describe("Contact message validation", () => {
  it("accepts a valid message and trims fields", () => {
    expect(contactMessageSchema.parse({ ...valid, name: " Guest " }).name).toBe("Guest");
  });
  it("rejects invalid email, empty subject and oversized messages", () => {
    expect(contactMessageSchema.safeParse({ ...valid, email: "invalid" }).success).toBe(false);
    expect(contactMessageSchema.safeParse({ ...valid, subject: " " }).success).toBe(false);
    expect(contactMessageSchema.safeParse({ ...valid, message: "x".repeat(2001) }).success).toBe(
      false,
    );
  });
  it("accepts an optional phone but rejects malformed phone input", () => {
    expect(contactMessageSchema.safeParse({ ...valid, phone: "" }).success).toBe(true);
    expect(contactMessageSchema.safeParse({ ...valid, phone: "<script>" }).success).toBe(false);
  });
});
