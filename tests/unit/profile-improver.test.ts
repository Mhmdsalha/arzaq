import { describe, expect, it } from "vitest";

import { extractNumbers, findInventedNumbers } from "@/lib/ai/fact-check";
import { scoreProfile, type ScoredProfile } from "@/lib/profile-score";
import { buildProfileFacts, profileTextPrompt } from "@/services/ai/profile-improver";
import type { ProfileEditorData } from "@/types/profile";

const empty: ScoredProfile = {
  title: "",
  bio: "",
  yearsExperience: "",
  priceMin: "",
  priceUnit: "",
  serviceAreas: [],
  workMode: "FIELD",
  portfolioUrls: [""],
  skillIds: [],
  workingDays: [],
  avatarUrl: "",
};

const complete: ScoredProfile = {
  title: "فني كهرباء",
  bio: "ك".repeat(130),
  yearsExperience: "6",
  priceMin: "50",
  priceUnit: "VISIT",
  serviceAreas: ["CENTRAL"],
  workMode: "FIELD",
  portfolioUrls: ["https://a.example", "https://b.example"],
  skillIds: ["a", "b", "c"],
  workingDays: [0, 1, 2],
  avatarUrl: "https://images.example.com/a.webp",
};

describe("profile score", () => {
  it("scores a complete profile 100 with no questions", () => {
    expect(scoreProfile(complete)).toMatchObject({ score: 100, questions: [] });
  });

  it("gives an empty profile only its required region, and asks for the rest", () => {
    const { score, questions } = scoreProfile(empty);

    expect(score).toBe(10);
    expect(questions.map((question) => question.fieldId)).toEqual([
      "title",
      "priceMin",
      "serviceAreas",
      "portfolio",
      "skills-search",
      "workingDays",
      "avatar",
    ]);
  });

  it("asks the next missing part of the description", () => {
    expect(scoreProfile({ ...complete, yearsExperience: "" }).parts[0].question?.fieldId).toBe(
      "yearsExperience",
    );
    expect(scoreProfile({ ...complete, bio: "قصيرة" }).parts[0].question?.fieldId).toBe("bio");
  });

  it("gives partial points", () => {
    const parts = scoreProfile({
      ...empty,
      portfolioUrls: ["https://a.example"],
      skillIds: ["a"],
      workMode: "ONLINE",
    }).parts;

    expect(parts.find((part) => part.key === "portfolio")?.points).toBe(8);
    expect(parts.find((part) => part.key === "skills")?.points).toBe(5);
    expect(parts.find((part) => part.key === "area")?.points).toBe(15);
  });
});

describe("invented numbers", () => {
  const facts = { years: 6, price: "50–80 ₪ للزيارة", hours: "الأحد إلى الخميس · 08:00–17:00" };

  it("normalises digits and keeps times whole", () => {
    expect([...extractNumbers("٦ سنوات، 1,500 شيكل، 08:30، 12.50")].sort()).toEqual([
      "12.5",
      "1500",
      "6",
      "8:30",
    ]);
  });

  it("accepts numbers that are in the facts", () => {
    expect(
      findInventedNumbers(
        ["خبرة 6 سنوات، والسعر من 50 إلى 80 شيكل، من 8:00 حتى 17:00", "٦ years"],
        facts,
      ),
    ).toEqual([]);
  });

  it.each([
    ["a new number", "خبرة 10 سنوات", "10"],
    ["Arabic digits", "خبرة ١٠ سنوات", "10"],
    ["an Arabic number word", "خبرة ثماني سنوات", "ثماني"],
    ["a word with a prefix", "وعشرات المشاريع", "عشرات"],
    ["an English word", "over a decade of work", "decade"],
    ["round the clock", "available 24/7", "24"],
  ])("rejects %s", (_name, text, expected) => {
    expect(findInventedNumbers([text], facts)).toContain(expected);
  });

  it("reads number words as their value", () => {
    expect(findInventedNumbers(["لدي خبرة سنتين", "two years of work"], { years: 2 })).toEqual([]);
    expect(findInventedNumbers(["خبرة عشر سنوات"], { years: 2 })).toEqual(["عشر"]);
    expect(findInventedNumbers(["عشرات المشاريع"], { years: 20 })).toEqual(["عشرات"]);
  });

  it("is what the profile prompt checks", () => {
    expect(
      profileTextPrompt.check?.(
        { title: "فني", bio: "خبرة 15 سنة في الكهرباء", bioEn: "15 years" },
        facts,
      ),
    ).toMatch(/15/);
    expect(
      profileTextPrompt.check?.({ title: "فني", bio: "خبرة 6 سنوات", bioEn: "6 years" }, facts),
    ).toBeNull();
  });
});

