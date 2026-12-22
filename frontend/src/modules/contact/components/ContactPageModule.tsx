"use client";

import React, { useState, useMemo, Suspense } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createContactIssueSchema,
  CreateContactIssueInput,
  ORDER_REQUIRED_CATEGORIES,
} from "@store4riders/shared-validation";
import {
  useSubmitContactIssue,
  useContactCaptcha,
  verifyContactOrderNumber,
} from "@/core/hooks/useContactIssues";
import { 
  PhoneIcon, 
  EnvelopeIcon, 
  ChatBubbleLeftRightIcon,
  ClockIcon,
  CheckCircleIcon,
  ShieldCheckIcon,
  ClipboardDocumentIcon,
  ExclamationCircleIcon,
  ArrowPathIcon
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TopBanner } from "@/modules/homepage/components/TopBanner";
import { Navbar } from "@/modules/homepage/components/Navbar";
import { Footer } from "@/modules/homepage/components/Footer";
import { Breadcrumb, type BreadcrumbItem } from "@/components/ui/Breadcrumb";
import { SearchableSelect, type Option } from "@/components/ui/SearchableSelect";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { useAuthStore } from "@/stores/useAuthStore";

const ISSUE_CATEGORY_OPTIONS: Option[] = [
  { value: "other", label: "Other General Inquiry" },
  { value: "order_issue", label: "Order Status & Tracking Assistance" },
  { value: "payment_issue", label: "Payment or Online Checkout Issue" },
  { value: "return_exchange", label: "Size & Gear Exchange Request" },
  { value: "product_sizing", label: "Product Specifications / Sizing Fitment" },
  { value: "shipping_delay", label: "Courier Dispatch or Delivery Delay" },
];

function ContactBreadcrumb() {
  const searchParams = useSearchParams();
  const fromParam = searchParams?.get("from");
  const { isAuthenticated } = useAuthStore();

  const breadcrumbItems = useMemo(() => {
    const items: BreadcrumbItem[] = [{ label: "Home", href: "/" }];
    if (fromParam === "account" || fromParam === "orders" || isAuthenticated) {
      items.push({
        label: "My Account",
        href: fromParam === "orders" ? "/account/orders" : "/account",
      });
    }
    items.push({ label: "Help & Support" });
    return items;
  }, [fromParam, isAuthenticated]);

  return <Breadcrumb items={breadcrumbItems} containerClassName="max-w-6xl" />;
}

