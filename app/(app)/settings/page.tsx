"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

interface Status { database: boolean; login: boolean; digikey: boolean; mouser: boolean }

export default function SettingsPage() {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/api/status").then(setS).catch(() => {});
  }, []);
  const row = (label: string, on: boolean | undefined, hint: string) => (
    <tr>
      <td className="font-medium">{label}</td>
      <td>{on === undefined ? "…" : on ? <span className="badge badge-good">Configured</span> : <span className="badge badge-warn">Not set</span>}</td>
      <td className="muted">{hint}</td>
    </tr>
  );
  return (
    <div className="flex flex-col gap-4 max-w-4xl">
      <h1 className="text-xl font-semibold">Settings</h1>
      <p className="muted">
        Keys and passwords are set as environment variables (Vercel → Project → Settings → Environment Variables), never in the browser.
        Redeploy after changing them.
      </p>
      <div className="card overflow-auto">
        <table className="dt">
          <thead><tr><th>Item</th><th>Status</th><th>Variable(s)</th></tr></thead>
          <tbody>
            {row("Database", s?.database, "DATABASE_URL (set automatically by the Neon integration)")}
            {row("Login", s?.login, "APP_PASSWORD and AUTH_SECRET. Without APP_PASSWORD anyone with the URL can use the app.")}
            {row("DigiKey API", s?.digikey, "DIGIKEY_CLIENT_ID, DIGIKEY_CLIENT_SECRET")}
            {row("Mouser API", s?.mouser, "MOUSER_API_KEY")}
          </tbody>
        </table>
      </div>
      <form
        onSubmit={async (e) => { e.preventDefault(); await fetch("/api/logout", { method: "POST" }); window.location.href = "/login"; }}
      >
        {s?.login && <button className="btn">Sign out</button>}
      </form>
    </div>
  );
}
