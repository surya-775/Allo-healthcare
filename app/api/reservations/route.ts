import { NextRequest, NextResponse } from "next/server";
import { createReservation } from "@/lib/reservation";
import { CreateReservationSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CreateReservationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { productId, warehouseId, quantity } = parsed.data;

    // Read idempotency key from header (optional bonus feature)
    const idempKey = req.headers.get("Idempotency-Key") ?? undefined;

    const result = await createReservation(productId, warehouseId, quantity, idempKey);

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(result.reservation, { status: 201 });
  } catch (error) {
    console.error("[POST /api/reservations]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  // Optional: list reservations (useful for debugging)
  const { prisma } = await import("@/lib/prisma");
  const reservations = await prisma.reservation.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { product: true, warehouse: true },
  });
  return NextResponse.json(reservations);
}
