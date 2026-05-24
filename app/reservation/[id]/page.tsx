"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type Reservation = {
  id: string;
  status: "PENDING" | "CONFIRMED" | "RELEASED";
  quantity: number;
  expiresAt: string;
  createdAt: string;
  product: { id: string; name: string; description: string | null; imageUrl: string | null };
  warehouse: { id: string; name: string; location: string };
};

type Toast = { message: string; type: "error" | "success" };

function formatCountdown(ms: number): string {
  if (ms <= 0) return "00:00";
  const totalSecs = Math.floor(ms / 1000);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function ReservationPage() {
  const { id } = useParams<{ id: string }>();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<"confirm" | "release" | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [msLeft, setMsLeft] = useState<number>(0);
  const [totalMs, setTotalMs] = useState<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const showToast = (message: string, type: Toast["type"]) => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 6000);
  };

  const fetchReservation = useCallback(async () => {
    try {
      const res = await fetch(`/api/reservations/${id}`);
      if (res.status === 404) {
        setError("Reservation not found.");
        return;
      }
      const data: Reservation = await res.json();
      setReservation(data);

      const expires = new Date(data.expiresAt).getTime();
      const created = new Date(data.createdAt).getTime();
      const total = expires - created;
      const left = expires - Date.now();
      setTotalMs(total);
      setMsLeft(Math.max(0, left));
    } catch {
      setError("Failed to load reservation.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchReservation();
  }, [fetchReservation]);

  // Countdown timer
  useEffect(() => {
    if (!reservation || reservation.status !== "PENDING") return;

    timerRef.current = setInterval(() => {
      setMsLeft((prev) => {
        const next = prev - 1000;
        if (next <= 0) {
          clearInterval(timerRef.current!);
          fetchReservation(); // Refresh to get server state
          return 0;
        }
        return next;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [reservation?.id, reservation?.status]);

  async function handleConfirm() {
    setActionLoading("confirm");
    try {
      const res = await fetch(`/api/reservations/${id}/confirm`, { method: "POST" });
      const data = await res.json();

      if (res.status === 410) {
        showToast("Reservation has expired — your hold timed out.", "error");
        await fetchReservation();
        return;
      }
      if (!res.ok) {
        showToast(data.error || "Failed to confirm purchase.", "error");
        return;
      }

      showToast("Purchase confirmed! Thank you.", "success");
      await fetchReservation();
    } catch {
      showToast("Network error. Please try again.", "error");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleRelease() {
    setActionLoading("release");
    try {
      const res = await fetch(`/api/reservations/${id}/release`, { method: "POST" });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || "Failed to cancel reservation.", "error");
        return;
      }

      showToast("Reservation cancelled. Your hold has been released.", "success");
      await fetchReservation();
    } catch {
      showToast("Network error. Please try again.", "error");
    } finally {
      setActionLoading(null);
    }
  }

  const progressPct = totalMs > 0 ? Math.max(0, (msLeft / totalMs) * 100) : 0;
  const isUrgent = msLeft < 60_000 && msLeft > 0;
  const isExpired = reservation?.status === "PENDING" && msLeft === 0;

  return (
    <>
      <nav className="nav">
        <span className="nav-logo">allo</span>
        <span className="nav-meta">Checkout</span>
      </nav>

      <div className="reservation-page">
        <Link href="/" className="back-link">
          ← Back to products
        </Link>

        {loading && (
          <div className="res-card">
            <div className="res-card-body">
              <div className="skeleton" style={{ height: 24, width: "50%", marginBottom: 12 }} />
              <div className="skeleton" style={{ height: 16, width: "30%", marginBottom: 24 }} />
              <div className="skeleton" style={{ height: 100, marginBottom: 16 }} />
              <div className="skeleton" style={{ height: 80, marginBottom: 16 }} />
            </div>
          </div>
        )}

        {error && (
          <div className="res-card">
            <div className="state-screen">
              <span className="state-icon">⚠</span>
              <div className="state-title">Not Found</div>
              <div className="state-sub">{error}</div>
              <Link href="/" style={{ color: "var(--accent)", fontSize: "0.85rem" }}>
                Return to products →
              </Link>
            </div>
          </div>
        )}

        {reservation && (
          <div className="res-card">
            <div className="res-card-header">
              <div>
                <div className="res-title">{reservation.product.name}</div>
                <div className="res-subtitle">
                  {reservation.warehouse.name} · {reservation.warehouse.location}
                </div>
              </div>
              <StatusBadge status={reservation.status} isExpired={isExpired} />
            </div>

            <div className="res-card-body">
              {/* Detail grid */}
              <div className="res-detail-grid">
                <div className="res-detail">
                  <div className="res-detail-label">Quantity</div>
                  <div className="res-detail-value">{reservation.quantity} unit{reservation.quantity > 1 ? "s" : ""}</div>
                </div>
                <div className="res-detail">
                  <div className="res-detail-label">Reserved at</div>
                  <div className="res-detail-value" style={{ fontSize: "0.82rem" }}>
                    {new Date(reservation.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
                <div className="res-detail" style={{ gridColumn: "1 / -1" }}>
                  <div className="res-detail-label">Reservation ID</div>
                  <div className="res-detail-value">
                    <span className="id-tag">{reservation.id}</span>
                  </div>
                </div>
              </div>

              {/* Countdown — only show for PENDING */}
              {reservation.status === "PENDING" && (
                <div className="countdown">
                  <div className="countdown-label">
                    {isExpired ? "Hold expired" : "Hold expires in"}
                  </div>
                  <div className={`countdown-time ${isUrgent || isExpired ? "urgent" : ""}`}>
                    {isExpired ? "00:00" : formatCountdown(msLeft)}
                  </div>
                  <div
                    className="countdown-bar"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}

              {/* Confirmed state */}
              {reservation.status === "CONFIRMED" && (
                <div className="state-screen" style={{ padding: "2rem 0" }}>
                  <span className="state-icon">✓</span>
                  <div className="state-title">Purchase Confirmed</div>
                  <div className="state-sub">
                    Your order is placed. The stock has been permanently allocated.
                  </div>
                  <Link href="/" className="btn btn-primary" style={{ display: "inline-block", marginTop: "1rem" }}>
                    Continue shopping
                  </Link>
                </div>
              )}

              {/* Released state */}
              {reservation.status === "RELEASED" && (
                <div className="state-screen" style={{ padding: "2rem 0" }}>
                  <span className="state-icon" style={{ color: "var(--text-faint)" }}>○</span>
                  <div className="state-title">Reservation Released</div>
                  <div className="state-sub">
                    This hold has been cancelled and the stock is available again.
                  </div>
                  <Link href="/" className="btn btn-ghost" style={{ display: "inline-block", marginTop: "1rem" }}>
                    Back to products
                  </Link>
                </div>
              )}

              {/* Action buttons — only for active PENDING */}
              {reservation.status === "PENDING" && !isExpired && (
                <div className="action-row">
                  <button
                    className="btn btn-primary"
                    onClick={handleConfirm}
                    disabled={!!actionLoading}
                  >
                    {actionLoading === "confirm" ? "Processing…" : "Confirm Purchase"}
                  </button>
                  <button
                    className="btn btn-ghost"
                    onClick={handleRelease}
                    disabled={!!actionLoading}
                  >
                    {actionLoading === "release" ? "Cancelling…" : "Cancel"}
                  </button>
                </div>
              )}

              {/* Expired actions */}
              {reservation.status === "PENDING" && isExpired && (
                <div className="action-row" style={{ gridTemplateColumns: "1fr" }}>
                  <Link href="/" className="btn btn-ghost" style={{ textAlign: "center" }}>
                    Return to products
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className={`toast toast-${toast.type}`}>
          {toast.message}
        </div>
      )}
    </>
  );
}

function StatusBadge({
  status,
  isExpired,
}: {
  status: "PENDING" | "CONFIRMED" | "RELEASED";
  isExpired: boolean;
}) {
  if (isExpired) return <span className="badge badge-expired">Expired</span>;
  if (status === "PENDING") return <span className="badge badge-pending">● Pending</span>;
  if (status === "CONFIRMED") return <span className="badge badge-confirmed">✓ Confirmed</span>;
  return <span className="badge badge-released">Released</span>;
}
