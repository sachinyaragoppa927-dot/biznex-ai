"use client";

import { useEffect, useState } from "react";
import {
  adjustInventory,
  createProduct,
  getCategories,
  getMovements,
  getProducts,
  getStoredSession,
} from "@/lib/api";
import { Category, Product, StockMovement } from "@/types";
import RekognitionTagButton from "@/components/RekognitionTagButton";

export default function InventoryPage() {
  const session = getStoredSession();
  const canEdit = session?.user.role === "OWNER" || session?.user.role === "MANAGER";

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Audit modal state
  const [auditProduct, setAuditProduct] = useState<Product | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  // New Product form
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [buyPrice, setBuyPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [initialStock, setInitialStock] = useState("10");

  const load = async () => {
    setLoading(true);
    try {
      const [p, c] = await Promise.all([getProducts(), getCategories()]);
      setProducts(p.products);
      setCategories(c.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load inventory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAudit = async (p: Product) => {
    setAuditProduct(p);
    const res = await getMovements(p.id);
    setMovements(res.movements);
  };

  const handleQuickAdjust = async (p: Product, delta: number) => {
    setError(null);
    try {
      await adjustInventory({
        product_id: p.id,
        type: delta > 0 ? "stock_in" : "stock_out",
        quantity_change: delta,
        reason: delta > 0 ? "Manual restock" : "Manual stock out",
        reference: "ADJ-UI",
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stock adjustment rejected.");
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createProduct({
        name,
        sku,
        category: categoryId ? Number(categoryId) : null,
        purchase_price: buyPrice,
        selling_price: sellPrice,
        initial_stock: Number(initialStock),
        threshold: 10,
      });
      setName("");
      setSku("");
      setBuyPrice("");
      setSellPrice("");
      setShowAdd(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add product.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Products &amp; Inventory
          </h1>
          <p className="text-sm text-slate-500">
            Every stock change is permanently recorded so nothing goes missing.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            {showAdd ? "Close Form" : "+ Add Product"}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {showAdd && canEdit && (
        <form
          onSubmit={handleCreateProduct}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Product Name"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Unique SKU"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select Category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <RekognitionTagButton categories={categories} onSelectCategory={(id) => setCategoryId(id)} />
          <input
            required
            type="number"
            step="0.01"
            value={buyPrice}
            onChange={(e) => setBuyPrice(e.target.value)}
            placeholder="Purchase Price (₹)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="number"
            step="0.01"
            value={sellPrice}
            onChange={(e) => setSellPrice(e.target.value)}
            placeholder="Selling Price (₹)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={0}
            value={initialStock}
            onChange={(e) => setInitialStock(e.target.value)}
            placeholder="Opening Stock"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white sm:col-span-3"
          >
            Save Product &amp; Record Opening Stock
          </button>
        </form>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading catalog...
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Selling Price</th>
                {canEdit && <th className="px-4 py-3">Buy Price</th>}
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => {
                const isLow =
                  p.low_stock_threshold > 0 && p.current_stock <= p.low_stock_threshold;
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="font-mono text-xs text-slate-400">
                        {p.sku} · {p.category_name || "Uncategorized"}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-semibold">₹{p.selling_price}</td>
                    {canEdit && (
                      <td className="px-4 py-3 text-slate-600">₹{p.purchase_price ?? "-"}</td>
                    )}
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                          isLow
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {p.current_stock} {p.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleQuickAdjust(p, 5)}
                              className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold hover:bg-slate-200"
                            >
                              +5
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickAdjust(p, -1)}
                              className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold hover:bg-slate-200"
                            >
                              -1
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openAudit(p)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Audit Log
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Immutable Stock Movements Audit Modal */}
      {auditProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[80vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Stock Movements: {auditProduct.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Append-only immutable audit history ({auditProduct.sku})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditProduct(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold"
              >
                Close
              </button>
            </div>

            {movements.length === 0 ? (
              <p className="text-sm text-slate-500">No stock movements recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {movements.map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {m.type} · {m.reason || m.reference}
                      </p>
                      <p className="text-slate-500">
                        By {m.created_by_username || "system"} ·{" "}
                        {new Date(m.created_at).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-bold ${
                        m.quantity_change >= 0 ? "text-emerald-700" : "text-red-700"
                      }`}
                    >
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
