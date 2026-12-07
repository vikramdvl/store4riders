import { AdminReturnsDashboard } from "@/modules/admin-returns/components/AdminReturnsDashboard";

export const metadata = {
  title: "Returns & Refunds QC | Admin | Store4Riders",
  description: "Manage inward return scans, QC approvals, partial deductions, and gateway refunds.",
};

export default function AdminReturnsPage() {
  return <AdminReturnsDashboard />;
}
