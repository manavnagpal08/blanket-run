"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [requestedRole, setRequestedRole] = useState("volunteer");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/access-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, organizationId, requestedRole }) });
      if (!response.ok) throw new Error(response.status === 429 ? "Too many requests. Please wait before trying again." : "We couldn't submit your request. Please check your details and try again.");
      setSent(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to submit the request."); }
    finally { setBusy(false); }
  }
  const input = "mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-3 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700";
  return <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-5 py-12">
    <Link href="/" className="text-sm font-semibold text-emerald-800 hover:underline">← Back to Blanket Run</Link>
    <div><p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Join a team</p><h1 className="display-heading mt-3 text-4xl font-bold text-emerald-950">Sign up to your organisation</h1><p className="mt-3 text-sm leading-relaxed text-stone-600">Ask an existing organisation to invite you as a volunteer or coordinator. Your requested role does not grant access; a coordinator must review your request.</p></div>
    {sent ? <section role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6"><h2 className="text-lg font-bold text-emerald-950">Request received</h2><p className="mt-2 text-sm text-emerald-900">If the organisation code is valid, its coordinator can review your request. Contact your coordinator to follow up. You cannot sign in until an account has been provisioned.</p><Link href="/login" className="mt-4 inline-block text-sm font-semibold text-emerald-900 underline">Go to sign in</Link></section> : <form onSubmit={submit} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
      <label className="block text-sm font-semibold">Your name<input className={input} required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm font-semibold">Email address<input className={input} required type="email" maxLength={120} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="block text-sm font-semibold">Organisation code<input className={input} required maxLength={64} pattern="[A-Za-z0-9_-]+" value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} /><span className="mt-1 block text-xs font-normal text-stone-500">Ask your coordinator for this code.</span></label>
      <label className="block text-sm font-semibold">Role requested<select className={input} value={requestedRole} onChange={(e) => setRequestedRole(e.target.value)}><option value="volunteer">Volunteer</option><option value="coordinator">Coordinator</option></select></label>
      <p className="text-xs text-stone-500">Do not enter a password here. Your coordinator or administrator must verify your request and provision your account.</p>
      <button disabled={busy} className="w-full rounded-xl bg-emerald-900 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{busy ? "Sending request…" : "Request access"}</button>
    </form>}
    <p className="text-sm text-stone-600">Have an account? <Link href="/login" className="font-semibold text-emerald-800 underline">Sign in</Link>. Or <Link href="/demo" className="font-semibold text-emerald-800 underline">try the fictional demo</Link>.</p>
  </main>;
}
