import { AdminBlogComments } from "@/modules/admin/components/AdminBlogComments";

export const metadata = {
  title: "Blog Comments Moderation | Admin | Store4Riders",
  description: "Moderate reader comments and replies on Store4Riders blog articles.",
};

export default function AdminBlogCommentsPage() {
  return <AdminBlogComments />;
}
