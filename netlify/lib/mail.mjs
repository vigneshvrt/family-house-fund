// Activity emails for House Fund (English). Sent through Gmail with an App password.
// Settings (Netlify environment variables):
//   GMAIL_USER          the Gmail address that sends the emails
//   GMAIL_APP_PASSWORD  the 16-letter App password from Google (not the normal Gmail password)
//   MAIL_TO             who receives them, comma-separated (e.g. "a@gmail.com, b@gmail.com")
// If any of these is missing, no email is sent and the app keeps working normally.
import nodemailer from "nodemailer";

const inr = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtD = (d) => (d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const fmtT = (at) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const pledgeOf = (m) => (m.parts || []).reduce((s, p) => s + (+p.amount || 0), 0);

function shares(state) {
  const { config, expenses = [], debts = [] } = state;
  return config.members.map((m) => {
    const adj = debts.reduce((s, d) => s + (d.to === m.id ? +d.amount || 0 : 0) - (d.from === m.id ? +d.amount || 0 : 0), 0);
    const paid = expenses.filter((e) => e.member === m.id).reduce((s, e) => s + (+e.amount || 0), 0);
    const overall = pledgeOf(m) + adj;
    return { id: m.id, name: m.en, agreed: pledgeOf(m), adj, paid, remaining: overall - paid };
  });
}

// Turns one activity entry into { subject, lines[], changes[] } in plain words.
export function describe(entry, state) {
  const cfg = state.config;
  const name = (id) => cfg.members.find((m) => m.id === id)?.en || id || "Someone";
  const cat = (x) => {
    const c = cfg.categories.find((k) => k.id === x.cat);
    const s = c?.subs?.find((k) => k.id === x.sub);
    return { c: c?.en || x.c?.en || "—", s: s?.en || x.s?.en || "—" };
  };
  const who = name(entry.by);
  const kindWord = (k) => (k === "repay" ? "Gave back" : "Gave money");
  const expLines = (x) => { const k = cat(x); return [
    `${k.s} (${k.c})`, `Amount: ${inr(x.amount)}`, `Paid by: ${name(x.member)}`, x.date ? `Date: ${fmtD(x.date)}` : "", x.note ? `Note: ${x.note}` : "" ].filter(Boolean); };
  const debtLines = (x) => [
    `${name(x.from)} → ${name(x.to)} (${kindWord(x.kind)})`, `Amount: ${inr(x.amount)}`, x.date ? `Date: ${fmtD(x.date)}` : "", x.note ? `Note: ${x.note}` : "" ].filter(Boolean);
  const diff = (b, a, fields) => fields.filter((f) => JSON.stringify(b?.[f] ?? "") !== JSON.stringify(a?.[f] ?? "")).map((f) => {
    const label = { member: "Paid by", amount: "Amount", date: "Date", cat: "Category", sub: "Sub-category", note: "Note", from: "Given by", to: "Given to", kind: "Type" }[f];
    const v = (x) => f === "amount" ? inr(x?.[f]) : ["member", "from", "to"].includes(f) ? name(x?.[f]) : f === "date" ? fmtD(x?.[f]) : f === "cat" ? cat(x).c : f === "sub" ? cat(x).s : f === "kind" ? kindWord(x?.[f]) : (x?.[f] || "—");
    return `${label}: ${v(b)} → ${v(a)}`;
  });
  const E = ["member", "amount", "date", "cat", "sub", "note"], D = ["from", "to", "amount", "kind", "date", "note"];
  const a = entry.after, b = entry.before;
  switch (entry.kind) {
    case "exp.add": return { subject: `${who} added an expense: ${inr(a.amount)} for ${cat(a).s}`, title: `${who} added an expense`, lines: expLines(a) };
    case "exp.edit": return { subject: `${who} changed an expense: ${cat(a).s}`, title: `${who} changed an expense`, lines: expLines(a), changes: diff(b, a, E) };
    case "exp.del": return { subject: `${who} deleted an expense: ${inr(b.amount)} for ${cat(b).s}`, title: `${who} deleted an expense`, lines: expLines(b) };
    case "debt.add": return a.kind === "repay"
      ? { subject: `${who} recorded giving back: ${name(a.from)} → ${name(a.to)} ${inr(a.amount)}`, title: `${who} recorded giving back`, lines: debtLines(a) }
      : { subject: `${who} recorded a family transfer: ${name(a.from)} → ${name(a.to)} ${inr(a.amount)}`, title: `${who} recorded a family transfer`, lines: debtLines(a) };
    case "debt.edit": return { subject: `${who} changed a family transfer`, title: `${who} changed a family transfer`, lines: debtLines(a), changes: diff(b, a, D) };
    case "debt.del": return { subject: `${who} deleted a family transfer: ${name(b.from)} → ${name(b.to)} ${inr(b.amount)}`, title: `${who} deleted a family transfer`, lines: debtLines(b) };
    case "cat.add": return { subject: `${who} added a category: ${entry.c?.en}`, title: `${who} added a category`, lines: [entry.c?.en] };
    case "cat.del": return { subject: `${who} removed a category: ${entry.c?.en}`, title: `${who} removed a category`, lines: [entry.c?.en] };
    case "sub.add": return { subject: `${who} added a sub-category: ${entry.s?.en}`, title: `${who} added a sub-category`, lines: [`${entry.c?.en} › ${entry.s?.en}`] };
    case "sub.del": return { subject: `${who} removed a sub-category: ${entry.s?.en}`, title: `${who} removed a sub-category`, lines: [`${entry.c?.en} › ${entry.s?.en}`] };
    case "budget": return { subject: `${who} changed the ${entry.c?.en} budget`, title: `${who} changed a category budget`, lines: [`${entry.c?.en}: ${entry.before ? inr(entry.before) : "no budget"} → ${entry.after ? inr(entry.after) : "no budget"}`] };
    case "pledge": return { subject: `${who} changed the agreed shares`, title: `${who} changed the agreed shares`,
      lines: (entry.after || []).map((x) => { const p = (entry.before || []).find((y) => y.id === x.id); return p && p.amount === x.amount ? "" : `${name(x.id)}: ${inr(p?.amount)} → ${inr(x.amount)}`; }).filter(Boolean) };
    default: return { subject: `${who} made a change`, title: `${who} made a change`, lines: [] };
  }
}

export function buildEmail(entry, state, appUrl) {
  const d = describe(entry, state);
  const rows = shares(state);
  const when = fmtT(entry.at);
  const text = [
    d.title, `When: ${when}`, "", ...d.lines,
    ...(d.changes?.length ? ["", "What changed:", ...d.changes.map((c) => "  " + c)] : []),
    "", "Remaining shares now:",
    ...rows.map((r) => `  ${r.name}: ${r.remaining < 0 ? inr(-r.remaining) + " contributed extra" : inr(r.remaining)}`),
    "", `Open the app: ${appUrl}`,
  ].join("\n");
  const td = 'style="padding:6px 10px;border-bottom:1px solid #eee"';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1c1917;max-width:560px">
  <div style="border-top:5px solid #b5432a;padding-top:12px"><div style="color:#6b625a;font-size:13px">House Fund · ${esc(when)}</div>
  <h2 style="margin:4px 0 12px;font-size:20px">${esc(d.title)}</h2></div>
  <div style="background:#faf7f3;border:1px solid #e7e1da;border-radius:10px;padding:12px 14px">${d.lines.map((l, i) => i === 0 ? `<div style="font-weight:bold;font-size:16px">${esc(l)}</div>` : `<div>${esc(l)}</div>`).join("")}</div>
  ${d.changes?.length ? `<p style="margin:14px 0 4px;font-weight:bold">What changed</p>${d.changes.map((c) => `<div>${esc(c)}</div>`).join("")}` : ""}
  <p style="margin:18px 0 6px;font-weight:bold">Remaining shares now</p>
  <table style="border-collapse:collapse;width:100%;font-size:15px">${rows.map((r) => `<tr><td ${td}>${esc(r.name)}</td><td ${td} align="right"><b>${esc(r.remaining < 0 ? inr(-r.remaining) + " extra" : inr(r.remaining))}</b></td></tr>`).join("")}</table>
  <p style="margin:18px 0"><a href="${esc(appUrl)}" style="background:#b5432a;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold;display:inline-block">Open House Fund</a></p>
  <p style="color:#6b625a;font-size:12px">You get this email because you are part of the family House Fund.</p></div>`;
  return { subject: `House Fund: ${d.subject}`, text, html };
}

export async function sendActivityMail(entry, state, appUrl, env, transport) {
  const user = env("GMAIL_USER"), pass = (env("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, ""), to = env("MAIL_TO");
  if (!user || !pass || !to) return { skipped: true };
  const msg = buildEmail(entry, state, appUrl);
  const tx = transport || nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  return tx.sendMail({ from: `"House Fund" <${user}>`, to, subject: msg.subject, text: msg.text, html: msg.html });
}
