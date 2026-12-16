/**
 * Profile completeness out of 100, computed from the saved profile. Never from an AI model:
 * the same profile always gets the same score.
 */

export type ScoredProfile = {
  title: string;
  bio: string;
  yearsExperience: string;
  priceMin: string;
  priceUnit: string;
  serviceAreas: readonly string[];
  workMode: string;
  portfolioUrls: readonly string[];
  skillIds: readonly string[];
  workingDays: readonly number[];
  avatarUrl: string;
};

export type ScorePart = {
  key: "description" | "price" | "area" | "portfolio" | "skills" | "hours" | "photo";
  label: string;
  points: number;
  max: number;
  /** A short question for what is missing, with the form field that answers it. */
  question?: { text: string; fieldId: string };
};

export const GOOD_BIO_LENGTH = 120;

export function scoreProfile(profile: ScoredProfile) {
  const bioLength = profile.bio.trim().length;
  const portfolio = profile.portfolioUrls.filter((url) => url.trim()).length;
  const skills = profile.skillIds.length;

  const parts: ScorePart[] = [
    {
      key: "description",
      label: "العنوان والنبذة والخبرة",
      max: 25,
      points:
        (profile.title.trim() ? 5 : 0) +
        (bioLength >= GOOD_BIO_LENGTH ? 15 : bioLength >= 40 ? 8 : 0) +
        (profile.yearsExperience !== "" ? 5 : 0),
      question: !profile.title.trim()
        ? { text: "ما عنوانك المهني؟ مثلاً: فني كهرباء منازل", fieldId: "title" }
        : profile.yearsExperience === ""
          ? { text: "كم سنة خبرة عندك؟", fieldId: "yearsExperience" }
          : bioLength < GOOD_BIO_LENGTH
            ? { text: "ما الخدمات التي تقدمها بالتفصيل؟", fieldId: "bio" }
            : undefined,
    },
    {
      key: "price",
      label: "السعر",
      max: 20,
      points: profile.priceMin !== "" && profile.priceUnit !== "" ? 20 : 0,
      question: { text: "من كم يبدأ سعرك؟ وبأي وحدة: زيارة، ساعة، متر...", fieldId: "priceMin" },
    },
    {
      key: "area",
      label: "مناطق العمل",
      max: 15,
      // The home region is required, so it earns the first 10 points on its own.
      points: 10 + (profile.serviceAreas.length > 0 || profile.workMode === "ONLINE" ? 5 : 0),
      question: { text: "هل تعمل في مناطق أخرى غير منطقتك؟", fieldId: "serviceAreas" },
    },
    {
      key: "portfolio",
      label: "روابط الأعمال",
      max: 15,
      points: portfolio >= 2 ? 15 : portfolio === 1 ? 8 : 0,
      question: { text: "أضف رابطاً لأعمال سابقة: صور، فيسبوك، بيهانس...", fieldId: "portfolio" },
    },
    {
      key: "skills",
      label: "المهارات",
      max: 10,
      points: skills >= 3 ? 10 : skills >= 1 ? 5 : 0,
      question: { text: "ما المهارات التي تتقنها؟ اختر 3 على الأقل", fieldId: "skills-search" },
    },
    {
      key: "hours",
      label: "أيام وساعات العمل",
      max: 10,
      points: profile.workingDays.length > 0 ? 10 : 0,
      question: { text: "ما أيام وساعات عملك؟", fieldId: "workingDays" },
    },
    {
      key: "photo",
      label: "الصورة الشخصية",
      max: 5,
      points: profile.avatarUrl.trim() ? 5 : 0,
      question: { text: "أضف صورة شخصية واضحة", fieldId: "avatar" },
    },
  ];

  for (const part of parts) {
    if (part.points >= part.max) {
      delete part.question;
    }
  }

  return {
    score: parts.reduce((total, part) => total + part.points, 0),
    parts,
    questions: parts.flatMap((part) => (part.question ? [part.question] : [])),
  };
}
