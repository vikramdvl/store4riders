export type ReviewStatus = "pending" | "approved" | "rejected";

export interface IReview {
  id?: string;
  _id?: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  city?: string;
  productId: string;
  productName?: string;
  productSlug?: string;
  rating: number;
  title?: string;
  comment: string;
  motorcycleModel?: string;
  helpfulVotes?: number;
  helpfulVoterIds?: string[];
  isVerified?: boolean;
  status?: ReviewStatus;
  adminReply?: string;
  repliedAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface IStoreReview {
  id?: string;
  _id?: string;
  author: string;
  rating: number;
  date: string;
  isoDate?: Date | string;
  text: string;
  link?: string;
  avatarUrl?: string;
  source?: "google" | "manual";
  externalId?: string;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
