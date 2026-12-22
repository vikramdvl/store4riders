"use client";

import React, { useMemo, useState, useEffect } from "react";
import CdnImage from "@/components/ui/CdnImage";
import Link from "next/link";
import {
  Bike,
  Plus,
  Search,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  Package,
  Check,
  ExternalLink,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import {
  IMotorcycleModelItem,
  useMotorcycleModels,
  useModelProducts,
  useCreateMotorcycleModel,
  useUpdateMotorcycleModel,
  useToggleMotorcycleModelVisibility,
  useDeleteMotorcycleModel,
  useAssignMotorcycleModelProducts,
} from "@/core/hooks/useMotorcycleModels";

export function AdminMotorcycleModels() {
  const { data: models = [], isLoading } = useMotorcycleModels();
  const createModel = useCreateMotorcycleModel();
  const updateModel = useUpdateMotorcycleModel();
  const toggleVisibility = useToggleMotorcycleModelVisibility();
  const deleteModel = useDeleteMotorcycleModel();
  const assignProducts = useAssignMotorcycleModelProducts();
  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } = useConfirmDialog();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "visible" | "hidden">("all");

  // Add / Edit Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<IMotorcycleModelItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formBrand, setFormBrand] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);

  // Assign Products Modal state
  const [assignModalModel, setAssignModalModel] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [productTab, setProductTab] = useState<"assigned" | "all">("assigned");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [initialAssignedIds, setInitialAssignedIds] = useState<Set<string>>(new Set());

  const { data: modelProductsData, isLoading: isProductsLoading } = useModelProducts(assignModalModel);

  useEffect(() => {
    if (modelProductsData?.assignedProducts) {
      const ids = new Set(modelProductsData.assignedProducts.map((p) => p._id));
      setSelectedIds(ids);
      setInitialAssignedIds(ids);
    }
  }, [modelProductsData]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (statusFilter === "visible" && !m.isActive) return false;
      if (statusFilter === "hidden" && m.isActive) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.brand || "").toLowerCase().includes(q)
      );
    });
  }, [models, search, statusFilter]);

  const visibleCount = useMemo(() => models.filter((m) => m.isActive).length, [models]);
  const hiddenCount = useMemo(() => models.filter((m) => !m.isActive).length, [models]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName("");
    setFormBrand("");
    setFormIsActive(true);
    setIsFormOpen(true);
  };

  const openEditModal = (item: IMotorcycleModelItem) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormBrand(item.brand || "");
    setFormIsActive(item.isActive);
    setIsFormOpen(true);
  };

  const handleSaveModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) return;

    if (editingItem) {
      await updateModel.mutateAsync({
        idOrSlug: editingItem._id || editingItem.slug,
        data: {
          name: cleanName,
          oldName: editingItem.name,
          brand: formBrand.trim(),
          isActive: formIsActive,
        },
      });
    } else {
      await createModel.mutateAsync({
        name: cleanName,
        brand: formBrand.trim(),
        isActive: formIsActive,
      });
    }
    setIsFormOpen(false);
  };

  const handleDelete = (item: IMotorcycleModelItem) => {
    askConfirm({
      title: "Delete Motorcycle Model?",
      message: `Are you sure you want to delete "${item.name}"? This will also remove "${item.name}" from ${item.productCount} assigned product(s).`,
      confirmLabel: "Delete Model",
      variant: "danger",
      onConfirm: async () => {
        await deleteModel.mutateAsync(item._id || item.name);
      },
    });
  };

  const openAssignModal = (modelName: string) => {
    setAssignModalModel(modelName);
    setProductSearch("");
    setProductTab("assigned");
  };

  const toggleProductSelection = (productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const handleSaveAssignments = async () => {
    if (!assignModalModel) return;
    const addProductIds: string[] = [];
    const removeProductIds: string[] = [];

    selectedIds.forEach((id) => {
      if (!initialAssignedIds.has(id)) addProductIds.push(id);
    });
    initialAssignedIds.forEach((id) => {
      if (!selectedIds.has(id)) removeProductIds.push(id);
    });

    if (addProductIds.length === 0 && removeProductIds.length === 0) {
      setAssignModalModel(null);
      return;
    }

    await assignProducts.mutateAsync({
      modelName: assignModalModel,
      addProductIds,
      removeProductIds,
    });
    setAssignModalModel(null);
  };

  const modalProductsList = useMemo(() => {
    const source = modelProductsData?.catalogProducts || [];
    const q = productSearch.trim().toLowerCase();
    return source.filter((p) => {
      if (productTab === "assigned" && !selectedIds.has(p._id)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [modelProductsData, productSearch, productTab, selectedIds]);

  const pendingChangesCount = useMemo(() => {
    let changes = 0;
    selectedIds.forEach((id) => {
      if (!initialAssignedIds.has(id)) changes += 1;
    });
    initialAssignedIds.forEach((id) => {
      if (!selectedIds.has(id)) changes += 1;
    });
    return changes;
  }, [selectedIds, initialAssignedIds]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Bike className="text-brand" size={26} />
            Motorcycle Models
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage motorcycle models shown in Bike Spares &amp; Accessories filters, hide/unhide them, or assign products in bulk.
          </p>
        </div>
        <Button onClick={openCreateModal} className="inline-flex items-center gap-2 shrink-0">
          <Plus size={16} />
          Add Motorcycle Model
        </Button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by model name or bike brand (e.g. Pulsar, KTM, Himalayan)..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </div>
        <div className="flex items-center gap-2">
          {(
            [
              { id: "all", label: `All (${models.length})` },
              { id: "visible", label: `Visible (${visibleCount})` },
              { id: "hidden", label: `Hidden (${hiddenCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-brand text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {isLoading ? (
          <div className="p-12 flex items-center justify-center">
            <div className="w-10 h-10 border-4 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            No motorcycle models found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Motorcycle Model</th>
                  <th className="px-4 py-3">Brand</th>
                  <th className="px-4 py-3">Assigned Products</th>
                  <th className="px-4 py-3">Storefront Filter</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredModels.map((item) => (
                  <tr key={item._id || item.name} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {item.name}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {item.brand || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openAssignModal(item.name)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-brand/10 hover:text-brand text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Package size={13} />
                        <span>{item.productCount} Products</span>
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          toggleVisibility.mutate({
                            name: item.name,
                            isActive: !item.isActive,
                            brand: item.brand,
                          })
                        }
                        disabled={toggleVisibility.isPending}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          item.isActive
                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                        }`}
                        title={item.isActive ? "Click to hide from storefront sidebar" : "Click to unhide on storefront sidebar"}
                      >
                        {item.isActive ? <Eye size={13} /> : <EyeOff size={13} />}
                        <span>{item.isActive ? "Visible" : "Hidden"}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openAssignModal(item.name)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-brand text-xs font-semibold text-slate-700 hover:text-brand transition-colors cursor-pointer"
                        >
                          Assign Products
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-brand hover:bg-slate-100 transition-colors cursor-pointer"
                          title="Edit / Rename Model"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Delete Model"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Model Modal */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingItem ? `Edit Motorcycle Model: ${editingItem.name}` : "Add Motorcycle Model"}
      >
        <form onSubmit={handleSaveModel} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Model Name *
            </label>
            <input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Royal Enfield Himalayan 450"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand"
            />
            {editingItem && formName.trim() !== editingItem.name && (
              <p className="text-xs text-amber-600 mt-1">
                Renaming will also update {editingItem.productCount} assigned product(s).
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Motorcycle Brand (Optional)
            </label>
            <input
              type="text"
              value={formBrand}
              onChange={(e) => setFormBrand(e.target.value)}
              placeholder="e.g. Royal Enfield, KTM, Bajaj, Yamaha"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={formIsActive}
              onChange={(e) => setFormIsActive(e.target.checked)}
              className="w-4 h-4 accent-brand rounded"
            />
            <span className="text-sm text-slate-700 font-medium">
              Show in Storefront Filter Sidebar
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <Button
              type="submit"
              disabled={createModel.isPending || updateModel.isPending}
            >
              {editingItem ? "Save Changes" : "Create Model"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Products Modal */}
      <Modal
        isOpen={Boolean(assignModalModel)}
        onClose={() => setAssignModalModel(null)}
        title={`Products for "${assignModalModel || ""}"`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setProductTab("assigned")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  productTab === "assigned"
                    ? "bg-brand text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Assigned ({selectedIds.size})
              </button>
              <button
                type="button"
                onClick={() => setProductTab("all")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  productTab === "all"
                    ? "bg-brand text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                All Catalog ({modelProductsData?.catalogProducts?.length || 0})
              </button>
            </div>

            <div className="relative flex-1 max-w-xs">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product name or SKU..."
                className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl max-h-[380px] overflow-y-auto divide-y divide-slate-100">
            {isProductsLoading ? (
              <div className="p-10 flex items-center justify-center">
                <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
              </div>
            ) : modalProductsList.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {productTab === "assigned"
                  ? "No products assigned to this model yet. Switch to 'All Catalog' to assign products."
                  : "No matching products found."}
              </div>
            ) : (
              modalProductsList.map((prod) => {
                const isChecked = selectedIds.has(prod._id);
                return (
                  <div
                    key={prod._id}
                    onClick={() => toggleProductSelection(prod._id)}
                    className={`flex items-center justify-between gap-3 p-3 cursor-pointer transition-colors ${
                      isChecked ? "bg-brand/5" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                          isChecked
                            ? "bg-brand border-brand text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {isChecked && <Check size={13} />}
                      </div>
                      <div className="relative w-10 h-10 rounded-lg border border-slate-200 overflow-hidden bg-slate-50 shrink-0">
                        {prod.image ? (
                          <CdnImage src={prod.image} alt={prod.name} fill sizes="40px" className="object-cover" />
                        ) : (
                          <Package size={16} className="m-auto text-slate-300 h-full" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{prod.name}</p>
                        <p className="text-xs text-slate-500">
                          SKU: {prod.sku} · ₹{prod.specialPrice ?? prod.basePrice}
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/admin/products/${prod.slug || prod._id}/edit`}
                      onClick={(e) => e.stopPropagation()}
                      className="p-1.5 text-slate-400 hover:text-brand shrink-0"
                      title="Open Product Edit Page"
                    >
                      <ExternalLink size={14} />
                    </Link>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-xs text-slate-500">
              {pendingChangesCount > 0
                ? `${pendingChangesCount} unsaved change(s)`
                : "Select or unselect products to assign/remove"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAssignModalModel(null)}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <Button
                type="button"
                onClick={handleSaveAssignments}
                disabled={assignProducts.isPending}
              >
                Save Assignments
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
