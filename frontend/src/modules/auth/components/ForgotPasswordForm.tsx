"use client";

import React, { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useForgotPassword, useResetPasswordWithOtp } from "@/core/hooks/useAuth";
import { useRetryCountdown } from "@/core/hooks/useRetryCountdown";
import { extractApiErrorInfo } from "@/core/utils/apiError";
import { RateLimitNotice } from "@/components/ui/RateLimitNotice";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { strongPasswordSchema } from "@store4riders/shared-validation";

const forgotPasswordSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

type ForgotPasswordInputs = z.infer<typeof forgotPasswordSchema>;

interface ForgotPasswordFormProps {
  scope?: "admin" | "customer";
  loginHref?: string;
}

export default function ForgotPasswordForm({
  scope = "customer",
  loginHref = "/login",
}: ForgotPasswordFormProps) {
  const searchParams = useSearchParams();
  const queryEmail = searchParams?.get("email") || "";

  const { register, handleSubmit, setValue, formState: { errors } } = useForm<ForgotPasswordInputs>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: queryEmail,
    },
  });

  useEffect(() => {
    if (queryEmail) {
      setValue("email", queryEmail);
    }
  }, [queryEmail, setValue]);

  const [submitted, setSubmitted] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState(queryEmail);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);

  const {
    retryAfterSeconds: cooldownSeconds,
    formattedWait,
    startCountdown,
  } = useRetryCountdown(0);

  const forgotMutation = useForgotPassword({ scope });
  const otpResetMutation = useResetPasswordWithOtp({ scope, redirectTo: loginHref });

  const handleRateLimitOrError = (err: any, fallback: string) => {
    const info = extractApiErrorInfo(err, fallback);
    if (info.isRateLimited && info.retryAfterSeconds) {
      startCountdown(info.retryAfterSeconds);
      setRateLimitMessage(info.message);
    } else {
      setRateLimitMessage(null);
    }
  };

  const onSubmit = (data: ForgotPasswordInputs) => {
    if (cooldownSeconds > 0 || forgotMutation.isPending) return;
    const cleanEmail = data.email.trim().toLowerCase();
    setRateLimitMessage(null);
    forgotMutation.mutate(
      { email: cleanEmail },
      {
        onSuccess: () => {
          setSubmittedEmail(cleanEmail);
          setSubmitted(true);
          startCountdown(60);
          toast.success(`Verification OTP sent to ${cleanEmail}`);
        },
        onError: (err: any) => {
          handleRateLimitOrError(err, "Failed to send verification OTP");
        },
      }
    );
  };

  const handleResend = () => {
    if (!submittedEmail || cooldownSeconds > 0 || forgotMutation.isPending) return;
    setRateLimitMessage(null);
    forgotMutation.mutate(
      { email: submittedEmail },
      {
        onSuccess: () => {
          startCountdown(60);
          toast.success(`Verification OTP sent again to ${submittedEmail}`);
        },
        onError: (err: any) => {
          handleRateLimitOrError(err, "Failed to resend verification OTP");
        },
      }
    );
  };

  const handleOtpResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpResetMutation.isPending || cooldownSeconds > 0) return;
    if (!/^\d{6}$/.test(otp.trim())) {
      toast.error("Please enter a valid 6-digit OTP");
      return;
    }
    const parsedPass = strongPasswordSchema.safeParse(newPassword);
    if (!parsedPass.success) {
      toast.error(parsedPass.error.issues[0]?.message || "Password does not meet security requirements");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    setRateLimitMessage(null);
    otpResetMutation.mutate(
      {
        email: submittedEmail,
        otp: otp.trim(),
        password: newPassword,
      },
      {
        onError: (err: any) => {
          handleRateLimitOrError(err, "Invalid or expired verification code");
        },
      }
    );
  };

  if (submitted) {
    return (
      <form noValidate onSubmit={handleOtpResetSubmit} className="space-y-4">
        <div className="text-center space-y-1.5 mb-2">
          <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-neutral-900">Check your email for OTP</h3>
          <p className="text-xs text-neutral-600 leading-relaxed">
            If <strong className="text-neutral-900">{submittedEmail}</strong> is registered, we&apos;ve sent a 6-digit OTP. Enter it below to set your new password.
          </p>
        </div>

        <RateLimitNotice retryAfterSeconds={rateLimitMessage ? cooldownSeconds : 0} message={rateLimitMessage} />

        <div>
          <label htmlFor="fp-otp" className="block text-xs font-bold text-neutral-700 uppercase tracking-wide mb-1">
            6-Digit OTP
          </label>
          <input
            id="fp-otp"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            disabled={otpResetMutation.isPending}
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-md text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-banner/20 focus:border-banner"
          />
        </div>

        <div>
          <label htmlFor="fp-new-pass" className="block text-xs font-bold text-neutral-700 uppercase tracking-wide mb-1">
            New Password
          </label>
          <div className="relative">
            <input
              id="fp-new-pass"
              type={showPassword ? "text" : "password"}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={otpResetMutation.isPending}
              className="w-full px-3.5 py-2.5 pr-10 border border-neutral-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-banner/20 focus:border-banner"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-neutral-500 mt-1">
            Min 8 chars with uppercase, lowercase, number, and special character.
          </p>
        </div>

        <div>
          <label htmlFor="fp-confirm-pass" className="block text-xs font-bold text-neutral-700 uppercase tracking-wide mb-1">
            Confirm New Password
          </label>
          <input
            id="fp-confirm-pass"
            type={showPassword ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={otpResetMutation.isPending}
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-banner/20 focus:border-banner"
          />
        </div>

        <button
          type="submit"
          disabled={otpResetMutation.isPending || otp.length !== 6}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-md text-sm font-semibold text-white bg-banner hover:bg-orange-600 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {otpResetMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{otpResetMutation.isPending ? "Resetting Password..." : "Verify OTP & Reset Password"}</span>
        </button>

        <div className="pt-2 flex items-center justify-between text-xs border-t border-neutral-100">
          <button
            type="button"
            onClick={handleResend}
            disabled={forgotMutation.isPending || cooldownSeconds > 0}
            className="font-bold text-banner hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {forgotMutation.isPending
              ? "Sending OTP..."
              : cooldownSeconds > 0
              ? `Resend in ${formattedWait}`
              : "Resend OTP"}
          </button>

          <button
            type="button"
            onClick={() => setSubmitted(false)}
            className="text-neutral-400 hover:text-neutral-600 underline cursor-pointer"
          >
            Change email address
          </button>
        </div>

        <div className="text-center pt-1">
          <Link href={loginHref} className="text-xs font-medium text-banner hover:text-orange-600">
            &larr; Back to login
          </Link>
        </div>
      </form>
    );
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <RateLimitNotice retryAfterSeconds={cooldownSeconds} message={rateLimitMessage} />

      <div>
        <label htmlFor="email" className="block text-sm font-medium text-neutral-700">
          Email address
        </label>
        <div className="mt-1">
          <input
            id="email"
            type="email"
            autoComplete="email"
            maxLength={150}
            placeholder={scope === "admin" ? undefined : "rider@store4riders.com"}
            {...register("email")}
            className="appearance-none block w-full px-3 py-2 border border-neutral-300 rounded-md shadow-sm placeholder-neutral-400 focus:outline-none focus:ring-banner focus:border-banner sm:text-sm"
          />
          {errors.email && (
            <p className="mt-2 text-sm text-red-600">{errors.email.message}</p>
          )}
        </div>
      </div>

      <div>
        <button
          type="submit"
          disabled={forgotMutation.isPending || cooldownSeconds > 0}
          className="w-full flex items-center justify-center gap-2 py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-banner hover:bg-orange-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-banner disabled:opacity-70 transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {forgotMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>
            {forgotMutation.isPending
              ? "Sending OTP..."
              : cooldownSeconds > 0
              ? `Please wait (${formattedWait})`
              : "Send OTP"}
          </span>
        </button>
      </div>

      <div className="text-center">
        <Link href={loginHref} className="text-sm font-medium text-banner hover:text-orange-600">
          &larr; Back to login
        </Link>
      </div>
    </form>
  );
}
