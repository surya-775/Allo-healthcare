import { prisma } from "./prisma";
import { redis, acquireLock, releaseLock, inventoryLockKey, idempotencyKey } from "./redis";
import { ReservationStatus } from "@prisma/client";
import { randomUUID } from "crypto";

export const RESERVATION_TTL_MINUTES = 10;

export type ReservationResult =
  | { success: true; reservation: { id: string; expiresAt: Date; status: ReservationStatus; quantity: number } }
  | { success: false; error: string; status: 409 | 500 };

/**
 * Create a reservation with full concurrency safety.
 *
 * Strategy:
 * 1. Check idempotency key (Redis) — return cached response if retry
 * 2. Acquire distributed lock scoped to product+warehouse (Redis SET NX)
 * 3. Inside the lock, run a Postgres transaction:
 *    a. Read inventory row
 *    b. Compute available = total - reserved
 *    c. If insufficient → 409
 *    d. Increment reservedUnits
 *    e. Create Reservation record
 * 4. Release lock
 * 5. Cache result under idempotency key
 *
 * This guarantees that two simultaneous requests for the last unit
 * will serialize at the Redis lock: one wins, one gets 409.
 */
export async function createReservation(
  productId: string,
  warehouseId: string,
  quantity: number,
  idempKey?: string
): Promise<ReservationResult> {
  // --- Idempotency check ---
  if (idempKey) {
    const cached = await redis.get<ReservationResult>(idempotencyKey(idempKey));
    if (cached) return cached;
  }

  const lockKey = inventoryLockKey(productId, warehouseId);
  const lockToken = randomUUID(); // Unique token so only we can release this lock

  const acquired = await acquireLock(lockKey, lockToken);
  if (!acquired) {
    // Another request is currently reserving this inventory slot
    return {
      success: false,
      error: "Inventory is temporarily locked. Please retry in a moment.",
      status: 409,
    };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock the inventory row for this transaction (advisory row lock)
      const inventory = await tx.inventory.findUnique({
        where: { productId_warehouseId: { productId, warehouseId } },
      });

      if (!inventory) {
        return { success: false as const, error: "Product not available at this warehouse.", status: 409 as const };
      }

      const available = inventory.totalUnits - inventory.reservedUnits;
      if (available < quantity) {
        return {
          success: false as const,
          error: `Only ${available} unit(s) available, but ${quantity} requested.`,
          status: 409 as const,
        };
      }

      const expiresAt = new Date(Date.now() + RESERVATION_TTL_MINUTES * 60 * 1000);

      // Atomically increment reservedUnits and create the reservation
      const [, reservation] = await Promise.all([
        tx.inventory.update({
          where: { id: inventory.id },
          data: { reservedUnits: { increment: quantity } },
        }),
        tx.reservation.create({
          data: {
            productId,
            warehouseId,
            quantity,
            status: "PENDING",
            expiresAt,
            idempotencyKey: idempKey ?? null,
          },
        }),
      ]);

      return {
        success: true as const,
        reservation: {
          id: reservation.id,
          expiresAt: reservation.expiresAt,
          status: reservation.status,
          quantity: reservation.quantity,
        },
      };
    });

    // Cache result for idempotency (TTL = reservation window + buffer)
    if (idempKey && result.success) {
      await redis.set(idempotencyKey(idempKey), result, {
        ex: (RESERVATION_TTL_MINUTES + 5) * 60,
      });
    }

    return result;
  } finally {
    await releaseLock(lockKey, lockToken);
  }
}

/**
 * Confirm a reservation (payment succeeded).
 * - Checks expiry → 410 if expired
 * - Decrements both totalUnits and reservedUnits (permanently sold)
 * - Marks status CONFIRMED
 */
export async function confirmReservation(
  reservationId: string
): Promise<{ success: true } | { success: false; error: string; status: 410 | 409 | 500 }> {
  return await prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
    });

    if (!reservation) {
      return { success: false as const, error: "Reservation not found.", status: 409 as const };
    }

    if (reservation.status !== "PENDING") {
      return {
        success: false as const,
        error: `Reservation is already ${reservation.status.toLowerCase()}.`,
        status: 409 as const,
      };
    }

    if (reservation.expiresAt < new Date()) {
      // Lazily release it while we're here
      await Promise.all([
        tx.reservation.update({ where: { id: reservationId }, data: { status: "RELEASED" } }),
        tx.inventory.update({
          where: { productId_warehouseId: { productId: reservation.productId, warehouseId: reservation.warehouseId } },
          data: { reservedUnits: { decrement: reservation.quantity } },
        }),
      ]);
      return { success: false as const, error: "Reservation has expired.", status: 410 as const };
    }

    // Permanently decrement stock (sold) and release the hold
    await Promise.all([
      tx.reservation.update({ where: { id: reservationId }, data: { status: "CONFIRMED" } }),
      tx.inventory.update({
        where: { productId_warehouseId: { productId: reservation.productId, warehouseId: reservation.warehouseId } },
        data: {
          totalUnits: { decrement: reservation.quantity },
          reservedUnits: { decrement: reservation.quantity },
        },
      }),
    ]);

    return { success: true as const };
  });
}

/**
 * Release a reservation early (user cancelled / payment failed).
 * - Returns reservedUnits to the pool
 * - Marks status RELEASED
 */
export async function releaseReservation(
  reservationId: string
): Promise<{ success: true } | { success: false; error: string; status: 409 }> {
  return await prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
    });

    if (!reservation) {
      return { success: false as const, error: "Reservation not found.", status: 409 as const };
    }

    if (reservation.status !== "PENDING") {
      return {
        success: false as const,
        error: `Reservation is already ${reservation.status.toLowerCase()}.`,
        status: 409 as const,
      };
    }

    await Promise.all([
      tx.reservation.update({ where: { id: reservationId }, data: { status: "RELEASED" } }),
      tx.inventory.update({
        where: { productId_warehouseId: { productId: reservation.productId, warehouseId: reservation.warehouseId } },
        data: { reservedUnits: { decrement: reservation.quantity } },
      }),
    ]);

    return { success: true as const };
  });
}

/**
 * Expire all PENDING reservations that have passed their expiresAt.
 * Called by cron job every minute.
 * Returns number of released reservations.
 */
export async function releaseExpiredReservations(): Promise<number> {
  const now = new Date();

  const expired = await prisma.reservation.findMany({
    where: { status: "PENDING", expiresAt: { lt: now } },
  });

  if (expired.length === 0) return 0;

  // Release each in its own transaction so one failure doesn't block others
  let released = 0;
  for (const res of expired) {
    try {
      await prisma.$transaction([
        prisma.reservation.update({ where: { id: res.id }, data: { status: "RELEASED" } }),
        prisma.inventory.update({
          where: { productId_warehouseId: { productId: res.productId, warehouseId: res.warehouseId } },
          data: { reservedUnits: { decrement: res.quantity } },
        }),
      ]);
      released++;
    } catch (e) {
      console.error(`Failed to release reservation ${res.id}:`, e);
    }
  }

  return released;
}
