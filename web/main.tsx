import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Identity, Group, generateProof } from "@semaphore-protocol/core";

type Role = "admin" | "candidate" | "voter";
type Session = { token: string; email: string; role: Role };
type Election = { id: number; title: string; names: string[]; phase: number; domain: string; members: string[]; mine: string | null;
  votes: number[] | null; candidates: { branch: string; division: string; points: string; me: boolean; email: string | null }[] };

async function api(path: string, body?: unknown, token = "") {
  const res = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", authorization: token },
  });
  const data = await res.json().catch(() => ({ error: "Server not reachable. Is npm run server running?" }));
  if (!res.ok || data.error) throw new Error(data.error);
  return data;
}
const PHASES = ["Registration open", "Voting open", "Closed"];
const ARTIFACTS = { wasm: "/zk/semaphore-10.wasm", zkey: "/zk/semaphore-10.zkey" };
const blank = () => ({ name: "", branch: "", division: "", email: "" });

function App() {
  const [session, setSession] = useState<Session | null>(() => JSON.parse(sessionStorage.getItem("session") ?? "null"));
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? "light");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState<Role>("voter");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [list, setList] = useState<Election[]>([]);
  const [domains, setDomains] = useState<string[]>([]);
  const [domain, setDomain] = useState("");
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState([blank(), blank()]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  const logout = () => { sessionStorage.removeItem("session"); setSession(null); setList([]); setSent(false); setOtp(""); };
  const load = async () => {
    if (!session) return;
    try { setList(await api("/elections", undefined, session.token)); }
    catch (e) { setMsg((e as Error).message); if ((e as Error).message.includes("log in")) logout(); }
  };
  useEffect(() => { api("/config").then((c) => { setDomains(c.domains); setDomain(c.domains[0]); }).catch((e) => setMsg(e.message)); }, []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [session]);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("theme", theme); }, [theme]);

  async function act(working: string, job: () => Promise<string>) {
    setBusy(true); setMsg(working);
    try { const done = await job(); await load(); setMsg(done); }
    catch (e) { console.error(e); setMsg("Failed: " + (e as Error).message); }
    setBusy(false);
  }
  const post = (path: string, body: unknown) => api(path, body, session?.token);
  const slot = (id: number) => `voter-${session!.email}-${id}`;
  const identity = (e: Election) => {
    const saved = localStorage.getItem(slot(e.id));
    const me = saved ? Identity.import(saved) : null;
    return me && me.commitment.toString() === e.mine ? me : null;
  };
  const register = (e: Election) => act("Registering…", async () => {
    const me = new Identity();
    localStorage.setItem(slot(e.id), me.export());
    await post(`/elections/${e.id}/register`, { commitment: me.commitment.toString() });
    return "Registered. Vote from this browser once voting opens.";
  });
  const vote = (e: Election, choice: number) => act("Building your private proof. This can take a minute…", async () => {
    const me = identity(e)!;
    const proof = await generateProof(me, new Group(e.members.map(BigInt)), choice, e.id, 10, ARTIFACTS);
    await api("/vote/" + e.id, proof);
    localStorage.setItem("voted-" + e.mine, "1");
    return "Vote recorded";
  });

  const themeButton = <button onClick={() => setTheme(theme === "light" ? "dark" : "light")}>{theme === "light" ? "Dark theme" : "Light theme"}</button>;
  const note = msg && <p className="note" role="status">{msg}</p>;

  if (!session) return <main>
    <header><h1>College ballot</h1>{themeButton}</header>{note}
    <section>
      <h2>Log in</h2>
      <div className="row">{(["voter", "candidate", "admin"] as Role[]).map((r) =>
        <button key={r} className={role === r ? "main" : ""} onClick={() => { setRole(r); setSent(false); }}>{r[0].toUpperCase() + r.slice(1)}</button>)}</div>
      <input type="email" placeholder={`you@${domains[0] ?? "college"}`} value={email} onChange={(x) => { setEmail(x.target.value); setSent(false); }} />
      {sent && <input inputMode="numeric" placeholder="6-digit code" value={otp} onChange={(x) => setOtp(x.target.value)} />}
      <button disabled={busy || !email} onClick={() => act("Sending code…", async () => {
        const r = await api("/otp", { email, role }); setSent(true);
        return r.sentBy === "email" ? "Check your email for the code" : "Demo mode: the code is printed in the server terminal";
      })}>Send code</button>{" "}
      {sent && <button className="main" disabled={busy || otp.length < 6} onClick={() => act("Logging in…", async () => {
        const s = await api("/login", { email, role, otp });
        sessionStorage.setItem("session", JSON.stringify(s)); setSession(s);
        return "Logged in";
      })}>Log in</button>}
    </section>
  </main>;

  const admin = session.role === "admin";
  return <main>
    <header><h1>College ballot</h1><div className="row">{themeButton}<button onClick={() => { logout(); setMsg(""); }}>Log out</button></div></header>
    <p>{session.email}, logged in as {session.role}</p>{note}

    {admin && <section>
      <h2>New election</h2>
      <input placeholder="Election title" value={title} onChange={(x) => setTitle(x.target.value)} />
      <label>College domain <select value={domain} onChange={(x) => setDomain(x.target.value)}>{domains.map((d) => <option key={d}>{d}</option>)}</select></label>{" "}
      <label>Candidates <select value={rows.length} onChange={(x) => setRows(Array.from({ length: Number(x.target.value) }, (_, i) => rows[i] ?? blank()))}>
        {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n}>{n}</option>)}</select></label>
      {rows.map((r, i) => <div className="pair" key={i}>
        {(["name", "branch", "division", "email"] as const).map((f) => <input key={f} placeholder={`Candidate ${i + 1} ${f}`} value={r[f]}
          onChange={(x) => setRows(rows.map((old, j) => (j === i ? { ...old, [f]: x.target.value } : old)))} />)}
      </div>)}
      <button className="main" disabled={busy || !title.trim() || rows.some((r) => Object.values(r).some((v) => !v.trim()))} onClick={() => act("Creating…", async () => {
        await post("/elections", { title: title.trim(), domain, candidates: rows });
        setTitle(""); setRows([blank(), blank()]);
        return "Election created";
      })}>Create election</button>
    </section>}

    {!list.length && <p>No elections to show yet.</p>}
    {[...list].reverse().map((e) => {
      const me = session.role === "voter" ? identity(e) : null;
      const voted = !!localStorage.getItem("voted-" + e.mine);
      const total = e.votes?.reduce((a, b) => a + b, 0) ?? 0;
      const top = Math.max(0, ...(e.votes ?? []));
      return <section key={e.id}>
        <div className="row"><h2>{e.title}</h2><strong>{PHASES[e.phase]}</strong></div>
        {admin && <p>{e.domain}: {e.members.length} registered, {total} voted</p>}
        {session.role === "voter" && <p>{voted ? "You have voted." : me ? "You are registered." : e.mine ? "Registered in another browser. Vote from that one." : "You are not registered."}</p>}
        {!e.votes && <p>Results appear after voting closes.</p>}
        <h3>Campaign</h3>
        {e.names.map((n, i) => {
          const c = e.candidates[i];
          return <div className="cand" key={i}>
            <div className="row">
              <span><strong>{n}</strong>{admin && ` (${c.email})`}{e.votes && `: ${e.votes[i]} votes`}{e.phase === 2 && top > 0 && e.votes?.[i] === top && (e.votes.filter((v) => v === top).length > 1 ? " (tie)" : " (winner)")}</span>
              {me && e.phase === 1 && <button className="main" disabled={busy || voted} onClick={() => vote(e, i)}>Vote for {n}</button>}
            </div>
            <div>Branch: {c.branch}, Division: {c.division}</div>
            {e.votes && <progress max={total || 1} value={e.votes[i]} />}
            {c.me && session.role === "candidate" && e.phase < 2 ? <>
              <textarea rows={4} maxLength={1000} placeholder="Why should students choose you? One point per line." value={drafts[e.id] ?? c.points}
                onChange={(x) => setDrafts({ ...drafts, [e.id]: x.target.value })} />
              <button className="main" disabled={busy} onClick={() => act("Saving…", async () => { await post(`/elections/${e.id}/campaign`, { points: drafts[e.id] ?? c.points }); return "Campaign saved"; })}>Save my points</button>
            </> : <p className="points">{c.points || "No campaign points yet."}</p>}
          </div>;
        })}
        {session.role === "voter" && e.phase === 0 && !e.mine && <button className="main" disabled={busy} onClick={() => register(e)}>Register to vote</button>}
        {admin && e.phase < 2 && <button className="main" disabled={busy || (e.phase === 0 && !e.members.length)}
          onClick={() => act("Updating…", async () => { await post(`/elections/${e.id}/advance`, {}); return "Election updated"; })}>{e.phase ? "Close voting" : "Open voting"}</button>}
      </section>;
    })}
  </main>;
}
createRoot(document.getElementById("root")!).render(<App />);
