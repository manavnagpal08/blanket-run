"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SignInForm } from "@/components/SignInForm";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [challenge, setChallenge] = useState<{ session: string; username: string } | null>(null);
  const [newPassword, setNewPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to sign in. Please try again.");
      if (result.challenge === "NEW_PASSWORD_REQUIRED" && result.session && result.username) {
        setPassword("");
        setChallenge({ session: result.session, username: result.username });
        setSubmitting(false);
        return;
      }
      setPassword("");
      window.location.assign("/workspace/coverage");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in. Please try again.");
      setSubmitting(false);
    }
  }

  async function completeInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge) return;
    setSubmitting(true); setError("");
    try {
      const response = await fetch("/api/auth/complete-invitation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...challenge, password: newPassword }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to complete sign in.");
      setNewPassword(""); setChallenge(null); window.location.assign("/workspace/coverage");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to complete sign in."); setSubmitting(false); }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-4 py-10">
      <div>
        <Link href="/" className="text-sm font-semibold text-emerald-800 hover:underline">← Back to Blanket Run</Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-stone-900">Welcome to Blanket Run</h1>
        <p className="mt-2 text-sm text-stone-600">Coordinate supplies and deliveries with your organisation.</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{error}</p>}
      {challenge ? <form onSubmit={completeInvitation} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6">
        <h2 className="text-lg font-bold">Set your new password</h2><p className="text-sm text-stone-600">Your temporary password has been accepted. Choose at least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p>
        <label className="block text-sm font-semibold">New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-3" /></label>
        <button disabled={submitting} className="rounded-xl bg-emerald-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{submitting ? "Saving…" : "Set password and sign in"}</button>
        <button type="button" onClick={() => { setChallenge(null); setNewPassword(""); setError(""); }} className="ml-3 text-sm font-semibold text-emerald-800 underline">Start over</button>
      </form> : <SignInForm email={email} password={password} onEmailChange={setEmail} onPasswordChange={setPassword} onSubmit={submit} submitting={submitting} />}
      {!challenge && <p className="text-sm text-stone-600">New to your organisation? <Link href="/signup" className="font-semibold text-emerald-800 underline">Sign up</Link>.</p>}
      <p className="text-sm text-stone-600">Want to explore first? <Link href="/demo" className="font-semibold text-emerald-800 underline">Try the fictional demo</Link>.</p>
    </main>
  );
}
