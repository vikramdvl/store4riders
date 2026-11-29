"use client";

import React, { useState, useMemo, Suspense } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createContactIssueSchema, CreateContactIssueInput } from "@store4riders/shared-validation";
import { useSubmitContactIssue } from "@/core/hooks/useContactIssues";
import { 
  PhoneIcon, 
  EnvelopeIcon, 
  MapPinIcon, 
  ChatBubbleLeftRightIcon,
  ClockIcon,
  CheckCircleIcon,
  ShieldCheckIcon,
  ClipboardDocumentIcon,
  ExclamationCircleIcon
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TopBanner } from "@/modules/homepage/components/TopBanner";
import { Navbar } from "@/modules/homepage/components/Navbar";
import { Footer } from "@/modules/homepage/components/Footer";
import { Breadcrumb, type BreadcrumbItem } from "@/components/ui/Breadcrumb";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { useAuthStore } from "@/stores/useAuthStore";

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
  const { data: settings } = usePublicSettings();
  const [submittedTicket, setSubmittedTicket] = useState<{ ticketId: string; email: string } | null>(null);
  const submitMutation = useSubmitContactIssue();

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
  const storeAddress = settings?.storeOriginAddress
    ? [settings.storeOriginAddress, settings.storeOriginCity, settings.storeOriginState, settings.storeOriginPincode]
        .filter(Boolean)
        .join(", ")
    : "Store4Riders Logistics Hub, Pune, Maharashtra, 411001, India";

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateContactIssueInput>({
    resolver: zodResolver(createContactIssueSchema),
    mode: "onTouched",
    defaultValues: {
      category: "order_issue",
      name: "",
      email: "",
      phone: "",
      orderNumber: "",
      subject: "",
      message: "",
    },
  });

  const watchedName = watch("name") || "";
  const watchedPhone = watch("phone") || "";
  const watchedSubject = watch("subject") || "";
  const watchedMessage = watch("message") || "";

  const onSubmit = async (data: CreateContactIssueInput) => {
    try {
      const payload: CreateContactIssueInput = {
        ...data,
        name: data.name.trim(),
        email: data.email.trim(),
        phone: data.phone?.trim() ? data.phone.trim() : undefined,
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
        reset();
      }
    } catch {
      // Error handled in hook onError & displayed via submitMutation.error banner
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

                {/* Warehouse Location */}
                <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="p-2.5 rounded-lg bg-white shadow-2xs text-slate-600 shrink-0">
                    <MapPinIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-900 block text-sm">Fulfillment &amp; Logistics Hub</span>
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded">
                        Online Store Only
                      </span>
                    </div>
                    <p className="text-slate-600 text-xs mt-0.5 leading-relaxed">
                      {storeAddress}
                    </p>
                    <span className="text-[11px] text-slate-500 block mt-1">
                      100% online store with doorstep pan-India delivery. No walk-in retail counter.
                    </span>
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
          <div className="lg:col-span-7">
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

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  
                  {/* Category Selection */}
                  <div>
                    <label htmlFor="category" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Issue Category <span className="text-brand">*</span>
                    </label>
                    <select
                      id="category"
                      {...register("category")}
                      className="w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-brand font-medium"
                    >
                      <option value="order_issue">Order Status &amp; Tracking Assistance</option>
                      <option value="payment_issue">Payment or Online Checkout Issue</option>
                      <option value="return_exchange">Size &amp; Gear Exchange Request</option>
                      <option value="product_sizing">Product Specifications / Sizing Fitment</option>
                      <option value="shipping_delay">Courier Dispatch or Delivery Delay</option>
                      <option value="other">Other General Inquiry</option>
                    </select>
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
                          {watchedName.length}/100
                        </span>
                      </div>
                      <input
                        id="contact-name"
                        type="text"
                        maxLength={100}
                        placeholder="e.g. Vikram Sharma"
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
                        placeholder="e.g. rider@store4riders.com"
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
                          Mobile Number <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <span className="text-[10px] text-slate-400">
                          {watchedPhone.length}/15
                        </span>
                      </div>
                      <input
                        id="contact-phone"
                        type="tel"
                        maxLength={15}
                        placeholder="e.g. 9876543210"
                        {...register("phone")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.phone ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.phone ? (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.phone.message}</p>
                      ) : (
                        <p className="text-[11px] text-slate-500 mt-1">10-digit mobile number for SMS/call support updates</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="contact-order-number" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                        Order Number <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      <input
                        id="contact-order-number"
                        type="text"
                        maxLength={50}
                        placeholder="e.g. #ORD-10023"
                        {...register("orderNumber")}
                        className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                          errors.orderNumber ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                        }`}
                      />
                      {errors.orderNumber && (
                        <p className="text-xs text-rose-600 mt-1 font-medium">{errors.orderNumber.message}</p>
                      )}
                    </div>
                  </div>

                  {/* Subject */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="contact-subject" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Subject / Short Summary <span className="text-brand">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">
                        {watchedSubject.length}/200
                      </span>
                    </div>
                    <input
                      id="contact-subject"
                      type="text"
                      maxLength={200}
                      placeholder="e.g. Delivery status inquiry or Helmet sizing fitment"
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
                      placeholder="Please describe your query with details such as product name, sizing question, or tracking issue (at least 10 characters)..."
                      {...register("message")}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-slate-50 border rounded-xl focus:bg-white focus:outline-none transition-colors ${
                        errors.message ? "border-rose-400 focus:border-rose-500" : "border-slate-300 focus:border-brand"
                      }`}
                    />
                    {errors.message && (
                      <p className="text-xs text-rose-600 mt-1 font-medium">{errors.message.message}</p>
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
