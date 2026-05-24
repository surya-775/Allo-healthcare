import { NextRequest, NextResponse } from "next/server";
import { confirmReservation } from "@/lib/reservation";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const result = await confirmReservation(id);

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/reservations/:id/confirm]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
