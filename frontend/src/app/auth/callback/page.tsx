"use client";

import { useEffect, useRef, useState } from "react";
import { getApiBase, saveSession } from "@/lib/api";

export default function CognitoCallbackPage() {
  const [msg, setMsg] = useState("Signing you in with Amazon Cognito...");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (!code) {
      setMsg("Missing authorization code from Amazon Cognito.");
      return;
    }
    const verifier = window.sessionStorage.getItem("cognito_pkce_verifier") || "";
    window.sessionStorage.removeItem("cognito_pkce_verifier");
    fetch(`${getApiBase()}/auth/cognito`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        redirect_uri: `${window.location.origin}/auth/callback`,
        code_verifier: '',
      }),
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || "Cognito login failed");
        saveSession(data);
        window.location.href = "/";
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Cognito login failed"));
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm font-medium text-slate-800 shadow-sm">
        {msg}
      </div>
    </div>
  );
}