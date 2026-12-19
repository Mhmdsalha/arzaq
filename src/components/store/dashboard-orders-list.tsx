"use client";

import type { OrderStatus } from "@prisma/client";
import { Flag, Loader2, MessageCircle, PackageCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  cancelOrderAction,
  openOrderDisputeAction,
  respondToDisputeAction,
  updateOrderStatusAction,
} from "@/actions/order.actions";
import { EvidenceLinks, EvidencePicker } from "@/components/store/dispute-evidence";
import { ListingReviewButton } from "@/components/store/listing-review-button";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DashboardOrderItem } from "@/services/order.service";

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "بانتظار التأكيد",
  CONFIRMED: "مؤكد",
  IN_PROGRESS: "قيد التنفيذ",
  COMPLETED: "مكتمل",
  CANCELLED: "ملغي",
  DISPUTED: "قيد المراجعة",
};

type DashboardOrdersListProps = {
  orders: DashboardOrderItem[];
  mode: "buyer" | "seller";
};

type SellerOrderUpdateStatus = "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export function DashboardOrdersList({ orders, mode }: DashboardOrdersListProps) {
  if (orders.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-8 text-center">
        <h2 className="text-lg font-bold text-slate-950">
          {mode === "buyer" ? "لا توجد مشتريات بعد" : "لا توجد طلبات واردة بعد"}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {mode === "buyer"
            ? "تصفح المتجر واطلب خدمة أو منتجاً مناسباً."
            : "عندما يطلب العملاء عناصر من متجرك ستظهر الطلبات هنا."}
        </p>
        <Button asChild className="mt-5 h-11">
          <Link href={mode === "buyer" ? "/store" : "/dashboard/store"}>
            {mode === "buyer" ? "تصفح المتجر" : "إدارة متجري"}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} mode={mode} />
      ))}
    </div>
  );
}

function OrderCard({ order, mode }: { order: DashboardOrderItem; mode: "buyer" | "seller" }) {
  const [isPending, startTransition] = useTransition();

  function cancel() {
    if (!window.confirm("هل تريد إلغاء هذا الطلب؟")) {
      return;
    }

    startTransition(async () => {
      showResult(await cancelOrderAction({ orderId: order.id }));
    });
  }

  function update(status: SellerOrderUpdateStatus) {
    startTransition(async () => {
      showResult(await updateOrderStatusAction({ orderId: order.id, status }));
    });
  }

  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", statusClassName(order.status))}>
              {orderStatusLabels[order.status]}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
              رقم الطلب: {order.id.slice(-8).toUpperCase()}
            </span>
          </div>
          <Link href={`/store/${order.listing.id}`}>
            <h2 className="line-clamp-1 text-lg font-extrabold text-slate-950 hover:text-primary-dark">
              {order.listing.title}
            </h2>
          </Link>
          <div className="mt-2 flex flex-wrap gap-3 text-sm text-slate-600">
            <span>الكمية: {order.quantity}</span>
            <span>الإجمالي: {formatPrice(order.totalPrice)}</span>
            <span>{formatDate(order.createdAt)}</span>
            {mode === "seller" && order.buyer ? <span>المشتري: {order.buyer.name}</span> : null}
            {mode === "buyer" && order.listing.seller ? <span>البائع: {order.listing.seller.name}</span> : null}
          </div>
          {order.note ? (
            <p className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
              {order.note}
            </p>
          ) : null}
          {order.address ? (
            <p className="mt-2 text-sm leading-6 text-slate-500">العنوان: {order.address}</p>
          ) : null}
          {order.disputeReason ? (
            <div className="mt-3 rounded-2xl bg-red-50 p-3 text-sm leading-6 text-red-700">
              <p>سبب الاعتراض: {order.disputeReason}</p>
              <EvidenceLinks
                orderId={order.id}
                side="buyer"
                count={order.disputeEvidenceCount}
                className="text-xs"
              />
            </div>
          ) : null}
          {order.sellerResponse ? (
            <div className="mt-2 rounded-2xl bg-slate-50 p-3 text-sm leading-6 text-slate-700">
              <p>رد البائع: {order.sellerResponse}</p>
              <EvidenceLinks
                orderId={order.id}
                side="seller"
                count={order.sellerEvidenceCount}
                className="text-xs"
              />
            </div>
          ) : null}
        </div>

        <div className="grid gap-2 sm:min-w-48">
          {mode === "buyer" && order.status === "PENDING" ? (
            <Button type="button" variant="secondary" className="h-10 text-red-600" disabled={isPending} onClick={cancel}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
              إلغاء الطلب
            </Button>
          ) : null}

          {mode === "buyer" && order.listing.seller?.whatsapp ? (
            <Button asChild variant="secondary" className="h-10 text-primary-dark">
              <a href={buildWhatsappUrl(order.listing.seller.whatsapp, order)} target="_blank" rel="noreferrer">
                <MessageCircle className="size-4" />
                واتساب
              </a>
            </Button>
          ) : null}

          {mode === "buyer" && order.status === "COMPLETED" ? (
            order.review ? (
              <div className="rounded-xl bg-amber-50 px-3 py-2 text-center text-sm font-bold text-amber-700">
                تم التقييم: {order.review.rating}/5
              </div>
            ) : (
              <ListingReviewButton orderId={order.id} />
            )
          ) : null}
          {mode === "buyer" && canDispute(order) ? <DisputeForm orderId={order.id} /> : null}
          {mode === "seller" && order.status === "DISPUTED" && !order.sellerResponse ? (
            <RespondForm orderId={order.id} />
          ) : null}
          {mode === "seller" ? (
            <SellerActions order={order} isPending={isPending} onUpdate={update} />
          ) : null}
        </div>
      </div>
    </article>
  );
}

