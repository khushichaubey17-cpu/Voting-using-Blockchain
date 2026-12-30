import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { Contract, JsonRpcProvider, Wallet } from "ethers";
import { createTransport } from "nodemailer";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const env = process.env;
const RPC_URL = env.RPC_URL || "http://127.0.0.1:8545";
const list = (v: string) => v.toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const DOMAINS = list(env.ALLOWED_DOMAINS || "tcetmumbai.in");
const ADMINS = list(env.ADMIN_EMAILS || "admin@tcetmumbai.in");
if (!env.PRIVATE_KEY) throw new Error("Set PRIVATE_KEY in .env");
const mail = env.SMTP_USER
  ? createTransport({ service: env.SMTP_SERVICE || "gmail", auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } })
  : null;

const { address, abi } = JSON.parse(readFileSync("server/deployment.json", "utf8"));
const signer = new Wallet(env.PRIVATE_KEY, new JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 }));
const chain = new Contract(address, abi, signer);

type Candidate = { email: string; branch: string; division: string; points: string };
type Meta = { domain: string; candidates: Candidate[]; voters: Record<string, string> };
const db: { elections: Meta[] } = existsSync("server/data.json")
  ? JSON.parse(readFileSync("server/data.json", "utf8")) : { elections: [] };
const save = () => writeFileSync("server/data.json", JSON.stringify(db));

let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}
const send = async (method: string, ...args: unknown[]) => (await chain[method](...args)).wait();

type Role = "admin" | "candidate" | "voter";
type User = { email: string; role: Role; expires: number };
const otps = new Map<string, { otp: string; expires: number; tries: number; sent: number }>();
const sessions = new Map<string, User>();
const fail = (message: string): never => { throw new Error(message); };
const domainOf = (email: string) => email.split("@")[1];

function checkEmail(raw: unknown, role: unknown) {
  const email = String(raw ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || !DOMAINS.includes(domainOf(email))) fail("Use your college email: " + DOMAINS.join(", "));
  //if (role === "admin" && !ADMINS.includes(email)) fail("This email is not an admin");
  if (role === "candidate" && !db.elections.some((e) => e.candidates.some((c) => c.email === email))) fail("Candidate access denied: this email was not registered by the admin");
  if (!["admin", "candidate", "voter"].includes(String(role))) fail("Choose a role");
  return email;
}
function user(c: Context, role?: Role): User {
  const u = sessions.get(c.req.header("authorization") ?? "");
  if (!u || u.expires < Date.now()) return fail("Please log in again");
  if (role && u.role !== role) return fail("Not allowed for your role");
  return u;
}

const app = new Hono();
app.onError((e: any, c) => c.json({ error: String(e.shortMessage).includes("unknown custom error")
  ? "Vote rejected: already voted, or the voter list changed" : e.reason ?? e.shortMessage ?? e.message }, 400));

app.post("/api/otp", async (c) => {
  const body = await c.req.json();
  const email = checkEmail(body.email, body.role);
  if (Date.now() - (otps.get(email)?.sent ?? 0) < 30_000) fail("Wait 30 seconds before asking for another code");
  const otp = String(randomInt(100000, 1000000));
  otps.set(email, { otp, expires: Date.now() + 5 * 60_000, tries: 0, sent: Date.now() });
  if (mail) await mail.sendMail({ from: env.SMTP_USER, to: email, subject: "College ballot login code", text: `Your code is ${otp}. It lasts 5 minutes.` });
  else console.log(`Login code for ${email}: ${otp}`);
  return c.json({ sentBy: mail ? "email" : "terminal" });
});
app.post("/api/login", async (c) => {
  const body = await c.req.json();
  const email = checkEmail(body.email, body.role);
  const entry = otps.get(email);
  if (!entry || entry.expires < Date.now() || ++entry.tries > 5) fail("Code expired. Ask for a new one");
  if (entry!.otp !== String(body.otp).trim()) fail("Wrong code");
  otps.delete(email);
  const token = randomBytes(24).toString("hex");
  sessions.set(token, { email, role: body.role, expires: Date.now() + 2 * 3600_000 });
  return c.json({ token, email, role: body.role });
});

