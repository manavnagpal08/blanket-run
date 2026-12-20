"use client";

import { useState, type FormEvent } from "react";

const DEMO_ACCOUNTS = [
  { email: "coordinator@demo.local", label: "Coordinator" },
  { email: "volunteer-a@demo.local", label: "Volunteer A" },
  { email: "volunteer-b@demo.local", label: "Volunteer B" },
  { email: "other-org@demo.local", label: "Other organisation" },
];

export function SignInForm({ email, password, onEmailChange, onPasswordChange, onSubmit, submitting }: {
  email: string;
  password: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitting: boolean;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const fieldClass = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
  return (
    <section aria-label="Sign in" className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6">
      <h2 className="text-lg font-bold text-stone-900">Sign in to your organisation</h2>
      <p className="mt-1 text-sm text-stone-600">Use the email and password provided by your coordinator. You can also explore the fictional demo without signing in.</p>
      <form onSubmit={onSubmit} className="mt-5 grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="space-y-1.5 text-sm font-medium text-stone-800">
          <span>Email address</span>
          <input className={fieldClass} type="email" required autoComplete="username" placeholder="you@example.com" value={email} onChange={(event) => onEmailChange(event.target.value)} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-stone-800">
          <span>Password</span>
          <span className="relative block">
            <input className={`${fieldClass} pr-16`} type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => onPasswordChange(event.target.value)} />
            <button type="button" aria-pressed={showPassword} aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-2 rounded-lg px-2 text-xs font-semibold text-emerald-800 focus-visible:outline-2">{showPassword ? "Hide" : "Show"}</button>
          </span>
        </label>
        <button type="submit" disabled={submitting} className="btn-tactile rounded-xl bg-emerald-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">{submitting ? "Signing in…" : "Sign in"}</button>
      </form>
      <div className="mt-4 border-t border-stone-100 pt-3">
        <p className="text-xs text-stone-600">Demo accounts: choose a role to fill its email, then enter the password supplied separately.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {DEMO_ACCOUNTS.map((account) => <button key={account.email} type="button" onClick={() => onEmailChange(account.email)} className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">{account.label}</button>)}
        </div>
      </div>
    </section>
  );
}