function DisputeForm({ orderId }: { orderId: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      const result = await openOrderDisputeAction({ orderId, reason, evidence });
      showResult(result);

      if (result.ok) {
        setIsOpen(false);
      }
    });
  }

  if (!isOpen) {
    return (
      <Button type="button" variant="secondary" className="h-10" onClick={() => setIsOpen(true)}>
        <Flag className="size-4" />
        لدي مشكلة في الطلب
      </Button>
    );
  }

  return (
    <div className="grid gap-2 rounded-2xl border border-slate-200 p-3">
      <label className="grid gap-1 text-sm font-semibold text-slate-700">
        اشرح المشكلة للإدارة
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          className="min-h-24 rounded-xl border border-slate-200 p-3 text-base font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </label>
      <EvidencePicker keys={evidence} onChange={setEvidence} disabled={isPending} />
      <Button type="button" className="h-10" disabled={isPending} onClick={submit}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
        إرسال الاعتراض
      </Button>
      <Button
        type="button"
        variant="secondary"
        className="h-10"
        disabled={isPending}
        onClick={() => setIsOpen(false)}
      >
        تراجع
      </Button>
    </div>
  );
}

/** The seller's side of the dispute, sent once to the admins. */
function RespondForm({ orderId }: { orderId: string }) {
  const [response, setResponse] = useState("");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      showResult(await respondToDisputeAction({ orderId, response, evidence }));
    });
  }

  return (
    <div className="grid gap-2 rounded-2xl border border-red-100 bg-red-50/40 p-3">
      <label className="grid gap-1 text-sm font-semibold text-slate-700">
        ردك على الاعتراض
        <span className="text-xs font-normal text-slate-500">
          يصل للإدارة مع سبب المشتري، ويمكن إرساله مرة واحدة.
        </span>
        <textarea
          value={response}
          onChange={(event) => setResponse(event.target.value)}
          maxLength={1000}
          className="min-h-24 rounded-xl border border-slate-200 bg-white p-3 text-base font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </label>
      <EvidencePicker keys={evidence} onChange={setEvidence} disabled={isPending} />
      <Button type="button" className="h-10" disabled={isPending} onClick={submit}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
        إرسال الرد
      </Button>
    </div>
  );
}

function canDispute(order: DashboardOrderItem) {
  return !order.disputedAt && ["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(order.status);
}

function showResult(result: { ok: boolean; message: string }) {
  if (result.ok) {
    toast.success(result.message);
    return;
  }

  toast.error(result.message);
}

function SellerActions({
  order,
  isPending,
  onUpdate,
}: {
  order: DashboardOrderItem;
  isPending: boolean;
  onUpdate: (status: SellerOrderUpdateStatus) => void;
}) {
  if (order.status === "PENDING") {
    return (
      <>
        <Button type="button" className="h-10" disabled={isPending} onClick={() => onUpdate("CONFIRMED")}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck className="size-4" />}
          تأكيد الطلب
        </Button>
        <Button type="button" variant="secondary" className="h-10 text-red-600" disabled={isPending} onClick={() => onUpdate("CANCELLED")}>
          رفض الطلب
        </Button>
      </>
    );
  }

  if (order.status === "CONFIRMED") {
    return (
      <>
        <Button type="button" className="h-10" disabled={isPending} onClick={() => onUpdate("IN_PROGRESS")}>
          بدء التنفيذ
        </Button>
        <Button type="button" variant="secondary" className="h-10 text-red-600" disabled={isPending} onClick={() => onUpdate("CANCELLED")}>
          إلغاء
        </Button>
      </>
    );
  }

  if (order.status === "IN_PROGRESS") {
    return (
      <Button type="button" className="h-10" disabled={isPending} onClick={() => onUpdate("COMPLETED")}>
        تم الإنجاز
      </Button>
    );
  }

  return null;
}

function statusClassName(status: OrderStatus) {
  if (status === "COMPLETED") {
    return "bg-green-50 text-green-700";
  }

  if (status === "CONFIRMED" || status === "IN_PROGRESS") {
    return "bg-blue-50 text-blue-700";
  }

  if (status === "CANCELLED" || status === "DISPUTED") {
    return "bg-red-50 text-red-700";
  }

  return "bg-slate-100 text-slate-600";
}

function formatPrice(price: number) {
  return `${new Intl.NumberFormat("ar").format(price)} شيكل`;
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("ar", {
    dateStyle: "medium",
  }).format(date);
}

function buildWhatsappUrl(phone: string, order: DashboardOrderItem) {
  const text = `مرحباً، أتابع طلبي على ${order.listing.title}. رقم الطلب: ${order.id}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
