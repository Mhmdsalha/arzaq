import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { getUnreadSummary } from "@/services/navigation.service";

/** The small answer that open tabs ask for every half minute. */
export async function GET() {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  return NextResponse.json(await getUnreadSummary(session.user.id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
