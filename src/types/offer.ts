import type { JobStatus, OfferStatus, PriceUnit, Region, WorkMode } from "@prisma/client";

/** Form values: empty strings mean "not given". */
export type OfferFormDefaults = {
  message: string;
  priceMin: string;
  priceMax: string;
  priceUnit: PriceUnit | "";
  duration: string;
};

export type UserOfferItem = {
  id: string;
  message: string;
  /** Ready to show: the structured range, an older free-text price, or "حسب الاتفاق". */
  price: string;
  priceForm: Pick<OfferFormDefaults, "priceMin" | "priceMax" | "priceUnit">;
  duration: string;
  status: OfferStatus;
  createdAt: Date;
  job: {
    id: string;
    title: string;
    ownerId: string;
    categoryName: string;
    region: Region;
    workMode: WorkMode;
    status: JobStatus;
    ownerWhatsapp: string | null;
  };
  reviewedByCurrentUser: boolean;
};

export type ReceivedOfferItem = {
  id: string;
  message: string;
  price: string;
  duration: string;
  status: OfferStatus;
  createdAt: Date;
  provider: {
    id: string;
    name: string;
    avatarUrl: string | null;
    region: Region | null;
    avgRating: number;
    totalReviews: number;
    isTrusted: boolean;
    whatsapp: string | null;
  };
  reviewedByCurrentUser: boolean;
};

export type JobOffersData = {
  job: {
    id: string;
    title: string;
    status: JobStatus;
    offersCount: number;
  };
  offers: ReceivedOfferItem[];
};

export type PaginatedOffers<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
