/**
 * @file setting.model.ts
 * @description Mongoose schema and model definition for Store Settings.
 * Stores global configurations controlled by the Admin panel.
 */
import mongoose, { Schema, Document } from "mongoose";
import { IFooterConfig, IPolicyPageConfig } from "@store4riders/shared-types";

export interface ISetting extends Document {
  taxRate: number;
  freeShippingThreshold: number;
  shippingCost: number;
  enabledGateways: string[];
  codPartialPaymentEnabled: boolean;
  codPartialPaymentType: "percentage" | "fixed";
  codPartialPaymentValue: number;
  codHandlingFeeEnabled?: boolean;
  codHandlingFeeThreshold?: number;
  codHandlingFeeTier1Amount?: number;
  codHandlingFeeTier2Amount?: number;
  storeOriginPincode: string;
  storeOriginCity: string;
  storeOriginState: string;
  storeOriginAddress: string;
  storeOriginPhone: string;
  packagePresets: { name: string; length: number; breadth: number; height: number }[];
  gstin?: string;
  legalBusinessName?: string;
  pan?: string;
  gstPricingMode?: "inclusive" | "exclusive";
  allowB2bGstin?: boolean;
  supportPhone?: string;
  supportEmail?: string;
  whatsappNumber?: string;
  whatsappChatEnabled?: boolean;
  whatsappDefaultMessage?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  twitterUrl?: string;
  returnWindowDays?: number;
  exchangeShippingFee?: number;
  popularSearches?: string[];
  snapmintMinOrderValue?: number;
  brandsMetaTitle?: string;
  brandsMetaDescription?: string;
  brandsMetaKeywords?: string;
  brandsHeroTitle?: string;
  brandsHeroDescription?: string;
  guidesMetaTitle?: string;
  guidesMetaDescription?: string;
  guidesMetaKeywords?: string;
  guidesHeroTitle?: string;
  guidesHeroDescription?: string;
  footerConfig?: IFooterConfig;
  policyPages?: IPolicyPageConfig[];
  googleRating?: number;
  googleReviewCount?: string | number;
  googleLastSyncedAt?: Date;
  upiMerchantVpa?: string;
  autoBestsellerEnabled?: boolean;
  autoBestsellerMinOrders?: number;
  autoBestsellerTopN?: number;
  upiMerchantName?: string;
  upiMcc?: string;
  googlePayMerchantId?: string;
  googlePayEnvironment?: "TEST" | "PRODUCTION";
  gaMeasurementId?: string;
  gtmId?: string;
  fbPixelId?: string;
  googleSiteVerification?: string;
}

