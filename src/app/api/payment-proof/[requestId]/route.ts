import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { detectImageType } from "@/lib/image-signature";
import { readPrivateFile } from "@/lib/uploadImage";
import { getPaymentProofKey } from "@/services/store-plan.service";

/** Payment proofs show names and account numbers: only their owner and admins can open them. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const [{ requestId }, session] = await Promise.all([params, auth()]);

  if (!session?.user?.id) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  const key = await getPaymentProofKey(requestId, {
    userId: session.user.id,
    isAdmin: session.user.role === "ADMIN",
  });

  // The same answer for "missing" and "not yours".
  if (!key) {
    return notFound();
  }

  try {
    const file = await readPrivateFile(key);
    const contentType = file ? detectImageType(file) : null;

    if (!file || !contentType) {
      return notFound();
    }

    return new NextResponse(Buffer.from(file), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    console.error("Reading a payment proof failed", error);

    return NextResponse.json({ error: "تعذر فتح إشعار الدفع، حاول لاحقاً" }, { status: 502 });
  }
}

function notFound() {
  return NextResponse.json({ error: "إشعار الدفع غير موجود" }, { status: 404 });
}
