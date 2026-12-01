// House Fund — server logic. Storage: Netlify Blobs (passed in as `store`).
// Every request (except the public member list) must carry the person's id and PIN.
import { createHash, timingSafeEqual } from "node:crypto";

const DEFAULT_CONFIG = {
  members: [
    { id: "vignesh", en: "Vignesh V", ta: "விக்னேஷ் வெ", parts: [{ en: "Contribution", ta: "பங்களிப்பு", amount: 1000000 }] },
    { id: "venkatesh", en: "Venkatesh R T", ta: "வெங்கடேஷ் ர த", parts: [
      { en: "Cash", ta: "ரொக்கம்", amount: 300000 },
      { en: "Old house sale", ta: "பழைய வீடு விற்ற தொகை", amount: 7700000 } ] },
    { id: "gowtham", en: "Gowtham Raj V", ta: "கௌதம் ராஜ் வெ", parts: [{ en: "Contribution", ta: "பங்களிப்பு", amount: 1500000 }] },
  ],
  categories: [
    { id: "land", en: "Land purchase", ta: "நிலம் வாங்குதல்", subs: [
      { id: "land-cost", en: "Land cost", ta: "நில விலை" },
      { id: "registration", en: "Registration fee", ta: "பதிவுக் கட்டணம்" },
      { id: "stamp-duty", en: "Stamp duty", ta: "முத்திரைத் தீர்வை" },
      { id: "broker", en: "Broker commission", ta: "தரகர் கமிஷன்" },
      { id: "legal", en: "Legal & documents", ta: "சட்ட ஆவணங்கள்" } ] },
    { id: "construction", en: "House construction", ta: "வீடு கட்டுமானம்", subs: [
      { id: "plan-approval", en: "Plan approval", ta: "வரைபட அனுமதி" },
      { id: "materials", en: "Building materials", ta: "கட்டுமானப் பொருட்கள்" },
      { id: "labour", en: "Labour", ta: "கூலி" },
      { id: "contractor", en: "Contractor payment", ta: "ஒப்பந்ததாரர் கட்டணம்" },
      { id: "electrical", en: "Electrical", ta: "மின் வேலை" },
      { id: "plumbing", en: "Plumbing", ta: "குழாய் வேலை" },
      { id: "interior", en: "Interior & finishing", ta: "உள் அலங்காரம்" } ] },
    { id: "shifting", en: "House shifting", ta: "வீடு மாற்றம்", subs: [
      { id: "packers", en: "Packers & movers", ta: "பேக்கர்ஸ் & மூவர்ஸ்" },
      { id: "transport", en: "Transport", ta: "போக்குவரத்து" } ] },
    { id: "rental", en: "Rental house", ta: "வாடகை வீடு", subs: [
      { id: "deposit", en: "Advance deposit", ta: "முன்பணம்" } ] },
  ],
};

const AUDIT_PAGE = 300;
const MAX_FAILS = 5, LOCK_MS = 5 * 60 * 1000;

class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const hash = (s) => createHash("sha256").update(String(s)).digest();
const lbl = (o) => (o ? { en: o.en, ta: o.ta } : null);
const pledgeOf = (m) => (m.parts || []).reduce((s, p) => s + (+p.amount || 0), 0);
const slug = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "c" + Date.now().toString(36);
const monthKey = (at) => "audit-" + new Date(at).toISOString().slice(0, 7);

