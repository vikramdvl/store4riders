import { Suspense } from "react";
import { AdminOrderListModule } from "@/modules/admin-orders";

export const metadata = {
  title: "Manage Orders | Admin",
};

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-neutral-400">Loading orders...</div>}>
      <AdminOrderListModule />
    </Suspense>
  );
}
