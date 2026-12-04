import React, { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import ForgotPasswordForm from "@/modules/auth/components/ForgotPasswordForm";
import { ForgotPasswordFormSkeleton } from "@/modules/auth/components/AuthSkeletons";

export const metadata = {
  title: "Forgot Password | Store4Riders",
  description: "Reset your Store4Riders account password.",
};

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-[100dvh] bg-neutral-50 flex flex-col justify-center px-4 py-8 sm:py-12 sm:px-6 lg:px-8 overflow-x-hidden">
      <div className="mx-auto w-full max-w-md flex flex-col items-center">
        <Link href="/" className="inline-flex items-center justify-center">
          <Image
            src="/Store4riders-Logo.webp"
            alt="Store4Riders Logo"
            width={180}
            height={45}
            priority
            loading="eager"
            className="object-contain mix-blend-multiply mb-2 hover:opacity-90 transition-opacity"
          />
        </Link>
        <h2 className="mt-4 text-center text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">
          Reset Password
        </h2>
        <p className="mt-2 text-center text-sm text-neutral-600 max-w-sm">
          Enter your email address and we&apos;ll send you a 6-digit OTP to reset your password.
        </p>
      </div>

      <div className="mt-6 sm:mt-8 mx-auto w-full max-w-md min-w-0">
        <div className="bg-white py-6 px-4 shadow-sm rounded-lg sm:py-8 sm:px-10 border border-neutral-200">
          <Suspense fallback={<ForgotPasswordFormSkeleton />}>
            <ForgotPasswordForm />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
