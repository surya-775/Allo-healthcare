import { NextRequest, NextResponse } from "next/server";
import { releaseExpiredReservations } from "@/lib/reservation";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint: POST /api/cron/release-expired
 * Configured in vercel.json to run every minute.
 *
 * Vercel sends the CRON_SECRET in the Authorization header.
 * The free tier runs at minimum every minute.
 */
export async function GET(req: NextRequest) {
  // Validate Vercel cron secret in production
  if (process.env.NODE_ENV === "production") {
    const authHeader = req.headers.get("authorization");
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const released = await releaseExpiredReservations();
    console.log(`[cron] Released ${released} expired reservations`);
    return NextResponse.json({ released, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[cron] Failed to release expired reservations:", error);
    return NextResponse.json({ error: "Cron job failed" }, { status: 500 });
  }
}
