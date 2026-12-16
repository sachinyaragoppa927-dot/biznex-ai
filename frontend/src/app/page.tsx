"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  getForecasts,
  getProducts,
  getReportSummary,
  getStoredSession,
} from "@/lib/api";
import { BusinessSummary, ForecastItem, Product } from "@/types";

export default function OverviewPage() {
  const session = getStoredSession();
  const isOwnerOrManager =
    session?.user.role === "OWNER" || session?.user.role === "MANAGER";

  const [daily, setDaily] = useState<BusinessSummary | null>(null);
  const [monthly, setMonthly] = useState<BusinessSummary | null>(null);
  const [forecasts, setForecasts] = useState<ForecastItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (isOwnerOrManager) {
          const [d, m, f] = await Promise.all([
            getReportSummary("daily"),
            getReportSummary("monthly"),
            getForecasts(7),
          ]);
          if (!active) return;
          setDaily(d);
          setMonthly(m);
          setForecasts(f.forecasts.filter((x) => x.reorder_qty > 0).slice(0, 5));
        } else {
          const p = await getProducts();
          if (!active) return;
          setProducts(p.products);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load overview.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [isOwnerOrManager]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading shop overview...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-800">
        {error}
      </div>
    );
  }

  if (!isOwnerOrManager) {
    const lowStock = products.filter(
      (p) => p.low_stock_threshold > 0 && p.current_stock <= p.low_stock_threshold
    );
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Counter Staff Overview</h1>
            <p className="text-sm text-slate-500">
              Quick access to counter billing and live shelf stock.
            </p>
          </div>
          <Link
            href="/billing"
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Open Quick Billing (POS)
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Active Products</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{products.length}</p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-xs font-medium text-amber-800">Low-Stock Alerts</p>
            <p className="mt-1 text-2xl font-bold text-amber-800">{lowStock.length}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Business Overview
          </h1>
          <p className="text-sm text-slate-500">
            Live sales, profit margin, low-stock alerts, and cash stuck in slow items.
          </p>
        </div>
        <Link
          href="/billing"
          className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          + New Sale Bill
        </Link>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Sales</p>
          <p className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">
            ₹{(daily?.total_revenue ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {daily?.sales_count ?? 0} bill(s) today
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
          <p className="text-xs font-medium text-emerald-800">30d Gross Margin</p>
          <p className="mt-1 text-xl font-bold text-emerald-800 sm:text-2xl">
            {monthly?.gross_margin_percent ?? 0}%
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700">
            ₹{(monthly?.gross_profit ?? 0).toLocaleString("en-IN")} profit
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm">
          <p className="text-xs font-medium text-amber-800">Low-Stock Alerts</p>
          <p className="mt-1 text-xl font-bold text-amber-800 sm:text-2xl">
            {monthly?.low_stock_count ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-700">Items at/below threshold</p>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 shadow-sm">
          <p className="text-xs font-medium text-red-800">Dead-Stock Cash Trap</p>
          <p className="mt-1 text-xl font-bold text-red-800 sm:text-2xl">
            ₹{(monthly?.dead_stock_locked_value ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="mt-0.5 text-[11px] text-red-700">
            {monthly?.dead_stock_count ?? 0} item(s) unsold 30+ days
          </p>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Low-Stock + Dead-Stock Alerts */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Low-Stock Alerts</h2>
            <Link href="/purchases" className="text-xs font-semibold text-slate-700 underline">
              Reorder →
            </Link>
          </div>
          {monthly && monthly.low_stock_items.length > 0 ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {monthly.low_stock_items.map((item) => (
                <li key={item.product_id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold text-slate-900">{item.name}</p>
                    <p className="font-mono text-xs text-slate-400">{item.sku}</p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                    {item.quantity} left (min {item.low_stock_threshold})
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">All products are comfortably stocked.</p>
          )}

          {monthly && monthly.dead_stock_items.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-red-700">
                Dead-Stock Cash Trap (Unsold 30+ Days)
              </h3>
              <ul className="space-y-1.5 text-xs">
                {monthly.dead_stock_items.map((d) => (
                  <li
                    key={d.product_id}
                    className="flex items-center justify-between rounded-lg bg-red-50/70 px-3 py-2 text-red-900"
                  >
                    <span className="font-semibold">
                      {d.name} ({d.quantity} units)
                    </span>
                    <span className="font-bold">
                      ₹{(d.locked_value ?? 0).toLocaleString("en-IN")} stuck
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* AI Reorder Suggestions */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              AI Reorder Suggestions (7-Day Estimate)
            </h2>
            <Link href="/ai" className="text-xs font-semibold text-slate-700 underline">
              Open AI Assistant →
            </Link>
          </div>
          {forecasts.length === 0 ? (
            <p className="text-sm text-slate-500">
              No urgent reorders predicted for the next 7 days.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {forecasts.map((f) => (
                <li key={f.product_id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold text-slate-900">{f.product_name}</p>
                    <p className="text-xs text-slate-500">
                      Est. demand: {f.predicted_demand} · MAE: {f.error_metric_mae} ·{" "}
                      {f.confidence_level}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-bold text-emerald-300">
                    Order +{f.reorder_qty}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