// Read-modify-write with ETag check, so two people saving at once never overwrite each other.
async function mutate(store, key, init, fn) {
  for (let i = 0; i < 8; i++) {
    const cur = await store.getWithMetadata(key, { type: "json" });
    const data = cur ? cur.data : structuredClone(init);
    const out = await fn(data);
    const res = await store.setJSON(key, data, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (res.modified) return out;
    await sleep(40 + Math.random() * 160);
  }
  throw new HttpError(409, "busy");
}

async function getConfig(store) {
  const c = await store.get("config", { type: "json" });
  if (c) return c;
  await store.setJSON("config", DEFAULT_CONFIG, { onlyIfNew: true });
  return (await store.get("config", { type: "json" })) || DEFAULT_CONFIG;
}
const getList = async (store, key) => ((await store.get(key, { type: "json" })) || { items: [] }).items;

async function addAudit(store, by, kind, data) {
  const at = Date.now();
  const entry = { at, by, kind, ...data };
  await mutate(store, monthKey(at), { items: [] }, (d) => { d.items.push(entry); });
  return entry;
}
async function readAudit(store, beforeMonth) {
  const { blobs } = await store.list({ prefix: "audit-" });
  let months = blobs.map((b) => b.key).sort().reverse();
  if (beforeMonth) months = months.filter((k) => k < "audit-" + beforeMonth);
  const out = []; let i = 0;
  for (; i < months.length && out.length < AUDIT_PAGE; i++) out.push(...(await getList(store, months[i])));
  out.sort((a, b) => b.at - a.at);
  return { audit: out, auditOlder: i < months.length ? months[i - 1].slice(6) : null };
}

// ---------- auth ----------
async function checkAuth(store, env, cfg, member, pin) {
  if (!cfg.members.some((m) => m.id === member)) throw new HttpError(401, "bad_login");
  const want = env("PIN_" + member.toUpperCase());
  if (!want) throw new HttpError(500, "pin_not_set");
  const key = "auth-fail-" + member;
  const f = (await store.get(key, { type: "json" })) || { n: 0, until: 0 };
  if (f.until > Date.now()) throw new HttpError(429, "locked");
  if (timingSafeEqual(hash(pin), hash(want))) { if (f.n) await store.delete(key); return; }
  const n = f.n + 1;
  await store.setJSON(key, n >= MAX_FAILS ? { n: 0, until: Date.now() + LOCK_MS } : { n, until: 0 });
  await sleep(800);
  throw new HttpError(n >= MAX_FAILS ? 429 : 401, n >= MAX_FAILS ? "locked" : "bad_login");
}

// ---------- validation ----------
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function amountOf(v) { const n = Math.round(Number(v) * 100) / 100; if (!(n > 0 && n < 1e10)) throw new HttpError(400, "bad_amount"); return n; }
function text(v, max) { return String(v ?? "").trim().slice(0, max); }
function dateOf(v) { const d = text(v, 10); if (d && !DATE_RE.test(d)) throw new HttpError(400, "bad_date"); return d; }
function isMember(cfg, id) { return cfg.members.some((m) => m.id === id); }

function cleanExpense(cfg, b) {
  if (!isMember(cfg, b.member)) throw new HttpError(400, "bad_member");
  const cat = cfg.categories.find((c) => c.id === b.cat);
  if (!cat || !(cat.subs || []).some((s) => s.id === b.sub)) throw new HttpError(400, "bad_category");
  return { member: b.member, amount: amountOf(b.amount), date: dateOf(b.date), cat: b.cat, sub: b.sub, note: text(b.note, 200) };
}
function cleanDebt(cfg, b) {
  if (!isMember(cfg, b.from) || !isMember(cfg, b.to) || b.from === b.to) throw new HttpError(400, "bad_member");
  return { from: b.from, to: b.to, amount: amountOf(b.amount), kind: b.kind === "repay" ? "repay" : "loan", date: dateOf(b.date), note: text(b.note, 200) };
}
const snapE = (cfg, e) => { const c = cfg.categories.find((x) => x.id === e.cat); return { member: e.member, amount: e.amount, date: e.date, cat: e.cat, sub: e.sub, note: e.note, c: lbl(c), s: lbl((c?.subs || []).find((s) => s.id === e.sub)) }; };
const snapD = (d) => ({ from: d.from, to: d.to, amount: d.amount, kind: d.kind, date: d.date, note: d.note });

async function fullState(store, cfg) {
  const [expenses, debts, a] = await Promise.all([getList(store, "expenses"), getList(store, "debts"), readAudit(store)]);
  return { config: cfg || (await getConfig(store)), expenses, debts, ...a };
}

// ---------- record handlers (expenses / debts) ----------
async function putRecord(store, cfg, me, kind, id, body) {
  const key = kind === "exp" ? "expenses" : "debts";
  const rec = kind === "exp" ? cleanExpense(cfg, body) : cleanDebt(cfg, body);
  const now = Date.now();
  const before = await mutate(store, key, { items: [] }, (d) => {
    const i = d.items.findIndex((x) => x.id === id);
    const old = i >= 0 ? d.items[i] : null;
    const row = { id, ...rec, createdAt: old?.createdAt || now, createdBy: old?.createdBy || me, updatedAt: now, updatedBy: me };
    if (old) d.items[i] = row; else d.items.push(row);
    return old;
  });
  const snap = kind === "exp" ? (x) => snapE(cfg, x) : snapD;
  return addAudit(store, me, `${kind === "exp" ? "exp" : "debt"}.${before ? "edit" : "add"}`, { before: before ? snap(before) : null, after: snap(rec) });
}
async function deleteRecord(store, cfg, me, kind, id) {
  const key = kind === "exp" ? "expenses" : "debts";
  const old = await mutate(store, key, { items: [] }, (d) => {
    const i = d.items.findIndex((x) => x.id === id);
    if (i < 0) return null;
    return d.items.splice(i, 1)[0];
  });
  return old ? addAudit(store, me, `${kind === "exp" ? "exp" : "debt"}.del`, { before: kind === "exp" ? snapE(cfg, old) : snapD(old) }) : null;
}

// ---------- config changes ----------
async function configOp(store, me, body) {
  const expenses = await getList(store, "expenses");
  let auditRec = null;
  const cfg = await mutate(store, "config", DEFAULT_CONFIG, (c) => {
    const op = body.op;
    if (op === "addCat" || op === "addSub") {
      const en = text(body.en, 60), ta = text(body.ta, 60);
      if (!en && !ta) throw new HttpError(400, "bad_name");
      const item = { en: en || ta, ta: ta || en };
      if (op === "addCat") {
        let id = slug(en); while (c.categories.some((x) => x.id === id)) id += "-2";
        c.categories.push({ id, ...item, subs: [] }); auditRec = ["cat.add", { c: item }];
      } else {
        const cat = c.categories.find((x) => x.id === body.cat); if (!cat) throw new HttpError(400, "bad_category");
        let id = slug(en); while (cat.subs.some((x) => x.id === id)) id += "-2";
        cat.subs.push({ id, ...item }); auditRec = ["sub.add", { c: lbl(cat), s: item }];
      }
    } else if (op === "rmCat") {
      const cat = c.categories.find((x) => x.id === body.cat); if (!cat) return c;
      if (expenses.some((e) => e.cat === cat.id)) throw new HttpError(409, "in_use");
      c.categories = c.categories.filter((x) => x !== cat); auditRec = ["cat.del", { c: lbl(cat) }];
    } else if (op === "rmSub") {
      const cat = c.categories.find((x) => x.id === body.cat); const sub = cat?.subs.find((s) => s.id === body.sub); if (!sub) return c;
      if (expenses.some((e) => e.cat === cat.id && e.sub === sub.id)) throw new HttpError(409, "in_use");
      cat.subs = cat.subs.filter((s) => s !== sub); auditRec = ["sub.del", { c: lbl(cat), s: lbl(sub) }];
    } else if (op === "budget") {
      // Optional budget per category: a positive amount, or empty to remove it.
      const cat = c.categories.find((x) => x.id === body.cat); if (!cat) throw new HttpError(400, "bad_category");
      const raw = body.budget;
      const next = raw === null || raw === "" || raw === undefined || Number(raw) === 0 ? null : Math.round(Number(raw));
      if (next !== null && !(next > 0 && next < 1e11)) throw new HttpError(400, "bad_amount");
      const before = cat.budget ?? null;
      if (next === null) delete cat.budget; else cat.budget = next;
      if (before !== next) auditRec = ["budget", { c: lbl(cat), before, after: next }];
    } else if (op === "pledges") {
      const before = c.members.map((m) => ({ id: m.id, amount: pledgeOf(m) }));
      for (const upd of body.members || []) {
        const m = c.members.find((x) => x.id === upd.id); if (!m) continue;
        m.parts = (upd.parts || []).slice(0, 10).map((p) => ({ en: text(p.en, 60), ta: text(p.ta, 60), amount: Math.max(0, Math.round(Number(p.amount) || 0)) })).filter((p) => p.en || p.ta || p.amount);
      }
      const after = c.members.map((m) => ({ id: m.id, amount: pledgeOf(m) }));
      auditRec = after.some((x, i) => x.amount !== before[i].amount) ? ["pledge", { before, after }] : null;
    } else throw new HttpError(400, "bad_op");
    return c;
  });
  const entry = auditRec ? await addAudit(store, me, ...auditRec) : null;
  return { cfg, entry };
}

// ---------- router ----------
// hooks.onActivity(entry, state, origin) is called after every recorded change (used to send emails).
export async function handle(req, store, env, hooks = {}) {
  const after = async (entry, cfg) => {
    const state = await fullState(store, cfg);
    if (entry && hooks.onActivity) {
      try { await hooks.onActivity(entry, state, new URL(req.url).origin); } catch (e) { console.error("onActivity failed", e); }
    }
    return json(state);
  };
  try {
    const url = new URL(req.url);
    const [route = "", id] = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
    const cfg = await getConfig(store);

    if (req.method === "GET" && route === "members") return json({ members: cfg.members.map(({ id, en, ta }) => ({ id, en, ta })) });

    const me = req.headers.get("x-member") || "";
    await checkAuth(store, env, cfg, me, req.headers.get("x-pin") || "");
    const body = ["PUT", "POST"].includes(req.method) ? await req.json().catch(() => ({})) : {};

    if (route === "login" && req.method === "POST") return json({ ok: true, member: me });
    if (route === "state" && req.method === "GET") return json(await fullState(store, cfg));
    if (route === "audit" && req.method === "GET") return json(await readAudit(store, text(url.searchParams.get("before"), 7)));

    if (route === "expenses" || route === "debts") {
      if (!ID_RE.test(id || "")) throw new HttpError(400, "bad_id");
      const kind = route === "expenses" ? "exp" : "debt";
      let entry;
      if (req.method === "PUT") entry = await putRecord(store, cfg, me, kind, id, body);
      else if (req.method === "DELETE") entry = await deleteRecord(store, cfg, me, kind, id);
      else throw new HttpError(405, "method");
      return after(entry, cfg);
    }
    if (route === "config" && req.method === "POST") { const r = await configOp(store, me, body); return after(r.entry, r.cfg); }
    throw new HttpError(404, "not_found");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: "server" }, 500);
  }
}
