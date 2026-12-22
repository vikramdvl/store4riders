"use client";

import React, { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import { 
  useAdminUsers, 
  useUpdateUserRole, 
  useUpdateUserStatus,
  useCreateStaffUser,
  useDeleteAdminUser,
  useResetStaffPassword
} from "@/core/hooks/useAdminUsers";
import {
  useRequestEmailChangeOtp,
  useConfirmEmailChange,
} from "@/core/hooks/useAuth";
import { adminSetStaffPasswordSchema } from "@store4riders/shared-validation";
import { useAuthStore } from "@/stores/useAuthStore";
import { toast } from "sonner";
import Link from "next/link";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { 
  UserPlus, 
  Trash2, 
  Phone,
  ShieldCheck, 
  ShieldAlert, 
  X, 
  Search, 
  Users, 
  UserCheck, 
  AlertTriangle,
  Truck,
  Headphones,
  ShoppingBag,
  Power,
  PowerOff,
  CheckCircle2,
  Lock,
  KeyRound,
  Eye,
  EyeOff,
  Mail
} from "lucide-react";

const STAFF_ROLES = [
  { value: "admin", label: "Administrator" },
  { value: "logistic", label: "Logistics Team" },
  { value: "customer_care", label: "Customer Care" },
];

const getRoleDisplay = (role: string) => {
  switch (role) {
    case "super_admin":
      return { label: "Super Admin", color: "bg-red-50 text-red-700 border-red-200", icon: ShieldAlert };
    case "admin":
      return { label: "Administrator", color: "bg-blue-50 text-blue-700 border-blue-200", icon: ShieldCheck };
    case "logistic":
      return { label: "Logistics Team", color: "bg-amber-50 text-amber-700 border-amber-200", icon: Truck };
    case "customer_care":
      return { label: "Customer Care", color: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: Headphones };
    case "customer":
      return { label: "Customer", color: "bg-slate-100 text-slate-700 border-slate-200", icon: UserCheck };
    default:
      return { label: role.replace("_", " ").toUpperCase(), color: "bg-slate-100 text-slate-700 border-slate-200", icon: Users };
  }
};

export function AdminUsers() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTabFromUrl = searchParams.get("tab") === "customers" ? "customers" : "staff";
  
  const [activeTab, setActiveTab] = useState<"staff" | "customers">(activeTabFromUrl);

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "customers" || tabParam === "staff") {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const handleTabChange = (tab: "staff" | "customers") => {
    setActiveTab(tab);
    router.replace(`/admin/users?tab=${tab}`);
  };

  const { user: currentUser } = useAuthStore();
  const isSuperAdmin = currentUser?.role === "super_admin";
  const isAdminOrSuperAdmin = currentUser?.role === "admin" || isSuperAdmin;

  // Staff Tab States
  const [staffPage, setStaffPage] = useState(1);
  const [staffRoleFilter, setStaffRoleFilter] = useState<string>("");
  const [staffSearch, setStaffSearch] = useState("");
  const [debouncedStaffSearch, setDebouncedStaffSearch] = useState("");
  const limit = 20;

  // Customers Tab States
  const [custPage, setCustPage] = useState(1);
  const [custSearch, setCustSearch] = useState("");
  const [debouncedCustSearch, setDebouncedCustSearch] = useState("");

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedStaffSearch(staffSearch.trim());
      setStaffPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [staffSearch]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedCustSearch(custSearch.trim());
      setCustPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [custSearch]);

  // Loading state tracking for specific user ID during status toggle
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [staffToResetPassword, setStaffToResetPassword] = useState<{
    id: string;
    name: string;
    email: string;
    role: string;
  } | null>(null);
  const [newStaffPassword, setNewStaffPassword] = useState("");
  const [confirmStaffPassword, setConfirmStaffPassword] = useState("");
  const [showNewStaffPassword, setShowNewStaffPassword] = useState(false);
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const { mutate: resetStaffPassword, isPending: resettingStaffPassword } = useResetStaffPassword();

  // Self Email Change Modal States
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailChangeStep, setEmailChangeStep] = useState<"request" | "verify">("request");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [currentAdminPassword, setCurrentAdminPassword] = useState("");
  const [showCurrentAdminPassword, setShowCurrentAdminPassword] = useState(false);
  const [emailOtp, setEmailOtp] = useState("");
  const { mutate: requestEmailOtp, isPending: sendingEmailOtp } = useRequestEmailChangeOtp();
  const { mutate: confirmEmailChange, isPending: confirmingEmailChange } = useConfirmEmailChange();

  const queryClient = useQueryClient();
  const [isPhoneModalOpen, setIsPhoneModalOpen] = useState(false);
  const [newAdminPhone, setNewAdminPhone] = useState("");
  const [updatingAdminPhone, setUpdatingAdminPhone] = useState(false);

  const handleUpdateOwnPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newAdminPhone.trim();
    if (!/^\d{10}$/.test(cleaned)) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    setUpdatingAdminPhone(true);
    try {
      await apiClient.put("/users/me", { phone: cleaned });
      toast.success("Phone number updated successfully");
      setIsPhoneModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update phone number");
    } finally {
      setUpdatingAdminPhone(false);
    }
  };

  // Queries
  const { data: staffData, isLoading: isStaffLoading } = useAdminUsers(
    staffPage, 
    limit, 
    staffRoleFilter || "staff", 
    debouncedStaffSearch || undefined
  );

  const { data: custData, isLoading: isCustLoading } = useAdminUsers(
    custPage, 
    limit, 
    "customer", 
    debouncedCustSearch || undefined
  );

  // Mutations
  const { mutate: updateRole, isPending: updatingRole } = useUpdateUserRole();
  const { mutate: updateStatus } = useUpdateUserStatus();
  const { mutate: createStaff, isPending: creatingStaff } = useCreateStaffUser();
  const { mutate: deleteUser, isPending: deletingUser } = useDeleteAdminUser();

  // Add Staff Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [staffForm, setStaffForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    phone: "",
    role: "logistic" as "logistic" | "customer_care" | "admin"
  });

  // Delete User Modal
  const [userToDelete, setUserToDelete] = useState<{ id: string; name: string; email: string; role: string } | null>(null);

  const handleRoleChange = (userId: string, newRole: string) => {
    updateRole({ userId, role: newRole }, {
      onSuccess: () => toast.success("Role updated successfully"),
      onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to update role")
    });
  };

  const handleStatusToggle = (userId: string, currentStatus: boolean | undefined) => {
    // If currentStatus is explicitly false -> newStatus is true (activate).
    // If currentStatus is true or undefined -> newStatus is false (disable).
    const isCurrentlyActive = currentStatus !== false;
    const targetStatus = !isCurrentlyActive;
    setUpdatingUserId(userId);

    updateStatus({ userId, isActive: targetStatus }, {
      onSuccess: () => {
        toast.success(`Account successfully ${targetStatus ? 'activated (Active)' : 'disabled'}`);
        setUpdatingUserId(null);
      },
      onError: (err: any) => {
        toast.error(err?.response?.data?.error || "Failed to update status");
        setUpdatingUserId(null);
      }
    });
  };

  const handleCreateStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffForm.firstName.trim() || !staffForm.email.trim() || !staffForm.password) {
      toast.error("Please fill in First Name, Email, and Password");
      return;
    }
    if (staffForm.firstName.trim().length < 2) {
      toast.error("First Name must be at least 2 characters long");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(staffForm.email.trim())) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (staffForm.password.length < 8) {
      toast.error("Password must be at least 8 characters long");
      return;
    }
    if (staffForm.phone.trim() && !/^\d{10}$/.test(staffForm.phone.trim())) {
      toast.error("Phone number must be a valid 10-digit number");
      return;
    }

    createStaff(staffForm, {
      onSuccess: () => {
        toast.success(`Staff user created successfully with role ${staffForm.role.toUpperCase()}`);
        setIsAddModalOpen(false);
        setStaffForm({
          firstName: "",
          lastName: "",
          email: "",
          password: "",
          phone: "",
          role: "logistic"
        });
      },
      onError: (err: any) => {
        toast.error(err?.response?.data?.error || "Failed to create staff member");
      }
    });
  };

  const confirmDeleteUser = () => {
    if (!userToDelete) return;
    deleteUser(userToDelete.id, {
      onSuccess: () => {
        toast.success(`User ${userToDelete.name} deleted successfully`);
        setUserToDelete(null);
      },
      onError: (err: any) => {
        toast.error(err?.response?.data?.error || "Failed to delete user");
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex justify-between items-center flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">User Management</h2>
          <p className="text-slate-500 text-sm mt-1">Manage staff team members, roles, permissions, and customers</p>
        </div>

        {isAdminOrSuperAdmin && (
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 bg-brand text-white text-sm font-semibold rounded-lg hover:bg-brand/90 transition shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Staff Member</span>
          </button>
        )}
      </div>

      {/* Clean Tabs Matching Admin Theme */}
      <div className="border-b border-slate-200">
        <nav className="flex space-x-8" aria-label="Tabs">
          <button
            onClick={() => handleTabChange("staff")}
            className={`py-3 px-1 border-b-2 font-medium text-sm transition-all flex items-center gap-2 ${
              activeTab === "staff"
                ? "border-brand text-brand font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Staff & Roles</span>
            {staffData?.totalCount !== undefined && (
              <span className={`px-2 py-0.5 rounded-full text-xs ${
                activeTab === "staff" ? "bg-brand/10 text-brand font-bold" : "bg-slate-100 text-slate-600"
              }`}>
                {staffData.totalCount}
              </span>
            )}
          </button>

          <button
            onClick={() => handleTabChange("customers")}
            className={`py-3 px-1 border-b-2 font-medium text-sm transition-all flex items-center gap-2 ${
              activeTab === "customers"
                ? "border-brand text-brand font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Customers</span>
            {custData?.totalCount !== undefined && (
              <span className={`px-2 py-0.5 rounded-full text-xs ${
                activeTab === "customers" ? "bg-brand/10 text-brand font-bold" : "bg-slate-100 text-slate-600"
              }`}>
                {custData.totalCount}
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: STAFF & ROLES */}
      {/* ========================================================================= */}
      {activeTab === "staff" && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col sm:flex-row gap-4 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search staff name, email, phone..."
                value={staffSearch}
                onChange={(e) => { setStaffSearch(e.target.value); setStaffPage(1); }}
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-brand"
              />
            </div>

            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <label className="text-sm font-medium text-slate-600 shrink-0">Filter Role:</label>
              <SearchableSelect
                value={staffRoleFilter}
                onChange={(val) => { setStaffRoleFilter(val); setStaffPage(1); }}
                searchable={false}
                ariaLabel="Filter staff role"
                className="w-full sm:w-48"
                buttonClassName="!border-slate-200 !py-2 !text-sm"
                options={[
                  { label: "All Staff Roles", value: "" },
                  { label: "Super Admin", value: "super_admin" },
                  { label: "Administrator", value: "admin" },
                  { label: "Logistics Team", value: "logistic" },
                  { label: "Customer Care", value: "customer_care" },
                ]}
              />
            </div>
          </div>

          {/* Staff Table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600">
                <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="px-6 py-4">Staff Member</th>
                    <th className="px-6 py-4">Email & Phone</th>
                    <th className="px-6 py-4">Role Assignment</th>
                    <th className="px-6 py-4">Account Status</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isStaffLoading ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-400">
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                          <span>Loading staff members...</span>
                        </div>
                      </td>
                    </tr>
                  ) : staffData?.items?.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-400">
                        No staff members found matching criteria.
                      </td>
                    </tr>
                  ) : (
                    staffData?.items?.map((u: any) => {
                      const targetId = u.id || u._id;
                      const currentUserId = currentUser?.id || (currentUser as any)?._id;
                      const isSelf = String(targetId) === String(currentUserId);
                      const isTargetSuperAdmin = u.role === "super_admin";
                      const isTargetAdmin = u.role === "admin";

                      // Super Admin can edit anyone except self.
                      // Admin can edit Logistic and Customer Care, but not Super Admin or another Admin.
                      const canModifyRole = !isSelf && !isTargetSuperAdmin && (isSuperAdmin || !isTargetAdmin);
                      const canToggleStatus = !isSelf && !isTargetSuperAdmin && (isSuperAdmin || !isTargetAdmin);
                      const canDelete = !isSelf && !isTargetSuperAdmin && (isSuperAdmin || !isTargetAdmin);

                      const roleBadge = getRoleDisplay(u.role);
                      const RoleIcon = roleBadge.icon;
                      const isUserActive = u.isActive !== false;
                      const isThisUpdating = updatingUserId === targetId;

                      return (
                        <tr 
                          key={targetId} 
                          className={`transition-colors ${
                            !isUserActive ? "bg-red-50/25 hover:bg-red-50/35" : "hover:bg-slate-50/60"
                          }`}
                        >
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-9 h-9 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 ${
                                !isUserActive 
                                  ? "bg-red-100/60 border-red-200 text-red-700" 
                                  : "bg-slate-100 border-slate-200 text-slate-700"
                              }`}>
                                {u.firstName?.[0] || "S"}
                              </div>
                              <div>
                                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                  {u.firstName} {u.lastName}
                                  {isSelf && (
                                    <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
                                      You
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-400">
                                  Member since {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "System Staff"}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-6 py-4">
                            <div className="text-slate-900 font-medium">{u.email}</div>
                            <div className="text-xs text-slate-400">{u.phone || "No phone added"}</div>
                          </td>

                          <td className="px-6 py-4">
                            {canModifyRole ? (
                              <SearchableSelect
                                value={u.role}
                                onChange={(val) => handleRoleChange(targetId, val)}
                                disabled={updatingRole}
                                searchable={false}
                                ariaLabel="Change staff role"
                                className="w-40"
                                buttonClassName="!text-xs !border-slate-200 !py-1.5 !px-2.5 !font-medium !text-slate-800"
                                options={[
                                  ...STAFF_ROLES.map((r) => ({ label: r.label, value: r.value })),
                                  ...(isSuperAdmin ? [{ label: "Super Admin", value: "super_admin" }] : []),
                                ]}
                              />
                            ) : (
                              <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold border ${roleBadge.color}`}>
                                <RoleIcon className="w-3.5 h-3.5 mr-1" />
                                {roleBadge.label}
                              </span>
                            )}
                          </td>

                          {/* Account Status Column: Interactive Toggle Switch */}
                          <td className="px-6 py-4">
                            {canToggleStatus ? (
                              <button
                                type="button"
                                onClick={() => handleStatusToggle(targetId, u.isActive)}
                                disabled={isThisUpdating}
                                className="flex items-center gap-2.5 cursor-pointer disabled:cursor-not-allowed group text-left select-none"
                                title={isUserActive ? "Click to Disable account (blocks login)" : "Click to Activate account (allows login)"}
                              >
                                {isThisUpdating ? (
                                  <div className="flex items-center gap-2">
                                    <div className="w-4 h-4 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                                    <span className="text-xs text-slate-400 font-medium">Updating...</span>
                                  </div>
                                ) : (
                                  <>
                                    <div className={`w-11 h-6 rounded-full p-0.5 transition-colors relative shadow-inner ${
                                      isUserActive ? "bg-emerald-500" : "bg-slate-300"
                                    }`}>
                                      <div className={`w-5 h-5 bg-white rounded-full shadow-md transform transition-transform ${
                                        isUserActive ? "translate-x-5" : "translate-x-0"
                                      }`} />
                                    </div>
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border transition-colors ${
                                      isUserActive 
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                        : "bg-red-50 text-red-700 border-red-200"
                                    }`}>
                                      <span className={`w-1.5 h-1.5 rounded-full ${isUserActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
                                      {isUserActive ? "Active" : "Disabled"}
                                    </span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <div className="flex items-center gap-2.5 opacity-70" title="Super Admin status is protected">
                                <div className={`w-11 h-6 ${isUserActive ? "bg-emerald-400" : "bg-slate-300"} rounded-full p-0.5 relative shadow-inner`}>
                                  <div className={`w-5 h-5 bg-white rounded-full shadow-md transform ${isUserActive ? "translate-x-5" : "translate-x-0"}`} />
                                </div>
                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${isUserActive ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-300"}`}>
                                  {isUserActive ? "Active (Locked)" : "Disabled (Locked)"}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Action Buttons: Set Password & Delete */}
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {canDelete ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewStaffPassword("");
                                      setConfirmStaffPassword("");
                                      setShowNewStaffPassword(false);
                                      setStaffToResetPassword({
                                        id: targetId,
                                        name: `${u.firstName} ${u.lastName || ""}`.trim(),
                                        email: u.email,
                                        role: u.role
                                      });
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-brand hover:bg-brand/10 rounded transition cursor-pointer"
                                    title="Set / Reset Staff Password"
                                  >
                                    <KeyRound className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setUserToDelete({
                                      id: targetId,
                                      name: `${u.firstName} ${u.lastName || ""}`.trim(),
                                      email: u.email,
                                      role: u.role
                                    })}
                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition cursor-pointer"
                                    title="Delete Staff Member"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              ) : isSelf && isAdminOrSuperAdmin ? (
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewAdminPhone(u.phone || "");
                                      setIsPhoneModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition cursor-pointer"
                                    title="Update your mobile number"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>Change Phone</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEmailChangeStep("request");
                                      setNewAdminEmail("");
                                      setCurrentAdminPassword("");
                                      setShowCurrentAdminPassword(false);
                                      setEmailOtp("");
                                      setIsEmailModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-brand bg-brand/10 hover:bg-brand/15 rounded-md transition cursor-pointer"
                                    title="Change your login email/username"
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                    <span>Change Email</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400 font-medium italic">
                                  {isTargetSuperAdmin ? "Protected" : isSelf ? "You" : "Restricted"}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination controls for staff */}
            {staffData?.totalCount > limit && (
              <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between">
                <span className="text-sm text-slate-500">
                  Showing {(staffPage - 1) * limit + 1} to {Math.min(staffPage * limit, staffData.totalCount)} of {staffData.totalCount} staff members
                </span>
                <div className="space-x-2">
                  <button 
                    onClick={() => setStaffPage(p => Math.max(1, p - 1))}
                    disabled={staffPage === 1}
                    className="px-3 py-1 border border-slate-200 rounded text-sm disabled:opacity-50 hover:bg-slate-50"
                  >
                    Previous
                  </button>
                  <button 
                    onClick={() => setStaffPage(p => p + 1)}
                    disabled={staffPage * limit >= staffData.totalCount}
                    className="px-3 py-1 border border-slate-200 rounded text-sm disabled:opacity-50 hover:bg-slate-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: CUSTOMERS */}
      {/* ========================================================================= */}
      {activeTab === "customers" && (
        <div className="space-y-4">
          {/* Customer Search Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm flex items-center justify-between">
            <div className="relative w-full max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search customers by name, email, phone..."
                value={custSearch}
                onChange={(e) => { setCustSearch(e.target.value); setCustPage(1); }}
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-brand"
              />
            </div>
            <div className="text-sm text-slate-500 font-medium">
              {custData?.totalCount !== undefined ? `${custData.totalCount} Total Customers` : ""}
            </div>
          </div>

          {/* Customers Table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600">
                <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="px-6 py-4">Customer</th>
                    <th className="px-6 py-4">Contact</th>
                    <th className="px-6 py-4">Saved Address</th>
                    <th className="px-6 py-4">Account Status</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isCustLoading ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-400">
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                          <span>Loading customers...</span>
                        </div>
                      </td>
                    </tr>
                  ) : custData?.items?.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-400">
                        No customer accounts found.
                      </td>
                    </tr>
                  ) : (
                    custData?.items?.map((c: any) => {
                      const custId = c.id || c._id;
                      const isUserActive = c.isActive !== false;
                      const defaultAddress = c.addresses?.find((a: any) => a.isDefault) || c.addresses?.[0];
                      const isThisUpdating = updatingUserId === custId;

                      return (
                        <tr 
                          key={custId} 
                          className={`transition-colors ${
                            !isUserActive ? "bg-red-50/25 hover:bg-red-50/35" : "hover:bg-slate-50/60"
                          }`}
                        >
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-9 h-9 rounded-full border flex items-center justify-center font-bold text-xs shrink-0 ${
                                !isUserActive 
                                  ? "bg-red-100/60 border-red-200 text-red-700" 
                                  : "bg-slate-100 border-slate-200 text-slate-700"
                              }`}>
                                {c.firstName?.[0] || "C"}
                              </div>
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {c.firstName} {c.lastName}
                                </div>
                                <div className="text-xs text-slate-400">
                                  Joined {new Date(c.createdAt).toLocaleDateString()}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-6 py-4">
                            <div className="text-slate-900 font-medium">{c.email}</div>
                            <div className="text-xs text-slate-400">{c.phone || "No phone added"}</div>
                          </td>

                          <td className="px-6 py-4">
                            {defaultAddress ? (
                              <div className="text-xs text-slate-700">
                                <span className="font-medium">{defaultAddress.city}, {defaultAddress.state}</span>
                                <span className="text-slate-400 block">{defaultAddress.pincode}</span>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 italic">No address saved</span>
                            )}
                          </td>

                          {/* Account Status Column: Interactive Toggle Switch */}
                          <td className="px-6 py-4">
                            <button
                              type="button"
                              onClick={() => handleStatusToggle(custId, c.isActive)}
                              disabled={isThisUpdating}
                              className="flex items-center gap-2.5 cursor-pointer disabled:cursor-not-allowed group text-left select-none"
                              title={isUserActive ? "Click to Disable customer (blocks login)" : "Click to Activate customer (allows login)"}
                            >
                              {isThisUpdating ? (
                                <div className="flex items-center gap-2">
                                  <div className="w-4 h-4 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                                  <span className="text-xs text-slate-400 font-medium">Updating...</span>
                                </div>
                              ) : (
                                <>
                                  <div className={`w-11 h-6 rounded-full p-0.5 transition-colors relative shadow-inner ${
                                    isUserActive ? "bg-emerald-500" : "bg-slate-300"
                                  }`}>
                                    <div className={`w-5 h-5 bg-white rounded-full shadow-md transform transition-transform ${
                                      isUserActive ? "translate-x-5" : "translate-x-0"
                                    }`} />
                                  </div>
                                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border transition-colors ${
                                    isUserActive 
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                      : "bg-red-50 text-red-700 border-red-200"
                                  }`}>
                                    <span className={`w-1.5 h-1.5 rounded-full ${isUserActive ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`} />
                                    {isUserActive ? "Active" : "Disabled"}
                                  </span>
                                </>
                              )}
                            </button>
                          </td>

                          {/* Action Buttons: View Orders & Delete Customer */}
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Link
                                href={`/admin/orders?userId=${encodeURIComponent(custId)}&customer=${encodeURIComponent(`${c.firstName || ""} ${c.lastName || ""}`.trim() || c.email)}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-brand hover:border-slate-300 transition shadow-2xs"
                              >
                                <ShoppingBag className="w-3.5 h-3.5 text-slate-500" />
                                <span>View Orders</span>
                              </Link>
                              {isAdminOrSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setUserToDelete({
                                    id: custId,
                                    name: `${c.firstName || ""} ${c.lastName || ""}`.trim() || c.email,
                                    email: c.email,
                                    role: c.role || "customer"
                                  })}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                                  title="Delete Customer Account"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination controls for customers */}
            {custData?.totalCount > limit && (
              <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between">
                <span className="text-sm text-slate-500">
                  Showing {(custPage - 1) * limit + 1} to {Math.min(custPage * limit, custData.totalCount)} of {custData.totalCount} customers
                </span>
                <div className="space-x-2">
                  <button 
                    onClick={() => setCustPage(p => Math.max(1, p - 1))}
                    disabled={custPage === 1}
                    className="px-3 py-1 border border-slate-200 rounded text-sm disabled:opacity-50 hover:bg-slate-50"
                  >
                    Previous
                  </button>
                  <button 
                    onClick={() => setCustPage(p => p + 1)}
                    disabled={custPage * limit >= custData.totalCount}
                    className="px-3 py-1 border border-slate-200 rounded text-sm disabled:opacity-50 hover:bg-slate-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ADD STAFF MEMBER */}
      {/* ========================================================================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full min-w-0 max-h-[90dvh] flex flex-col overflow-hidden border border-slate-100">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
              <div>
                <h3 className="font-bold text-slate-800 text-lg">Add New Staff Member</h3>
                <p className="text-xs text-slate-500">Assign role and grant operational access</p>
              </div>
              <button 
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateStaffSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    First Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={staffForm.firstName}
                    onChange={(e) => setStaffForm({ ...staffForm, firstName: e.target.value })}
                    placeholder="Enter first name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={staffForm.lastName}
                    onChange={(e) => setStaffForm({ ...staffForm, lastName: e.target.value })}
                    placeholder="Enter last name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={staffForm.email}
                  onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Password * (Min 8 Characters)
                </label>
                <div className="relative">
                  <input
                    type={showStaffPassword ? "text" : "password"}
                    required
                    value={staffForm.password}
                    onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                    placeholder="Enter minimum 8 characters"
                    className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowStaffPassword((prev) => !prev)}
                    aria-label={showStaffPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={staffForm.phone}
                  onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Role Assignment *
                </label>
                <SearchableSelect
                  value={staffForm.role}
                  onChange={(val) => setStaffForm({ ...staffForm, role: val as any })}
                  searchable={false}
                  ariaLabel="Assign staff role"
                  buttonClassName="!border-slate-300 !py-2 !text-sm !font-medium !text-slate-800"
                  options={[
                    { label: "Logistics Team (Order Packing, Dispatch & Exchange)", value: "logistic" },
                    { label: "Customer Care (Order Lookup, Tracking & Cancellation)", value: "customer_care" },
                    { label: "Administrator (Full Operations & Catalog Management)", value: "admin" },
                  ]}
                />
                <p className="text-xs text-slate-500 mt-1.5">
                  {staffForm.role === "logistic" && "Can access Orders & Shipping, update status to packed/shipped, and approve/reject exchange requests."}
                  {staffForm.role === "customer_care" && "Can lookup orders by phone/name, view payment breakdown, and cancel orders when requested by riders."}
                  {staffForm.role === "admin" && "Has full management over products, categories, orders, shipping, and bulk migrations."}
                </p>
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingStaff}
                  className="px-5 py-2 bg-brand text-white rounded-lg text-sm font-semibold hover:bg-brand/90 transition shadow-sm disabled:opacity-50"
                >
                  {creatingStaff ? "Creating..." : "Create Staff Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: DELETE USER CONFIRMATION */}
      {/* ========================================================================= */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full min-w-0 max-h-[90dvh] overflow-y-auto p-6 border border-slate-100">
            <div className="flex items-center gap-3 text-red-600 mb-3">
              <div className="p-2 bg-red-100 rounded-full">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-slate-900 text-lg">Remove Account</h3>
            </div>
            
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              Are you sure you want to delete <strong className="text-slate-900">{userToDelete.name}</strong> ({userToDelete.email})?
              This action cannot be undone.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteUser}
                disabled={deletingUser}
                className="px-5 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 transition shadow-sm disabled:opacity-50"
              >
                {deletingUser ? "Deleting..." : "Delete Account"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: SET / RESET STAFF PASSWORD */}
      {/* ========================================================================= */}
      {staffToResetPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full min-w-0 max-h-[90dvh] overflow-y-auto p-6 border border-slate-100">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-brand/10 text-brand rounded-full">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">Set Staff Password</h3>
                  <p className="text-xs text-slate-500">
                    {staffToResetPassword.name} ({staffToResetPassword.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStaffToResetPassword(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (resettingStaffPassword) return;
                const parsed = adminSetStaffPasswordSchema.safeParse({ password: newStaffPassword });
                if (!parsed.success) {
                  toast.error(parsed.error.issues[0]?.message || "Password is too weak");
                  return;
                }
                if (newStaffPassword !== confirmStaffPassword) {
                  toast.error("Passwords do not match");
                  return;
                }
                resetStaffPassword(
                  { userId: staffToResetPassword.id, password: newStaffPassword },
                  {
                    onSuccess: () => {
                      toast.success(`Password updated for ${staffToResetPassword.name}. Active sessions revoked.`);
                      setStaffToResetPassword(null);
                      setNewStaffPassword("");
                      setConfirmStaffPassword("");
                    },
                    onError: (err: any) => {
                      toast.error(err?.response?.data?.error || "Failed to update staff password");
                    },
                  }
                );
              }}
              className="space-y-4 mt-4"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showNewStaffPassword ? "text" : "password"}
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    disabled={resettingStaffPassword}
                    className="w-full px-3.5 py-2.5 pr-10 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewStaffPassword((prev) => !prev)}
                    aria-label={showNewStaffPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showNewStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Min 8 chars with uppercase, lowercase, number, and special character.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Confirm Password
                </label>
                <input
                  type={showNewStaffPassword ? "text" : "password"}
                  value={confirmStaffPassword}
                  onChange={(e) => setConfirmStaffPassword(e.target.value)}
                  disabled={resettingStaffPassword}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                  required
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStaffToResetPassword(null)}
                  disabled={resettingStaffPassword}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingStaffPassword}
                  className="px-5 py-2 bg-brand text-white rounded-lg text-sm font-semibold hover:bg-brand/90 transition shadow-sm disabled:opacity-50 flex items-center gap-2"
                >
                  {resettingStaffPassword && (
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  <span>{resettingStaffPassword ? "Updating..." : "Update Password"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: SELF EMAIL / USERNAME CHANGE (PASSWORD + OTP VERIFIED) */}
      {/* ========================================================================= */}
      {isEmailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full min-w-0 max-h-[90dvh] overflow-y-auto p-6 border border-slate-100">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-brand/10 text-brand rounded-full">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">Change Login Email</h3>
                  <p className="text-xs text-slate-500">
                    Current: {currentUser?.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                disabled={sendingEmailOtp || confirmingEmailChange}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {emailChangeStep === "request" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (sendingEmailOtp) return;
                  requestEmailOtp(
                    { newEmail: newAdminEmail.trim(), currentPassword: currentAdminPassword },
                    {
                      onSuccess: () => {
                        toast.success(`Verification OTP sent to ${newAdminEmail.trim().toLowerCase()}`);
                        setEmailChangeStep("verify");
                      },
                      onError: (err: any) => {
                        toast.error(err?.response?.data?.error || "Failed to send verification code");
                      },
                    }
                  );
                }}
                className="space-y-4 mt-4"
              >
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                    New Email Address
                  </label>
                  <input
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    disabled={sendingEmailOtp}
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentAdminPassword ? "text" : "password"}
                      value={currentAdminPassword}
                      onChange={(e) => setCurrentAdminPassword(e.target.value)}
                      disabled={sendingEmailOtp}
                      className="w-full px-3.5 py-2.5 pr-10 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentAdminPassword((prev) => !prev)}
                      aria-label={showCurrentAdminPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showCurrentAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEmailModalOpen(false)}
                    disabled={sendingEmailOtp}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={sendingEmailOtp}
                    className="px-5 py-2 bg-brand text-white rounded-lg text-sm font-semibold hover:bg-brand/90 transition shadow-sm disabled:opacity-50 flex items-center gap-2"
                  >
                    {sendingEmailOtp && (
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    )}
                    <span>{sendingEmailOtp ? "Sending OTP..." : "Send OTP"}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (confirmingEmailChange) return;
                  confirmEmailChange(
                    { newEmail: newAdminEmail.trim(), otp: emailOtp.trim() },
                    {
                      onSuccess: () => {
                        toast.success("Login email updated successfully!");
                        setIsEmailModalOpen(false);
                      },
                      onError: (err: any) => {
                        toast.error(err?.response?.data?.error || "Invalid or expired OTP");
                      },
                    }
                  );
                }}
                className="space-y-4 mt-4"
              >
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter the 6-digit verification code sent to <strong className="text-slate-900">{newAdminEmail.trim().toLowerCase()}</strong>.
                </p>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    disabled={confirmingEmailChange}
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm tracking-widest font-mono focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                    required
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEmailChangeStep("request")}
                    disabled={confirmingEmailChange}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
                  >
                    Change Email
                  </button>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setIsEmailModalOpen(false)}
                      disabled={confirmingEmailChange}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={confirmingEmailChange || emailOtp.length !== 6}
                      className="px-5 py-2 bg-brand text-white rounded-lg text-sm font-semibold hover:bg-brand/90 transition shadow-sm disabled:opacity-50 flex items-center gap-2"
                    >
                      {confirmingEmailChange && (
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      )}
                      <span>{confirmingEmailChange ? "Verifying..." : "Verify & Update"}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Change Own Phone Modal */}
      {isPhoneModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full min-w-0 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Phone className="w-5 h-5 text-brand" />
                <h3 className="font-bold text-slate-900">Update Mobile Number</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPhoneModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateOwnPhone} className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  value={newAdminPhone}
                  onChange={(e) => setNewAdminPhone(e.target.value)}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:border-brand outline-none"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPhoneModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingAdminPhone}
                  className="px-5 py-2 bg-brand text-white rounded-lg text-sm font-semibold hover:bg-brand/90 transition shadow-sm disabled:opacity-50 flex items-center gap-2"
                >
                  {updatingAdminPhone && (
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  <span>{updatingAdminPhone ? "Saving..." : "Update Phone"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
