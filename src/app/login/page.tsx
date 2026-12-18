"use client";
import { useState } from "react";

export default function LoginPage() {
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: form.get("username"), password: form.get("password") }) });
    if (response.ok) window.location.assign("/"); else setError("Unable to sign in. Check your credentials.");
  }
  return <main style={{ maxWidth: 380, margin: "10vh auto", padding: 24 }}><h1>Blanket Run</h1><p>Coordinator sign in</p><form onSubmit={submit}><label>Username <input name="username" autoComplete="username" required /></label><br /><label>Password <input name="password" type="password" autoComplete="current-password" required /></label><br /><button type="submit">Sign in</button></form>{error && <p role="alert">{error}</p>}</main>;
}
