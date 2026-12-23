"use client";
import Image from "next/image";
import { useState } from "react";
import sunkeyLogo from "../../sunkey-logo.png";

export default function Login() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw }),
    });
    if (res.ok) window.location.href = "/boms";
    else {
      setErr("Wrong password");
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form onSubmit={submit} className="card p-6 w-full max-w-sm flex flex-col gap-4">
        <Image className="w-full max-w-52 h-auto self-center mb-2" src={sunkeyLogo} alt="Sunkey Design Systems" priority />
        <h1 className="text-lg font-semibold">Sign in</h1>
        <label className="flex flex-col gap-1">
          <span className="muted">Password</span>
          <input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        {err && <div className="badge badge-bad self-start">{err}</div>}
        <button className="btn btn-primary justify-center" disabled={busy || !pw}>
          Sign in
        </button>
      </form>
    </div>
  );
}
