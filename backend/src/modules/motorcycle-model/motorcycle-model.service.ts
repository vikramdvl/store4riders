import { slugify } from "@store4riders/shared-utils";
import { MotorcycleModelRepository } from "./motorcycle-model.repository";
import { ConflictError, NotFoundError, ValidationError } from "../../core/errors/AppError";
import { clearProductCaches } from "../../core/cache/redis";

const MODEL_KEYS = new Set(["motorcycle_model", "bike_compatibility", "compatible_models", "bike_model"]);

function splitModels(raw: string): string[] {
  return String(raw || "")
    .split(/[,|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractProductModels(product: any): string[] {
  const seen = new Map<string, string>();
  const addVal = (raw: unknown) => {
    if (!raw) return;
    splitModels(String(raw)).forEach((m) => {
      const key = m.toLowerCase();
      if (!seen.has(key)) seen.set(key, m);
    });
  };

  if (product.attributes && typeof product.attributes === "object") {
    Object.entries(product.attributes).forEach(([k, v]) => {
      if (MODEL_KEYS.has(k.trim().toLowerCase())) addVal(v);
    });
  }

  if (Array.isArray(product.variants) && product.variants.length > 0) {
    product.variants.forEach((v: any) => {
      if (v?.attributes && typeof v.attributes === "object") {
        Object.entries(v.attributes).forEach(([k, val]) => {
          if (MODEL_KEYS.has(k.trim().toLowerCase())) addVal(val);
        });
      }
    });
  } else if (product.configurableVariations) {
    String(product.configurableVariations)
      .split("|")
      .forEach((entry) => {
        entry.split(",").forEach((pair) => {
          const eqIdx = pair.indexOf("=");
          if (eqIdx === -1) return;
          const k = pair.slice(0, eqIdx).trim().toLowerCase();
          const v = pair.slice(eqIdx + 1).trim();
          if (MODEL_KEYS.has(k)) addVal(v);
        });
      });
  }

  return Array.from(seen.values());
}

function replaceOrRemoveModelInString(raw: string, targetModel: string, replacement?: string): string {
  const targetNorm = targetModel.trim().toLowerCase();
  const parts = splitModels(raw);
  const next: string[] = [];
  const seen = new Set<string>();
  parts.forEach((p) => {
    const val = p.toLowerCase() === targetNorm ? (replacement ? replacement.trim() : "") : p;
    if (val) {
      const norm = val.toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        next.push(val);
      }
    }
  });
  return next.join(", ");
}

function updateProductModelValue(
  product: any,
  targetModel: string,
  replacement?: string
): {
  changed: boolean;
  attributes?: Record<string, any>;
  variants?: any[];
  configurableVariations?: string;
} {
  let changed = false;
  const nextAttrs = product.attributes && typeof product.attributes === "object" ? { ...product.attributes } : undefined;
  if (nextAttrs) {
    Object.keys(nextAttrs).forEach((k) => {
      if (MODEL_KEYS.has(k.trim().toLowerCase()) && nextAttrs[k]) {
        const updated = replaceOrRemoveModelInString(String(nextAttrs[k]), targetModel, replacement);
        if (updated !== String(nextAttrs[k]).trim()) {
          changed = true;
          if (updated) nextAttrs[k] = updated;
          else delete nextAttrs[k];
        }
      }
    });
  }

  let nextVariants: any[] | undefined;
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    let variantsChanged = false;
    nextVariants = product.variants.map((v: any) => {
      if (!v?.attributes || typeof v.attributes !== "object") return v;
      const vAttrs = { ...v.attributes };
      let vModified = false;
      Object.keys(vAttrs).forEach((k) => {
        if (MODEL_KEYS.has(k.trim().toLowerCase()) && vAttrs[k]) {
          const updated = replaceOrRemoveModelInString(String(vAttrs[k]), targetModel, replacement);
          if (updated !== String(vAttrs[k]).trim()) {
            vModified = true;
            if (updated) vAttrs[k] = updated;
            else delete vAttrs[k];
          }
        }
      });
      if (!vModified) return v;
      variantsChanged = true;
      return { ...v, attributes: vAttrs };
    });
    if (variantsChanged) changed = true;
    else nextVariants = undefined;
  }

  let nextConfigVars: string | undefined;
  if (product.configurableVariations) {
    const targetNorm = targetModel.trim().toLowerCase();
    let cfgChanged = false;
    const updatedEntries = String(product.configurableVariations)
      .split("|")
      .map((entry) => {
        const pairs = entry.split(",").map((pair) => {
          const eqIdx = pair.indexOf("=");
          if (eqIdx === -1) return pair;
          const k = pair.slice(0, eqIdx).trim();
          const v = pair.slice(eqIdx + 1).trim();
          if (MODEL_KEYS.has(k.toLowerCase()) && v.toLowerCase() === targetNorm) {
            cfgChanged = true;
            return replacement ? `${k}=${replacement.trim()}` : "";
          }
          return pair;
        });
        return pairs.filter(Boolean).join(",");
      });
    if (cfgChanged) {
      changed = true;
      nextConfigVars = updatedEntries.join("|");
    }
  }

  return {
    changed,
    attributes: changed && nextAttrs ? nextAttrs : undefined,
    variants: nextVariants,
    configurableVariations: nextConfigVars,
  };
}

export interface MotorcycleModelListItem {
  _id?: string;
  name: string;
  slug: string;
  brand: string;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
  isManaged: boolean;
}

export class MotorcycleModelService {
  static async listAll(): Promise<MotorcycleModelListItem[]> {
    const [dbDocs, products] = await Promise.all([
      MotorcycleModelRepository.findAll(),
      MotorcycleModelRepository.findAllProductsWithModelFields(),
    ]);

    const countMap = new Map<string, { displayName: string; count: number }>();
    products.forEach((p) => {
      const models = extractProductModels(p);
      models.forEach((m) => {
        const norm = m.toLowerCase();
        const existing = countMap.get(norm);
        if (existing) existing.count += 1;
        else countMap.set(norm, { displayName: m, count: 1 });
      });
    });

    const merged = new Map<string, MotorcycleModelListItem>();

    dbDocs.forEach((doc) => {
      const norm = doc.name.trim().toLowerCase();
      const prodStat = countMap.get(norm);
      merged.set(norm, {
        _id: String(doc._id),
        name: doc.name.trim(),
        slug: doc.slug,
        brand: doc.brand || "",
        isActive: doc.isActive !== false,
        sortOrder: doc.sortOrder ?? 0,
        productCount: prodStat?.count ?? 0,
        isManaged: true,
      });
    });

    countMap.forEach((stat, norm) => {
      if (!merged.has(norm)) {
        merged.set(norm, {
          name: stat.displayName,
          slug: slugify(stat.displayName),
          brand: "",
          isActive: true,
          sortOrder: 0,
          productCount: stat.count,
          isManaged: false,
        });
      }
    });

    return Array.from(merged.values()).sort((a, b) => {
      if (b.productCount !== a.productCount) return b.productCount - a.productCount;
      return a.name.localeCompare(b.name);
    });
  }

  static async getHiddenModelNamesSet(): Promise<Set<string>> {
    const names = await MotorcycleModelRepository.findHiddenNames();
    return new Set(names.map((n) => n.toLowerCase()));
  }

  static async create(data: { name: string; brand?: string; isActive?: boolean; sortOrder?: number }) {
    const cleanName = data.name.trim();
    const existing = await MotorcycleModelRepository.findByNameInsensitive(cleanName);
    if (existing) {
      throw new ConflictError(`Motorcycle model "${cleanName}" already exists.`);
    }
    const slug = slugify(cleanName);
    const created = await MotorcycleModelRepository.create({
      name: cleanName,
      slug,
      brand: data.brand?.trim() || "",
      isActive: data.isActive !== false,
      sortOrder: data.sortOrder ?? 0,
    });
    await clearProductCaches();
    return created;
  }

  static async toggleVisibility(data: { name: string; isActive: boolean; brand?: string }) {
    const cleanName = data.name.trim();
    const slug = slugify(cleanName);
    const existing = await MotorcycleModelRepository.findByNameInsensitive(cleanName);
    let updated;
    if (existing?._id) {
      updated = await MotorcycleModelRepository.updateById(String(existing._id), {
        isActive: data.isActive,
        ...(data.brand !== undefined ? { brand: data.brand.trim() } : {}),
      });
    } else {
      updated = await MotorcycleModelRepository.upsertBySlug(slug, {
        name: cleanName,
        slug,
        brand: data.brand?.trim() || "",
        isActive: data.isActive,
        sortOrder: 0,
      });
    }
    await clearProductCaches();
    return updated;
  }

  static async update(
    idOrSlug: string,
    data: { name?: string; oldName?: string; brand?: string; isActive?: boolean; sortOrder?: number }
  ) {
    const isObjectId = /^[a-f\d]{24}$/i.test(idOrSlug);
    const existing = isObjectId
      ? await MotorcycleModelRepository.findById(idOrSlug)
      : await MotorcycleModelRepository.findBySlug(idOrSlug);

    const previousName = existing?.name || data.oldName?.trim() || "";
    const nextName = data.name?.trim() || previousName;
    if (!nextName) {
      throw new ValidationError("Model name is required");
    }

    if (previousName && nextName.toLowerCase() !== previousName.toLowerCase()) {
      const collision = await MotorcycleModelRepository.findByNameInsensitive(nextName);
      if (collision && String(collision._id) !== String(existing?._id || "")) {
        throw new ConflictError(`Motorcycle model "${nextName}" already exists.`);
      }
    }

    let saved;
    if (existing?._id) {
      saved = await MotorcycleModelRepository.updateById(String(existing._id), {
        name: nextName,
        slug: slugify(nextName),
        ...(data.brand !== undefined ? { brand: data.brand.trim() } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      });
    } else {
      saved = await MotorcycleModelRepository.upsertBySlug(slugify(nextName), {
        name: nextName,
        slug: slugify(nextName),
        brand: data.brand?.trim() || "",
        isActive: data.isActive !== undefined ? data.isActive : true,
        sortOrder: data.sortOrder ?? 0,
      });
    }

    let updatedProductsCount = 0;
    if (previousName && nextName !== previousName) {
      const products = await MotorcycleModelRepository.findAllProductsWithModelFields();
      for (const prod of products) {
        const res = updateProductModelValue(prod, previousName, nextName);
        if (res.changed) {
          await MotorcycleModelRepository.saveProductModelFields(String(prod._id), res);
          updatedProductsCount += 1;
        }
      }
    }

    await clearProductCaches();
    return { model: saved, updatedProductsCount };
  }

  static async deleteByNameOrId(idOrName: string) {
    const isObjectId = /^[a-f\d]{24}$/i.test(idOrName);
    let targetName = decodeURIComponent(idOrName).trim();

    if (isObjectId) {
      const doc = await MotorcycleModelRepository.findById(idOrName);
      if (!doc) throw new NotFoundError("MotorcycleModel");
      targetName = doc.name;
      await MotorcycleModelRepository.deleteById(idOrName);
    } else {
      const doc =
        (await MotorcycleModelRepository.findByNameInsensitive(targetName)) ||
        (await MotorcycleModelRepository.findBySlug(targetName));
      if (doc?._id) {
        targetName = doc.name;
        await MotorcycleModelRepository.deleteById(String(doc._id));
      }
    }

    const products = await MotorcycleModelRepository.findAllProductsWithModelFields();
    let updatedProductsCount = 0;
    for (const prod of products) {
      const res = updateProductModelValue(prod, targetName);
      if (res.changed) {
        await MotorcycleModelRepository.saveProductModelFields(String(prod._id), res);
        updatedProductsCount += 1;
      }
    }

    await clearProductCaches();
    return { deletedName: targetName, updatedProductsCount };
  }

  static async getProductsForModel(modelName: string) {
    const targetNorm = decodeURIComponent(modelName).trim().toLowerCase();
    const products = await MotorcycleModelRepository.findAllProductsWithModelFields();

    const assignedProducts: any[] = [];
    const catalogProducts: any[] = [];

    products.forEach((p) => {
      const models = extractProductModels(p);
      const isAssigned = models.some((m) => m.toLowerCase() === targetNorm);
      const summary = {
        _id: String(p._id),
        name: p.name,
        sku: p.sku,
        slug: p.slug,
        image: p.images?.[0]?.url || "",
        basePrice: p.basePrice,
        specialPrice: p.specialPrice,
        stockStatus: p.stockStatus,
        status: p.status,
        models,
        isAssigned,
      };
      if (isAssigned) assignedProducts.push(summary);
      catalogProducts.push(summary);
    });

    return {
      modelName: decodeURIComponent(modelName).trim(),
      assignedCount: assignedProducts.length,
      assignedProducts,
      catalogProducts,
    };
  }

  static async assignProducts(data: {
    modelName: string;
    addProductIds: string[];
    removeProductIds: string[];
  }) {
    const cleanModel = data.modelName.trim();
    const allIds = Array.from(new Set([...data.addProductIds, ...data.removeProductIds]));
    if (allIds.length === 0) {
      return { updatedCount: 0 };
    }

    const existingModel = await MotorcycleModelRepository.findByNameInsensitive(cleanModel);
    if (!existingModel) {
      await MotorcycleModelRepository.upsertBySlug(slugify(cleanModel), {
        name: cleanModel,
        slug: slugify(cleanModel),
        isActive: true,
        sortOrder: 0,
      });
    }

    const addSet = new Set(data.addProductIds);
    const removeSet = new Set(data.removeProductIds);
    const products = await MotorcycleModelRepository.findProductsByIds(allIds);
    let updatedCount = 0;

    for (const prod of products) {
      const pid = String(prod._id);
      if (removeSet.has(pid)) {
        const res = updateProductModelValue(prod, cleanModel);
        if (res.changed) {
          await MotorcycleModelRepository.saveProductModelFields(pid, res);
          updatedCount += 1;
        }
      } else if (addSet.has(pid)) {
        const attrs = prod.attributes && typeof prod.attributes === "object" ? { ...prod.attributes } : {};
        const currentModels = extractProductModels(prod);
        const alreadyHas = currentModels.some((m) => m.toLowerCase() === cleanModel.toLowerCase());
        if (!alreadyHas) {
          const existingAttrVal = String(attrs.motorcycle_model || "").trim();
          attrs.motorcycle_model = existingAttrVal ? `${existingAttrVal}, ${cleanModel}` : cleanModel;
          await MotorcycleModelRepository.saveProductModelFields(pid, { attributes: attrs });
          updatedCount += 1;
        }
      }
    }

    await clearProductCaches();
    return { updatedCount };
  }
}