app.get("/api/elections", async (c) => {
  const u = user(c);
  const out = await Promise.all(db.elections.map(async (meta, id) => {
    if (u.role !== "admin" && meta.domain !== domainOf(u.email)) return null;
    const [title, names, phase, votes] = await chain.get(id);
    const members = Object.values(meta.voters);
    return {
      id, title, names: [...names], phase: Number(phase), domain: meta.domain, members,
      mine: meta.voters[u.email] ?? null,
      // Counts leave the server only for the admin, or after closing.
      votes: u.role === "admin" || Number(phase) === 2 ? votes.map(Number) : null,
      candidates: meta.candidates.map((x) => ({
        points: x.points, branch: x.branch, division: x.division, me: x.email === u.email, email: u.role === "admin" ? x.email : null,
      })),
    };
  }));
  return c.json(out.filter(Boolean));
});

app.post("/api/elections", async (c) => {
  user(c, "admin");
  const { title, domain, candidates } = await c.req.json();
  if (!DOMAINS.includes(domain)) fail("Domain not allowed");
  const emails: string[] = candidates.map((x: any) => String(x.email).trim().toLowerCase());
  if (emails.some((e) => domainOf(e) !== domain) || new Set(emails).size !== emails.length) fail(`Each candidate needs a different @${domain} email`);
  const text = (v: unknown) => String(v ?? "").trim().slice(0, 60);
  if (candidates.some((x: any) => !text(x.name) || !text(x.branch) || !text(x.division))) fail("Fill in name, branch and division for every candidate");
  await inOrder(async () => {
    await send("create", title, candidates.map((x: any) => String(x.name).trim()));
    db.elections.push({ domain, voters: {}, candidates: emails.map((email, i) => ({ email, branch: text(candidates[i].branch), division: text(candidates[i].division), points: "" })) });
    save();
  });
  return c.json({ ok: true });
});
app.post("/api/elections/:id/advance", async (c) => {
  user(c, "admin");
  const id = Number(c.req.param("id"));
  await inOrder(async () => {
    const next = Number((await chain.get(id))[2]) + 1;
    if (next === 1 && !Object.keys(db.elections[id].voters).length) fail("No voter has registered yet");
    await send("setPhase", id, next);
  });
  return c.json({ ok: true });
});
app.post("/api/elections/:id/campaign", async (c) => {
  const u = user(c, "candidate");
  const id = Number(c.req.param("id"));
  const mine = db.elections[id]?.candidates.find((x) => x.email === u.email);
  if (!mine) fail("You are not a candidate in this election");
  if (Number((await chain.get(id))[2]) === 2) fail("The election is closed");
  mine!.points = String((await c.req.json()).points).slice(0, 1000);
  save();
  return c.json({ ok: true });
});
app.post("/api/elections/:id/register", async (c) => {
  const u = user(c, "voter");
  const id = Number(c.req.param("id"));
  const { commitment } = await c.req.json();
  await inOrder(async () => {
    const meta = db.elections[id];
    if (!meta || meta.domain !== domainOf(u.email)) fail("This election is not for your college");
    if (meta.voters[u.email]) fail("This email is already registered");
    await send("register", id, BigInt(commitment));
    meta.voters[u.email] = String(commitment);
    save();
  });
  return c.json({ ok: true });
});
// Deliberately no login here: the proof shows eligibility without saying who is voting.
app.post("/api/vote/:id", async (c) => {
  const proof = await c.req.json();
  await inOrder(() => send("vote", Number(c.req.param("id")), proof));
  return c.json({ ok: true });
});
app.get("/api/config", (c) => c.json({ domains: DOMAINS }));

serve({ fetch: app.fetch, port: 3000, hostname: "127.0.0.1" });
console.log("API on http://127.0.0.1:3000");
console.log(`Admins: ${ADMINS.join(", ")} | Domains: ${DOMAINS.join(", ")} | Login codes: ${mail ? "email" : "shown here"}`);
