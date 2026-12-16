export type RegionKey = "NORTH_GAZA" | "GAZA_CITY" | "CENTRAL" | "KHAN_YOUNIS" | "RAFAH" | "ONLINE";

export type WorkMode = "ONLINE" | "FIELD" | "BOTH";
export type JobStatus =
  | "PENDING_REVIEW"
  | "NEEDS_EDIT"
  | "OPEN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type Category = {
  id: string;
  name: string;
  slug: string;
  icon: string;
  description: string;
  color: string;
};

export type JobPost = {
  id: string;
  code?: string;
  title: string;
  description: string;
  categorySlug: string;
  categoryName: string;
  region: RegionKey;
  workMode: WorkMode;
  budget: string;
  isUrgent: boolean;
  status: JobStatus;
  postedAt: string;
  expiresAt?: string;
  authorName: string;
  authorType: string;
  whatsapp: string;
  skills: string[];
};

export type Review = {
  id: string;
  giverName: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type PortfolioItem = {
  id: string;
  title: string;
  imageUrl: string;
  description: string;
};

export type ProviderProfile = {
  id: string;
  name: string;
  title: string;
  bio: string;
  bioEn: string | null;
  avatarUrl: string;
  region: RegionKey;
  skills: string[];
  rating: number;
  reviewsCount: number;
  completedJobs: number;
  isTrusted: boolean;
  storePlan: "GAZA" | "MAJDAL" | "QUDS";
  whatsapp: string;
  portfolioUrls?: string[];
  /** "50–80 ₪ للساعة", or null when the provider gave no price. */
  priceLabel: string | null;
  priceUnit: "VISIT" | "HOUR" | "DAY" | "METER" | "PROJECT" | null;
  yearsExperience: number | null;
  /** Regions served besides `region`. */
  serviceAreas: RegionKey[];
  workingHoursLabel: string | null;
  portfolio: PortfolioItem[];
  reviews: Review[];
  /** Why a search ranked this provider: «يطابق: سباكة», «في خانيونس». Search results only. */
  matchReasons?: string[];
};
