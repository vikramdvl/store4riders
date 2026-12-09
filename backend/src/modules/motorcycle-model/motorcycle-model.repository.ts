import { MotorcycleModelModel, IMotorcycleModel } from "./motorcycle-model.model";
import { ProductModel } from "../product/product.model";

export class MotorcycleModelRepository {
  static async findAll(): Promise<IMotorcycleModel[]> {
    return (await MotorcycleModelModel.find({})
      .sort({ sortOrder: 1, name: 1 })
      .lean()
      .exec()) as unknown as IMotorcycleModel[];
  }

  static async findHiddenNames(): Promise<string[]> {
    const docs = (await MotorcycleModelModel.find({ isActive: false })
      .select("name")
      .lean()
      .exec()) as Array<{ name?: string }>;
    return docs.map((d) => String(d.name || "").trim()).filter(Boolean);
  }

  static async findById(id: string): Promise<IMotorcycleModel | null> {
    return (await MotorcycleModelModel.findById(id).lean().exec()) as unknown as IMotorcycleModel | null;
  }

  static async findBySlug(slug: string): Promise<IMotorcycleModel | null> {
    return (await MotorcycleModelModel.findOne({ slug }).lean().exec()) as unknown as IMotorcycleModel | null;
  }

  static async findByNameInsensitive(name: string): Promise<IMotorcycleModel | null> {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (await MotorcycleModelModel.findOne({
      name: { $regex: new RegExp(`^${escaped}$`, "i") },
    })
      .lean()
      .exec()) as unknown as IMotorcycleModel | null;
  }

  static async create(data: Partial<IMotorcycleModel>): Promise<IMotorcycleModel> {
    const doc = await MotorcycleModelModel.create(data);
    return doc.toObject() as unknown as IMotorcycleModel;
  }

  static async updateById(id: string, data: Partial<IMotorcycleModel>): Promise<IMotorcycleModel | null> {
    return (await MotorcycleModelModel.findByIdAndUpdate(
      id,
      { $set: data },
      { new: true }
    )
      .lean()
      .exec()) as unknown as IMotorcycleModel | null;
  }

  static async upsertBySlug(
    slug: string,
    data: Partial<IMotorcycleModel>
  ): Promise<IMotorcycleModel | null> {
    return (await MotorcycleModelModel.findOneAndUpdate(
      { slug },
      { $set: data },
      { new: true, upsert: true }
    )
      .lean()
      .exec()) as unknown as IMotorcycleModel | null;
  }

  static async deleteById(id: string): Promise<boolean> {
    const res = await MotorcycleModelModel.findByIdAndDelete(id).exec();
    return Boolean(res);
  }

  static async findAllProductsWithModelFields(): Promise<any[]> {
    return (await ProductModel.find({ status: { $ne: "deleted" } })
      .select("_id name sku slug images basePrice specialPrice stockStatus status attributes variants configurableVariations categorySlugs")
      .lean()
      .exec()) as any[];
  }

  static async findProductsByIds(ids: string[]): Promise<any[]> {
    return (await ProductModel.find({ _id: { $in: ids } })
      .select("_id name sku attributes variants configurableVariations")
      .lean()
      .exec()) as any[];
  }

  static async saveProductModelFields(
    productId: string,
    update: {
      attributes?: Record<string, any>;
      variants?: any[];
      configurableVariations?: string;
    }
  ): Promise<void> {
    const $set: Record<string, any> = {};
    if (update.attributes !== undefined) $set.attributes = update.attributes;
    if (update.variants !== undefined) $set.variants = update.variants;
    if (update.configurableVariations !== undefined) $set.configurableVariations = update.configurableVariations;
    if (Object.keys($set).length === 0) return;
    await ProductModel.updateOne({ _id: productId }, { $set }).exec();
  }
}
