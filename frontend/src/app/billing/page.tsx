"use client";

import SesInvoiceWidget from "@/components/SesInvoiceWidget";
import BarcodeScannerButton from "@/components/BarcodeScannerButton";
import { useEffect, useMemo, useState } from "react";
import {
  createSale,
  downloadProtectedFile,
  getCustomers,
  getProducts,
  getSales,
  parseVoiceBill,
} from "@/lib/api";
import { getApiBase, getStoredSession } from "@/lib/api";
import { Customer, Product, Sale } from "@/types";

interface CartLine {
  product: Product;
  quantity: number;
}

export default function BillingPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [recentSales, setRecentSales] = useState<Sale[]>([]);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);

  const [customerId, setCustomerId] = useState<string>("");
  const [showNewCust, setShowNewCust] = useState(false);
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [savingCust, setSavingCust] = useState(false);
  const [discount, setDiscount] = useState<number>(0);
  const [taxRate, setTaxRate] = useState<number>(5);
  const [paymentMode, setPaymentMode] = useState<string>("UPI");
  const [saleStatus, setSaleStatus] = useState<"PAID" | "CREDIT">("PAID");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<Sale | null>(null);

  // Voice-to-Bill state
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [p, c, s] = await Promise.all([getProducts(), getCustomers(), getSales()]);
      setProducts(p.products.filter((x) => x.status === "active"));
      setCustomers(c.customers);
      setRecentSales(s.sales.slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load POS data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [products, query]);

  const addToCart = (product: Product, qtyToAdd = 1) => {
    setError(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) =>
          l.product.id === product.id
            ? { ...l, quantity: l.quantity + qtyToAdd }
            : l
        );
      }
      return [...prev, { product, quantity: qtyToAdd }];
    });
  };

  const applyVoiceTranscript = async (transcript: string) => {
    setVoiceStatus(`Heard: "${transcript}" — matching catalog...`);
    setError(null);
    try {
      const res = await parseVoiceBill(transcript);
      if (res.matched_items.length === 0) {
        setVoiceStatus(`Heard "${transcript}" — no matching catalog products found.`);
        return;
      }
      for (const m of res.matched_items) {
        const prod = products.find((p) => p.id === m.product_id);
        if (prod) {
          addToCart(prod, m.quantity);
        }
      }
      setVoiceStatus(
        `Added ${res.matched_items.length} item(s) from voice: ${res.matched_items
          .map((i) => `${i.quantity}x ${i.product_name}`)
          .join(", ")}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice parsing failed.");
    }
  };

  const handleStartVoice = () => {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceStatus("Browser speech recognition unavailable. Try the Demo Voice button!");
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition = new (SpeechRec as any)();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setVoiceStatus("Listening... Say e.g. '2 Sona Masoori Rice and 3 Fortune Oil'");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      setListening(false);
      if (transcript) {
        applyVoiceTranscript(transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setVoiceStatus("Mic unavailable or blocked. Use the Demo Voice Phrase button to test.");
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const updateQty = (productId: number, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((l) => l.product.id !== productId));
    } else {
      setCart((prev) =>
        prev.map((l) => (l.product.id === productId ? { ...l, quantity: qty } : l))
      );
    }
  };

  const subtotal = cart.reduce(
    (sum, l) => sum + Number(l.product.selling_price) * l.quantity,
    0
  );
  const taxable = Math.max(0, subtotal - discount);
  const taxAmount = (taxable * taxRate) / 100;
  const grandTotal = taxable + taxAmount;

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const sale = await createSale({
        customer_id: customerId ? Number(customerId) : null,
        discount,
        tax_rate_percent: taxRate,
        payment_mode: paymentMode,
        status: saleStatus,
        items: cart.map((l) => ({
          product_id: l.product.id,
          quantity: l.quantity,
        })),
      });
      setLastSale(sale);
      setCart([]);
      setDiscount(0);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const buildWhatsAppLink = (sale: Sale) => {
    const itemsText = sale.items
      .map((i) => `${i.product_name} x${i.quantity} = ₹${i.line_total}`)
      .join("\n");
    const msg = `Invoice ${sale.invoice_no}\n${itemsText}\nTotal: ₹${sale.total} (${sale.status})\nThank you for shopping with us!`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Quick Billing / POS
          </h1>
          <p className="text-sm text-slate-500">
            Tap products or speak your order. Checkout runs atomically with no-negative-stock protection.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleStartVoice}
            className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition ${
              listening ? "animate-pulse bg-red-600" : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {listening ? "Listening..." : "Voice-to-Bill Mic"}
          </button>
          <button
            type="button"
            onClick={() =>
              applyVoiceTranscript("2 Sona Masoori Rice and 3 Fortune Sunflower Oil")
            }
            className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            Test Demo Voice
          </button>
        </div>
      </div>

      {voiceStatus && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-900">
          {voiceStatus}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {lastSale && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <div>
            <p className="font-bold text-emerald-900">
              Bill Saved: {lastSale.invoice_no} — ₹{Number(lastSale.total).toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-emerald-800">
              Stock deducted atomically via append-only sale_out movement.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  `/sales/${lastSale.id}/invoice-pdf`,
                  `${lastSale.invoice_no}.pdf`
                )
              }
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Download PDF
            </button>
            <a
              href={buildWhatsAppLink(lastSale)}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Share WhatsApp
            </a>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Product Picker */}
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product name, SKU, or scan barcode..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
          <BarcodeScannerButton
            onScan={(code) => {
              const q = code.trim().toLowerCase();
              const match = products.find(
                (p) =>
                  p.sku.toLowerCase() === q ||
                  p.name.toLowerCase().includes(q)
              );
              if (match) {
                addToCart(match);
                setVoiceStatus(`Scanned "${code}" -> Added ${match.name}`);
              } else {
                setQuery(code);
                setVoiceStatus(`Scanned "${code}" -> No product with that SKU`);
              }
            }}
          />

          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">Loading products...</p>
          ) : (
            <div className="grid max-h-[420px] grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={p.current_stock <= 0}
                  onClick={() => addToCart(p)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-slate-900 disabled:opacity-40"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-semibold text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">
                      {p.sku} · Stock: {p.current_stock} {p.unit}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-bold text-slate-900">
                    ₹{p.selling_price}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Cart & Checkout */}
        <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Current Bill ({cart.length})</h2>
            {cart.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                Tap any product or use Voice-to-Bill above to add items.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {cart.map((line) => (
                  <li key={line.product.id} className="flex items-center justify-between py-2">
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold text-slate-900">{line.product.name}</p>
                      <p className="text-xs text-slate-500">₹{line.product.selling_price} each</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(line.product.id, line.quantity - 1)}
                        className="h-7 w-7 rounded bg-slate-100 text-sm font-bold"
                      >
                        -
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(line.product.id, line.quantity + 1)}
                        className="h-7 w-7 rounded bg-slate-100 text-sm font-bold"
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
              <label className="col-span-2">
                <span className="font-semibold text-slate-600">Customer</span>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="font-semibold text-slate-600">Discount (₹)</span>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </label>

              <label>
                <span className="font-semibold text-slate-600">GST (%)</span>
                <input
                  type="number"
                  min={0}
                  max={28}
                  value={taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </label>

              <label>
                <span className="font-semibold text-slate-600">Payment Mode</span>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="CREDIT">Credit</option>
                </select>
              </label>

              <label>
                <span className="font-semibold text-slate-600">Bill Status</span>
                <select
                  value={saleStatus}
                  onChange={(e) => setSaleStatus(e.target.value as "PAID" | "CREDIT")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="PAID">PAID</option>
                  <option value="CREDIT">CREDIT (Udhaar)</option>
                </select>
              </label>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-3">
            <div className="space-y-1 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>GST ({taxRate}%)</span>
                <span>₹{taxAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900">
                <span>Grand Total</span>
                <span>₹{grandTotal.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={handleCheckout}
              className="w-full rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
            >
              {submitting ? "Processing Atomic Sale..." : "Complete Sale & Deduct Stock"}
            </button>
          </div>
        </section>
      </div>

      {/* Recent Bills */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Recent Invoices</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2">Invoice</th>
                <th className="py-2">Customer</th>
                <th className="py-2">Total</th>
                <th className="py-2">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentSales.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 font-mono font-semibold text-slate-900">{s.invoice_no}</td>
                  <td className="py-2.5">{s.customer_name || "Walk-in"}</td>
                  <td className="py-2.5 font-semibold">₹{s.total}</td>
                  <td className="py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        s.status === "PAID"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        downloadProtectedFile(`/sales/${s.id}/invoice-pdf`, `${s.invoice_no}.pdf`)
                      }
                      className="font-semibold text-slate-700 underline"
                    >
                      PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
          <SesInvoiceWidget sales={recentSales} />
    </div>
  );
}
