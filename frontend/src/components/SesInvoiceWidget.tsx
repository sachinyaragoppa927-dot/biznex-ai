"use client";

import { useState } from "react";
import { getApiBase, getStoredSession } from "@/lib/api";
import { Sale } from "@/types";

export default function SesInvoiceWidget({ sales }: { sales: Sale[] }) {
  const [saleId, setSaleId] = useState("");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const selectedId = saleId || (sales[0] ? String(sales[0].id) : "");

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !email.trim()) return;
    setSending(true);
    setMsg(null);
    setErr(null);
    try {
      const session = getStoredSession();
      const res = await fetch(`${getApiBase()}/sales/${selectedId}/email-invoice`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access ? { Authorization: `Bearer ${session.access}` } : {}),
        },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to send email");
      setMsg(`Invoice email sent via Amazon SES! (ID: ${data.message_id})`);
      setEmail("");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  };

  if (!sales.length) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
      <div>
        <h3 className="text-base font-bold text-slate-900">
          Email Invoice / Udhaar Reminder (Amazon SES)
        </h3>
        <p className="text-xs text-slate-500">
          Send a digital receipt or Udhaar reminder directly to a customer&apos;s email.
        </p>
      </div>
      <form onSubmit={handleSend} className="flex flex-wrap items-center gap-2">
        <select
          value={selectedId}
          onChange={(e) => setSaleId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {sales.map((s) => (
            <option key={s.id} value={s.id}>
              {s.invoice_no} — Rs. {Number((s as any).total_amount ?? (s as any).total ?? (s as any).grand_total ?? 0).toFixed(2)} ({s.status})
            </option>
          ))}
        </select>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Customer verified email..."
          className="flex-1 min-w-[220px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={sending}
          className="rounded-full bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {sending ? "Sending..." : "Send via SES"}
        </button>
      </form>
      {msg && <p className="text-xs font-semibold text-emerald-700">{msg}</p>}
      {err && <p className="text-xs font-semibold text-rose-600">{err}</p>}
    </section>
  );
}
