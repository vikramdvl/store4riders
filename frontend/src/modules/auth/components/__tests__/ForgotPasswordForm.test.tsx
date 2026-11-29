import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ForgotPasswordForm from "../ForgotPasswordForm";

const mockForgotMutate = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "email" ? "rider@example.com" : null),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/core/hooks/useAuth", () => ({
  useForgotPassword: () => ({
    mutate: mockForgotMutate,
    isPending: false,
  }),
}));

describe("ForgotPasswordForm — Cooldown & Spam Protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("submits email and transitions to confirmation screen with 60s cooldown timer", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    const submitBtn = screen.getByRole("button", { name: /Send reset link/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockForgotMutate).toHaveBeenCalledWith(
        { email: "rider@example.com" },
        expect.any(Object)
      );
    });

    // Confirmation screen rendered
    expect(await screen.findByText(/Check your email/i)).toBeInTheDocument();
    expect(screen.getByText("rider@example.com")).toBeInTheDocument();

    // Resend button is initially disabled with countdown
    const resendBtn = screen.getByRole("button", { name: /Resend in 60s/i });
    expect(resendBtn).toBeDisabled();

    // Clicking while in cooldown should not call mutate again
    fireEvent.click(resendBtn);
    expect(mockForgotMutate).toHaveBeenCalledTimes(1);
  });

  it("decrements countdown timer and enables resend button when cooldown reaches 0s", async () => {
    vi.useFakeTimers();

    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Send reset link/i }));
    });

    expect(screen.getByRole("button", { name: /Resend in 60s/i })).toBeInTheDocument();

    // Advance by 10s
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });

    expect(screen.getByRole("button", { name: /Resend in 50s/i })).toBeDisabled();

    // Advance remaining 50s
    await act(async () => {
      vi.advanceTimersByTime(50000);
    });

    const activeResendBtn = screen.getByRole("button", { name: /Resend Reset Link/i });
    expect(activeResendBtn).not.toBeDisabled();

    // Click active resend
    await act(async () => {
      fireEvent.click(activeResendBtn);
    });
    expect(mockForgotMutate).toHaveBeenCalledTimes(2);
  });
});
