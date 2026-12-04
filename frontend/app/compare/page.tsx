import type { Metadata } from "next";
import { Suspense } from "react";
import { CompareModule } from "@/modules/compare";

export const metadata: Metadata = {
  title: "Compare Riding Gear | Store4Riders",
  description: "Compare motorcycle helmets, riding jackets, boots, and accessories side by side.",
  robots: { index: false, follow: true },
};

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-50" />}>
      <CompareModule />
    </Suspense>
  );
}
