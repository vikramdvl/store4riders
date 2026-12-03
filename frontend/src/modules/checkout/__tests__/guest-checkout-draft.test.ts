import { describe, it, expect, beforeEach } from "vitest";
import {
  saveGuestCheckoutDraft,
  loadGuestCheckoutDraft,
  clearGuestCheckoutDraft,
} from "@/core/utils/paymentSubmit";

describe("guest checkout draft persistence across gateway redirect", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("saves and restores guest shipping address and B2B details for declined payment retry", () => {
    saveGuestCheckoutDraft({
      address: "12 MG Road, Camp",
      city: "Pune",
      state: "Maharashtra",
      pinCode: "411001",
      country: "India",
      isB2b: true,
      businessName: "Rider Gear LLP",
      customerGstin: "27AAPCS1234F1Z5",
    });

    const restored = loadGuestCheckoutDraft();
    expect(restored).toEqual({
      address: "12 MG Road, Camp",
      city: "Pune",
      state: "Maharashtra",
      pinCode: "411001",
      country: "India",
      isB2b: true,
      businessName: "Rider Gear LLP",
      customerGstin: "27AAPCS1234F1Z5",
    });
  });

  it("clears the guest draft after successful payment confirmation", () => {
    saveGuestCheckoutDraft({
      address: "12 MG Road",
      city: "Pune",
      state: "Maharashtra",
      pinCode: "411001",
      country: "IN",
    });

    clearGuestCheckoutDraft();
    expect(loadGuestCheckoutDraft()).toBeNull();
  });
});
