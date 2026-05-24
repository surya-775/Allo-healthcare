"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";

type InventoryEntry = {
  warehouseId: string;
  warehouseName: string;
  warehouseLocation: string;
  totalUnits: number;
  reservedUnits: number;
  available: number;
};

type Product = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  inventory: InventoryEntry[];
};

type Toast = {
  message: string;
  type: "error" | "success";
};

function generateIdempotencyKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function HomePage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [reserving, setReserving] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const router = useRouter();

  function showToast(message: string, type: Toast["type"]) {
    setToast({ message, type });

    setTimeout(() => {
      setToast(null);
    }, 4000);
  }

  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);

      const res = await fetch("/api/products");

      if (!res.ok) {
        throw new Error("Failed to fetch products");
      }

      const data = await res.json();

      console.log("Products API response:", data);

      if (Array.isArray(data)) {
        setProducts(data);
      } else {
        console.error("API did not return array:", data);
        setProducts([]);
        showToast("Invalid product data received.", "error");
      }
    } catch (error) {
      console.error(error);
      setProducts([]);
      showToast("Failed to load products.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  async function handleReserve(
    productId: string,
    warehouseId: string
  ) {
    const key = `${productId}:${warehouseId}`;

    setReserving(key);

    try {
      const idempotencyKey = generateIdempotencyKey();

      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          productId,
          warehouseId,
          quantity: 1,
        }),
      });

      const data = await res.json();

      if (res.status === 409) {
        showToast(
          data.error || "Not enough stock available.",
          "error"
        );

        await fetchProducts();
        return;
      }

      if (!res.ok) {
        showToast(
          data.error || "Something went wrong.",
          "error"
        );
        return;
      }

      showToast("Reservation successful!", "success");

      router.push(`/reservation/${data.id}`);
    } catch (error) {
      console.error(error);

      showToast(
        "Network error. Please try again.",
        "error"
      );
    } finally {
      setReserving(null);
    }
  }

  return (
    <>
      <nav className="nav">
        <span className="nav-logo">allo</span>
        <span className="nav-meta">
          Inventory Platform
        </span>
      </nav>

      <main className="page">
        <div className="hero">
          <div className="hero-eyebrow">
            Multi-Warehouse
          </div>

          <h1 className="hero-title">
            Available Products
          </h1>

          <p className="hero-sub">
            Reserve items for 10 minutes during checkout.
            Stock updates in real time.
          </p>
        </div>

        {loading ? (
          <div className="product-grid">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="product-card">
                <div
                  className="skeleton"
                  style={{
                    height: 56,
                    width: 56,
                    marginBottom: "1rem",
                    borderRadius: 4,
                  }}
                />

                <div
                  className="skeleton"
                  style={{
                    height: 18,
                    width: "60%",
                    marginBottom: 8,
                  }}
                />

                <div
                  className="skeleton"
                  style={{
                    height: 12,
                    width: "40%",
                    marginBottom: 20,
                  }}
                />

                {[0, 1].map((j) => (
                  <div
                    key={j}
                    className="skeleton"
                    style={{
                      height: 44,
                      marginBottom: 8,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="product-grid">
            {Array.isArray(products) &&
              products.map((product) => (
                <div
                  key={product.id}
                  className="product-card"
                >
                  <div className="product-card-header">
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="product-image"
                      />
                    ) : (
                      <div className="product-image-placeholder">
                        □
                      </div>
                    )}

                    <div>
                      <div className="product-name">
                        {product.name}
                      </div>

                      {product.description && (
                        <div className="product-desc">
                          {product.description}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="inventory-list">
                    {product.inventory?.length === 0 ? (
                      <div
                        style={{
                          color: "var(--text-faint)",
                          fontSize: "0.8rem",
                        }}
                      >
                        No inventory available
                      </div>
                    ) : (
                      product.inventory?.map((inv) => {
                        const key = `${product.id}:${inv.warehouseId}`;

                        const isLoading =
                          reserving === key;

                        return (
                          <div
                            key={inv.warehouseId}
                            className="inventory-row"
                          >
                            <div className="inventory-warehouse">
                              {inv.warehouseName}

                              <span
                                style={{
                                  color:
                                    "var(--text-faint)",
                                  marginLeft: 4,
                                  fontSize: "0.72rem",
                                }}
                              >
                                · {inv.warehouseLocation}
                              </span>
                            </div>

                            <div
                              className={`inventory-stock ${
                                inv.available === 0
                                  ? "stock-none"
                                  : inv.available <= 2
                                  ? "stock-low"
                                  : "stock-good"
                              }`}
                            >
                              {inv.available === 0
                                ? "Out"
                                : inv.available <= 2
                                ? `${inv.available} left`
                                : `${inv.available} available`}
                            </div>

                            <button
                              className={`reserve-btn ${
                                isLoading
                                  ? "loading"
                                  : ""
                              }`}
                              disabled={
                                inv.available === 0 ||
                                !!reserving
                              }
                              onClick={() =>
                                handleReserve(
                                  product.id,
                                  inv.warehouseId
                                )
                              }
                            >
                              {isLoading
                                ? "..."
                                : "Reserve"}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
          </div>
        )}
      </main>

      {toast && (
        <div className={`toast toast-${toast.type}`}>
          {toast.message}
        </div>
      )}
    </>
  );
}