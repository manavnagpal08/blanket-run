"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SignInForm } from "@/components/SignInForm";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
      setPassword("");
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-4 py-10">
      <div>
        <Link href="/" className="text-sm font-semibold text-emerald-800 hover:underline">← Back to Blanket Run</Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-stone-900">Welcome to Blanket Run</h1>
        <p className="mt-2 text-sm text-stone-600">Coordinate supplies and deliveries with your organisation.</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{error}</p>}
      <SignInForm email={email} password={password} onEmailChange={setEmail} onPasswordChange={setPassword} onSubmit={submit} submitting={submitting} />
      <p className="text-sm text-stone-600">Want to explore first? <Link href="/" className="font-semibold text-emerald-800 underline">Try the fictional demo</Link>.</p>
    </main>
  );
}
