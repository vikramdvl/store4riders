import type { Metadata } from "next";
import ContactStore4RidersPage from "../contact-store4riders/page";
import { buildSocialMetadata } from "@/core/utils/seo-schema";

const title = "Contact Us | Store4Riders";
const description =
  "Contact Store4Riders customer care for questions on orders, riding gear, helmet fitment, and exchange requests.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/contact-store4riders",
  },
  ...buildSocialMetadata({ title, description, url: "/contact-store4riders" }),
};

export default function ContactPage() {
  return <ContactStore4RidersPage />;
}
