"use client";

import { useCallback, useEffect, useState } from "react";

type AccessRequest = { id: string; name: string; email: string; requestedRole: "volunteer" | "coordinator"; createdAt: string };
export function AccessRequests({ orgId }: { orgId: string }) {
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const response = await fetch("/api/access-requests", { cache: "no-store" }); if (!response.ok) throw new Error(); const body = await response.json(); setRequests(body.requests); }
    catch { setMessage("Could not load access requests. Try again."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function approve(id: string) {
    setBusy(true); setMessage("");
    try {
      const csrf = document.cookie.split("; ").find((part) => part.startsWith("br_csrf="))?.slice("br_csrf=".length);
      const response = await fetch(`/api/access-requests/${encodeURIComponent(id)}/approve`, { method: "POST", headers: { "X-CSRF-Token": csrf ? decodeURIComponent(csrf) : "" } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not approve the request.");
      setMessage("Invitation sent. The new member must use the temporary password in their email and set a new password.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not approve the request."); }
    finally { setBusy(false); }
  }
  return <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5" aria-label="Account requests">
    <h2 className="text-lg font-bold">Account requests</h2><p className="mt-1 text-sm text-stone-600">Organisation code: <strong>{orgId}</strong>. Verify each person's identity and requested role outside the app before approving. Approval sends a temporary sign-in password by email.</p>
    {message && <p role="status" className="mt-3 rounded-xl bg-stone-100 p-3 text-sm">{message}</p>}
    {requests.length === 0 ? <p className="mt-4 text-sm text-stone-500">No pending requests.</p> : <ul className="mt-4 space-y-3">{requests.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3"><div><p className="font-semibold">{item.name}</p><p className="text-sm text-stone-600">{item.email} · requested {item.requestedRole}</p></div><button type="button" disabled={busy} onClick={() => void approve(item.id)} className="rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve and invite</button></li>)}</ul>}
  </section>;
}
