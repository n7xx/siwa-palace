import { beforeEach, describe, expect, it } from "vitest";
import {
  clearGuestDrafts,
  draftKey,
  readGuestDraft,
  saveGuestDraft,
} from "@/lib/booking/guest-draft";

const stay = {
  categoryId: "double",
  ratePlanId: "flexible",
  checkIn: "2026-11-02",
  checkOut: "2026-11-05",
  adults: 2,
  children: 0,
  rooms: 1,
};
const guest = {
  name: "Guest",
  email: "guest@example.com",
  phone: "",
  country: "Egypt",
  arrivalTime: "14:00",
  requests: "Quiet room",
};
describe("guest journey drafts", () => {
  beforeEach(() => sessionStorage.clear());
  it("preserves entered details while returning to the same selected stay", () => {
    const key = draftKey(stay, null);
    saveGuestDraft(key, guest);
    expect(readGuestDraft(draftKey(stay, null))).toEqual(guest);
  });
  it("does not share drafts between guest accounts", () => {
    saveGuestDraft(draftKey(stay, "user-one"), guest);
    expect(readGuestDraft(draftKey(stay, "user-two"))).toBeNull();
  });
  it("clears personal drafts on sign-out without clearing other preferences", () => {
    sessionStorage.setItem("other-preference", "keep");
    saveGuestDraft(draftKey(stay, "user-one"), guest);
    clearGuestDrafts();
    expect(readGuestDraft(draftKey(stay, "user-one"))).toBeNull();
    expect(sessionStorage.getItem("other-preference")).toBe("keep");
  });
});
