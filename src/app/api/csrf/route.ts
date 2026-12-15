import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { generateCSRFToken } from "@/lib/csrf";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401, headers });
  }

  return NextResponse.json({ token: generateCSRFToken(session.user.id) }, { headers });
}
