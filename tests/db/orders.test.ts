import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { adminUpdateStoreOrderStatus, setListingStatus } from "@/services/admin-store.service";
import {
  cancelOrder,
  createOrder,
  openOrderDispute,
  updateOrderStatus,
} from "@/services/order.service";
import { countFulfilled, createListing, createUser } from "./factories";

const REASON = "وصل المنتج مكسوراً";

async function setup(quantity: number | null = 1) {
  const [seller, buyer] = await Promise.all([
    createUser({ accountType: "PROVIDER" }),
    createUser(),
  ]);
  const listing = await createListing(seller.id, { quantity });
  const order = (amount = 1, buyerId = buyer.id) =>
    createOrder(
      { listingId: listing.id, quantity: amount, note: "", contactMethod: "PLATFORM", address: "" },
      buyerId,
    );
  const current = () => prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });

  return { seller, buyer, listing, order, current };
}

describe("stock", () => {
  it("sells the last item once when several people order at the same time", async () => {
    const { order, current, listing } = await setup(1);
    const buyers = await Promise.all(Array.from({ length: 6 }, () => createUser()));
    const results = await Promise.allSettled(buyers.map((buyer) => order(1, buyer.id)));

    expect(countFulfilled(results)).toBe(1);
    expect(await prisma.order.count({ where: { listingId: listing.id } })).toBe(1);
    expect(await current()).toMatchObject({ quantity: 0, status: "SOLD_OUT" });
  });

  it("keeps the exact total", async () => {
    const { order } = await setup(5);
    const { id } = await order(3);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id } });

    expect(saved.totalPrice.toString()).toBe("59.7");
  });

  it("returns stock once when buyer, seller and admin cancel together", async () => {
    const { order, current, buyer, seller } = await setup(2);
    const { id } = await order(2);
    const results = await Promise.allSettled([
      cancelOrder(id, buyer.id),
      updateOrderStatus(id, "CANCELLED", seller.id),
      adminUpdateStoreOrderStatus(id, "CANCELLED"),
    ]);

    expect(countFulfilled(results)).toBeGreaterThanOrEqual(1);
    expect(await current()).toMatchObject({ quantity: 2, status: "ACTIVE" });
  });

  it("returns stock when an admin cancels, and the order cannot be reopened", async () => {
    const { order, current } = await setup(1);
    const { id } = await order();
    await adminUpdateStoreOrderStatus(id, "CANCELLED");

    expect(await current()).toMatchObject({ quantity: 1, status: "ACTIVE" });
    await expect(adminUpdateStoreOrderStatus(id, "CONFIRMED")).rejects.toThrow();
  });

  it("does not put a paused listing back on sale", async () => {
    const { order, current, buyer, listing } = await setup(3);
    const { id } = await order();
    await setListingStatus(listing.id, "PAUSED");
    await cancelOrder(id, buyer.id);

    expect(await current()).toMatchObject({ quantity: 3, status: "PAUSED" });
  });

  it("leaves listings without a stock count alone", async () => {
    const { order, current, buyer } = await setup(null);
    const { id } = await order(4);
    await cancelOrder(id, buyer.id);

    expect(await current()).toMatchObject({ quantity: null, status: "ACTIVE" });
  });
});

describe("disputes", () => {
  it("opens once, only for the buyer and only after the seller accepted", async () => {
    const { order, buyer, seller } = await setup();
    const admin = await createUser({ role: "ADMIN" });
    const { id } = await order();

    await expect(openOrderDispute(id, buyer.id, REASON)).rejects.toThrow();
    await updateOrderStatus(id, "CONFIRMED", seller.id);
    await expect(openOrderDispute(id, seller.id, REASON)).rejects.toThrow();
    await openOrderDispute(id, buyer.id, REASON);

    expect(await prisma.order.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "DISPUTED",
      disputeReason: REASON,
    });
    expect(
      await prisma.notification.count({ where: { userId: admin.id, link: { contains: id } } }),
    ).toBe(1);

    await adminUpdateStoreOrderStatus(id, "COMPLETED");
    await expect(openOrderDispute(id, buyer.id, REASON)).rejects.toThrow();
  });
});

describe("admin listing status", () => {
  it("does not activate a listing that skipped the review", async () => {
    const seller = await createUser({ accountType: "PROVIDER" });
    const pending = await createListing(seller.id, { status: "PENDING_REVIEW" });
    const deleted = await createListing(seller.id, { status: "PAUSED", deletedAt: new Date() });

    await expect(setListingStatus(pending.id, "ACTIVE")).rejects.toThrow();
    await expect(setListingStatus(deleted.id, "ACTIVE")).rejects.toThrow();
  });
});
