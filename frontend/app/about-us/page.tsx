import type { Metadata } from "next";
import AboutUsStore4RidersPage from "../about-us-store4riders/page";
import { buildSocialMetadata } from "@/core/utils/seo-schema";

const title = "About Store4Riders | India's Premier Riding Gear Destination";
const description =
  "Learn about Store4Riders, operated by MotoHive Media in Pune. Discover our story, our passion for motorcycle safety, and our curated collection of certified riding gear.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/about-us-store4riders",
  },
  ...buildSocialMetadata({ title, description, url: "/about-us-store4riders" }),
};

export default function AboutUsPage() {
  return <AboutUsStore4RidersPage />;
}
