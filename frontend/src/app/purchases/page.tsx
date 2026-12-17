"use client";

import { useEffect, useRef, useState } from "react";
import {
  confirmPurchase,
  createPurchase,
  getProducts,
  getPurchases,
  getSuppliers,
  scanSupplierBill,
} from "@/lib/api";
import { getApiBase, getStoredSession } from "@/lib/api";
import { Product, Purchase, Supplier } from "@/types";

export default function PurchasesPage() {
  const billInputRef = useRef<HTMLInputElement | null>(null);

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanBanner, setScanBanner] = useState<string | null>(null);

  const [supplierId, setSupplierId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("10");

  const load = async () => {
    setLoading(true);
    try {
      const [po, sup, prod] = await Promise.all([
        getPurchases(),
        getSuppliers(),
        getProducts(),
      ]);
      setPurchases(po.purchases);
      setSuppliers(sup.suppliers);
      setProducts(prod.products);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Purchases require OWNER or MANAGER permissions."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleBillFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setError(null);
    setScanBanner(null);
    try {
      const res = await scanSupplierBill(file);
      setScanBanner(
        `AI Bill Scanner (${res.provider}) created Draft PO ${res.purchase.reference_no} with ${res.purchase.items.length} item(s). Click "Confirm Receipt (+Stock)" below to apply.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan supplier bill.");
    } finally {
      setScanning(false);
      if (billInputRef.current) billInputRef.current.value = "";
    }
  };

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) return;
    setError(null);
    try {
      await createPurchase({
        supplier_id: supplierId ? Number(supplierId) : null,
        items: [{ product_id: Number(productId), quantity: Number(qty) }],
      });
      setProductId("");
      setQty("10");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create purchase order.");
    }
  };

  const handleConfirm = async (id: number) => {
    setError(null);
    try {
      await confirmPurchase(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm purchase.");
    }
  };

  const lowStock = products.filter(
    (p) => p.low_stock_threshold > 0 && p.current_stock <= p.low_stock_threshold
  );

  const whatsappReorderUrl = () => {
    const phone = suppliers[0]?.phone?.replace(/\D/g, "") || "";
    const lines = lowStock
      .map((p) => `- ${p.name} (${p.sku}): currently ${p.current_stock} ${p.unit}`)
      .join("\n");
    const text = `Hello ${suppliers[0]?.name || "Supplier"},\nPlease send quote & stock for these low-stock items:\n${lines}`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Purchases &amp; Suppliers
          </h1>
          <p className="text-sm text-slate-500">
            Snap a supplier invoice photo or create a PO—confirming receipt atomically adds stock.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            ref={billInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleBillFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={scanning}
            onClick={() => billInputRef.current?.click()}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {scanning ? "Scanning Bill with AI..." : "Snap Supplier Bill (AI Scan)"}
          </button>

          {lowStock.length > 0 && (
            <a
              href={whatsappReorderUrl()}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              WhatsApp Reorder ({lowStock.length} Low-Stock)
            </a>
          )}
        </div>
      </div>

      {scanBanner && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 text-sm font-medium text-indigo-900">
          {scanBanner}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {/* New Draft Purchase Order */}
      <form
        onSubmit={handleCreatePO}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-4"
      >
        <select
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Select Supplier</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          required
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Select Product</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (Stock: {p.current_stock})
            </option>
          ))}
        </select>

        <input
          required
          type="number"
          min={1}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          placeholder="Quantity"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        <button
          type="submit"
          className="rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white"
        >
          Create Draft PO
        </button>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading purchase orders...
        </div>
      ) : (
        <div className="space-y-3">
          {purchases.map((po) => (
            <div
              key={po.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div>
                <p className="font-mono text-sm font-bold text-slate-900">
                  {po.reference_no}{" "}
                  <span className="ml-2 font-sans text-xs font-medium text-slate-500">
                    {po.supplier_name || "Direct Supplier"}
                    {(po.received_at || po.created_at) ? ` · ${new Date((po.received_at || po.created_at) as string).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {po.items.map((i) => `${i.product_name} × ${i.quantity}`).join(", ")} · Total ₹
                  {po.total}
                </p>
              </div>
              {po.status === "DRAFT" ? (
                <button
                  type="button"
                  onClick={() => handleConfirm(po.id)}
                  className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Confirm Receipt (+Stock)
                </button>
              ) : (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  CONFIRMED
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
