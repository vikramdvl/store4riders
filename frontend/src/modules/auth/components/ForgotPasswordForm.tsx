"use client";

import React, { useState, useEffect, useId, useRef } from "react";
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
import { CheckCircleIcon, XCircleIcon } from "@heroicons/react/24/solid";
import {
  PASSWORD_SYMBOL_REGEX,
  forgotPasswordSchema,
  strongPasswordSchema,
} from "@store4riders/shared-validation";
import { OtpCodeInput } from "./OtpCodeInput";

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

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    watch,
    formState: { errors },
  } = useForm<ForgotPasswordInputs>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: "onTouched",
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
  const [whatsappSent, setWhatsappSent] = useState(false);
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [emailNotFound, setEmailNotFound] = useState(false);

  const [touched, setTouched] = useState({
    otp: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [resetSubmitted, setResetSubmitted] = useState(false);

  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const newPasswordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);

  const otpId = useId();
  const otpHintId = useId();
  const otpErrorId = useId();
  const newPassId = useId();
  const newPassRulesId = useId();
  const newPassErrorId = useId();
  const confirmPassId = useId();
  const confirmPassErrorId = useId();

  const watchedEmail = (watch("email") || "").trim().toLowerCase();
  const activeCooldownEmail = (submitted ? submittedEmail : watchedEmail || queryEmail)
    .trim()
    .toLowerCase();
  const cooldownStorageKey = activeCooldownEmail
    ? `forgot:${scope}:${activeCooldownEmail}`
    : undefined;

  const {
    retryAfterSeconds: cooldownSeconds,
    formattedWait,
    startCountdown,
  } = useRetryCountdown(0, { storageKey: cooldownStorageKey });

  const forgotMutation = useForgotPassword({ scope, silentToast: true });
  const otpResetMutation = useResetPasswordWithOtp({ scope, redirectTo: loginHref });

  const handleRateLimitOrError = (
    err: any,
    fallback: string,
    showInline = false,
    targetEmail?: string
  ) => {
    const info = extractApiErrorInfo(err, fallback);
    if (info.isRateLimited && info.retryAfterSeconds) {
      const normalizedTarget = (targetEmail || activeCooldownEmail).trim().toLowerCase();
      startCountdown(
        info.retryAfterSeconds,
        normalizedTarget ? `forgot:${scope}:${normalizedTarget}` : undefined
      );
      setRateLimitMessage(info.message);
      if (showInline) setServerError(null);
    } else {
      setRateLimitMessage(null);
      if (showInline) setServerError(info.message);
    }
  };

  const onSubmit = (data: ForgotPasswordInputs) => {
    if (cooldownSeconds > 0 || forgotMutation.isPending) return;
    const cleanEmail = data.email.trim().toLowerCase();
    setRateLimitMessage(null);
    setServerError(null);
    setEmailNotFound(false);

    forgotMutation.mutate(
      { email: cleanEmail },
      {
        onSuccess: (res: any) => {
          const waSent = Boolean(res?.data?.whatsappSent);
          const masked = typeof res?.data?.maskedPhone === "string" && res.data.maskedPhone.trim()
            ? res.data.maskedPhone.trim()
            : null;
          setSubmittedEmail(cleanEmail);
          setWhatsappSent(waSent);
          setMaskedPhone(masked);
          setSubmitted(true);
          setOtp("");
          setNewPassword("");
          setConfirmPassword("");
          setTouched({ otp: false, newPassword: false, confirmPassword: false });
          setResetSubmitted(false);
          startCountdown(60, `forgot:${scope}:${cleanEmail}`);
          toast.success(
            scope === "customer"
              ? waSent
                ? `Verification OTP sent to ${cleanEmail} and WhatsApp${masked ? ` (${masked})` : ""}`
                : `Verification OTP sent to ${cleanEmail}`
              : `If an account exists, a verification OTP has been sent to ${cleanEmail}`
          );
        },
        onError: (err: any) => {
          handleRateLimitOrError(err, "Failed to send verification OTP", false, cleanEmail);
          const info = extractApiErrorInfo(err, "Failed to send verification OTP");
          if (info.isRateLimited) return;

          const status = err?.response?.status;
          if (status === 404) {
            setEmailNotFound(true);
            setError("email", {
              type: "manual",
              message: "No account found with this email address. Please check your email or create a new account.",
            });
            return;
          }

          if (status === 400) {
            setEmailNotFound(false);
            setError("email", {
              type: "manual",
              message: info.message,
            });
            return;
          }

          toast.error(info.message);
        },
      }
    );
  };

  const handleResend = () => {
    if (!submittedEmail || cooldownSeconds > 0 || forgotMutation.isPending) return;
    setRateLimitMessage(null);
    setServerError(null);
    forgotMutation.mutate(
      { email: submittedEmail },
      {
        onSuccess: (res: any) => {
          const waSent = Boolean(res?.data?.whatsappSent);
          const masked = typeof res?.data?.maskedPhone === "string" && res.data.maskedPhone.trim()
            ? res.data.maskedPhone.trim()
            : null;
          setWhatsappSent(waSent);
          setMaskedPhone(masked);
          startCountdown(60, `forgot:${scope}:${submittedEmail.trim().toLowerCase()}`);
          toast.success(
            scope === "customer" && waSent
              ? `Verification OTP sent again to ${submittedEmail} and WhatsApp${masked ? ` (${masked})` : ""}`
              : `Verification OTP sent again to ${submittedEmail}`
          );
        },
        onError: (err: any) => {
          handleRateLimitOrError(err, "Failed to resend verification OTP", true, submittedEmail);
        },
      }
    );
  };

  const cleanOtp = otp.replace(/\D/g, "").slice(0, 6);
  const parsedPassword = strongPasswordSchema.safeParse(newPassword);

  const otpError =
    (resetSubmitted || touched.otp) && cleanOtp.length !== 6
      ? "Please enter the 6-digit verification OTP."
      : "";

  const newPasswordError =
    (resetSubmitted || (touched.newPassword && newPassword.length > 0)) && !parsedPassword.success
      ? parsedPassword.error.issues[0]?.message || "Password does not meet security requirements."
      : resetSubmitted && newPassword.length === 0
        ? "New password is required."
        : "";

  const confirmPasswordError =
    resetSubmitted && confirmPassword.length === 0
      ? "Please confirm your new password."
      : (resetSubmitted || (touched.confirmPassword && confirmPassword.length > 0)) &&
          confirmPassword !== newPassword
        ? "Passwords do not match."
        : "";

  const hasMinLength = newPassword.length >= 8;
  const hasNumber = /\d/.test(newPassword);
  const hasUpperAndLowerCase = /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword);
  const hasSymbol = PASSWORD_SYMBOL_REGEX.test(newPassword);

  const handleOtpResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpResetMutation.isPending) return;

    setResetSubmitted(true);
    setTouched({ otp: true, newPassword: true, confirmPassword: true });
    setServerError(null);

    if (cleanOtp.length !== 6) {
      otpInputRef.current?.focus();
      return;
    }
    if (!parsedPassword.success) {
      newPasswordRef.current?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      confirmPasswordRef.current?.focus();
      return;
    }

    setRateLimitMessage(null);
    otpResetMutation.mutate(
      {
        email: submittedEmail,
        otp: cleanOtp,
        password: newPassword,
      },
      {
        onError: (err: any) => {
          handleRateLimitOrError(err, "Invalid or expired verification code", true);
        },
      }
    );
  };

  const ValidationItem = ({ isValid, text }: { isValid: boolean; text: string }) => (
    <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 min-w-0">
      {isValid ? (
        <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
      ) : (
        <XCircleIcon className="w-3.5 h-3.5 text-neutral-300 shrink-0" aria-hidden="true" />
      )}
      <span className={`break-words ${isValid ? "text-neutral-700 font-medium" : ""}`}>{text}</span>
    </div>
  );

  if (submitted) {
    return (
      <form noValidate method="POST" onSubmit={handleOtpResetSubmit} className="space-y-4 w-full min-w-0">
        <div className="text-center space-y-1.5 mb-2">
          <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-neutral-900">
            {scope === "customer" && whatsappSent ? "Check your email & WhatsApp for OTP" : "Check your email for OTP"}
          </h3>
          <p id={otpHintId} className="text-xs text-neutral-600 leading-relaxed break-words">
            {scope === "customer" ? (
              <>
                We&apos;ve sent a 6-digit OTP to{" "}
                <strong className="text-neutral-900 break-all">{submittedEmail}</strong>
                {whatsappSent && (
                  <>
                    {" "}and WhatsApp{maskedPhone ? <> (<strong className="text-neutral-900">{maskedPhone}</strong>)</> : null}
                  </>
                )}
                . Enter it below to set your new password.
              </>
            ) : (
              <>
                If <strong className="text-neutral-900 break-all">{submittedEmail}</strong> is registered, we&apos;ve sent a 6-digit OTP. Enter it below to set your new password.
              </>
            )}
          </p>
        </div>

        <RateLimitNotice retryAfterSeconds={rateLimitMessage ? cooldownSeconds : 0} message={rateLimitMessage} />

        {serverError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium rounded-md break-words"
          >
            {serverError}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={otpId} className="block text-xs font-bold text-neutral-700 uppercase tracking-wide">
            6-Digit OTP
          </label>
          <OtpCodeInput
            id={otpId}
            inputRef={otpInputRef}
            length={6}
            value={cleanOtp}
            onChange={(val) => {
              setOtp(val);
              if (serverError) setServerError(null);
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, otp: true }))}
            disabled={otpResetMutation.isPending}
            hasError={Boolean(otpError)}
            describedBy={otpError ? `${otpHintId} ${otpErrorId}` : otpHintId}
            autoFocus
          />
          {otpError && (
            <p id={otpErrorId} role="alert" className="text-xs text-red-600 font-medium">
              {otpError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={newPassId} className="block text-xs font-bold text-neutral-700 uppercase tracking-wide">
            New Password
          </label>
          <div id={newPassRulesId} className="flex flex-col gap-1 pb-0.5">
            <ValidationItem isValid={hasMinLength} text="Minimum 8 characters" />
            <ValidationItem isValid={hasNumber} text="Must contain at least 1 number" />
            <ValidationItem isValid={hasUpperAndLowerCase} text="Must contain capital and lowercase letters" />
            <ValidationItem isValid={hasSymbol} text="Must contain at least 1 special character" />
          </div>
          <div className="relative">
            <input
              ref={newPasswordRef}
              id={newPassId}
              name="newPassword"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              enterKeyHint="next"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (serverError) setServerError(null);
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, newPassword: true }))}
              disabled={otpResetMutation.isPending}
              aria-invalid={newPasswordError ? "true" : "false"}
              aria-describedby={newPasswordError ? `${newPassRulesId} ${newPassErrorId}` : newPassRulesId}
              className={`w-full min-h-[44px] px-3.5 py-2.5 pr-11 border ${
                newPasswordError ? "border-red-500 bg-red-50/20" : "border-neutral-300"
              } rounded-md text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-banner/20 focus:border-banner`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
          {newPasswordError && (
            <p id={newPassErrorId} role="alert" className="text-xs text-red-600 font-medium">
              {newPasswordError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={confirmPassId} className="block text-xs font-bold text-neutral-700 uppercase tracking-wide">
            Confirm New Password
          </label>
          <input
            ref={confirmPasswordRef}
            id={confirmPassId}
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            enterKeyHint="done"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (serverError) setServerError(null);
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
            disabled={otpResetMutation.isPending}
            aria-invalid={confirmPasswordError ? "true" : "false"}
            aria-describedby={confirmPasswordError ? confirmPassErrorId : undefined}
            className={`w-full min-h-[44px] px-3.5 py-2.5 border ${
              confirmPasswordError ? "border-red-500 bg-red-50/20" : "border-neutral-300"
            } rounded-md text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-banner/20 focus:border-banner`}
          />
          {confirmPasswordError && (
            <p id={confirmPassErrorId} role="alert" className="text-xs text-red-600 font-medium">
              {confirmPasswordError}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={otpResetMutation.isPending}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-md text-sm font-semibold text-white bg-banner hover:bg-orange-600 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {otpResetMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{otpResetMutation.isPending ? "Resetting Password..." : "Verify OTP & Reset Password"}</span>
        </button>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs border-t border-neutral-100">
          <button
            type="button"
            onClick={handleResend}
            disabled={forgotMutation.isPending || cooldownSeconds > 0}
            className="font-bold text-banner hover:underline py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {forgotMutation.isPending
              ? "Sending OTP..."
              : cooldownSeconds > 0
              ? `Resend in ${formattedWait}`
              : "Resend OTP"}
          </button>

          <button
            type="button"
            onClick={() => {
              setServerError(null);
              setWhatsappSent(false);
              setMaskedPhone(null);
              setSubmitted(false);
            }}
            className="text-neutral-500 hover:text-neutral-700 underline py-1 cursor-pointer"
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

  const isEmailNotFoundError = scope === "customer" && emailNotFound && errors.email?.type === "manual";

  return (
    <form noValidate method="POST" onSubmit={handleSubmit(onSubmit)} className="space-y-5 w-full min-w-0">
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
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="send"
            maxLength={150}
            placeholder={scope === "admin" ? undefined : "rider@store4riders.com"}
            aria-invalid={errors.email ? "true" : "false"}
            aria-describedby={errors.email ? "fp-email-error" : undefined}
            {...register("email", {
              onChange: () => {
                if (emailNotFound) setEmailNotFound(false);
                if (errors.email?.type === "manual") {
                  clearErrors("email");
                }
              },
            })}
            className={`appearance-none block w-full min-h-[44px] px-3 py-2 border ${
              errors.email ? "border-red-500 bg-red-50/20" : "border-neutral-300"
            } rounded-md shadow-sm placeholder-neutral-400 focus:outline-none focus:ring-banner focus:border-banner text-base sm:text-sm`}
          />
          {errors.email && (
            <div id="fp-email-error" role="alert" className="mt-2 space-y-1">
              <p className="text-xs sm:text-sm text-red-600 font-medium">
                {errors.email.message}
              </p>
              {isEmailNotFoundError && (
                <p className="text-xs text-neutral-600">
                  New to Store4Riders?{" "}
                  <Link href="/register" className="font-semibold text-banner hover:underline">
                    Create an account
                  </Link>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div>
        <button
          type="submit"
          disabled={forgotMutation.isPending || cooldownSeconds > 0}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-banner hover:bg-orange-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-banner disabled:opacity-70 transition-colors cursor-pointer disabled:cursor-not-allowed"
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
