import { expect, test, type Browser, type Page } from "@playwright/test";

import { PASSWORD, accounts } from "./support/env";
import { waitForCode } from "./support/mail-server";

// One story, in order: a new client signs up, posts a job, gets an offer and accepts it,
// then buys from the store and the seller confirms.
test.describe.configure({ mode: "serial" });

const client = {
  name: "عميل جديد",
  email: `client-${Date.now()}@e2e.test`,
  phone: `059${String(Date.now()).slice(-7)}`,
};
const jobTitle = "تصميم شعار لمحل حلويات في غزة";
let jobUrl = "";

async function logIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("/auth/login");
  await page.locator("#identifier").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/auth/"));

  return page;
}

async function closeContext(page: Page) {
  await page.context().close();
}

test("a new client signs up and verifies the email", async ({ page }) => {
  await page.goto("/auth/register");
  await page.getByRole("button", { name: /صاحب طلب/ }).click();
  await page.getByRole("button", { name: "متابعة" }).click();

  await page.locator("#name").fill(client.name);
  await page.locator("#email").fill(client.email);
  await page.locator("#phone").fill(client.phone);
  await page.locator("#region").selectOption("GAZA_CITY");
  await page.locator("#password").fill(PASSWORD);
  await page.locator("#confirmPassword").fill(PASSWORD);
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();

  await page.waitForURL(/\/auth\/verify-email/);
  await page.locator("#code").fill(await waitForCode(client.email));
  await page.getByRole("button", { name: "توثيق البريد" }).click();
  await page.waitForURL(/\/auth\/login/);
});

test("the client posts a job and an admin approves it", async ({ browser }) => {
  const page = await logIn(browser, client.email);

  await page.goto("/dashboard/jobs/new");
  await page.locator("#title").fill(jobTitle);
  await page
    .locator("#description")
    .fill("أحتاج شعاراً بسيطاً بالعربي والإنجليزي لمحل حلويات صغير، مع ملف بصيغة PNG و SVG.");
  await page.locator("#categoryId").selectOption({ label: "رقمي" });
  await page.locator("#region").selectOption("GAZA_CITY");
  await page.locator("#workMode").selectOption("ONLINE");
  await page.locator("#budget").fill("100₪");
  await page.getByRole("button", { name: "نشر الطلب" }).click();
  await page.waitForURL(/\/dashboard\/jobs$/);
  await expect(page.getByText(jobTitle).first()).toBeVisible();
  await closeContext(page);

  const admin = await logIn(browser, accounts.admin.email);
  await admin.goto("/admin/jobs");
  await admin
    .getByRole("article")
    .filter({ hasText: jobTitle })
    .getByRole("link", { name: "مراجعة الطلب" })
    .click();
  await admin.waitForURL(/\/admin\/jobs\/[^/]+$/);
  await admin.getByRole("button", { name: "اعتماد الطلب ونشره" }).click();
  await expect(admin.getByRole("button", { name: "اعتماد الطلب ونشره" })).toBeHidden();
  await closeContext(admin);
});

test("a provider finds the job and sends an offer", async ({ browser }) => {
  const page = await logIn(browser, accounts.provider.email);

  await page.goto("/jobs");
  await page
    .getByRole("link", { name: new RegExp(jobTitle) })
    .first()
    .click();
  await page.waitForURL(/\/jobs\/[^/]+$/);
  jobUrl = page.url();

  await page
    .getByLabel("رسالة العرض")
    .fill("مرحباً، أصمم شعارات منذ سنوات، وأسلمك ثلاث أفكار أولية خلال يومين.");
  await page.getByLabel("من", { exact: true }).fill("90");
  await page.getByLabel("إلى (اختياري)").fill("120");
  await page.getByLabel("الوحدة").selectOption("PROJECT");
  await page.getByLabel("مدة التسليم").fill("3 أيام");
  await page.getByRole("button", { name: "إرسال العرض" }).click();
  await expect(page.getByText(/تم إرسال عرضك|تم تقديم عرضك/).first()).toBeVisible();
  await closeContext(page);
});

test("the client accepts the offer", async ({ browser }) => {
  const page = await logIn(browser, client.email);
  const jobId = new URL(jobUrl).pathname.split("/").pop();

  await page.goto(`/dashboard/jobs/${jobId}/offers`);
  await expect(page.getByText(accounts.provider.name).first()).toBeVisible();
  await expect(page.getByText(/90–120.*₪ للمشروع/).first()).toBeVisible();
  await page.getByRole("button", { name: "قبول العرض" }).first().click();
  await page.getByRole("button", { name: "تأكيد القبول" }).click();
  await expect(page.getByText(/مقبول|تم قبول/).first()).toBeVisible();
  await closeContext(page);
});

test("the client orders from the store and the seller confirms", async ({ browser }) => {
  const page = await logIn(browser, client.email);

  await page.goto("/store");
  await page
    .getByRole("link", { name: /صابون زيت زيتون بلدي/ })
    .first()
    .click();
  await page.waitForURL(/\/store\/[^/]+$/);
  await page.getByRole("button", { name: "اطلب عبر المنصة" }).click();
  await page.getByRole("button", { name: "زيادة الكمية" }).click();
  await page.getByRole("button", { name: "إرسال الطلب" }).click();
  await expect(page.getByText(/تم إرسال الطلب|تم إرسال طلبك/).first()).toBeVisible();
  await closeContext(page);

  const seller = await logIn(browser, accounts.seller.email);
  await seller.goto("/dashboard/orders/received");
  await expect(seller.getByText("صابون زيت زيتون بلدي").first()).toBeVisible();
  await seller.getByRole("button", { name: "تأكيد الطلب" }).first().click();
  await expect(seller.getByRole("button", { name: "تأكيد الطلب" })).toHaveCount(0);
  await expect(seller.getByText("مؤكد").first()).toBeVisible();
  await closeContext(seller);
});
