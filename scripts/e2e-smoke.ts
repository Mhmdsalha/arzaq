import bcrypt from "bcryptjs";

import { approveJobPost } from "../src/services/admin.service";
import { approveListing } from "../src/services/admin-store.service";
import {
  completeJob,
  createJob,
  getJobById,
  getJobsWithFilters,
} from "../src/services/job.service";
import { createListing } from "../src/services/listing.service";
import { acceptOffer, createOffer, getJobOffers } from "../src/services/offer.service";
import {
  createOrder,
  getBuyerOrders,
  getReceivedOrders,
  updateOrderStatus,
} from "../src/services/order.service";
import { getProviderVerificationSummary } from "../src/services/provider-verification.service";
import { createReview } from "../src/services/review.service";
import {
  getNavigationSummaryFresh,
  getUserNotifications,
} from "../src/services/navigation.service";
import { getAvailablePaymentMethods } from "../src/lib/payment-details";
import { prisma } from "../src/lib/prisma";
import {
  approveStorePlanPaymentRequest,
  createStorePlanPaymentRequest,
  getAdminStorePlanPaymentRequests,
} from "../src/services/store-plan.service";
import {
  createPasswordResetCode,
  resetPassword,
  validatePassword,
} from "../src/services/auth.service";

const password = "Test@1234";

type StepResult = {
  name: string;
  ok: boolean;
  detail?: string;
};

const results: StepResult[] = [];

function record(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
}

