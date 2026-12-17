"use client";
import { useEffect, useRef, useState } from "react";
import { Category } from "@/types";
import { getApiBase, getStoredSession } from "@/lib/api";
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

interface LabelItem {
  name: string;
  confidence: number;
}

interface Props {
  categories: Category[];
  onSelectCategory: (id: string) => void;
}

export default function RekognitionTagButton({ categories, onSelectCategory }: Props) {
  const [busy, setBusy] = useState(false);
  const [camOpen, setCamOpen] = useState(false);
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamOpen(false);
  };

  useEffect(() => () => stopCam(), []);

  const compressImage = (blob: Blob): Promise<Blob> =>
    new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxSide = 640;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(blob);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((out) => resolve(out || blob), "image/jpeg", 0.75);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(blob);
      };
      img.src = url;
    });

  const uploadBlob = async (blob: Blob, filename = "product.jpg") => {
    setBusy(true);
    setErr(null);
    try {
      const session = getStoredSession();
      const smallBlob = await compressImage(blob);
      const form = new FormData();
      form.append("image", smallBlob, "product.jpg");
      const res = await fetch(`${getApiBase()}/inventory/detect-labels`, {
        method: "POST",
        headers: session?.access ? { Authorization: `Bearer ${session.access}` } : {},
        body: form,
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || data?.detail || "Rekognition failed");
      const found: LabelItem[] = data.labels || [];
      setLabels(found);
      for (const lbl of found) {
        const match = categories.find(
          (c) =>
            c.name.toLowerCase().includes(lbl.name.toLowerCase()) ||
            lbl.name.toLowerCase().includes(c.name.toLowerCase())
        );
        if (match) {
          onSelectCategory(String(match.id));
          break;
        }
      }
    } catch (ex: any) {
      setErr(ex?.message || "Failed to scan photo");
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadBlob(file, file.name);
  };

  const openCam = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCamOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch (ex: any) {
      setErr(ex?.message || "Could not open webcam");
    }
  };

  const snapAndScan = () => {
    const v = videoRef.current;
    if (!v) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth || 640;
    canvas.height = v.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    stopCam();
    canvas.toBlob(
      (blob) => {
        if (blob) uploadBlob(blob, "webcam.jpg");
      },
      "image/jpeg",
      0.85
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={camOpen ? stopCam : openCam}
          disabled={busy}
          className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          {camOpen ? "Close Webcam" : "Webcam Scan (Rekognition)"}
        </button>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <input type="file" accept="image/*" className="hidden" onChange={handleFile} disabled={busy} />
          {busy ? "Scanning..." : "Upload Photo"}
        </label>
      </div>

      {camOpen && (
        <div className="flex flex-col gap-2 rounded-xl border border-indigo-200 bg-slate-900 p-2 max-w-xs">
          <video ref={videoRef} playsInline muted className="w-full rounded-lg" />
          <button
            type="button"
            onClick={snapAndScan}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Capture &amp; Detect Labels
          </button>
        </div>
      )}

      {labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {labels.map((l) => (
            <span key={l.name} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
              {l.name} ({l.confidence}%)
            </span>
          ))}
        </div>
      )}
      {err && <p className="text-xs text-rose-600">{err}</p>}
    </div>
  );
}
