import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toast } from "sonner";
import { PostCheckoutRegisterForm } from "../PostCheckoutRegisterForm";
import { apiClient } from "@/core/api/client";

const mockSendOtpMutate = vi.fn();
const mockRegisterMutate = vi.fn();
const mockLoginMutate = vi.fn();
const mockForgotMutate = vi.fn();
const mockResetOtpMutate = vi.fn();
let mockForgotIsPending = false;
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/core/api/client", () => ({
  apiClient: {
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock("@/core/hooks/useAuth", () => ({
  useSendRegisterOtp: () => ({
    mutate: mockSendOtpMutate,
    isPending: false,
  }),
  useRegister: () => ({
    mutate: mockRegisterMutate,
    isPending: false,
    isSuccess: false,
  }),
  useLogin: () => ({
    mutate: mockLoginMutate,
    isPending: false,
    isSuccess: false,
    isError: false,
  }),
  useForgotPassword: () => ({
    mutate: mockForgotMutate,
    isPending: mockForgotIsPending,
  }),
  useResetPasswordWithOtp: () => ({
    mutate: mockResetOtpMutate,
    isPending: false,
  }),
}));

describe("PostCheckoutRegisterForm — Email OTP & Edge Cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockForgotIsPending = false;
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("requires email OTP verification before creating a new post-checkout account and saves shipping address", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { data: { exists: false } },
    });

    mockSendOtpMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({
        data: { email: "guest@example.com", expiresInSeconds: 600, cooldownSeconds: 60 },
      });
    });

    mockRegisterMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({});
    });

    render(
      <PostCheckoutRegisterForm
        email="Guest@Example.com"
        name="Aarav Mehta"
        phone="9876543210"
        shippingAddress={{
          street: "42 Residency Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560025",
          country: "India",
          isDefault: true,
        }}
      />
    );

    const passwordInput = await screen.findByLabelText(/Set a Password/i);
    fireEvent.change(passwordInput, { target: { value: "Rider@1234" } });

    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));

    await waitFor(() => {
      expect(mockSendOtpMutate).toHaveBeenCalledWith(
        { email: "guest@example.com" },
        expect.any(Object)
      );
    });

    const otpInput = await screen.findByLabelText(/6-Digit Verification Code/i);
    fireEvent.change(otpInput, { target: { value: "OTP: 654 321" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Track Order/i }));

    await waitFor(() => {
      expect(mockRegisterMutate).toHaveBeenCalledWith(
        {
          email: "guest@example.com",
          password: "Rider@1234",
          firstName: "Aarav",
          lastName: "Mehta",
          phone: "+919876543210",
          otp: "654321",
        },
        expect.any(Object)
      );
    });

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith("/users/me/addresses", {
        street: "42 Residency Road",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560025",
        country: "India",
        isDefault: true,
      });
    });
  });

  it("sanitizes non-alpha checkout names safely and handles inline OTP send errors", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: false } },
    });

    mockSendOtpMutate
      .mockImplementationOnce((_payload, options) => {
        options?.onError?.({
          response: { data: { error: "Please wait 30 seconds before requesting a new verification code" } },
        });
      })
      .mockImplementationOnce((_payload, options) => {
        options?.onSuccess?.({
          data: { email: "99@example.com", expiresInSeconds: 600, cooldownSeconds: 60 },
        });
      });

    render(<PostCheckoutRegisterForm email="99@example.com" name="A 123" />);

    const passwordInput = await screen.findByLabelText(/Set a Password/i);
    fireEvent.change(passwordInput, { target: { value: "Rider@1234" } });

    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));
    expect(
      await screen.findByText("Please wait 30 seconds before requesting a new verification code")
    ).toBeInTheDocument();

    // Retry succeeds and falls back to safe alpha firstName "Rider"
    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));
    const otpInput = await screen.findByLabelText(/6-Digit Verification Code/i);
    fireEvent.change(otpInput, { target: { value: "112233" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Track Order/i }));

    await waitFor(() => {
      expect(mockRegisterMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "99@example.com",
          firstName: "Rider",
          otp: "112233",
        }),
        expect.any(Object)
      );
    });
  });

  it("resets OTP step when email prop changes and supports Edit password back navigation", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { data: { exists: false } },
    });

    mockSendOtpMutate.mockImplementation((payload, options) => {
      options?.onSuccess?.({
        data: { email: payload.email, expiresInSeconds: 600, cooldownSeconds: 60 },
      });
    });

    const { rerender } = render(<PostCheckoutRegisterForm email="first@example.com" name="Vikram" />);

    fireEvent.change(await screen.findByLabelText(/Set a Password/i), { target: { value: "Rider@1234" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));

    await screen.findByLabelText(/6-Digit Verification Code/i);
    fireEvent.click(screen.getByRole("button", { name: /Edit password/i }));
    expect(await screen.findByLabelText(/Set a Password/i)).toBeInTheDocument();

    // Go to OTP step again and change email prop
    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));
    await screen.findByLabelText(/6-Digit Verification Code/i);

    rerender(<PostCheckoutRegisterForm email="second@example.com" name="Vikram" />);
    expect(await screen.findByLabelText(/Set a Password/i)).toBeInTheDocument();
  });

  it("keeps direct password login without OTP when email is already registered", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });

    render(<PostCheckoutRegisterForm email="existing@example.com" name="Aarav Mehta" />);

    const passwordInput = await screen.findByLabelText(/Enter Password/i);
    fireEvent.change(passwordInput, { target: { value: "Existing@123" } });
    fireEvent.click(screen.getByRole("button", { name: /Log In & Track Order/i }));

    await waitFor(() => {
      expect(mockLoginMutate).toHaveBeenCalledWith(
        { email: "existing@example.com", password: "Existing@123" },
        expect.any(Object)
      );
    });
    expect(mockSendOtpMutate).not.toHaveBeenCalled();
  });

  it("enforces cooldown timer on forgot password resend link and prevents rapid repeated clicks", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });

    mockForgotMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.();
    });

    render(<PostCheckoutRegisterForm email="existing@example.com" name="Aarav Mehta" />);

    const forgotBtn = await screen.findByRole("button", { name: /Forgot password\?/i });
    fireEvent.click(forgotBtn);

    await waitFor(() => {
      expect(mockForgotMutate).toHaveBeenCalledWith({ email: "existing@example.com" }, expect.any(Object));
    });

    // Confirmation rendered with resend button in cooldown
    const resendBtn = await screen.findByRole("button", { name: /Resend in 60s/i });
    expect(resendBtn).toBeDisabled();

    // Clicking while in cooldown should not call mutate again
    fireEvent.click(resendBtn);
    expect(mockForgotMutate).toHaveBeenCalledTimes(1);
  });

  it("renders inline OTP boxes and new password fields on forgot password, then resets and auto-logs in", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });

    mockForgotMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.();
    });

    mockResetOtpMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.();
    });

    render(<PostCheckoutRegisterForm email="Existing@Example.com" name="Aarav Mehta" />);

    fireEvent.click(await screen.findByRole("button", { name: /Forgot password\?/i }));

    const otpInput = await screen.findByLabelText(/6-Digit OTP/i);
    const newPasswordInput = await screen.findByLabelText(/New Password/i);

    fireEvent.change(otpInput, { target: { value: "482910" } });
    fireEvent.change(newPasswordInput, { target: { value: "NewRider@123" } });

    fireEvent.click(screen.getByRole("button", { name: /Reset Password & Log In/i }));

    await waitFor(() => {
      expect(mockResetOtpMutate).toHaveBeenCalledWith(
        {
          email: "existing@example.com",
          otp: "482910",
          password: "NewRider@123",
        },
        expect.any(Object)
      );
    });

    await waitFor(() => {
      expect(mockLoginMutate).toHaveBeenCalledWith(
        {
          email: "Existing@Example.com",
          password: "NewRider@123",
        },
        expect.any(Object)
      );
    });
  });

  it("shows 'Sending OTP...' (not 'Sending link...') while forgot-password request is pending and 'OTP sent (60s)' on cooldown", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });
    mockForgotIsPending = true;

    const { rerender } = render(
      <PostCheckoutRegisterForm email="existing@example.com" name="Aarav Mehta" phone="8789494263" />
    );

    expect(await screen.findByRole("button", { name: /Sending OTP\.\.\./i })).toBeDisabled();
    expect(screen.queryByText(/Sending link/i)).not.toBeInTheDocument();

    mockForgotIsPending = false;
    mockForgotMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({
        data: {
          emailSent: true,
          whatsappSent: true,
          maskedPhone: "+91 ••••••4263",
          channels: ["email", "whatsapp"],
        },
      });
    });

    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });
    rerender(
      <PostCheckoutRegisterForm email="existing2@example.com" name="Aarav Mehta" phone="8789494263" />
    );
    fireEvent.click(await screen.findByRole("button", { name: /Forgot password\?/i }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "6-digit password reset OTP sent to existing2@example.com and WhatsApp (+91 ••••••4263)"
      );
    });
    expect(screen.getByText(/\+91 ••••••4263/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Back to Sign In/i }));
    expect(await screen.findByRole("button", { name: /OTP sent \(60s\)/i })).toBeDisabled();
    expect(screen.queryByText(/Link sent/i)).not.toBeInTheDocument();
  });

  it("displays checkout WhatsApp number clearly under email for guest users and keeps email-only toast when WhatsApp OTP was not sent", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: false } },
    });

    const { rerender } = render(
      <PostCheckoutRegisterForm email="guest@example.com" name="Aarav Mehta" phone="8789494263" />
    );

    expect(
      await screen.findByText(/Order & tracking updates will be sent to WhatsApp/i)
    ).toBeInTheDocument();
    expect(screen.getByText("8789494263")).toBeInTheDocument();

    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: true } },
    });
    mockForgotMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({
        data: {
          emailSent: true,
          whatsappSent: false,
          channels: ["email"],
        },
      });
    });

    rerender(
      <PostCheckoutRegisterForm email="registered@example.com" name="Aarav Mehta" phone="8789494263" />
    );
    fireEvent.click(await screen.findByRole("button", { name: /Forgot password\?/i }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "6-digit password reset OTP sent to registered@example.com"
      );
    });
    expect(screen.queryByText(/and WhatsApp/i)).not.toBeInTheDocument();
  });

  it("sends guestToken + orderNumber for post-checkout guest OTP and shows email + WhatsApp confirmation when sent", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: { exists: false } },
    });
    mockSendOtpMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({
        data: {
          email: "guest@example.com",
          expiresInSeconds: 600,
          cooldownSeconds: 60,
          whatsappSent: true,
          maskedPhone: "+91 ••••••4263",
          channels: ["email", "whatsapp"],
        },
      });
    });

    render(
      <PostCheckoutRegisterForm
        email="guest@example.com"
        name="Aarav Mehta"
        phone="8789494263"
        orderNumber="OD-S4R-1001"
        guestToken="exp.sig"
      />
    );

    expect(
      await screen.findByText(/We'll send the 6-digit OTP to your email and WhatsApp/i)
    ).toBeInTheDocument();
    expect(screen.getByText("8789494263")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Set a Password/i), { target: { value: "Rider@1234" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify Email & Create Account/i }));

    await waitFor(() => {
      expect(mockSendOtpMutate).toHaveBeenCalledWith(
        { email: "guest@example.com", orderNumber: "OD-S4R-1001", guestToken: "exp.sig" },
        expect.any(Object)
      );
    });

    expect(await screen.findByText(/Verify Your Email & WhatsApp/i)).toBeInTheDocument();
    expect(screen.getByText(/\+91 ••••••4263/)).toBeInTheDocument();
  });

  it("persists forgot-password resend cooldown across page refresh on checkout success", async () => {
    vi.useFakeTimers();
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { data: { exists: true } },
    });
    mockForgotMutate.mockImplementation((_payload, options) => {
      options?.onSuccess?.({
        data: { emailSent: true, whatsappSent: false, channels: ["email"] },
      });
    });

    const firstMount = render(
      <PostCheckoutRegisterForm email="refresh-user@example.com" name="Vikram" />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Forgot password\?/i }));
    });
    expect(screen.getByRole("button", { name: /Resend in 60s/i })).toBeDisabled();

    // Simulate 20 seconds elapsed and page refresh
    await act(async () => {
      vi.advanceTimersByTime(20000);
    });
    firstMount.unmount();

    render(<PostCheckoutRegisterForm email="refresh-user@example.com" name="Vikram" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const cooldownBtn = screen.getByRole("button", { name: /OTP sent \(40s\)/i });
    expect(cooldownBtn).toBeDisabled();

    // Clicking disabled button must not call forgot-password again
    fireEvent.click(cooldownBtn);
    expect(mockForgotMutate).toHaveBeenCalledTimes(1);
  });
});
