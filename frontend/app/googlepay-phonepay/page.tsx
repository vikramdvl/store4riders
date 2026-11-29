import type { Metadata } from "next";
import { GooglePayPhonePeModule } from "@/modules/static-pages/components/GooglePayPhonePeModule";

export const metadata: Metadata = {
  title: "Store4Riders Gpay/PhonePay | Store4Riders",
  description:
    "Official GooglePay or PhonePay number, UPI ID, and Axis Bank transfer details for Store4Riders (Motohive Media Pvt. Ltd.) in Pune.",
  alternates: {
    canonical: "/googlepay-phonepay",
  },
};

export default function GooglePayPhonePayPage() {
  return <GooglePayPhonePeModule />;
}