async function main() {
  const runId = Date.now().toString().slice(-8);
  const passwordHash = await bcrypt.hash(password, 12);
  const category = await prisma.category.findFirst({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  if (!category) {
    throw new Error("لا توجد تصنيفات في قاعدة البيانات");
  }

  const admin = await createTestUser({
    kind: "admin",
    runId,
    role: "ADMIN",
    accountType: "CLIENT",
    passwordHash,
  });
  const client = await createTestUser({
    kind: "client",
    runId,
    role: "USER",
    accountType: "CLIENT",
    passwordHash,
  });
  const provider = await createTestUser({
    kind: "provider",
    runId,
    role: "USER",
    accountType: "PROVIDER",
    passwordHash,
  });

  record(
    "إنشاء حسابات الاختبار",
    Boolean(admin.id && client.id && provider.id),
    `${client.email} / ${provider.email}`,
  );

  const job = await createJob(
    {
      title: `طلب اختبار E2E ${runId}`,
      description:
        "هذا طلب اختبار آلي للتأكد من دورة النشر والمراجعة والعروض والقبول والتقييم داخل أرزاق.",
      categoryId: category.id,
      region: "GAZA_CITY",
      workMode: "ONLINE",
      budget: "100₪",
      duration: "يومان",
      isUrgent: false,
    },
    client.id,
  );

  const createdJob = await prisma.jobPost.findUnique({
    where: { id: job.id },
    select: { status: true },
  });
  record("نشر طلب كصاحب طلب", createdJob?.status === "PENDING_REVIEW", createdJob?.status);

  const adminSummaryAfterJob = await getNavigationSummaryFresh(admin.id);
  record(
    "إشعار الأدمن بطلب جديد",
    adminSummaryAfterJob.unreadCount > 0,
    `${adminSummaryAfterJob.unreadCount} غير مقروء`,
  );

  await approveJobPost(job.id);
  const approvedJob = await prisma.jobPost.findUnique({
    where: { id: job.id },
    select: { status: true },
  });
  record("موافقة الأدمن على الطلب", approvedJob?.status === "OPEN", approvedJob?.status);

  const clientSummaryAfterApproval = await getNavigationSummaryFresh(client.id);
  record(
    "إشعار العميل باعتماد الطلب",
    clientSummaryAfterApproval.unreadCount > 0,
    `${clientSummaryAfterApproval.unreadCount} غير مقروء`,
  );

  const publicJobsAfterApproval = await getJobsWithFilters({ q: runId, pageSize: 20 });
  record(
    "ظهور الطلب في صفحة الطلبات العامة بعد الاعتماد",
    publicJobsAfterApproval.items.some((item) => item.id === job.id),
  );

  const offer = await createOffer(
    {
      jobPostId: job.id,
      message: "أستطيع تنفيذ هذا الطلب بجودة عالية ضمن المدة المطلوبة.",
      priceMin: "90",
      priceMax: "",
      priceUnit: "PROJECT",
      duration: "يومان",
    },
    provider.id,
  );
  record("تقديم عرض من مقدم الخدمة", Boolean(offer.id), offer.id);

  const providerJobBeforeAccept = await getJobById(job.id, provider.id);
  record(
    "إخفاء واتساب صاحب الطلب قبل قبول العرض",
    providerJobBeforeAccept?.author.whatsapp === null,
  );

  const jobOffers = await getJobOffers(job.id, client.id);
  record(
    "ظهور العرض لصاحب الطلب",
    Boolean(jobOffers?.offers.some((item) => item.id === offer.id)),
    `${jobOffers?.offers.length ?? 0} عروض`,
  );

  await acceptOffer(offer.id, client.id);
  const acceptedState = await prisma.offer.findUnique({
    where: { id: offer.id },
    select: { status: true, jobPost: { select: { status: true } } },
  });
  record(
    "قبول العرض وإغلاق الطلب",
    acceptedState?.status === "ACCEPTED" && acceptedState.jobPost.status === "IN_PROGRESS",
    `${acceptedState?.status}/${acceptedState?.jobPost.status}`,
  );

  const providerJobAfterAccept = await getJobById(job.id, provider.id);
  const guestJobAfterAccept = await getJobById(job.id);
  record(
    "إظهار واتساب صاحب الطلب للمقدم المقبول فقط",
    providerJobAfterAccept?.author.whatsapp === "+970599000000" && guestJobAfterAccept === null,
  );

  const providerSummaryAfterAccept = await getNavigationSummaryFresh(provider.id);
  record(
    "إشعار مقدم الخدمة بقبول العرض",
    providerSummaryAfterAccept.unreadCount > 0,
    `${providerSummaryAfterAccept.unreadCount} غير مقروء`,
  );

  const publicJobsAfterAccept = await getJobsWithFilters({ q: runId, pageSize: 20 });
  record(
    "اختفاء الطلب المغلق من صفحة الطلبات العامة",
    !publicJobsAfterAccept.items.some((item) => item.id === job.id),
  );

  let earlyReviewBlocked = false;
  try {
    await createReview({ receiverId: provider.id, jobPostId: job.id, rating: 5 }, client.id);
  } catch {
    earlyReviewBlocked = true;
  }
  record("منع التقييم قبل تأكيد الإنجاز", earlyReviewBlocked);

  await completeJob(job.id, client.id);
  const completedJob = await prisma.jobPost.findUnique({
    where: { id: job.id },
    select: { status: true, completedAt: true },
  });
  record(
    "تأكيد صاحب الطلب إنجاز العمل",
    completedJob?.status === "COMPLETED" && completedJob.completedAt !== null,
    completedJob?.status,
  );

  const review = await createReview(
    {
      receiverId: provider.id,
      jobPostId: job.id,
      rating: 5,
      comment: "تجربة ممتازة ضمن اختبار E2E.",
    },
    client.id,
  );
  record("تقييم مقدم الخدمة", Boolean(review.id), review.id);

  const providerProfile = await prisma.profile.findUnique({
    where: { userId: provider.id },
    select: { avgRating: true, totalReviews: true },
  });
  record(
    "تحديث متوسط التقييم",
    providerProfile?.avgRating === 5 && providerProfile.totalReviews >= 1,
    `${providerProfile?.avgRating}/${providerProfile?.totalReviews}`,
  );

  let duplicateReviewBlocked = false;
  try {
    await createReview(
      {
        receiverId: provider.id,
        jobPostId: job.id,
        rating: 4,
        comment: "محاولة تكرار يجب رفضها.",
      },
      client.id,
    );
  } catch {
    duplicateReviewBlocked = true;
  }
  record("منع تكرار التقييم لنفس الطلب", duplicateReviewBlocked);

  const verificationSummary = await getProviderVerificationSummary(provider.id);
  record(
    "حساب تقدم التوثيق الرسمي",
    verificationSummary.acceptedOffers >= 1 && verificationSummary.remainingOffers === 4,
    `${verificationSummary.acceptedOffers}/5`,
  );

  const listing = await createListing(
    {
      title: `خدمة متجر اختبار E2E ${runId}`,
      description:
        "خدمة جاهزة ضمن اختبار المتجر للتأكد من المراجعة والشراء وتحديث حالة الطلب بشكل كامل.",
      type: "SERVICE",
      categoryId: category.id,
      region: "GAZA_CITY",
      price: 25,
      priceLabel: "سعر ثابت",
      deliveryMethod: "ONLINE",
      deliveryTime: "خلال 24 ساعة",
      quantity: null,
      images: [],
      tags: ["اختبار", "متجر"],
    },
    provider.id,
  );
  const listingAfterCreate = await prisma.listing.findUnique({
    where: { id: listing.id },
    select: { status: true },
  });
  record(
    "إنشاء عنصر متجر قيد المراجعة",
    listingAfterCreate?.status === "PENDING_REVIEW",
    listingAfterCreate?.status,
  );

  await approveListing(listing.id);
  const listingAfterApproval = await prisma.listing.findUnique({
    where: { id: listing.id },
    select: { status: true },
  });
  record("موافقة الأدمن على عنصر المتجر", listingAfterApproval?.status === "ACTIVE");

  const storeOrder = await createOrder(
    {
      listingId: listing.id,
      quantity: 1,
      note: "أحتاج تنفيذ الخدمة ضمن اختبار الطلب الكامل للمتجر.",
      contactMethod: "PLATFORM",
      address: "",
    },
    client.id,
  );
  record("إرسال طلب متجر من العميل", Boolean(storeOrder.id), storeOrder.id);

  const receivedOrders = await getReceivedOrders(provider.id);
  record(
    "ظهور الطلب داخل لوحة تحكم المتجر للبائع",
    receivedOrders.some((item) => item.id === storeOrder.id),
    `${receivedOrders.length} طلبات واردة`,
  );

  await updateOrderStatus(storeOrder.id, "CONFIRMED", provider.id);
  await updateOrderStatus(storeOrder.id, "IN_PROGRESS", provider.id);
  await updateOrderStatus(storeOrder.id, "COMPLETED", provider.id);
  const buyerOrders = await getBuyerOrders(client.id);
  record(
    "تحديث طلب المتجر حتى الاكتمال",
    buyerOrders.some((item) => item.id === storeOrder.id && item.status === "COMPLETED"),
  );

  const [payment] = getAvailablePaymentMethods();
  if (!payment) {
    throw new Error("اضبط طريقة دفع واحدة على الأقل، مثل PAYMENT_PAYPAL_EMAIL، قبل هذا الاختبار");
  }

  const planPayment = await createStorePlanPaymentRequest(provider.id, {
    targetPlan: "MAJDAL",
    method: payment.method,
    proofKey: `payment-proofs/${provider.id}/00000000-0000-4000-8000-000000000000.png`,
    payerName: "مقدم خدمة اختبار E2E",
    reference: `E2E-${runId}`,
    note: "طلب دفع ضمن اختبار E2E.",
  });
  const adminPayments = await getAdminStorePlanPaymentRequests({ requestId: planPayment.id });
  record(
    "وصول طلب دفع الباقة إلى لوحة الأدمن",
    adminPayments.requests.some((item) => item.id === planPayment.id && item.status === "PENDING"),
  );

  await approveStorePlanPaymentRequest(planPayment.id, "تمت الموافقة ضمن اختبار E2E");
  const providerPlan = await prisma.user.findUnique({
    where: { id: provider.id },
    select: { storePlan: true, storePlanExpiresAt: true },
  });
  record(
    "تفعيل باقة المتجر بعد موافقة الأدمن",
    providerPlan?.storePlan === "MAJDAL" && providerPlan.storePlanExpiresAt !== null,
  );

  const providerNotifications = await getUserNotifications(provider.id, "all");
  record(
    "تخزين إشعارات مقدم الخدمة",
    providerNotifications.totalCount >= 2,
    `${providerNotifications.totalCount} إشعارات`,
  );

  const clientEmail = client.email;
  if (!clientEmail) {
    record("إنشاء رمز إعادة تعيين كلمة المرور", false);
  } else {
    const resetCode = await createPasswordResetCode(clientEmail);
    if (!resetCode) {
      record("إنشاء رمز إعادة تعيين كلمة المرور", false);
    } else {
      const newPassword = "Changed@1234";
      await resetPassword({
        email: clientEmail,
        code: resetCode.code,
        password: newPassword,
      });
      const updatedClient = await prisma.user.findUnique({
        where: { id: client.id },
        select: { passwordHash: true },
      });
      record(
        "إعادة تعيين كلمة المرور عبر رمز البريد",
        Boolean(updatedClient && (await validatePassword(newPassword, updatedClient.passwordHash))),
      );
    }
  }

  const failed = results.filter((item) => !item.ok);

  console.log("\nE2E credentials:");
  console.log(
    JSON.stringify(
      {
        password,
        admin: { email: admin.email, phone: admin.phone },
        client: { email: client.email, phone: client.phone },
        provider: { email: provider.email, phone: provider.phone },
      },
      null,
      2,
    ),
  );

  if (failed.length > 0) {
    throw new Error(`E2E failed: ${failed.map((item) => item.name).join(", ")}`);
  }
}

async function createTestUser({
  kind,
  runId,
  role,
  accountType,
  passwordHash,
}: {
  kind: "admin" | "client" | "provider";
  runId: string;
  role: "USER" | "ADMIN";
  accountType: "CLIENT" | "PROVIDER";
  passwordHash: string;
}) {
  const email = `e2e.${kind}.${runId}@arzaq.test`;
  const phoneSuffix = kind === "admin" ? "1" : kind === "client" ? "2" : "3";
  const phone = `059${runId.slice(-6)}${phoneSuffix}`;

  return prisma.user.create({
    data: {
      name:
        kind === "admin"
          ? "أدمن اختبار E2E"
          : kind === "client"
            ? "عميل اختبار E2E"
            : "مقدم خدمة اختبار E2E",
      email,
      phone,
      passwordHash,
      role,
      accountType,
      isVerified: true,
      profile: {
        create: {
          region: "GAZA_CITY",
          bio: kind === "provider" ? "مقدم خدمة لاختبار السيناريو الكامل." : "حساب اختبار.",
          whatsapp: "+970599000000",
          showWhatsapp: kind === "provider",
          isTrusted: kind === "provider",
        },
      },
    },
    select: {
      id: true,
      email: true,
      phone: true,
    },
  });
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
