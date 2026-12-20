import { redirect } from "next/navigation";

import { ProfileForm } from "@/components/profile/profile-form";
import { ProfileImprover } from "@/components/profile/profile-improver";
import { ProviderVerificationCard } from "@/components/profile/provider-verification-card";
import { isAiFeatureEnabled } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { auth } from "@/lib/auth";
import { scoreProfile } from "@/lib/profile-score";
import { getPendingSuggestion } from "@/services/ai-suggestion.service";
import { profileTextSchema } from "@/services/ai/profile-improver";
import { getProfileByUserId } from "@/services/profile.service";
import { getProviderVerificationSummary } from "@/services/provider-verification.service";

export const metadata = {
  title: "بروفايلي",
};

export default async function DashboardProfilePage() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/auth/login");
  }

  const [data, verificationSummary] = await Promise.all([
    getProfileByUserId(session.user.id),
    getProviderVerificationSummary(session.user.id),
  ]);

  if (!data) {
    redirect("/auth/login");
  }

  const isProvider = data.profile.accountType === "PROVIDER";
  const aiEnabled = isProvider && isAiFeatureEnabled("PROFILE_IMPROVER", await currentAiSettings());
  const pending = aiEnabled
    ? await getPendingSuggestion(session.user.id, "PROFILE_IMPROVER")
    : null;
  const pendingText = pending ? profileTextSchema.safeParse(pending.output) : null;
  const { score, parts } = scoreProfile(data.profile);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-primary-dark">إدارة البروفايل</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-950">بروفايلي</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          حدّث بياناتك ومهاراتك وروابط أعمالك حتى يظهر ملفك بثقة أكبر عند التقديم على الطلبات.
        </p>
      </div>

      <ProviderVerificationCard summary={verificationSummary} />

      {isProvider ? (
        <ProfileImprover
          score={score}
          parts={parts}
          aiEnabled={aiEnabled}
          current={{ title: data.profile.title, bio: data.profile.bio, bioEn: data.profile.bioEn }}
          pending={
            pending && pendingText?.success ? { id: pending.id, text: pendingText.data } : null
          }
        />
      ) : null}

      {/* A new key resets the form after an AI text is saved to the profile. */}
      <ProfileForm
        key={`${data.profile.title}|${data.profile.bio}|${data.profile.bioEn}`}
        data={data}
      />
    </div>
  );
}
