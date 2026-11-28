import { SubscriberModel, ISubscriber } from "./subscriber.model";

export class NewsletterRepository {
  static async findByEmail(email: string): Promise<any | null> {
    return SubscriberModel.findOne({ email: email.toLowerCase().trim() }).lean().exec();
  }

  static async upsertSubscriber(
    email: string,
    source: string = "footer",
    name?: string
  ): Promise<{ subscriber: any; isNew: boolean }> {
    const normalizedEmail = email.toLowerCase().trim();
    const existing = await SubscriberModel.findOne({ email: normalizedEmail });

    if (existing) {
      const wasActive = existing.isActive;
      existing.isActive = true;
      existing.unsubscribedAt = undefined;
      if (source) existing.source = source;
      if (name) existing.name = name;
      await existing.save();
      return { subscriber: existing.toObject(), isNew: !wasActive };
    }

    const created = await SubscriberModel.create({
      email: normalizedEmail,
      source: source || "footer",
      name,
      isActive: true,
      subscribedAt: new Date(),
    });

    return { subscriber: created.toObject(), isNew: true };
  }

  static async unsubscribe(email: string): Promise<any | null> {
    return SubscriberModel.findOneAndUpdate(
      { email: email.toLowerCase().trim() },
      { $set: { isActive: false, unsubscribedAt: new Date() } },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async getSubscribers(page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;
    const [subscribers, total] = await Promise.all([
      SubscriberModel.find({ isActive: true })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      SubscriberModel.countDocuments({ isActive: true }),
    ]);

    return { subscribers, total, page, limit };
  }
}
