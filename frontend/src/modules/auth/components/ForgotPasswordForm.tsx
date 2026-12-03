"use client";

import React, { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useForgotPassword } from "@/core/hooks/useAuth";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";

const forgotPasswordSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

type ForgotPasswordInputs = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordForm() {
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
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const forgotMutation = useForgotPassword();

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const onSubmit = (data: ForgotPasswordInputs) => {
    if (cooldownSeconds > 0 || forgotMutation.isPending) return;
    const cleanEmail = data.email.trim().toLowerCase();
    forgotMutation.mutate(
      { email: cleanEmail },
      {
        onSuccess: () => {
          setSubmittedEmail(cleanEmail);
          setSubmitted(true);
          setCooldownSeconds(60);
          toast.success(`Password reset link sent to ${cleanEmail}`);
        },
        onError: (err: any) => {
          toast.error(err?.response?.data?.error || "Failed to send reset link");
        },
      }
    );
  };

  const handleResend = () => {
    if (!submittedEmail || cooldownSeconds > 0 || forgotMutation.isPending) return;
    forgotMutation.mutate(
      { email: submittedEmail },
      {
        onSuccess: () => {
          setCooldownSeconds(60);
          toast.success(`Password reset link sent again to ${submittedEmail}`);
        },
        onError: (err: any) => {
          toast.error(err?.response?.data?.error || "Failed to resend reset link");
        },
      }
    );
  };

  if (submitted) {
    return (
      <div className="text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-2">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
        </div>
        <h3 className="text-lg font-bold text-neutral-900">Check your email</h3>
        <p className="text-sm text-neutral-600 leading-relaxed max-w-sm mx-auto">
          We&apos;ve sent a password reset link to <strong className="text-neutral-900">{submittedEmail}</strong>. Please check your inbox and click the button inside to set your new password.
        </p>

        <div className="pt-2 flex flex-col items-center gap-3">
          <div className="text-xs text-neutral-500 flex items-center justify-center gap-1.5 flex-wrap">
            <span>Didn&apos;t get the email?</span>
            <button
              type="button"
              onClick={handleResend}
              disabled={forgotMutation.isPending || cooldownSeconds > 0}
              className="font-bold text-banner hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {forgotMutation.isPending
                ? "Sending link..."
                : cooldownSeconds > 0
                ? `Resend in ${cooldownSeconds}s`
                : "Resend Reset Link"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSubmitted(false)}
            className="text-xs text-neutral-400 hover:text-neutral-600 underline cursor-pointer"
          >
            Change email address
          </button>
        </div>

        <div className="pt-4 border-t border-neutral-100">
          <Link href="/login" className="text-sm font-medium text-banner hover:text-orange-600">
            &larr; Back to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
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
            placeholder="rider@store4riders.com"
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
          className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-banner hover:bg-orange-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-banner disabled:opacity-70 transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {forgotMutation.isPending
            ? "Sending..."
            : cooldownSeconds > 0
            ? `Please wait (${cooldownSeconds}s)`
            : "Send reset link"}
        </button>
      </div>

      <div className="text-center">
        <Link href="/login" className="text-sm font-medium text-banner hover:text-orange-600">
          &larr; Back to login
        </Link>
      </div>
    </form>
  );
}