const policyPageMongooseSchema = new Schema(
  {
    slug: { type: String, required: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: "" },
    badge: { type: String, default: "" },
    lastUpdated: { type: String, default: "" },
    summaryAlertTitle: { type: String, default: "" },
    summaryAlertText: { type: String, default: "" },
    summaryAlertType: { type: String, default: "info", enum: ["info", "warning", "success", "brand"] },
    contentHtml: { type: String, default: "" },
    paymentDetails: { type: Schema.Types.Mixed, default: undefined },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const footerLinkMongooseSchema = new Schema(
  {
    label: { type: String, required: true },
    url: { type: String, required: true },
    openInNewTab: { type: Boolean, default: false },
  },
  { _id: false }
);

const footerConfigMongooseSchema = new Schema(
  {
    aboutText: { type: String, default: "" },
    showContact: { type: Boolean, default: true },
    contactPhone: { type: String, default: "" },
    contactEmail: { type: String, default: "" },
    contactAddress: { type: String, default: "" },
    showSocialLinks: { type: Boolean, default: true },
    column1Title: { type: String, default: "EXCHANGE & REPLACEMENTS" },
    column1Links: {
      type: [footerLinkMongooseSchema],
      default: [
        { label: "Exchange & Replacements", url: "/returns-replacements-store4riders", openInNewTab: false },
        { label: "Warranty", url: "/warranty", openInNewTab: false },
        { label: "Shipping Policies", url: "/shipping-policies-store4riders", openInNewTab: false },
      ],
    },
    column2Title: { type: String, default: "SUPPORT AND SERVICES" },
    column2Links: {
      type: [footerLinkMongooseSchema],
      default: [
        { label: "Your Account", url: "/account", openInNewTab: false },
        { label: "Wish List", url: "/account/wishlist", openInNewTab: false },
        { label: "Rider Assist", url: "/rider-assist", openInNewTab: false },
        { label: "Cash on Delivery", url: "/cash-on-delivery", openInNewTab: false },
        { label: "Store4Riders Gpay/PhonePay", url: "/googlepay-phonepay", openInNewTab: false },
        { label: "Collaboration", url: "/collaboration", openInNewTab: false },
      ],
    },
    column3Title: { type: String, default: "POLICIES & LEGAL" },
    column3Links: {
      type: [footerLinkMongooseSchema],
      default: [
        { label: "Conditions of Sale & Use", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
        { label: "Privacy and Cookie Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
        { label: "Legal", url: "/legal-stuff", openInNewTab: false },
        { label: "Store Policies", url: "/store4riders-store-policies", openInNewTab: false },
      ],
    },
    column4Title: { type: String, default: "ABOUT US" },
    column4Links: {
      type: [footerLinkMongooseSchema],
      default: [
        { label: "About us", url: "/about-us-store4riders", openInNewTab: false },
        { label: "Contact Us", url: "/contact-store4riders", openInNewTab: false },
      ],
    },
    newsletterTitle: { type: String, default: "SUBSCRIBE US" },
    newsletterSubtitle: {
      type: String,
      default: "Get updates on new riding gear arrivals, exclusive discount coupons, and offers.",
    },
    newsletterPlaceholder: { type: String, default: "Enter your email address" },
    copyrightText: {
      type: String,
      default: "© {year} MotoHive Media Pvt. Ltd. (Store4Riders). All rights reserved.",
    },
    bottomLinks: {
      type: [footerLinkMongooseSchema],
      default: [
        { label: "Privacy Policy", url: "/privacy", openInNewTab: false },
        { label: "Terms of Service", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
        { label: "Exchange Policy", url: "/returns", openInNewTab: false },
      ],
    },
  },
  { _id: false }
);

const settingSchema = new Schema<ISetting>(
  {
    taxRate: { type: Number, required: true, default: 18 },
    freeShippingThreshold: { type: Number, required: true, default: 999 },
    shippingCost: { type: Number, required: true, default: 49 },
    enabledGateways: { type: [String], default: ["payu", "cod"] },
    codPartialPaymentEnabled: { type: Boolean, default: false },
    codPartialPaymentType: { type: String, enum: ["percentage", "fixed"], default: "percentage" },
    codPartialPaymentValue: { type: Number, default: 10 },
    codHandlingFeeEnabled: { type: Boolean, default: true },
    codHandlingFeeThreshold: { type: Number, default: 5000 },
    codHandlingFeeTier1Amount: { type: Number, default: 100 },
    codHandlingFeeTier2Amount: { type: Number, default: 200 },
    snapmintMinOrderValue: { type: Number },
    storeOriginPincode: { type: String, default: "411001" },
    storeOriginCity: { type: String, default: "Pune" },
    storeOriginState: { type: String, default: "Maharashtra" },
    storeOriginAddress: { type: String, default: "Store4Riders Warehouse" },
    storeOriginPhone: { type: String, default: "" },
    gstin: { type: String, default: "" },
    legalBusinessName: { type: String, default: "Store4Riders" },
    pan: { type: String, default: "" },
    gstPricingMode: { type: String, enum: ["inclusive", "exclusive"], default: "inclusive" },
    allowB2bGstin: { type: Boolean, default: true },
    supportPhone: { type: String, default: "" },
    supportEmail: { type: String, default: "contact@store4riders.com" },
    whatsappNumber: { type: String, default: "+91 - 7263007788" },
    whatsappChatEnabled: { type: Boolean, default: true },
    whatsappDefaultMessage: { type: String, default: "Hello Store4Riders. I have a query regarding {product page name}." },
    facebookUrl: { type: String, default: "https://www.facebook.com/store4riders/" },
    instagramUrl: { type: String, default: "https://www.instagram.com/store4riders/" },
    youtubeUrl: { type: String, default: "https://www.youtube.com/channel/UCfXjs09-TOC1WJnutHUjphg" },
    twitterUrl: { type: String, default: "https://twitter.com/store4riders" },
    returnWindowDays: { type: Number, default: 7 },
    exchangeShippingFee: { type: Number, required: true, default: 299 },
    popularSearches: { type: [String], default: [] },
    upiMerchantVpa: { type: String, default: "" },
    upiMerchantName: { type: String, default: "Store4Riders" },
    upiMcc: { type: String, default: "5941" },
    googlePayMerchantId: { type: String, default: "" },
    googlePayEnvironment: { type: String, enum: ["TEST", "PRODUCTION"], default: "TEST" },
    autoBestsellerEnabled: { type: Boolean, default: false },
    autoBestsellerMinOrders: { type: Number, default: 10 },
    autoBestsellerTopN: { type: Number, default: 3 },
    brandsMetaTitle: { type: String, default: "" },
    brandsMetaDescription: { type: String, default: "" },
    brandsMetaKeywords: { type: String, default: "" },
    brandsHeroTitle: { type: String, default: "Shop By Brand" },
    brandsHeroDescription: {
      type: String,
      default:
        "Store4Riders is an online multi-brand riding gear store launched in 2016 for fellow riders looking out for quality motorcycle riding gear. We house brands ranging from premium brands to more affordable riding gear brands like etc. Other than riding gear, we offer a host of accessories, luggage and performance parts for bike riders. We deliver all products across India. Check out the brands we have on offer.",
    },
    guidesMetaTitle: { type: String, default: "" },
    guidesMetaDescription: { type: String, default: "" },
    guidesMetaKeywords: { type: String, default: "" },
    guidesHeroTitle: { type: String, default: "Motorcycle Guides & Expert Advice" },
    guidesHeroDescription: { type: String, default: "Real-world gear tests, sizing walkthroughs, maintenance checklists, and touring preparation guides curated by riders for Indian roads and conditions." },
    footerConfig: {
      type: footerConfigMongooseSchema,
      default: () => ({}),
    },
    policyPages: {
      type: [policyPageMongooseSchema],
      default: [],
    },
    packagePresets: { 
      type: [{ name: String, length: Number, breadth: Number, height: Number }], 
      default: [
        { name: "Small Box (Accessories)", length: 15, breadth: 15, height: 10 },
        { name: "Medium Box (Jackets/Boots)", length: 30, breadth: 30, height: 15 },
        { name: "Large Box (Helmets)", length: 40, breadth: 30, height: 30 }
      ]
    },
    googleRating: { type: Number, default: 0 },
    googleReviewCount: { type: String, default: "" },
    googleLastSyncedAt: { type: Date },
    gaMeasurementId: { type: String, default: "" },
    gtmId: { type: String, default: "" },
    fbPixelId: { type: String, default: "" },
    googleSiteVerification: { type: String, default: "" },
  },
  { timestamps: true }
);

// Patch cached Mongoose model during Next.js dev hot-reloads
const cachedSettingModel = (mongoose.models as Record<string, mongoose.Model<ISetting>> | undefined)?.Setting;
if ((cachedSettingModel as any)?.schema && typeof (cachedSettingModel as any).schema.path === "function") {
  if (!(cachedSettingModel as any).schema.path("exchangeShippingFee")) {
    (cachedSettingModel as any).schema.add({ exchangeShippingFee: { type: Number, required: true, default: 299 } });
  }
  if (!(cachedSettingModel as any).schema.path("gaMeasurementId")) {
    (cachedSettingModel as any).schema.add({
      gaMeasurementId: { type: String, default: "" },
      gtmId: { type: String, default: "" },
      fbPixelId: { type: String, default: "" },
      googleSiteVerification: { type: String, default: "" },
    });
  }
}

export const SettingModel = cachedSettingModel || mongoose.model<ISetting>("Setting", settingSchema);
