"use client";

import { useEffect, useState } from "react";
import { downloadProtectedFile, getReportSummary, getSales } from "@/lib/api";
import { BusinessSummary, Sale } from "@/types";

const fmt = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ReportsPage() {
  const [range, setRange] = useState<"daily" | "weekly" | "monthly">("monthly");
  const [summary, setSummary] = useState<BusinessSummary | null>(null);
  const [creditSales, setCreditSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    Promise.all([getReportSummary(range), getSales()])
      .then(([sum, salesRes]) => {
        setSummary(sum);
        setCreditSales((salesRes.sales || []).filter((s) => s.status === "CREDIT"));
      })
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : "Reports require OWNER or MANAGER permissions."
        )
      )
      .finally(() => setLoading(false));
  }, [range]);

  const rev = summary?.total_revenue ?? 0;
  const profit = summary?.gross_profit ?? 0;
  const cogs = summary?.cogs ?? Math.max(0, rev - profit);
  const dues = summary?.customer_dues ?? 0;
  const maxBar = Math.max(rev, profit, cogs, dues, 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Business Reports &amp; Exports
          </h1>
          <p className="text-sm text-slate-500">
            Track daily, weekly, or monthly sales, profit, and pending udhaar—export to PDF or Excel.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={async () => {
              setExporting("pdf");
              setExportMsg(null);
              try {
                await downloadProtectedFile(`/reports/export?range=${range}&file_type=pdf`, `biznex-${range}.pdf`);
                setExportMsg(`Downloaded biznex-${range}.pdf and backed up to Amazon S3!`);
              } finally {
                setExporting(null);
              }
            }}
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {exporting === "pdf" ? "Generating PDF..." : "Export PDF"}
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={async () => {
              setExporting("xlsx");
              setExportMsg(null);
              try {
                await downloadProtectedFile(`/reports/export?range=${range}&file_type=xlsx`, `biznex-${range}.xlsx`);
                setExportMsg(`Downloaded biznex-${range}.xlsx and backed up to Amazon S3!`);
              } finally {
                setExporting(null);
              }
            }}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            {exporting === "xlsx" ? "Generating Excel..." : "Export Excel (.xlsx)"}
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        {(["daily", "weekly", "monthly"] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRange(r)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize ${
              range === r ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      {exportMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {exportMsg}
        </div>
      )}

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : loading || !summary ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading {range} financial summary...
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Revenue ({range})</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">₹{fmt(rev)}</p>
              <p className="text-xs text-slate-500">{summary.sales_count} invoices</p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5">
              <p className="text-xs font-medium text-emerald-800">Gross Profit</p>
              <p className="mt-1 text-2xl font-bold text-emerald-800">₹{fmt(profit)}</p>
              <p className="text-xs text-emerald-700">Margin: {summary.gross_margin_percent ?? 0}%</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
              <p className="text-xs font-medium text-amber-800">Pending Customer Dues</p>
              <p className="mt-1 text-2xl font-bold text-amber-800">₹{fmt(dues)}</p>
              <p className="text-xs text-amber-700">Udhaar (Pay Later) invoices</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">Financial Breakdown ({range})</h2>
              {[
                { label: "Total Sales Revenue", val: rev, bar: "bg-slate-900" },
                { label: "Purchase / Stock Cost", val: cogs, bar: "bg-blue-500" },
                { label: "Gross Profit", val: profit, bar: "bg-emerald-500" },
                { label: "Pending Udhaar", val: dues, bar: "bg-amber-500" },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium text-slate-700">
                    <span>{row.label}</span>
                    <span className="font-bold text-slate-900">₹{fmt(row.val)}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${row.bar} transition-all duration-500`}
                      style={{ width: `${Math.max(4, Math.round((row.val / maxBar) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </section>

            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Who Owes Udhaar ({creditSales.length})</h2>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  Pay Later
                </span>
              </div>
              {creditSales.length === 0 ? (
                <p className="text-xs text-slate-500">All customer bills are paid!</p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {creditSales.slice(0, 12).map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/40 px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900">{s.customer_name || "Walk-in Customer"}</p>
                        <p className="text-[11px] text-slate-500">{s.invoice_no} · {new Date(s.created_at).toLocaleDateString("en-IN")}</p>
                      </div>
                      <span className="font-bold text-amber-900">₹{fmt(Number(s.total))}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
