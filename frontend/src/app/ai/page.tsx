"use client";
import TranslateWidget from "@/components/TranslateWidget";
import TranscribeVoiceButton from "@/components/TranscribeVoiceButton";
import { useEffect, useRef, useState } from "react";
import { askAssistant, getApiBase, getForecasts, getStoredSession } from "@/lib/api";
import { AssistantResponse, CategoryForecastItem, ForecastItem } from "@/types";

type ChatThread = { id: string; title: string; updatedAt: string; messages: AssistantResponse[] };
const STORAGE_KEY = "biznex_ai_threads_v1";
const QUICK_PROMPTS = [
  "Which items will run out this week?",
  "What are my top-selling products this month?",
  "Which category sells the most and what is next?",
  "How much customer udhaar / credit is pending?",
  "Give me a quick summary of weekly vs monthly sales and profit.",
];

function renderBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

export default function AiInsightsPage() {
  const [forecasts, setForecasts] = useState<ForecastItem[]>([]);
  const [categoryForecasts, setCategoryForecasts] = useState<CategoryForecastItem[]>([]);
  const [topPredictedCategory, setTopPredictedCategory] = useState<CategoryForecastItem | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(true);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: ChatThread[] = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setThreads(parsed);
          setActiveId(parsed[0].id);
        }
      }
    } catch {}
    getForecasts(7)
      .then((res) => {
        setForecasts(res.forecasts || []);
        setCategoryForecasts(res.category_forecasts || []);
        setTopPredictedCategory(res.top_predicted_category ?? null);
      })
      .catch((err) => setForecastError(err instanceof Error ? err.message : "Demand forecasts require OWNER or MANAGER permissions."))
      .finally(() => setLoadingForecast(false));
  }, []);

  const saveThreads = (next: ChatThread[]) => {
    const trimmed = next.slice(0, 20);
    setThreads(trimmed);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed)); } catch {}
  };

  const activeThread = threads.find((t) => t.id === activeId) || null;
  const history = activeThread ? activeThread.messages : [];

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setAsking(true);
    setChatError(null);
    try {
      const res = await askAssistant(trimmed);
      const now = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      if (activeThread) {
        saveThreads(threads.map((t) => t.id === activeThread.id ? { ...t, updatedAt: now, messages: [res, ...t.messages] } : t));
      } else {
        const nt: ChatThread = { id: String(Date.now()), title: trimmed.slice(0, 40), updatedAt: now, messages: [res] };
        saveThreads([nt, ...threads]);
        setActiveId(nt.id);
      }
      setQuestion("");
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "AI Business Assistant is restricted to OWNER accounts.");
    } finally {
      setAsking(false);
    }
  };

  const stopAudio = () => { if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; audioRef.current = null; } setSpeakingIdx(null); };
  const speakAnswer = async (idx: number, text: string) => {
    if (speakingIdx === idx) { stopAudio(); return; }
    stopAudio();
    const sel = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
    const toRead = sel && sel.length > 2 ? sel : text;
    setSpeakingIdx(idx);
    try {
      const s = getStoredSession();
      const res = await fetch(`${getApiBase()}/ai/speak`, { method: "POST", headers: { "Content-Type": "application/json", ...(s?.access ? { Authorization: `Bearer ${s.access}` } : {}) }, body: JSON.stringify({ text: toRead }) });
      if (res.ok) {
        const blob = await res.blob();
        const audio = new Audio(URL.createObjectURL(blob));
        audioRef.current = audio;
        audio.onended = () => setSpeakingIdx(null);
        await audio.play();
      } else { setSpeakingIdx(null); }
    } catch { setSpeakingIdx(null); }
  };

  const deleteThread = (id: string) => {
    const next = threads.filter((t) => t.id !== id);
    saveThreads(next);
    if (activeId === id) setActiveId(next[0]?.id || null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">AI Insights &amp; Business Assistant</h1>
        <p className="text-sm text-slate-500">Ask anything about your daily sales, categories, low stock, or pending udhaar in plain language.</p>
      </div>

      <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[240px_1fr] lg:p-5">
        <aside className="flex flex-col gap-2 rounded-xl border border-amber-200/70 bg-amber-50/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setActiveId(null)} className="flex-1 rounded-lg bg-[#1C1714] px-3 py-2 text-xs font-semibold text-[#F2C96B]">+ New Chat</button>
            {threads.length > 0 && (
              <button type="button" onClick={() => { saveThreads([]); setActiveId(null); }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-600">Clear</button>
            )}
          </div>
          <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Cached Chats ({threads.length})</p>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {threads.length === 0 ? (
              <p className="px-1 text-xs text-slate-400">Your past AI chats are saved here automatically.</p>
            ) : threads.map((t) => (
              <div key={t.id} className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs ${t.id === activeId ? "bg-[#1C1714] text-white" : "bg-white text-slate-700 hover:bg-amber-100/60"}`}>
                <button type="button" onClick={() => setActiveId(t.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate font-medium">{t.title}</p>
                  <p className={`text-[10px] ${t.id === activeId ? "text-[#F2C96B]" : "text-slate-400"}`}>{t.messages.length} msg · {t.updatedAt}</p>
                </button>
                <button type="button" onClick={() => deleteThread(t.id)} className="rounded px-1.5 py-0.5 text-[11px] opacity-60 hover:opacity-100">×</button>
              </div>
            ))}
          </div>
        </aside>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((p) => (
              <button key={p} type="button" onClick={() => submitQuestion(p)} disabled={asking} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-amber-100/70">{p}</button>
            ))}
          </div>

          <TranslateWidget />

          <TranscribeVoiceButton onTranscript={(t) => setQuestion(t)} />

          <form onSubmit={(e) => { e.preventDefault(); submitQuestion(question); }} className="flex gap-2">
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask anything about your shop sales, categories, stock, or dues..." className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
            <button type="submit" disabled={asking || !question.trim()} className="rounded-xl bg-gradient-to-r from-[#1C1714] via-[#3A2B22] to-[#5B4128] px-5 py-2.5 text-sm font-semibold text-[#F2C96B] shadow-sm disabled:opacity-40">{asking ? "Thinking..." : "Ask AI"}</button>
          </form>

          {chatError && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">{chatError}</div>}

          {history.length > 0 && (
            <div className="space-y-3 pt-1">
              {history.map((item, idx) => (
                <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                  <p className="font-semibold text-slate-900">Q: {item.question}</p>
                  <p className="mt-2 whitespace-pre-line text-slate-700">{renderBold(item.answer)}</p>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">Provider: {item.provider}</span>
                    <button type="button" onClick={() => speakAnswer(idx, item.answer)} title="Listen (or highlight text to hear part)" className={"inline-flex items-center gap-1 rounded px-2.5 py-0.5 font-semibold " + (speakingIdx === idx ? "bg-red-100 text-red-800 hover:bg-red-200" : "bg-amber-100 text-amber-900 hover:bg-amber-200")}>{speakingIdx === idx ? "⏹ Stop" : "🔊 Listen"}</button>
                    <span className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">30d Revenue: ₹{item.cited_metrics.monthly_revenue.toLocaleString("en-IN")}</span>
                    <span className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">Low Stock: {item.cited_metrics.low_stock_count}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">7-Day Category Demand Forecasts (Estimates)</h2>
          {topPredictedCategory && (
            <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-800">
              Top Predicted: {topPredictedCategory.category} ({topPredictedCategory.predicted_demand} units)
            </span>
          )}
        </div>
        {loadingForecast ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Grouping category demand forecasts...</div>
        ) : forecastError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{forecastError}</div>
        ) : categoryForecasts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
            No category demand estimates yet. Add products under categories (e.g., Food, Snacks) and record sales.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categoryForecasts.map((c, idx) => (
              <div key={c.category} className={`rounded-2xl border p-4 shadow-sm ${idx === 0 ? "border-teal-300 bg-teal-50/40" : "border-slate-200 bg-white"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {idx === 0 ? "#1 " : idx === 1 ? "#2 " : ""}{c.category}
                    </p>
                    {typeof c.product_count === "number" && (
                      <p className="text-xs text-slate-500">{c.product_count} products</p>
                    )}
                  </div>
                  <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-800">
                    {c.label || "Estimate"}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-white/80 p-2">
                    <p className="text-slate-500">Est. 7d Demand</p>
                    <p className="font-bold text-slate-900">{c.predicted_demand} units</p>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2">
                    <p className="text-slate-500">Current Stock</p>
                    <p className="font-bold text-slate-900">{c.current_stock ?? 0} units</p>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500">{c.confidence_level || "Category rollup"}</span>
                  {(c.reorder_qty ?? 0) > 0 ? (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">Reorder +{c.reorder_qty}</span>
                  ) : (
                    <span className="font-semibold text-emerald-700">Stock OK</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">7-Day Product Demand Forecasts (Labelled Estimates)</h2>
        {loadingForecast ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Running Pandas + Scikit-learn Ridge model...</div>
        ) : forecastError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{forecastError}</div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {forecasts.map((f) => (
              <div key={f.product_id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{f.product_name}</p>
                    <p className="font-mono text-xs text-slate-400">{f.sku}</p>
                  </div>
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-800">{f.label}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">Est. 7d Demand</p><p className="font-bold text-slate-900">{f.predicted_demand} units</p></div>
                  <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">Current Stock</p><p className="font-bold text-slate-900">{f.current_stock} units</p></div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Est. error: ±<strong>{f.error_metric_mae}</strong> · {f.confidence_level}</span>
                  {f.reorder_qty > 0 ? <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">Reorder +{f.reorder_qty}</span> : <span className="font-semibold text-emerald-700">Stock OK</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}