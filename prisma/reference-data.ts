/** Categories and skills that every environment needs. */
export const categories = [
  { name: "رقمي", slug: "digital", icon: "MonitorSmartphone", color: "bg-blue-100 text-blue-700" },
  {
    name: "تعليمي",
    slug: "education",
    icon: "GraduationCap",
    color: "bg-violet-100 text-violet-700",
  },
  { name: "ميداني", slug: "field", icon: "MapPinned", color: "bg-amber-100 text-amber-700" },
  {
    name: "فرص يومية",
    slug: "daily",
    icon: "BriefcaseBusiness",
    color: "bg-pink-100 text-pink-700",
  },
  { name: "عمل من البيت", slug: "remote", icon: "Home", color: "bg-emerald-100 text-emerald-700" },
];

/**
 * Every skill belongs to one category, so people browsing a category find providers by skill.
 * "remote" has no skills of its own: it matches providers who work online.
 */
export const skillsByCategory = {
  digital: [
    "تصميم جرافيك",
    "تصميم شعارات وهوية بصرية",
    "تصميم سوشيال ميديا",
    "تصميم واجهات UI UX",
    "برمجة",
    "تطوير مواقع",
    "تطوير تطبيقات موبايل",
    "تطوير ووردبريس",
    "تطوير متاجر إلكترونية",
    "إدارة قواعد بيانات",
    "تحليل بيانات",
    "إدخال بيانات",
    "Kobo Toolbox",
    "Excel",
    "Google Sheets",
    "Power BI",
    "إدارة مشاريع",
    "مساعد افتراضي",
    "خدمة عملاء",
    "كتابة محتوى",
    "تدقيق لغوي",
    "إدارة صفحات التواصل",
    "تسويق إلكتروني",
    "إعلانات ممولة",
    "تحسين محركات البحث SEO",
    "ترجمة",
    "مونتاج",
    "تعليق صوتي",
    "موشن جرافيك",
    "رسم رقمي",
    "طباعة وتنسيق ملفات",
    "إعداد عروض تقديمية",
    "محاسبة",
    "استشارات قانونية",
    "استشارات أعمال",
  ],
  education: [
    "تدريس",
    "تدريس رياضيات",
    "تدريس علوم",
    "تدريس لغة إنجليزية",
    "لغة إنجليزية",
    "لغة عربية",
    "لغة عبرية",
  ],
  field: [
    "صيانة جوالات",
    "صيانة حواسيب",
    "شبكات وإنترنت",
    "كهرباء",
    "سباكة",
    "نجارة",
    "دهان",
    "تبليط",
    "ألمنيوم",
    "حدادة",
    "طاقة شمسية",
    "تصوير",
    "تصوير منتجات",
    "تصوير فيديو",
    "بحث ميداني",
    "جمع بيانات",
    "تنظيم فعاليات",
    "تمريض منزلي",
  ],
  daily: [
    "توصيل ومشاوير",
    "تحميل وتنزيل",
    "عمالة يومية",
    "تنظيف",
    "طبخ منزلي",
    "خياطة",
    "تجميل وعناية",
    "رعاية أطفال",
  ],
} as const satisfies Record<string, readonly string[]>;

export const skills: readonly string[] = Object.values(skillsByCategory).flat();

/** The category slug a skill belongs to. */
export function skillCategorySlug(name: string) {
  return Object.entries(skillsByCategory).find(([, names]) =>
    (names as readonly string[]).includes(name),
  )?.[0];
}

export function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\u0600-\u06FFa-z0-9-]/g, "");
}
