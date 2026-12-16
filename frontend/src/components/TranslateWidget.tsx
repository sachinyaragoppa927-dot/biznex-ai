"use client";

import { useState } from "react";
import { getApiBase, getStoredSession } from "@/lib/api";

const LANGS = [
  { code: "hi", label: "Hindi (हिन्दी)" },
  { code: "kn", label: "Kannada (ಕನ್ನಡ)" },
  { code: "ta", label: "Tamil (தமிழ்)" },
  { code: "te", label: "Telugu (తెలుగు)" },
  { code: "mr", label: "Marathi (मराठी)" },
  { code: "en", label: "English" },
];

export default function TranslateWidget() {
  const [text, setText] = useState("");
  const [lang, setLang] = useState("kn");
  const [result, setResult] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTranslate = async () => {
    const selected = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
    const input = text.trim() || selected;
    if (!input) {
      setError("Highlight any AI answer above or paste text below to translate.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const session = getStoredSession();
      const res = await fetch(`${getApiBase()}/ai/translate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access ? { Authorization: `Bearer ${session.access}` } : {}),
        },
        body: JSON.stringify({ text: input, target_lang: lang }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Translation failed");
      setResult(data.translated_text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Regional Language Translator (Amazon Translate)
          </h3>
          <p className="text-xs text-slate-500">
            Highlight any AI answer or paste text to translate into Indian regional languages.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
          >
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleTranslate}
            disabled={loading}
            className="rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {loading ? "Translating..." : "Translate"}
          </button>
        </div>
      </div>
      <textarea
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Optional: paste text here (or just highlight an answer above and click Translate)"
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
      />
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      {result && (
        <div className="rounded-xl bg-indigo-50/70 p-3 text-sm text-slate-800 whitespace-pre-wrap">
          {result}
        </div>
      )}
    </div>
  );
}
