"use server";

import { AuthError } from "next-auth";
import type { AccountType } from "@prisma/client";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { getAdminBasePath } from "@/lib/admin-path";
import { logAudit } from "@/lib/audit";
import { getLockoutMinutes, signIn, signOut } from "@/lib/auth";
import { sendEmailVerificationCode, sendPasswordResetCode } from "@/lib/email";
import { getClientIP } from "@/lib/getClientIdentifier";
import { isDatabaseConnectionError } from "@/lib/prisma";
import { rateLimiters } from "@/lib/rateLimit";
import { getPostLoginRedirect } from "@/lib/redirects";
import { sanitizeEmail, sanitizePhone, sanitizeStringArray, sanitizeText } from "@/lib/sanitize";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailInput,
} from "@/schemas/auth.schema";
import {
  createEmailVerificationCode,
  createPasswordResetCode,
  createUser,
  findUserByIdentifier,
  resendEmailVerificationCode,
  resetPassword,
  verifyEmailCode,
} from "@/services/auth.service";

const TOO_MANY_ATTEMPTS = "تم تجاوز عدد المحاولات المسموح. حاول لاحقاً";

export type ActionResult = {
  ok: boolean;
  message: string;
  accountType?: AccountType;
  redirectTo?: string;
};

export async function loginAction(input: LoginInput, callbackUrl?: string): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "بيانات الدخول غير صحيحة" };
  }

  const identifier = sanitizeText(parsed.data.identifier);

  try {
    // Limits and the password check live in `authorize`, which every login path goes through.
    await signIn("credentials", {
      identifier,
      password: parsed.data.password,
      redirect: false,
    });
  } catch (error) {
    if (!(error instanceof AuthError)) {
      throw error;
    }

    if (isAuthDatabaseError(error)) {
      return { ok: false, message: "تعذر الاتصال بالخدمة حالياً، حاول بعد قليل" };
    }

    const lockedMinutes = getLockoutMinutes(error);
    logAudit("LOGIN_FAILED", { metadata: { locked: Boolean(lockedMinutes) } });

    return {
      ok: false,
      message: lockedMinutes
        ? `محاولات دخول كثيرة. يمكنك المحاولة بعد ${lockedMinutes} دقيقة`
        : "بيانات الدخول غير صحيحة",
    };
  }

  const user = await findUserByIdentifier(identifier);
  logAudit("LOGIN", { userId: user?.id });

  return {
    ok: true,
    message: "تم تسجيل الدخول بنجاح",
    redirectTo: getPostLoginRedirect(
      callbackUrl,
      user?.role === "ADMIN" ? getAdminBasePath() : undefined,
    ),
  };
}

function isAuthDatabaseError(error: AuthError) {
  const possibleErrors = [error, error.cause, getNestedError(error.cause)];

  return possibleErrors.some((possibleError) => isDatabaseConnectionError(possibleError));
}

function getNestedError(cause: unknown) {
  if (typeof cause !== "object" || cause === null || !("err" in cause)) {
    return undefined;
  }

  return (cause as { err?: unknown }).err;
}

export async function registerAction(input: RegisterInput): Promise<ActionResult> {
  const parsed = registerSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "حدث خطأ، حاول مرة أخرى" };
  }

  const clean = sanitizeRegisterInput(parsed.data);
  const registerLimit = await rateLimiters.register(clean.email || clean.phone);

  if (!registerLimit.success || !(await isAuthAllowedForIp())) {
    return {
      ok: false,
      message: "تم تجاوز عدد محاولات إنشاء الحساب. حاول لاحقاً",
    };
  }

  try {
    const user = await createUser(clean);
    const userEmail = user.email ?? clean.email;
    const verification = await createEmailVerificationCode(user.id, userEmail);
    const emailResult = await sendEmailVerificationCode({
      to: userEmail,
      name: clean.name,
      code: verification.code,
    });
    logAudit("REGISTER", { userId: user.id, entityType: "User", entityId: user.id });

    return {
      ok: true,
      message: emailResult.sent
        ? "تم إنشاء الحساب وإرسال رمز التحقق إلى بريدك"
        : "تم إنشاء الحساب، لكن تعذر إرسال رمز التحقق. تأكد من إعدادات البريد ثم أعد الإرسال",
      redirectTo: `/auth/verify-email?email=${encodeURIComponent(clean.email)}&sent=${
        emailResult.sent ? "1" : "0"
      }`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "حدث خطأ، حاول مرة أخرى",
    };
  }

  return { ok: true, message: "تم إنشاء الحساب بنجاح" };
}

