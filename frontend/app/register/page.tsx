import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthModule } from "@/modules/auth";
import { AuthSplitPageSkeleton } from "@/modules/auth/components/AuthSkeletons";

export const metadata: Metadata = {
  title: "Create an Account | Store4Riders",
  description: "Join Store4Riders to get exclusive riding gear deals, track orders, and experience faster checkout.",
};

export default function RegisterPage() {
  return (
    <Suspense fallback={<AuthSplitPageSkeleton fields={3} />}>
      <AuthModule type="register" />
    </Suspense>
  );
}
