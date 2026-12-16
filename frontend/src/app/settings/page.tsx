"use client";

import { useEffect, useState } from "react";
import { createStaff, getApiBase, getStaff, getStoredSession } from "@/lib/api";
import { AuthUser } from "@/types";

export default function SettingsPage() {
  const session = getStoredSession();
  const isOwner = session?.user.role === "OWNER";

  const [staff, setStaff] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"MANAGER" | "STAFF">("STAFF");
  const [snsEmail, setSnsEmail] = useState("");
  const [snsMsg, setSnsMsg] = useState<string | null>(null);
  const [auditItems, setAuditItems] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [cloud, setCloud] = useState<any>(null);
  const [loadingCloud, setLoadingCloud] = useState(false);

  const loadCloudStatus = async () => {
    setLoadingCloud(true);
    try {
      const sess = getStoredSession();
      const res = await fetch(`${getApiBase()}/aws/cloud-status`, {
        headers: sess?.access ? { Authorization: `Bearer ${sess.access}` } : {},
      });
      if (res.ok) setCloud(await res.json());
    } finally { setLoadingCloud(false); }
  };

  const loadAudit = async () => {
    setLoadingAudit(true);
    try {
      const sess = getStoredSession();
      const res = await fetch(`${getApiBase()}/aws/audit-log`, {
        headers: sess?.access ? { Authorization: `Bearer ${sess.access}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setAuditItems(data.items || []);
      }
    } finally { setLoadingAudit(false); }
  };

  const subscribeSns = async (e: React.FormEvent) => {
    e.preventDefault();
    setSnsMsg(null);
    const sess = getStoredSession();
    const res = await fetch(`${getApiBase()}/aws/sns-subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(sess?.access ? { Authorization: `Bearer ${sess.access}` } : {}) },
      body: JSON.stringify({ email: snsEmail }),
    });
    const data = await res.json();
    setSnsMsg(data.status || data.error || "Done");
  };

  const load = async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getStaff();
      setStaff(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    if (isOwner) loadCloudStatus();
  }, [isOwner]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createStaff({ username, email, password, role });
      setUsername("");
      setEmail("");
      setPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create staff user.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Business &amp; Staff Settings
        </h1>
        <p className="text-sm text-slate-500">
          {session?.user.business.name} · GSTIN: {session?.user.business.gstin || "Not set"}
        </p>
      </div>

      {!isOwner ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Staff role management is restricted to <strong>OWNER</strong> accounts. You are currently signed in as{" "}
          <strong>{session?.user.role}</strong>.
        </div>
      ) : (
        <>
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
              {error}
            </div>
          )}

          <form
            onSubmit={handleCreate}
            className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-4"
          >
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Staff Username"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (optional)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (6+ chars)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "MANAGER" | "STAFF")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="STAFF">STAFF (Billing &amp; Stock View)</option>
              <option value="MANAGER">MANAGER (Inventory &amp; Purchases)</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white sm:col-span-4"
            >
              + Add Team Member
            </button>
          </form>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-slate-900">Team Members</h2>
            {loading ? (
              <p className="text-sm text-slate-500">Loading staff...</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {staff.map((u) => (
                  <li key={u.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-semibold text-slate-900">{u.username}</p>
                      <p className="text-xs text-slate-500">{u.email || "No email"}</p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800">
                      {u.role}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Live AWS Cloud &amp; Free Tier Dashboard</h2>
                <p className="text-xs text-slate-500">Real-time connection &amp; Free Tier usage across your 11 AWS services ({cloud?.region || "ap-southeast-2"}).</p>
              </div>
              <button type="button" onClick={loadCloudStatus} disabled={loadingCloud} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
                {loadingCloud ? "Checking AWS..." : "Refresh AWS Status"}
              </button>
            </div>
            {cloud && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { name: "Amazon S3", ok: cloud.s3?.connected, usage: `${cloud.s3?.objects ?? 0} files · ${cloud.s3?.mb ?? 0} MB`, limit: cloud.s3?.limit, pct: Math.min(100, Math.max(2, ((cloud.s3?.mb ?? 0) / 5120) * 100)) },
                  { name: "Amazon DynamoDB", ok: cloud.dynamodb?.connected, usage: `${cloud.dynamodb?.items ?? 0} audit rows · ${cloud.dynamodb?.kb ?? 0} KB`, limit: cloud.dynamodb?.limit, pct: Math.min(100, Math.max(2, ((cloud.dynamodb?.kb ?? 0) / 26214400) * 100)) },
                  { name: "Amazon SNS", ok: cloud.sns?.connected, usage: `${cloud.sns?.subscribers ?? 0} subscriber(s)`, limit: cloud.sns?.limit, pct: Math.min(100, Math.max(4, (cloud.sns?.subscribers ?? 0) * 10)) },
                  { name: "Amazon Bedrock", ok: cloud.bedrock?.connected, usage: cloud.bedrock?.model, limit: cloud.bedrock?.limit, pct: 8 },
                  { name: "Amazon CloudWatch", ok: cloud.cloudwatch?.connected, usage: cloud.cloudwatch?.detail, limit: cloud.cloudwatch?.limit, pct: 2 },
                              { name: "Amazon Rekognition", ok: cloud.rekognition?.connected, usage: cloud.rekognition?.detail, limit: cloud.rekognition?.limit, pct: 3 },
                              { name: "Amazon Polly", ok: cloud.polly?.connected, usage: `Voice: ${cloud.polly?.voice}`, limit: cloud.polly?.limit, pct: 5 },
                                { name: "Amazon Textract", ok: cloud.textract?.connected, usage: cloud.textract?.detail, limit: cloud.textract?.limit, pct: 4 },
                { name: "Amazon Translate", ok: cloud.translate?.connected, usage: cloud.translate?.detail, limit: cloud.translate?.limit, pct: 4 },
                { name: "Amazon SES", ok: cloud.ses?.connected, usage: cloud.ses?.detail, limit: cloud.ses?.limit, pct: 4 },
                              { name: "Amazon Cognito", ok: cloud.cognito?.connected, usage: cloud.cognito?.detail, limit: cloud.cognito?.limit, pct: 4 },
              ].map((svc) => (
                  <div key={svc.name} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{svc.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${svc.ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`}>
                        {svc.ok ? "LIVE" : "OFFLINE"}
                      </span>
                    </div>
                    <p className="font-medium text-slate-700">{svc.usage}</p>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${svc.pct}%` }} />
                    </div>
                    <p className="text-[11px] text-slate-500">{svc.limit}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">AWS Cloud Alerts &amp; Audit Ledger (SNS + DynamoDB)</h2>
              <p className="text-xs text-slate-500">Subscribe for instant low-stock email alerts and inspect your cloud stock audit log.</p>
            </div>
            <form onSubmit={subscribeSns} className="flex flex-wrap gap-2">
              <input type="email" required value={snsEmail} onChange={(e) => setSnsEmail(e.target.value)} placeholder="owner@shop.com for Amazon SNS alerts" className="min-w-[240px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">Subscribe SNS</button>
            </form>
            {snsMsg && <p className="text-xs font-semibold text-emerald-700">{snsMsg}</p>}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Amazon DynamoDB (`biznex_audit_log`)</span>
                <button type="button" onClick={loadAudit} disabled={loadingAudit} className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700">
                  {loadingAudit ? "Loading..." : "Refresh Cloud Log"}
                </button>
              </div>
              {auditItems.length > 0 && (
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {auditItems.map((it) => (
                    <div key={it.timestamp_id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span><strong>{it.event_type}</strong> · {it.product_name} ({it.qty_delta > 0 ? `+${it.qty_delta}` : it.qty_delta})</span>
                      <span className="text-slate-500">Stock: {it.new_stock} · {it.actor}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