export async function logoutAction() {
  logAudit("LOGOUT");
  await signOut({ redirectTo: "/" });
}

function sanitizeRegisterInput(input: RegisterInput): RegisterInput {
  return {
    ...input,
    name: sanitizeText(input.name),
    email: sanitizeEmail(input.email),
    phone: sanitizePhone(input.phone),
    skills: sanitizeStringArray(input.skills, 10, 100),
  };
}

export async function forgotPasswordAction(input: ForgotPasswordInput): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "حدث خطأ، حاول مرة أخرى" };
  }

  const cleanIdentifier = sanitizeText(parsed.data.identifier);
  const resetLimit = await rateLimiters.passwordReset(cleanIdentifier);

  if (!resetLimit.success || !(await isAuthAllowedForIp())) {
    return { ok: false, message: TOO_MANY_ATTEMPTS };
  }

  // Runs after the response, so neither the answer nor its timing shows whether the account exists.
  after(async () => {
    try {
      const resetCode = await createPasswordResetCode(cleanIdentifier);

      if (!resetCode) {
        return;
      }

      const emailResult = await sendPasswordResetCode({
        to: resetCode.email,
        name: resetCode.name,
        code: resetCode.code,
      });

      if (!emailResult.sent) {
        console.error("Password reset email was not sent", emailResult.reason);
      }
    } catch (error) {
      console.error("Password reset request failed", error);
    }
  });

  const email = sanitizeEmail(cleanIdentifier);

  return {
    ok: true,
    message: "إذا كان الحساب موجوداً، سيصل رمز إعادة التعيين إلى بريده الإلكتروني خلال دقائق.",
    redirectTo: `/auth/reset-password${email ? `?email=${encodeURIComponent(email)}` : ""}`,
  };
}

export async function resetPasswordAction(input: ResetPasswordInput): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "حدث خطأ، حاول مرة أخرى" };
  }

  if (!(await isCodeAttemptAllowed(parsed.data.email))) {
    return { ok: false, message: TOO_MANY_ATTEMPTS };
  }

  try {
    await resetPassword({
      email: parsed.data.email,
      code: parsed.data.code,
      password: parsed.data.password,
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "حدث خطأ، حاول مرة أخرى",
    };
  }

  redirect("/auth/login?reset=success");
}

export async function verifyEmailAction(input: VerifyEmailInput): Promise<ActionResult> {
  const parsed = verifyEmailSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "رمز التحقق غير صحيح" };
  }

  if (!(await isCodeAttemptAllowed(parsed.data.email))) {
    return { ok: false, message: TOO_MANY_ATTEMPTS };
  }

  try {
    const userId = await verifyEmailCode(parsed.data);
    logAudit("EMAIL_VERIFIED", { userId, entityType: "User", entityId: userId });

    return {
      ok: true,
      message: "تم توثيق البريد الإلكتروني بنجاح",
      redirectTo: "/auth/login?verified=success",
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "رمز التحقق غير صحيح أو منتهي",
    };
  }
}

export async function resendEmailVerificationAction(email: string): Promise<ActionResult> {
  const parsedEmail = verifyEmailSchema.shape.email.safeParse(email);

  if (!parsedEmail.success) {
    return { ok: false, message: "البريد الإلكتروني غير صحيح" };
  }

  const limit = await rateLimiters.passwordReset(parsedEmail.data);

  if (!limit.success) {
    return {
      ok: false,
      message: "تم تجاوز عدد المحاولات المسموح. حاول لاحقاً",
    };
  }

  after(async () => {
    try {
      const verification = await resendEmailVerificationCode(parsedEmail.data);

      if (!verification) {
        return;
      }

      const emailResult = await sendEmailVerificationCode({
        to: parsedEmail.data,
        name: "مستخدم أرزاق",
        code: verification.code,
      });

      if (!emailResult.sent) {
        console.error("Verification email was not sent", emailResult.reason);
      }
    } catch (error) {
      console.error("Resending the verification code failed", error);
    }
  });

  return {
    ok: true,
    message: "إذا كان الحساب بحاجة إلى توثيق، سيصل رمز جديد إلى البريد خلال دقائق.",
  };
}

async function isAuthAllowedForIp() {
  return (await rateLimiters.authByIp(await getClientIP())).success;
}

async function isCodeAttemptAllowed(email: string) {
  const [byEmail, byIp] = await Promise.all([
    rateLimiters.codeAttempt(email),
    isAuthAllowedForIp(),
  ]);

  return byEmail.success && byIp;
}
