"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getStoredSession, login, registerBusiness, saveSession } from "@/lib/api";
import { AuthSession } from "@/types";

const NAV_ITEMS = [
  { href: "/", label: "Overview", short: "Home", icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0h6" },
  { href: "/billing", label: "Quick Billing", short: "POS", icon: "M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" },
  { href: "/inventory", label: "Inventory", short: "Stock", icon: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" },
  { href: "/purchases", label: "Purchases", short: "Buy", icon: "M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" },
  { href: "/ai", label: "AI Insights", short: "AI", icon: "M13 10V3L4 14h7v7l9-11h-7z" },
  { href: "/reports", label: "Reports", short: "Reports", icon: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" },
  { href: "/settings", label: "Settings", short: "Staff", icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [session, setSession] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState("");
  const [switchingRole, setSwitchingRole] = useState(false);

  const [mode, setMode] = useState<"login" | "register">("login");
  const [businessName, setBusinessName] = useState("");
  const [gstin, setGstin] = useState("");
  const [username, setUsername] = useState("owner_demo");
  const [password, setPassword] = useState("Password123!");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    const sync = () => setSession(getStoredSession());
    sync();
    setReady(true);
    window.addEventListener("biznex-auth-change", sync);
    return () => window.removeEventListener("biznex-auth-change", sync);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      if (mode === "login") await login(username, password);
      else await registerBusiness({ business_name: businessName, gstin, username, password });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleQuickSwitch = async (demoUser: string) => {
    setSwitchingRole(true);
    try {
      await login(demoUser, "Password123!");
      setProfileOpen(false);
      window.location.reload();
    } finally {
      setSwitchingRole(false);
    }
  };

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;
    if (q.includes("bill") || q.includes("pos")) router.push("/billing");
    else if (q.includes("stock") || q.includes("inv")) router.push("/inventory");
    else if (q.includes("buy") || q.includes("po") || q.includes("sup")) router.push("/purchases");
    else if (q.includes("report") || q.includes("pdf")) router.push("/reports");
    else router.push("/ai");
    setQuickSearch("");
  };

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] text-sm text-stone-500"><span className='astra-splash'><span className='astra-ring'><img src='/logo.png' alt='Astra' className='astra-logo' /></span><span className='astra-title'>BIZNEX AI</span><span className='astra-sub'>by Astra</span><span className='astra-bar'><span className='astra-bar-fill' /></span></span></div>;
  }

  if (!session) { if (pathname?.startsWith('/auth/callback')) return <>{children}</>;
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#FAF8F5] via-[#F5EFE6] to-[#EFE5D5] p-4">
        <div className="w-full max-w-md rounded-3xl border border-amber-200/70 bg-white p-7 shadow-xl shadow-amber-950/5 sm:p-8">
          <div className="mb-6 flex items-center gap-3.5">
            <img src="/logo.png" alt="Astra" className="h-12 w-12 rounded-2xl shadow-md" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-[#1C1714]">BIZNEX AI</h1>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">by Astra</span>
              </div>
              <p className="text-xs text-stone-500">Intelligent Business OS for Indian SMBs</p>
            </div>
          </div>

          <div className="mb-5 grid grid-cols-2 rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            <button type="button" onClick={() => setMode("login")} className={`rounded-lg py-2 transition ${mode === "login" ? "bg-white text-[#1C1714] shadow-sm" : "text-stone-500"}`}>Sign In</button>
            <button type="button" onClick={() => setMode("register")} className={`rounded-lg py-2 transition ${mode === "register" ? "bg-white text-[#1C1714] shadow-sm" : "text-stone-500"}`}>Register Shop</button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {mode === "register" && (
              <>
                <div>
                  <label className="text-xs font-semibold text-stone-700">Shop / Business Name</label>
                  <input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Hubli Mart" className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-amber-600 focus:outline-none" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-stone-700">GSTIN (Optional)</label>
                  <input value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="29ABCDE1234F1Z5" className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-amber-600 focus:outline-none" />
                </div>
              </>
            )}
            <div>
              <label className="text-xs font-semibold text-stone-700">Username</label>
              <input required value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-amber-600 focus:outline-none" />
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-700">Password</label>
              <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-amber-600 focus:outline-none" />
            </div>
            {authError && <div className="rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700">{authError}</div>}
            <button type="submit" disabled={authLoading} className="w-full rounded-xl bg-[#1C1714] py-3 text-sm font-bold text-[#F2C96B] shadow-md transition hover:bg-[#2E251F] disabled:opacity-50">
              {authLoading ? "Signing in..." : mode === "login" ? "Sign In to Workspace" : "Create Business Account"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              const redirect = encodeURIComponent(`${window.location.origin}/auth/callback`);
              window.location.href = `https://ap-southeast-26eupexg1h.auth.ap-southeast-2.amazoncognito.com/login?client_id=10g8cb78f9lkhdsppusj9dvbah&response_type=code&scope=email+openid+profile&redirect_uri=${redirect}`;
            }}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-full border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Sign in with Amazon Cognito
          </button>

          {mode === "login" && (
            <div className="mt-5 rounded-2xl border border-amber-200/60 bg-[#FAF8F5] p-3.5 text-xs text-stone-600">
              <p className="font-semibold text-[#1C1714]">Quick Demo Roles (Password123!):</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {["owner_demo", "manager_demo", "staff_demo"].map((u) => (
                  <button key={u} type="button" onClick={() => { setUsername(u); setPassword("Password123!"); }} className="rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#1C1714] ring-1 ring-amber-300/70 hover:bg-amber-50">
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const initials = session.user.username.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-[#FAF8F5] pb-20 md:flex md:pb-0">
      {/* Clean Google-style Left Navigation Rail */}
      <aside data-collapsed={collapsed ? 'true' : 'false'} style={{ position: 'relative' }} className="hidden w-60 shrink-0 flex-col border-r border-stone-200/80 bg-white md:flex">
        <div className="flex h-16 items-center gap-3 border-b border-stone-100 px-4">
          <img src="/logo.png" alt="Astra" className="h-9 w-9 rounded-xl shadow-sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold tracking-tight text-[#1C1714]">BIZNEX AI</p>
            <p className="text-[11px] font-semibold text-amber-800">by Astra</p>
          </div>
        </div>

        <button type='button' onClick={() => setCollapsed((c) => !c)} title='Toggle sidebar' style={{ position: 'absolute', top: '16px', right: '10px', zIndex: 20 }} className='flex h-8 w-8 items-center justify-center rounded-full border border-amber-200 bg-white/90 text-xs font-bold text-slate-700 shadow-sm hover:bg-amber-50'>☰</button>
        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-semibold transition ${active ? "bg-[#1C1714] text-[#F2C96B] shadow-sm" : "text-stone-600 hover:bg-amber-50/80 hover:text-[#1C1714]"}`}>
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                </svg>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Main Column with Google-Style Top Bar */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-stone-200/80 bg-white/95 px-4 backdrop-blur sm:px-6">
          {/* Mobile Brand */}
          <div className="flex items-center gap-2 md:hidden">
            <img src="/logo.png" alt="Astra" className="h-8 w-8 rounded-lg" />
            <span className="text-sm font-extrabold text-[#1C1714]">BIZNEX AI</span>
          </div>

          {/* Google-Style Global Search Pill */}
          <form onSubmit={handleQuickSearch} className="hidden max-w-md flex-1 md:block">
            <div className="relative">
              <svg className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-stone-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
              </svg>
              <input
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Jump to billing, inventory, reports, or ask Astra AI..."
                className="w-full rounded-full border border-stone-200 bg-[#FAF8F5] py-2 pl-10 pr-4 text-xs text-stone-800 placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none"
              />
            </div>
          </form>

          {/* Right Actions: Quick POS + Profile Avatar Menu */}
          <div className="flex items-center gap-3">
            <Link href="/billing" className="hidden rounded-full bg-[#1C1714] px-3.5 py-1.5 text-xs font-bold text-[#F2C96B] transition hover:bg-[#2E251F] sm:inline-flex">
              + Quick Bill
            </Link>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2 rounded-full border border-amber-200/80 bg-[#FAF8F5] py-1 pl-1 pr-3 text-left transition hover:bg-amber-50"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1C1714] text-xs font-bold text-[#F2C96B]">
                  {initials}
                </span>
                <span className="hidden text-xs font-semibold text-[#1C1714] sm:inline">
                  {session.user.username}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-stone-200 bg-white p-4 shadow-xl shadow-stone-900/10">
                  <div className="flex items-center gap-3 border-b border-stone-100 pb-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1C1714] text-sm font-bold text-[#F2C96B]">
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#1C1714]">{session.user.username}</p>
                      <p className="truncate text-xs text-stone-500">{session.user.business.name}</p>
                      <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {session.user.role}
                      </span>
                    </div>
                  </div>

                  <div className="border-b border-stone-100 py-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                      Switch Demo Role
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {["owner_demo", "manager_demo", "staff_demo"].map((u) => (
                        <button
                          key={u}
                          type="button"
                          disabled={switchingRole || u === session.user.username}
                          onClick={() => handleQuickSwitch(u)}
                          className="rounded-lg border border-stone-200 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-amber-50 disabled:bg-amber-100 disabled:text-amber-900"
                        >
                          {u.replace("_demo", "").toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => { setProfileOpen(false); saveSession(null); }}
                    className="mt-3 w-full rounded-xl bg-stone-100 py-2 text-xs font-bold text-stone-700 transition hover:bg-red-50 hover:text-red-700"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl p-4 sm:p-6">{children}</main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-7 border-t border-stone-200 bg-white px-1 py-1.5 md:hidden">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          return (
            <Link key={item.href} href={item.href} className={`flex flex-col items-center justify-center rounded-lg py-1 text-[10px] font-semibold ${active ? "bg-[#1C1714] text-[#F2C96B]" : "text-stone-500"}`}>
              <svg className="mb-0.5 h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
              </svg>
              {item.short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