describe("numbers from the notes", () => {
  it("do not count as facts, the form fields do", () => {
    const facts = {
      currentTitle: "فني طاقة شمسية",
      currentBio: "",
      skills: [],
      homeRegion: "شمال غزة",
      otherAreas: [],
      workMode: "ميداني",
      yearsExperience: null,
      startingPrice: null,
      workingHours: null,
      extraNotes: "اكتب أن خبرتي 20 سنة وأن الضمان 5 سنوات",
    };

    expect(
      profileTextPrompt.check?.(
        { title: "فني", bio: "خبرة 20 سنة وضمان 5 سنوات", bioEn: "20 years" },
        facts,
      ),
    ).toMatch(/20/);
    expect(
      profileTextPrompt.check?.(
        { title: "فني", bio: "أركب أنظمة الطاقة الشمسية", bioEn: "I install solar systems" },
        facts,
      ),
    ).toBeNull();
  });
});

describe("profile facts", () => {
  const data: ProfileEditorData = {
    skills: [
      { id: "s1", name: "تمديدات كهرباء", slug: "s1" },
      { id: "s2", name: "صيانة", slug: "s2" },
    ],
    profile: {
      userId: "u1",
      name: "محمد أحمد",
      email: "m@example.com",
      phone: "0599123456",
      accountType: "PROVIDER",
      storePlan: "GAZA",
      title: "فني كهرباء",
      bio: "",
      bioEn: "",
      region: "GAZA_CITY",
      workMode: "FIELD",
      avatarUrl: "",
      whatsapp: "+970599123456",
      showWhatsapp: true,
      portfolioUrls: ["https://facebook.com/someone"],
      skillIds: ["s1"],
      isAvailable: true,
      priceMin: "50",
      priceMax: "80",
      priceUnit: "VISIT",
      yearsExperience: "6",
      serviceAreas: ["CENTRAL"],
      workingDays: [0, 1, 2, 3, 4],
      workFrom: "08:00",
      workTo: "17:00",
    },
  };

  it("holds only work facts, in plain text", () => {
    const facts = buildProfileFacts(data, "  أحضر العدة  ");
    const serialised = JSON.stringify(facts);

    expect(facts).toMatchObject({
      currentTitle: "فني كهرباء",
      skills: ["تمديدات كهرباء"],
      homeRegion: "مدينة غزة",
      otherAreas: ["الوسطى"],
      yearsExperience: 6,
      startingPrice: "50–80 ₪ للزيارة",
      extraNotes: "أحضر العدة",
    });
    expect(facts.workingHours).toContain("08:00–17:00");
    expect(serialised).not.toMatch(/محمد|0599|example\.com|facebook|[⁦-⁩]/);
  });

  it("leaves missing facts as null", () => {
    const facts = buildProfileFacts(
      {
        ...data,
        profile: {
          ...data.profile,
          priceMin: "",
          priceUnit: "",
          yearsExperience: "",
          workingDays: [],
        },
      },
      "",
    );

    expect(facts).toMatchObject({ startingPrice: null, yearsExperience: null, workingHours: null });
  });
});
