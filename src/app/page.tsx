import Link from "next/link";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#f8f6ef] text-stone-900">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight"><span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-900 text-xl text-white">✳</span>Blanket Run</Link>
        <nav aria-label="Account" className="flex items-center gap-2"><Link href="/login" className="rounded-xl px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-50">Sign in</Link><Link href="/signup" className="rounded-xl border border-emerald-900 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-50">Sign up</Link></nav>
      </header>
      <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-12 sm:px-8 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
        <div>
          <p className="inline-flex rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900">A warmer night starts together</p>
          <h1 className="display-heading mt-6 max-w-2xl text-5xl font-bold text-emerald-950 sm:text-6xl">Help supplies reach people who need them.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-stone-600">Bring shelter requests, donated blankets and volunteer deliveries together in one clear plan.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Link href="/demo" className="rounded-xl bg-emerald-900 px-6 py-3.5 text-sm font-bold text-white hover:bg-emerald-800">Try the fictional demo →</Link><Link href="/login" className="rounded-xl border border-stone-300 bg-white px-6 py-3.5 text-sm font-bold hover:bg-stone-50">Sign in to your organisation</Link></div>
          <p className="mt-4 text-sm text-stone-500">No account needed for the demo. Practice data resets when you refresh.</p>
        </div>
        <div className="rounded-[2rem] border border-emerald-100 bg-white p-6 shadow-[0_20px_70px_rgba(30,70,45,0.08)] sm:p-8" aria-label="How Blanket Run helps">
          <div className="flex items-center justify-between"><p className="text-sm font-bold text-emerald-950">A clearer way to help</p><span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Built for volunteers</span></div>
          <ol className="mt-6 space-y-5">{[{n:"01",title:"See what is needed",text:"Find urgent and unconfirmed shelter requests."},{n:"02",title:"Match available supplies",text:"Plan coverage and reserve a pickup without double-booking."},{n:"03",title:"Follow through together",text:"Track deliveries and review changes when needs shift."}].map((item) => <li key={item.n} className="flex gap-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-xs font-bold text-emerald-800">{item.n}</span><div><h2 className="font-bold">{item.title}</h2><p className="mt-1 text-sm leading-relaxed text-stone-600">{item.text}</p></div></li>)}</ol>
          <div className="mt-7 rounded-xl bg-stone-50 p-4 text-sm text-stone-600">Already part of a team? <Link href="/login" className="font-semibold text-emerald-800 underline">Sign in</Link>. New to Blanket Run? <Link href="/signup" className="font-semibold text-emerald-800 underline">Sign up</Link>.</div>
        </div>
      </section>
      <footer className="mx-auto max-w-6xl border-t border-stone-200 px-5 py-6 text-xs text-stone-500 sm:px-8">Blanket Run · Fictional demonstration data is clearly labelled.</footer>
    </main>
  );
}