export function ContactPageModule() {
  const { data: settings, isLoading: isSettingsLoading } = usePublicSettings();
  const [submittedTicket, setSubmittedTicket] = useState<{ ticketId: string; email: string } | null>(null);
  const [orderVerifyStatus, setOrderVerifyStatus] = useState<"idle" | "checking" | "valid" | "invalid">("idle");
  const lastVerifiedOrderRef = React.useRef<string>("");
  const orderVerifyRequestIdRef = React.useRef<number>(0);
  const submitMutation = useSubmitContactIssue();
  const {
    data: captchaData,
    isLoading: isCaptchaLoading,
    isFetching: isCaptchaFetching,
    refetch: refetchCaptcha,
  } = useContactCaptcha();

  // Dynamic Contact & Policy Values from Admin Panel Settings
  const returnsPolicy = settings?.policyPages?.find(
    (p) =>
      p.slug === "returns-replacements-store4riders" ||
      p.slug === "returns" ||
      p.slug === "exchange"
  );
  const exchangePolicyTitle = returnsPolicy?.title || "Size & Gear Exchange Policy";

  const contactPolicy = settings?.policyPages?.find(
    (p) =>
      p.slug === "contact-store4riders" ||
      p.slug === "contact-us" ||
      p.slug === "contact"
  );
  const heroTitle = contactPolicy?.title || "How Can We Assist You Today?";
  const heroSubtitle =
    contactPolicy?.subtitle ||
    "Have a question regarding your order delivery, helmet sizing, payments, or exchanges? Our dedicated Customer Care team is here to assist every rider.";

  const supportPhone = settings?.supportPhone || "07795688316";
  const supportEmail = settings?.supportEmail || "support@store4riders.com";
  const rawWhatsapp = settings?.whatsappNumber || "+91 - 7263007788";
  const cleanWhatsappNumber = rawWhatsapp.replace(/\D/g, "") || "917263007788";

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    getValues,
    trigger,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<CreateContactIssueInput>({
    resolver: zodResolver(createContactIssueSchema),
    mode: "onTouched",
    defaultValues: {
      category: "other",
      name: "",
      email: "",
      phone: "",
      orderNumber: "",
      subject: "",
      message: "",
      captchaToken: "",
      captchaAnswer: "",
    },
  });

  const ticketCardRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (captchaData?.captchaToken) {
      setValue("captchaToken", captchaData.captchaToken, { shouldValidate: false });
    }
  }, [captchaData?.captchaToken, setValue]);

  React.useEffect(() => {
    if (submittedTicket && typeof ticketCardRef.current?.scrollIntoView === "function") {
      ticketCardRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [submittedTicket]);

  const watchedCategory = watch("category") || "other";
  const isOrderNumberRequired = (ORDER_REQUIRED_CATEGORIES as readonly string[]).includes(
    watchedCategory
  );
  const watchedName = watch("name") || "";
  const watchedPhone = watch("phone") || "";
  const watchedOrderNumber = watch("orderNumber") || "";
  const watchedSubject = watch("subject") || "";
  const watchedMessage = watch("message") || "";

  const checkOrderExists = React.useCallback(
    async (rawVal: string): Promise<boolean> => {
      const clean = rawVal.trim().replace(/^#/, "");
      if (!clean) {
        setOrderVerifyStatus("idle");
        lastVerifiedOrderRef.current = "";
        return true;
      }

      const phoneDigits = (getValues("phone") || "").replace(/\D/g, "").slice(-10);
      const orderDigits = clean.replace(/\D/g, "");
      if (
        orderDigits.length >= 10 &&
        phoneDigits.length === 10 &&
        orderDigits.slice(-10) === phoneDigits &&
        /^[+\s\-()0-9]+$/.test(clean)
      ) {
        setOrderVerifyStatus("invalid");
        lastVerifiedOrderRef.current = clean.toUpperCase();
        setError("orderNumber", {
          type: "manual",
          message:
            "Order number cannot be the same as your phone number. Please enter a valid Order ID (e.g. OD-S4R-2612100094).",
        });
        return false;
      }

      const requestId = ++orderVerifyRequestIdRef.current;
      setOrderVerifyStatus("checking");
      try {
        const exists = await verifyContactOrderNumber(clean);
        if (requestId !== orderVerifyRequestIdRef.current) {
          return exists;
        }
        lastVerifiedOrderRef.current = clean.toUpperCase();
        if (exists) {
          setOrderVerifyStatus("valid");
          clearErrors("orderNumber");
          return true;
        }
        setOrderVerifyStatus("invalid");
        setError("orderNumber", {
          type: "manual",
          message:
            "Order number not found. Please check your Order ID from your confirmation email/SMS or My Account → Orders.",
        });
        return false;
      } catch {
        // On transient network error, let server-side submit validation decide
        if (requestId === orderVerifyRequestIdRef.current) {
          setOrderVerifyStatus("idle");
        }
        return true;
      }
    },
    [clearErrors, getValues, setError]
  );

  React.useEffect(() => {
    const clean = watchedOrderNumber.trim().replace(/^#/, "").toUpperCase();
    if (!clean) {
      setOrderVerifyStatus("idle");
      lastVerifiedOrderRef.current = "";
    } else if (clean !== lastVerifiedOrderRef.current) {
      setOrderVerifyStatus("idle");
    }
  }, [watchedOrderNumber]);

  const onSubmit = async (data: CreateContactIssueInput) => {
    if (data.orderNumber?.trim()) {
      const clean = data.orderNumber.trim().replace(/^#/, "").toUpperCase();
      if (orderVerifyStatus === "invalid" && lastVerifiedOrderRef.current === clean) {
        setError("orderNumber", {
          type: "manual",
          message:
            "Order number not found. Please check your Order ID from your confirmation email/SMS or My Account → Orders.",
        });
        return;
      }
      if (lastVerifiedOrderRef.current !== clean || orderVerifyStatus === "idle") {
        const exists = await checkOrderExists(data.orderNumber);
        if (!exists) return;
      }
    }

    try {
      const payload: CreateContactIssueInput = {
        ...data,
        name: data.name.trim(),
        email: data.email.trim(),
        phone: data.phone.trim(),
        orderNumber: data.orderNumber?.trim() ? data.orderNumber.trim() : undefined,
        subject: data.subject.trim(),
        message: data.message.trim(),
      };

      const res = await submitMutation.mutateAsync(payload);
      if (res?.data?.ticketId) {
        setSubmittedTicket({
          ticketId: res.data.ticketId,
          email: payload.email,
        });
        setOrderVerifyStatus("idle");
        lastVerifiedOrderRef.current = "";
        reset();
        refetchCaptcha();
      }
    } catch {
      // Refresh single-use/expired challenge after failed submission
      setValue("captchaAnswer", "");
      refetchCaptcha();
    }
  };

  const handleCopyTicket = (ticketId: string) => {
    navigator.clipboard.writeText(ticketId);
    toast.success("Ticket ID copied to clipboard!");
  };

  return (
    <div className="w-full min-h-screen flex flex-col font-sans bg-slate-50 text-slate-900 selection:bg-brand selection:text-white">
      {/* Top Announcement Bar & Sticky Header */}
      <header className="w-full">
        <TopBanner />
        <div className="w-full bg-[#161616] relative z-40 border-b border-[#2a2a2a] shadow-2xs sticky top-0">
          <Navbar logoText="Store4Riders" theme="dark-solid" />
        </div>
      </header>

      {/* Breadcrumb Navigation */}
      <Suspense
        fallback={
          <Breadcrumb
            items={[{ label: "Home", href: "/" }, { label: "Help & Support" }]}
            containerClassName="max-w-6xl"
          />
        }
      >
        <ContactBreadcrumb />
      </Suspense>

      {/* Main Content Body */}
      <main className="flex-1 w-full py-8 sm:py-12 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto space-y-10">
        
        {/* Header Hero */}
        <div className="bg-white rounded-3xl p-6 sm:p-12 shadow-xs border border-slate-200/80 text-center relative overflow-hidden">
          {isSettingsLoading && !settings ? (
            <div className="animate-pulse flex flex-col items-center space-y-4">
              <div className="h-7 w-44 bg-slate-200 rounded-full" />
              <div className="h-10 w-3/4 max-w-lg bg-slate-200 rounded-xl" />
              <div className="h-4 w-full max-w-xl bg-slate-100 rounded" />
            </div>
          ) : (
            <>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-brand/10 text-brand text-xs font-bold tracking-wide uppercase mb-4">
                <ChatBubbleLeftRightIcon className="w-4 h-4" />
                <span>Store4Riders Support</span>
              </div>
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 mb-3">
                {heroTitle}
              </h1>
              <p className="text-slate-600 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed">
                {heroSubtitle}
              </p>
            </>
          )}
        </div>

        {/* 2-Column Content Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Left Column: Direct Contact Info & Guarantees */}
          <div className="lg:col-span-5 space-y-6">
            
            {/* Contact Information Card */}
            <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-xs border border-slate-200/80 space-y-6">
              <h3 className="font-black text-slate-900 text-lg uppercase tracking-tight">
                Direct Helpdesk Channels
              </h3>

              <div className="space-y-4 text-xs sm:text-sm">
                {/* Phone */}
                <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="p-2.5 rounded-lg bg-white shadow-2xs text-brand shrink-0">
                    <PhoneIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 block text-sm">Call Support</span>
                    <a href={`tel:${supportPhone.replace(/\s+/g, "")}`} className="text-brand font-semibold hover:underline block mt-0.5">
                      {supportPhone}
                    </a>
                    <span className="text-[11px] text-slate-500 block mt-0.5">Mon - Fri: 11:00 AM to 4:30 PM IST</span>
                  </div>
                </div>

                {/* Email */}
                <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="p-2.5 rounded-lg bg-white shadow-2xs text-brand shrink-0">
                    <EnvelopeIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 block text-sm">Email Helpdesk</span>
                    <a href={`mailto:${supportEmail}`} className="text-brand font-semibold hover:underline block mt-0.5">
                      {supportEmail}
                    </a>
                    <span className="text-[11px] text-slate-500 block mt-0.5">24/7 ticket logging &amp; assistance</span>
                  </div>
                </div>

                {/* WhatsApp */}
                <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
                  <div className="p-2.5 rounded-lg bg-white shadow-2xs text-emerald-600 shrink-0">
                    <ChatBubbleLeftRightIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="font-bold text-emerald-950 block text-sm">Official WhatsApp Support</span>
                    <a
                      href={`https://wa.me/${cleanWhatsappNumber}?text=Hi%20Store4Riders%20Support%2C%20I%20need%20assistance%20with%20an%20inquiry.`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-700 font-bold hover:underline block mt-0.5 text-xs"
                    >
                      Chat with Support Specialist &rarr;
                    </a>
                    <span className="text-[11px] text-emerald-800/80 block mt-0.5">Fastest response for urgent delivery queries</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Policy Links */}
            <div className="bg-white rounded-2xl p-6 shadow-xs border border-slate-200/80 space-y-3 text-xs">
              <span className="font-bold text-slate-900 uppercase tracking-wider block text-[11px]">Helpful Resources</span>
              <ul className="space-y-2 text-slate-600">
                <li>
                  <Link href="/returns-replacements-store4riders" className="text-slate-800 hover:text-brand font-semibold flex items-center justify-between">
                    <span>{exchangePolicyTitle}</span>
                    <span>&rarr;</span>
                  </Link>
                </li>
                <li>
                  <Link href="/shipping-policies-store4riders" className="text-slate-800 hover:text-brand font-semibold flex items-center justify-between">
                    <span>Shipping Timelines &amp; Courier Coverage</span>
                    <span>&rarr;</span>
                  </Link>
                </li>
                <li>
                  <Link href="/account/orders" className="text-slate-800 hover:text-brand font-semibold flex items-center justify-between">
                    <span>Check Order Status in My Account</span>
                    <span>&rarr;</span>
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          {/* Right Column: Contact Form or Success Confirmation */}
          <div ref={ticketCardRef} className="lg:col-span-7 scroll-mt-24">
            {submittedTicket ? (
              /* Success Confirmation Card */
              <div className="bg-white rounded-3xl p-8 sm:p-12 shadow-xs border border-slate-200/80 text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircleIcon className="w-10 h-10" />
                </div>

                <div className="space-y-2">
                  <h3 className="text-2xl font-black text-slate-900">Issue Logged Successfully!</h3>
                  <p className="text-slate-600 text-sm max-w-md mx-auto">
                    Your request has been routed directly to our Customer Care team. A confirmation has been logged for:
                  </p>
                  <p className="font-semibold text-slate-900 text-sm">{submittedTicket.email}</p>
                </div>

                {/* Ticket ID Box */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 max-w-sm mx-auto flex items-center justify-between">
                  <div className="text-left">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Support Reference ID</span>
                    <span className="font-mono font-black text-slate-900 text-base">{submittedTicket.ticketId}</span>
                  </div>
                  <button
                    onClick={() => handleCopyTicket(submittedTicket.ticketId)}
                    className="p-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:text-brand hover:border-brand text-xs font-semibold inline-flex items-center gap-1 shadow-2xs transition-colors"
                  >
                    <ClipboardDocumentIcon className="w-4 h-4" />
                    <span>Copy</span>
                  </button>
                </div>

                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Our Customer Care representative will review your message and get in touch with you via email or phone within 24 business hours.
                </p>

                <div className="pt-2">
                  <button
                    onClick={() => setSubmittedTicket(null)}
                    className="px-6 py-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider transition-colors"
                  >
                    Submit Another Inquiry
                  </button>
                </div>
              </div>
            ) : (
              /* Contact Us Interactive Form */
              <div className="bg-white rounded-3xl p-6 sm:p-10 shadow-xs border border-slate-200/80 space-y-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                    Raise an Issue / Contact Us
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1">
                    Fill out the form below. Your ticket will be immediately routed to our Customer Care dashboard.
                  </p>
                </div>

                <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  
                  {/* Category Selection */}
                  <div>
                    <label htmlFor="category" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Issue Category <span className="text-brand">*</span>
                    </label>
                    <SearchableSelect
                      id="category"
                      searchable={false}
                      options={ISSUE_CATEGORY_OPTIONS}
                      value={watchedCategory}
                      onChange={(val) => {
                        setValue("category", val as CreateContactIssueInput["category"], {
                          shouldValidate: true,
                        });
                        if (!(ORDER_REQUIRED_CATEGORIES as readonly string[]).includes(val)) {
                          if (!getValues("orderNumber")?.trim()) {
                            clearErrors("orderNumber");
                          } else {
                            trigger("orderNumber");
                          }
                        }
                      }}
                      buttonClassName="!rounded-xl !px-4 !py-2.5 !bg-slate-50 focus:!bg-white !text-xs sm:!text-sm"
                      error={Boolean(errors.category)}
                    />
                    {errors.category && (
                      <p className="text-xs text-rose-600 mt-1">{errors.category.message}</p>
                    )}
                  </div>

                  {/* Name & Email Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="contact-name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Your Full Name <span className="text-brand">*</span>
                        </label>
                        <span className="text-[10px] text-slate-400">
                          {watchedName.length}/60
                        </span>
                      </div>
                      <input
                        id="contact-name"
                        type="text"
                        maxLength={60}
                        placeholder="Full name"
                        {...register("name")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.name ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.name && (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.name.message}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="contact-email" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                        Email Address <span className="text-brand">*</span>
                      </label>
                      <input
                        id="contact-email"
                        type="email"
                        maxLength={150}
                        placeholder="Email address"
                        {...register("email")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.email ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.email && (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.email.message}</p>
                      )}
                    </div>
                  </div>

                  {/* Phone & Order Number Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="contact-phone" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Mobile / WhatsApp Number <span className="text-brand">*</span>
                        </label>
                        <span className="text-[10px] text-slate-400">
                          {watchedPhone.length}/10
                        </span>
                      </div>
                      <input
                        id="contact-phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="10-digit WhatsApp no."
                        {...register("phone")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.phone ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.phone ? (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.phone.message}</p>
                      ) : (
                        <p className="text-[11px] text-slate-500 mt-1">10-digit WhatsApp / mobile number for quick support updates</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="contact-order-number" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                        Order Number{" "}
                        {isOrderNumberRequired ? (
                          <span className="text-brand">*</span>
                        ) : (
                          <span className="text-slate-400 font-normal">(Optional)</span>
                        )}
                      </label>
                      <input
                        id="contact-order-number"
                        type="text"
                        maxLength={50}
                        placeholder="Order number"
                        {...register("orderNumber", {
                          onBlur: async (e) => {
                            const val = (e.target.value || "").trim();
                            if (!val) {
                              setOrderVerifyStatus("idle");
                              lastVerifiedOrderRef.current = "";
                              return;
                            }
                            const validFormat = await trigger("orderNumber");
                            if (validFormat) {
                              await checkOrderExists(val);
                            } else {
                              setOrderVerifyStatus("idle");
                            }
                          },
                        })}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.orderNumber
                            ? "border-rose-400 focus:border-rose-500"
                            : orderVerifyStatus === "valid"
                            ? "border-emerald-400 focus:border-emerald-500"
                            : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.orderNumber ? (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.orderNumber.message}</p>
                      ) : orderVerifyStatus === "checking" ? (
                        <p className="text-[11px] text-slate-500 mt-1">Checking order number...</p>
                      ) : orderVerifyStatus === "valid" ? (
                        <p className="text-[11px] text-emerald-700 mt-1 font-medium">Order verified</p>
                      ) : null}
                    </div>
                  </div>

                  {/* Subject */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="contact-subject" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Subject / Short Summary <span className="text-brand">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">
                        {watchedSubject.length}/100
                      </span>
                    </div>
                    <input
                      id="contact-subject"
                      type="text"
                      maxLength={100}
                      placeholder="Brief subject"
                      {...register("subject")}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                        errors.subject ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                      }`}
                    />
                    {errors.subject && (
                      <p className="text-xs text-rose-600 mt-1 font-medium">{errors.subject.message}</p>
                    )}
                  </div>

                  {/* Detailed Message */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="contact-message" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Detailed Description <span className="text-brand">*</span>
                      </label>
                      <span
                        className={`text-[10px] ${
                          watchedMessage.length > 0 && watchedMessage.length < 10
                            ? "text-amber-600 font-bold"
                            : "text-slate-400"
                        }`}
                      >
                        {watchedMessage.length}/2000 {watchedMessage.length < 10 ? "(min 10 chars)" : ""}
                      </span>
                    </div>
                    <textarea
                      id="contact-message"
                      rows={5}
                      maxLength={2000}
                      placeholder="Write your message..."
                      {...register("message")}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                        errors.message ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                      }`}
                    />
                    {errors.message && (
                      <p className="text-xs text-rose-600 mt-1 font-medium">{errors.message.message}</p>
                    )}
                  </div>

                  {/* Security Check (Server-Signed Math CAPTCHA) */}
                  <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="contact-captcha" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Security Check <span className="text-brand">*</span>
                      </label>
                      <button
                        type="button"
                        disabled={isCaptchaLoading || isCaptchaFetching}
                        onClick={() => {
                          setValue("captchaAnswer", "");
                          refetchCaptcha();
                        }}
                        aria-label="Refresh security question"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-brand disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowPathIcon className={`w-3.5 h-3.5 ${isCaptchaLoading || isCaptchaFetching ? "animate-spin" : ""}`} />
                        <span>New Question</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-slate-900 tracking-wide shrink-0 select-none">
                        {captchaData?.question || "Loading..."}
                      </div>
                      <input
                        id="contact-captcha"
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="Answer"
                        {...register("captchaAnswer")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:outline-none transition-colors ${
                          errors.captchaAnswer || errors.captchaToken
                            ? "border-rose-400 focus:border-rose-500"
                            : "border-slate-300 focus:border-brand"
                        }`}
                      />
                    </div>
                    {(errors.captchaAnswer || errors.captchaToken) && (
                      <p className="text-xs text-rose-600 font-medium">
                        {errors.captchaAnswer?.message || errors.captchaToken?.message}
                      </p>
                    )}
                  </div>

                  {/* Submission Error Banner */}
                  {submitMutation.isError && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
                      <ExclamationCircleIcon className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <span className="font-bold block text-rose-950">Submission Failed</span>
                        <span className="mt-0.5 block leading-relaxed">
                          {(submitMutation.error as any)?.response?.data?.error ||
                            submitMutation.error?.message ||
                            "Failed to submit support inquiry. Please check your inputs and try again."}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Submit Button */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isSubmitting || submitMutation.isPending}
                      className="w-full py-3.5 px-6 rounded-xl bg-brand hover:bg-brand/90 text-white font-bold text-sm uppercase tracking-wider shadow-md hover:shadow-lg transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {submitMutation.isPending ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Submitting Inquiry...</span>
                        </>
                      ) : (
                        <span>Submit Support Request</span>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>

    {/* Global Store Footer */}
    <div className="bg-neutral-950 pb-32 lg:pb-0 w-full mt-auto">
      <Footer />
    </div>
  </div>
);
}
