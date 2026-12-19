import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { detectImageType } from "@/lib/image-signature";
import { readPrivateFile } from "@/lib/uploadImage";
import { getDisputeEvidenceKey } from "@/services/order.service";

/** Dispute pictures can show homes and faces: only the buyer, the seller and admins open them. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string; side: string; index: string }> },
) {
  const [{ orderId, side, index }, session] = await Promise.all([params, auth()]);

  if (!session?.user?.id) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  if (side !== "buyer" && side !== "seller") {
    return notFound();
  }

  const key = await getDisputeEvidenceKey(orderId, side, Number(index), {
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
    console.error("Reading a dispute picture failed", error);

    return NextResponse.json({ error: "تعذر فتح الصورة، حاول لاحقاً" }, { status: 502 });
  }
}

function notFound() {
  return NextResponse.json({ error: "الصورة غير موجودة" }, { status: 404 });
}
