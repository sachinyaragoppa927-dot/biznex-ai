"use client";

import { useEffect, useRef, useState } from "react";

export default function BarcodeScannerButton({
  onScan,
}: {
  onScan: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!open) return;
    let active = true;
    let handled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (!active) return;
        const qr = new Html5Qrcode("biznex-barcode-reader", {
          verbose: false,
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        } as any);
        scannerRef.current = qr;
        await qr.start(
          { facingMode: "environment" },
          { fps: 15, qrbox: { width: 260, height: 140 } },
          (decodedText) => {
            if (handled) return;
            handled = true;
            const code = decodedText.trim();
            setStatus(`Scanned: ${code}`);
            onScanRef.current(code);
            setTimeout(() => {
              qr.stop().catch(() => {});
              setOpen(false);
            }, 50);
          },
          () => {}
        );
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Camera permission denied or unavailable.");
      }
    })();
    return () => {
      active = false;
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
        scannerRef.current = null;
      }
    };
  }, [open]);

  const handleImageScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus("Decoding image...");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const qr = new Html5Qrcode("biznex-barcode-file-tmp", {
        verbose: false,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      } as any);
      const decoded = await qr.scanFile(file, false);
      const code = decoded.trim();
      setStatus(`Scanned: ${code}`);
      onScanRef.current(code);
      qr.clear();
    } catch {
      setStatus("No readable barcode/QR found in that image.");
    }
  };

  return (
    <div className="space-y-2">
      <div id="biznex-barcode-file-tmp" className="hidden" />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setStatus(null);
            setOpen((v) => !v);
          }}
          className="rounded-full border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          {open ? "Close Camera" : "Scan Barcode (Camera)"}
        </button>
        <label className="cursor-pointer rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <input type="file" accept="image/*" className="hidden" onChange={handleImageScan} />
          Scan Barcode Image
        </label>
        {status && <span className="text-xs font-medium text-emerald-700">{status}</span>}
      </div>
      {open && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-black/5 p-2">
          <div id="biznex-barcode-reader" className="mx-auto max-w-xs" />
        </div>
      )}
    </div>
  );
}
