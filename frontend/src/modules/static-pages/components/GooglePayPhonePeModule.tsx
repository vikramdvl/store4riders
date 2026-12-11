"use client";

import React, { useState } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Check, Download, Smartphone } from "lucide-react";
import { PolicyPageLayout } from "@/components/layout/PolicyPageLayout";
import { apiClient } from "@/core/api/client";

export const GooglePayPhonePeModule: React.FC = () => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data: publicSettings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: async () => {
      const res = await apiClient.get("/settings/public");
      return res.data?.data;
    },
    staleTime: 60_000,
  });

  const adminPageConfig = Array.isArray(publicSettings?.policyPages)
    ? publicSettings.policyPages.find((p: any) => p?.slug === "googlepay-phonepay")
    : undefined;

  const hasCustomContent = Boolean(
    adminPageConfig &&
    typeof adminPageConfig.contentHtml === "string" &&
    adminPageConfig.contentHtml.trim().length > 0
  );

  const pd = adminPageConfig?.paymentDetails || {};
  const vpa = pd.vpa || "9834999284@okbizaxis";
  const accountName = pd.accountName || "Motohive Media Pvt. Ltd.";

  const paymentData = {
    phone: pd.phone || "9834999284",
    vpa,
    accountName,
    accountType: pd.accountType || "Current account",
    accountNumber: pd.accountNumber || "916020025974548",
    bank: pd.bank || "Axis Bank - APPA BALWANT CH PUNE MH",
    ifsc: pd.ifsc || "UTIB0002840",
    qrImageUrl: pd.qrImageUrl || "/images/payment/Store4Riders-UPI-details.webp",
    upiUri: `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(accountName)}&cu=INR`,
  };

  const copyToClipboard = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(`${label} copied to clipboard`);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <PolicyPageLayout
      title={adminPageConfig?.title || "Store4Riders Gpay/PhonePay"}
      subtitle={
        adminPageConfig?.subtitle ||
        "Official GooglePay or PhonePe numbers, verified UPI ID, and direct Axis Bank transfer details for Store4Riders (Motohive Media Pvt. Ltd.)."
      }
      badge={adminPageConfig?.badge || "Verified Payment Details"}
      badgeIcon={<Smartphone size={14} className="text-brand shrink-0" />}
      lastUpdated={adminPageConfig?.lastUpdated || "October 2026"}
      currentSlug="/googlepay-phonepay"
      summaryAlert={{
        type: "success",
        title: "Official Motohive Media Account",
        text: (
          <span>
            Please verify the beneficiary name displays <strong>Motohive Media Pvt. Ltd.</strong> when transferring via UPI or Net Banking. Once completed, share your payment reference ID or screenshot with our support desk on WhatsApp to expedite order dispatch.
          </span>
        ),
      }}
    >
      <section className="space-y-6">
        <h2>1. UPI &amp; Mobile Payments (Google Pay / PhonePe)</h2>
        <p>
          You can transfer payment directly using Google Pay, PhonePe, Paytm, or any BHIM-UPI compatible banking application using the verified credentials below:
        </p>

        {/* GooglePay or PhonePay number */}
        <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div className="space-y-0.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">
              GooglePay or PhonePay Number
            </span>
            <strong className="text-base sm:text-lg font-bold font-mono text-slate-900 block truncate">
              {paymentData.phone}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => copyToClipboard(paymentData.phone, "phone", "Mobile number")}
            title="Copy Mobile Number"
            aria-label="Copy Mobile Number"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition-colors cursor-pointer shrink-0 shadow-2xs"
          >
            {copiedKey === "phone" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            <span>{copiedKey === "phone" ? "Copied" : "Copy"}</span>
          </button>
        </div>

        {/* UPI ID */}
        <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div className="space-y-0.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">
              Official UPI ID / VPA
            </span>
            <strong className="text-sm sm:text-base font-bold font-mono text-slate-900 block truncate">
              {paymentData.vpa}
            </strong>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyToClipboard(paymentData.vpa, "vpa", "UPI ID")}
              title="Copy UPI ID"
              aria-label="Copy UPI ID"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition-colors cursor-pointer shadow-2xs"
            >
              {copiedKey === "vpa" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              <span>{copiedKey === "vpa" ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = paymentData.upiUri;
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer shadow-2xs"
            >
              <Smartphone size={13} />
              <span>Pay in App</span>
            </button>
          </div>
        </div>

        {/* Brand Logos */}
        <div className="flex items-center gap-4 sm:gap-6 pt-1">
          <div className="relative h-7 sm:h-8 w-24 sm:w-28">
            <Image
              src="/images/payment/GPay.webp"
              alt="Google Pay"
              fill
              sizes="112px"
              className="object-contain object-left"
              priority
              unoptimized
            />
          </div>
          <div className="h-6 w-px bg-slate-200" />
          <div className="relative h-8 sm:h-10 w-32 sm:w-40">
            <Image
              src="/images/payment/Phonepe.webp"
              alt="PhonePe"
              fill
              sizes="160px"
              className="object-contain object-left"
              priority
              unoptimized
            />
          </div>
        </div>

        {/* Official Standee QR Image */}
        <div className="pt-2 flex flex-col items-center justify-center space-y-3">
          <div className="relative w-[280px] sm:w-[320px] aspect-[1135/1600] rounded-xl overflow-hidden border border-slate-200 shadow-xs bg-white">
            <Image
              src={paymentData.qrImageUrl}
              alt="Store4Riders UPI QR Code"
              fill
              sizes="(max-width: 640px) 280px, 320px"
              className="object-contain"
              priority
              unoptimized
            />
          </div>
          <a
            href={paymentData.qrImageUrl}
            download="Store4Riders-UPI-details.webp"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-slate-600 hover:text-brand font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download size={14} />
            <span>Download Standee QR Code</span>
          </a>
        </div>
      </section>

      <section className="space-y-4 pt-4">
        <h2>2. Direct Axis Bank Account Details (NEFT / RTGS / IMPS)</h2>
        <p>
          For direct bank transfers, please use the following official corporate current account credentials:
        </p>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs sm:text-sm bg-white">
          <div className="flex items-center justify-between p-3.5 bg-slate-50/60 sm:bg-white gap-2">
            <span className="font-semibold text-slate-600 min-w-[120px]">Account Name</span>
            <span className="font-bold text-slate-900 text-right">{paymentData.accountName}</span>
          </div>

          <div className="flex items-center justify-between p-3.5 bg-white gap-2">
            <span className="font-semibold text-slate-600 min-w-[120px]">Account Type</span>
            <span className="text-slate-900 text-right">{paymentData.accountType}</span>
          </div>

          <div className="flex items-center justify-between p-3.5 bg-slate-50/60 sm:bg-white gap-2">
            <span className="font-semibold text-slate-600 min-w-[120px]">Account Number</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-slate-900">
                {paymentData.accountNumber}
              </span>
              <button
                type="button"
                onClick={() => copyToClipboard(paymentData.accountNumber, "accNum", "Account number")}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Copy Account Number"
                aria-label="Copy Account Number"
              >
                {copiedKey === "accNum" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between p-3.5 bg-white gap-2">
            <span className="font-semibold text-slate-600 min-w-[120px]">Bank Name &amp; Branch</span>
            <span className="text-slate-900 text-right">{paymentData.bank}</span>
          </div>

          <div className="flex items-center justify-between p-3.5 bg-slate-50/60 sm:bg-white gap-2">
            <span className="font-semibold text-slate-600 min-w-[120px]">IFSC Code</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-slate-900">
                {paymentData.ifsc}
              </span>
              <button
                type="button"
                onClick={() => copyToClipboard(paymentData.ifsc, "ifsc", "IFSC code")}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Copy IFSC"
                aria-label="Copy IFSC"
              >
                {copiedKey === "ifsc" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              </button>
            </div>
          </div>
        </div>
      </section>

      {hasCustomContent ? (
        <section className="space-y-3 pt-4">
          <div dangerouslySetInnerHTML={{ __html: adminPageConfig.contentHtml }} />
        </section>
      ) : (
        <section className="space-y-3 pt-4">
          <h2>3. Important Payment Notes</h2>
          <ul>
            <li>Always quote your <strong>Order ID</strong> in the UPI or IMPS transfer remarks.</li>
            <li>For manual offline payments, please share a screenshot of the successful transaction along with your Order ID via WhatsApp to our support team at <strong>+91 - 7263007788</strong>.</li>
            <li>Never transfer funds to any personal accounts; Store4Riders only receives payments under <strong>Motohive Media Pvt. Ltd.</strong></li>
          </ul>
        </section>
      )}
    </PolicyPageLayout>
  );
};
