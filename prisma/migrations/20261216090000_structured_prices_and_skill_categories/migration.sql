-- CreateEnum
CREATE TYPE "PriceUnit" AS ENUM ('VISIT', 'HOUR', 'DAY', 'METER', 'PROJECT');

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "priceMax" DECIMAL(10,2),
ADD COLUMN     "priceMin" DECIMAL(10,2),
ADD COLUMN     "priceUnit" "PriceUnit";

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "respondedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "priceMax" DECIMAL(10,2),
ADD COLUMN     "priceMin" DECIMAL(10,2),
ADD COLUMN     "priceUnit" "PriceUnit",
ADD COLUMN     "serviceAreas" "Region"[] DEFAULT ARRAY[]::"Region"[],
ADD COLUMN     "workingHours" JSONB,
ADD COLUMN     "yearsExperience" INTEGER;

-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "categoryId" TEXT;

-- CreateIndex
CREATE INDEX "Skill_categoryId_idx" ON "Skill"("categoryId");

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Link existing skills to their category. Same mapping as prisma/reference-data.ts.
UPDATE "Skill" SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'digital')
WHERE "name" IN ('تصميم جرافيك', 'تصميم شعارات وهوية بصرية', 'تصميم سوشيال ميديا', 'تصميم واجهات UI UX', 'برمجة', 'تطوير مواقع', 'تطوير تطبيقات موبايل', 'تطوير ووردبريس', 'تطوير متاجر إلكترونية', 'إدارة قواعد بيانات', 'تحليل بيانات', 'إدخال بيانات', 'Kobo Toolbox', 'Excel', 'Google Sheets', 'Power BI', 'إدارة مشاريع', 'مساعد افتراضي', 'خدمة عملاء', 'كتابة محتوى', 'تدقيق لغوي', 'إدارة صفحات التواصل', 'تسويق إلكتروني', 'إعلانات ممولة', 'تحسين محركات البحث SEO', 'ترجمة', 'مونتاج', 'تعليق صوتي', 'موشن جرافيك', 'رسم رقمي', 'طباعة وتنسيق ملفات', 'إعداد عروض تقديمية', 'محاسبة', 'استشارات قانونية', 'استشارات أعمال');
UPDATE "Skill" SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'education')
WHERE "name" IN ('تدريس', 'تدريس رياضيات', 'تدريس علوم', 'تدريس لغة إنجليزية', 'لغة إنجليزية', 'لغة عربية', 'لغة عبرية');
UPDATE "Skill" SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'field')
WHERE "name" IN ('صيانة جوالات', 'صيانة حواسيب', 'شبكات وإنترنت', 'كهرباء', 'سباكة', 'نجارة', 'دهان', 'تبليط', 'ألمنيوم', 'حدادة', 'طاقة شمسية', 'تصوير', 'تصوير منتجات', 'تصوير فيديو', 'بحث ميداني', 'جمع بيانات', 'تنظيم فعاليات', 'تمريض منزلي');
UPDATE "Skill" SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'daily')
WHERE "name" IN ('توصيل ومشاوير', 'تحميل وتنزيل', 'عمالة يومية', 'تنظيف', 'طبخ منزلي', 'خياطة', 'تجميل وعناية', 'رعاية أطفال');

-- Prices are never negative, a range never runs backwards, and the three fields go together.
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_price_check" CHECK (
  ("priceMin" IS NULL AND "priceMax" IS NULL AND "priceUnit" IS NULL)
  OR ("priceMin" IS NOT NULL AND "priceMax" IS NOT NULL AND "priceUnit" IS NOT NULL
      AND "priceMin" >= 0 AND "priceMax" >= "priceMin")
);
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_price_check" CHECK (
  ("priceMin" IS NULL AND "priceMax" IS NULL AND "priceUnit" IS NULL)
  OR ("priceMin" IS NOT NULL AND "priceMax" IS NOT NULL AND "priceUnit" IS NOT NULL
      AND "priceMin" >= 0 AND "priceMax" >= "priceMin")
);
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_yearsExperience_check"
  CHECK ("yearsExperience" IS NULL OR "yearsExperience" BETWEEN 0 AND 70);
