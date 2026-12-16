"use client";
import { useRef, useState } from "react";

interface Props {
  onTranscript: (text: string) => void;
}

export default function TranscribeVoiceButton({ onTranscript }: Props) {
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<any>(null);

  const toggleListening = () => {
    setError(null);
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError("Voice input works in Chrome or Edge.");
      return;
    }

    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (e: any) => {
      const text = e.results?.[0]?.[0]?.transcript?.trim();
      if (text) {
        onTranscript(text);
      }
    };

    rec.onerror = (e: any) => {
      setError("Voice error: " + (e.error || "mic permission denied"));
      setListening(false);
    };

    rec.onend = () => {
      setListening(false);
    };

    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <select
          value={lang}
          onChange={(e) => setLang(e.target.value)}
          disabled={listening}
          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700"
        >
          <option value="en-IN">English (India)</option>
          <option value="hi-IN">Hindi (हिन्दी)</option>
          <option value="kn-IN">Kannada (ಕನ್ನಡ)</option>
          <option value="ta-IN">Tamil (தமிழ்)</option>
        </select>
        <button
          type="button"
          onClick={toggleListening}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition ${
            listening ? "bg-red-600 hover:bg-red-700" : "bg-amber-600 hover:bg-amber-700"
          }`}
        >
          {listening ? "Stop Listening" : "Voice Input"}
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
