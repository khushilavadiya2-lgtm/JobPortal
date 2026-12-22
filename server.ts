// Job Portal — Bun only (Bun.serve + bun:sqlite + Bun.password). PHP ni jarur nathi.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";

const PORT = Number(process.env.PORT ?? 3000);
const TYPES = ["Full-time", "Part-time", "Internship", "Remote"];
const STATUSES = ["Applied", "Under Review", "Shortlisted", "Interview Scheduled", "Selected", "Rejected"];

/* ---------- DATABASE ---------- */
mkdirSync(`${import.meta.dir}/data`, { recursive: true });
const db = new Database(`${import.meta.dir}/data/portal.db`, { create: true });
db.run("PRAGMA foreign_keys=ON");
for (const sql of [
  `CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
    role TEXT NOT NULL, phone TEXT DEFAULT '', location TEXT DEFAULT '', skills TEXT DEFAULT '', company TEXT DEFAULT '',
    is_approved INTEGER DEFAULT 1, is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL, skills TEXT DEFAULT '', type TEXT, location TEXT DEFAULT '',
    salary_min INTEGER DEFAULT 0, salary_max INTEGER DEFAULT 0, experience TEXT DEFAULT '', openings INTEGER DEFAULT 1,
    deadline TEXT DEFAULT '', status TEXT DEFAULT 'Active', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    seeker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT DEFAULT 'Applied', cover_letter TEXT DEFAULT '',
    notes TEXT DEFAULT '', rating INTEGER, applied_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(job_id, seeker_id))`,
  `CREATE TABLE IF NOT EXISTS interviews(id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    round_name TEXT, date_time TEXT, mode TEXT, link TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS status_log(id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    old_status TEXT, new_status TEXT, changed_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS ix_jobs ON jobs(title, location, status, deadline)`,
  `CREATE TABLE IF NOT EXISTS resumes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT, file TEXT NOT NULL, orig_name TEXT, size INTEGER, is_default INTEGER DEFAULT 0, uploaded_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
]) db.run(sql);
for (const m of ["ALTER TABLE applications ADD COLUMN resume_id INTEGER REFERENCES resumes(id) ON DELETE SET NULL", "ALTER TABLE interviews ADD COLUMN response TEXT DEFAULT 'Pending'"]) { try { db.run(m); } catch {} }
const RES_DIR = `${import.meta.dir}/data/resumes`;
mkdirSync(RES_DIR, { recursive: true });

const all = (sql, ...p) => db.query(sql).all(...p);
const get = (sql, ...p) => db.query(sql).get(...p) ?? null;
const run = (sql, ...p) => db.query(sql).run(...p);
const scalar = (sql, ...p) => Object.values(get(sql, ...p) ?? { x: 0 })[0];

if (!get("SELECT 1 FROM users LIMIT 1")) { // demo data (pehli vaar)
  const u = (n, em, pw, role, co) => run("INSERT INTO users(name,email,password,role,company) VALUES(?,?,?,?,?)", n, em, Bun.password.hashSync(pw), role, co);
  u("Admin", "admin@portal.test", "admin123", "admin", "");
  u("Demo Recruiter", "recruiter@portal.test", "recruiter123", "recruiter", "TechNova Pvt Ltd");
  u("Demo Seeker", "seeker@portal.test", "seeker123", "seeker", "");
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const j = (...a) => run("INSERT INTO jobs(user_id,title,description,skills,type,location,salary_min,salary_max,experience,deadline) VALUES(2,?,?,?,?,?,?,?,?,?)", ...a);
  j("PHP / Web Developer", "Build and maintain web apps.", "HTML, CSS, SQL", "Full-time", "Vadodara", 300000, 600000, "1-3 years", d(30));
  j("Web Design Intern", "Help design landing pages and graphics.", "HTML, CSS, Figma", "Internship", "Anand", 60000, 120000, "Fresher", d(20));
  j("Support Engineer", "Handle IT support tickets remotely.", "Networking, Windows", "Remote", "Remote", 240000, 360000, "0-2 years", "");
}

/* ---------- HELPERS ---------- */
const e = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]);
const rand = () => crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
const today = () => new Date().toISOString().slice(0, 10);
const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace("T", " ");
const redirect = (to) => new Response(null, { status: 303, headers: { Location: to } });
const csrf = (c) => `<input type="hidden" name="_t" value="${c.s.csrf}">`;
const flash = (c, m) => { c.s.flash = m; };
const money = (n) => "₹" + Number(n).toLocaleString("en-IN");
const badge = (s) => `<span class="badge b-${String(s).replace(/ /g, "")}">${e(s)}</span>`;
const opts = (list, sel) => list.map((x) => `<option ${x == sel ? "selected" : ""}>${e(x)}</option>`).join("");
const chips = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => `<span class="chip">${e(x)}</span>`).join("");
const avatar = (name, cls = "") => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return `<span class="av ${cls}" style="background:hsl(${h} 65% 52%)">${e(String(name).trim()[0]?.toUpperCase() ?? "?")}</span>`; };
const stat = (icon, label, val, tone = "") => `<div class="card stat t-${tone}"><i>${icon}</i><div><b>${e(val)}</b><span>${e(label)}</span></div></div>`;
const fld = (label, name, val = "", attrs = "", cls = "c12") => `<div class="field ${cls}"><label>${label}</label><input name="${name}" value="${e(val)}" ${attrs}></div>`;
const btn = (c, action, fields, label, cls = "ghost", ask = "") =>
  `<form method="post" action="${action}"${ask ? ` onsubmit="return confirm('${ask}')"` : ""}>${csrf(c)}${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${e(v)}">`).join("")}<button class="btn sm ${cls}">${label}</button></form>`;
const need = (c, role) => {
  if (!c.user) throw redirect("/login");
  if (role && c.user.role !== role) throw new Response("Forbidden", { status: 403 });
  return c.user;
};
const statusLog = (aid, o, n) => run("INSERT INTO status_log(application_id,old_status,new_status) VALUES(?,?,?)", aid, o, n);
const html = (body, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
const takeFlash = (c) => { const f = c.s.flash; c.s.flash = undefined; return f; };
const doc = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · JobPortal</title><link rel="stylesheet" href="/style.css"></head><body>${inner}<div id="toast" class="toast"></div>
<script>function toast(t){const x=document.getElementById('toast');x.textContent=t;x.classList.add('show');setTimeout(()=>x.classList.remove('show'),2200)}</script></body></html>`;

const NAV = {
  seeker: [["/dashboard", "🏠", "Dashboard"], ["/jobs", "🔎", "Find Jobs"], ["/applications", "📄", "My Applications"], ["/resumes", "📎", "My Resumes"], ["/interviews", "📅", "Interviews"], ["/profile", "👤", "Profile"]],
  recruiter: [["/dashboard", "🏠", "Dashboard"], ["/my-jobs", "💼", "My Jobs"], ["/job/form", "➕", "Post a Job"], ["/pipeline", "🧲", "Pipeline (drag & drop)"], ["/interviews", "📅", "Interviews"], ["/profile", "👤", "Profile"]],
  admin: [["/dashboard", "🏠", "Dashboard"], ["/admin/users", "👥", "Users"], ["/admin/jobs", "💼", "All Jobs"]],
};
function shell(c, title, body, actions = "", status = 200) {
  const u = c.user, f = takeFlash(c);
  return html(doc(title, `<div class="shell"><aside class="side"><a class="brand" href="/dashboard"><span class="logo">J</span>JobPortal</a>
<nav>${NAV[u.role].map(([h, i, t]) => `<a class="${c.path == h ? "on" : ""}" href="${h}"><span>${i}</span>${t}</a>`).join("")}</nav>
<div class="me">${avatar(u.name)}<div><b>${e(u.name)}</b><small>${u.role}</small></div></div>
<form method="post" action="/logout">${csrf(c)}<button class="btn ghost block">Logout</button></form></aside>
<main class="main"><header class="top"><h1>${e(title)}</h1><div class="row">${actions}</div></header>${f ? `<div class="alert">${e(f)}</div>` : ""}${body}</main></div>`), status);
}
const NF = (c) => (c.user ? shell(c, "Not found", `<div class="card empty"><b>🧭</b>404 — this page does not exist.</div>`, "", 404) : html(doc("Not found", `<div class="authbox"><div class="authcard"><h2>404</h2><p>Page not found.</p><a class="btn" href="/register">Go to Register</a></div></div>`), 404));

/* ---------- AUTH PAGES (Register -> Login -> Dashboard) ---------- */
const hero = `<section class="hero"><a class="brand" href="/register" style="color:#fff"><span class="logo" style="background:rgba(255,255,255,.2)">J</span>JobPortal</a>
<h1>Find the right job.<br>Hire the right people.</h1><p>One place for job seekers, recruiters and admins — apply, track, shortlist and interview with a drag &amp; drop pipeline.</p>
<ul><li>Search and apply in a few clicks</li><li>Track every application status</li><li>Recruiters move candidates by drag &amp; drop</li></ul></section>`;
const authPage = (c, title, form, status = 200) => { const f = takeFlash(c); return html(doc(title, `<div class="auth">${hero}<section class="authbox"><div class="authcard">${f ? `<div class="alert">${e(f)}</div>` : ""}${form}</div></section></div>`), status); };

const registerPage = (c, err = "", v = {}) => authPage(c, "Register", `<h2>Create your account</h2><p>Step 1 of 2 — register, then login.</p>${err ? `<div class="alert err">${e(err)}</div>` : ""}
<form method="post">${csrf(c)}<div class="roles"><label class="role"><input type="radio" name="role" value="seeker" ${v.role != "recruiter" ? "checked" : ""} onchange="co.style.display='none'"><div><span>🎓</span>Job Seeker</div></label>
<label class="role"><input type="radio" name="role" value="recruiter" ${v.role == "recruiter" ? "checked" : ""} onchange="co.style.display='block'"><div><span>🏢</span>Recruiter</div></label></div>
${fld("Full name", "name", v.name, "required")}${fld("Email", "email", v.email, 'type="email" required')}${fld("Password", "password", "", 'type="password" minlength="8" placeholder="Minimum 8 characters" required')}
<div id="co" style="display:${v.role == "recruiter" ? "block" : "none"}">${fld("Company name", "company", v.company)}</div>
<button class="btn block">Create account</button></form><p style="margin-top:18px;text-align:center">Already registered? <a href="/login"><b>Login</b></a></p>`);

const loginPage = (c, err = "") => authPage(c, "Login", `<h2>Welcome back</h2><p>Step 2 of 2 — login to open your dashboard.</p>${err ? `<div class="alert err">${e(err)}</div>` : ""}
<form method="post">${csrf(c)}${fld("Email", "email", "", 'type="email" required')}${fld("Password", "password", "", 'type="password" required')}<button class="btn block">Login</button></form>
<p style="margin-top:18px;text-align:center">New here? <a href="/register"><b>Create an account</b></a></p>
<p class="muted" style="font-size:12px">Demo: admin@portal.test / admin123 · recruiter@portal.test / recruiter123 · seeker@portal.test / seeker123</p>`);

/* ---------- ROUTES ---------- */
const routes = {
  "GET /": (c) => redirect(c.user ? "/dashboard" : "/register"),
  "GET /register": (c) => (c.user ? redirect("/dashboard") : registerPage(c)),
  "POST /register": async (c) => {
    const f = c.form, em = (f.email ?? "").trim().toLowerCase(), name = (f.name ?? "").trim(), co = (f.company ?? "").trim();
    if (!name || !/^\S+@\S+\.\S+$/.test(em) || (f.password ?? "").length < 8 || !["seeker", "recruiter"].includes(f.role) || (f.role == "recruiter" && !co))
      return registerPage(c, "Please fill all fields correctly (password min 8 characters; recruiters need a company name).", f);
    if (get("SELECT 1 FROM users WHERE email=?", em)) return registerPage(c, "This email is already registered.", f);
    run("INSERT INTO users(name,email,password,role,company,is_approved) VALUES(?,?,?,?,?,?)", name, em, await Bun.password.hash(f.password), f.role, co, f.role == "seeker" ? 1 : 0);
    flash(c, f.role == "recruiter" ? "Registered! Now login. You can post jobs after admin approval." : "Registered successfully! Now login.");
    return redirect("/login");
  },
  "GET /login": (c) => (c.user ? redirect("/dashboard") : loginPage(c)),
  "POST /login": async (c) => {
    const u = get("SELECT * FROM users WHERE email=?", (c.form.email ?? "").trim().toLowerCase());
    if (!u || !u.is_active || !(await Bun.password.verify(c.form.password ?? "", u.password))) return loginPage(c, "Wrong email/password, or account is blocked.");
    sessions.delete(c.sid); c.sid = rand(); c.setSid = c.sid; sessions.set(c.sid, { csrf: rand(), uid: u.id });
    return redirect("/dashboard");
  },
  "POST /logout": (c) => { sessions.delete(c.sid); c.clear = true; return redirect("/login"); },
  "GET /dashboard": (c) => dashboard(c),
  "GET /profile": (c) => profilePage(c),
  "POST /profile": (c) => {
    const u = need(c);
    run("UPDATE users SET name=?,phone=?,location=?,skills=?,company=? WHERE id=?", (c.form.name ?? "").trim() || u.name, (c.form.phone ?? "").trim(), (c.form.location ?? "").trim(),
      (c.form.skills ?? "").trim(), u.role == "recruiter" ? (c.form.company ?? "").trim() : "", u.id);
    flash(c, "Profile updated."); return redirect("/profile");
  },
  "GET /jobs": (c) => jobsPage(c),
  "GET /job": (c) => jobDetail(c),
  "POST /apply": (c) => {
    const u = need(c, "seeker"), j = get("SELECT * FROM jobs WHERE id=?", +c.form.job_id);
    if (!j) return NF(c);
    if (j.status != "Active" || (j.deadline && j.deadline < today())) { flash(c, "This job is closed."); return redirect("/jobs"); }
    const rid = +c.form.resume_id;
    if (!get("SELECT 1 FROM resumes WHERE id=? AND user_id=?", rid, u.id)) { flash(c, "Please choose a resume (upload one first)."); return redirect("/resumes"); }
    try {
      const r = run("INSERT INTO applications(job_id,seeker_id,cover_letter,resume_id) VALUES(?,?,?,?)", j.id, u.id, (c.form.cover_letter ?? "").trim(), rid);
      statusLog(r.lastInsertRowid, null, "Applied"); flash(c, "Application submitted!");
    } catch { flash(c, "You already applied to this job."); }
    return redirect("/applications");
  },
  "GET /applications": (c) => applicationsPage(c),
  "POST /withdraw": (c) => { const u = need(c, "seeker"); run("DELETE FROM applications WHERE id=? AND seeker_id=? AND status='Applied'", +c.form.id, u.id); flash(c, "Application withdrawn."); return redirect("/applications"); },
  "GET /my-jobs": (c) => myJobs(c),
  "GET /job/form": (c) => jobForm(c),
  "POST /job/form": (c) => jobForm(c),
  "POST /job/act": (c) => {
    const u = need(c, "recruiter"), id = +c.form.id, a = c.form.action;
    if (!get("SELECT 1 FROM jobs WHERE id=? AND user_id=?", id, u.id)) return NF(c);
    if (a == "close") run("UPDATE jobs SET status='Closed' WHERE id=?", id);
    else if (a == "open") run("UPDATE jobs SET status='Active' WHERE id=?", id);
    else if (a == "delete") {
      if (scalar("SELECT COUNT(*) FROM applications WHERE job_id=?", id)) { run("UPDATE jobs SET status='Closed' WHERE id=?", id); flash(c, "Job has applications, so it was closed instead of deleted."); return redirect("/my-jobs"); }
      run("DELETE FROM jobs WHERE id=?", id);
    }
    flash(c, "Done."); return redirect("/my-jobs");
  },
  "GET /pipeline": (c) => pipeline(c),
  "POST /app/move": (c) => { // drag & drop endpoint
    const a = ownedApp(c), s = c.form.status;
    if (!STATUSES.includes(s)) return new Response("bad status", { status: 400 });
    if (s != a.status) { run("UPDATE applications SET status=? WHERE id=?", s, a.id); statusLog(a.id, a.status, s); }
    return new Response("ok");
  },
  "POST /app/update": (c) => {
    const a = ownedApp(c), s = c.form.status;
    if (!STATUSES.includes(s)) return NF(c);
    const r = +c.form.rating;
    run("UPDATE applications SET status=?,notes=?,rating=? WHERE id=?", s, (c.form.notes ?? "").trim(), r >= 1 && r <= 5 ? r : null, a.id);
    if (s != a.status) statusLog(a.id, a.status, s);
    flash(c, "Candidate updated."); return redirect("/pipeline?job=" + a.job_id);
  },
  "POST /interview/save": (c) => {
    const a = ownedApp(c), dt = (c.form.date_time ?? "").replace("T", " ").trim(), t = +new Date(dt.replace(" ", "T"));
    if (!dt || isNaN(t) || t < Date.now()) { flash(c, "Interview time must be in the future."); return redirect("/pipeline?job=" + a.job_id); }
    run("INSERT INTO interviews(application_id,round_name,date_time,mode,link) VALUES(?,?,?,?,?)", a.id, (c.form.round_name ?? "").trim() || "Interview", dt,
      ["Online", "Phone", "In person"].includes(c.form.mode) ? c.form.mode : "Online", (c.form.link ?? "").trim());
    if (a.status != "Interview Scheduled") { run("UPDATE applications SET status='Interview Scheduled' WHERE id=?", a.id); statusLog(a.id, a.status, "Interview Scheduled"); }
    flash(c, "Interview scheduled."); return redirect("/pipeline?job=" + a.job_id);
  },
  "GET /admin/users": (c) => adminUsers(c),
  "GET /admin/jobs": (c) => adminJobs(c),
  "POST /admin/act": (c) => {
    const me = need(c, "admin"), id = +c.form.id, a = c.form.action;
    if (["approve", "toggle", "del_user"].includes(a) && id != me.id) {
      if (a == "approve") run("UPDATE users SET is_approved=1 WHERE id=? AND role='recruiter'", id);
      if (a == "toggle") run("UPDATE users SET is_active=1-is_active WHERE id=? AND role!='admin'", id);
      if (a == "del_user") run("DELETE FROM users WHERE id=? AND role!='admin'", id);
    } else if (a == "close_job") run("UPDATE jobs SET status='Closed' WHERE id=?", id);
    else if (a == "del_job") run("DELETE FROM jobs WHERE id=?", id);
    flash(c, "Done."); const ref = c.req.headers.get("referer"); return redirect(ref ? new URL(ref).pathname : "/dashboard");
  },
};

/* ---------- PAGES ---------- */
function profilePage(c) {
  const u = need(c); if (u.role == "admin") return redirect("/dashboard");
  return shell(c, "My profile", `<div class="card" style="max-width:640px"><form method="post" class="frow">${csrf(c)}${fld("Name", "name", u.name, "required")}${fld("Phone", "phone", u.phone, "", "c6")}${fld("Location", "location", u.location, "", "c6")}
${u.role == "seeker" ? fld("Skills (comma separated)", "skills", u.skills) : fld("Company", "company", u.company)}<div class="c12"><button class="btn">Save changes</button></div></form></div>`);
}

function dashboard(c) {
  const u = need(c), id = u.id; let b = "", act = "";
  if (u.role == "seeker") {
    const m = Object.fromEntries(all("SELECT status,COUNT(*) n FROM applications WHERE seeker_id=? GROUP BY status", id).map((r) => [r.status, r.n]));
    const iv = all(`SELECT i.*,j.title,us.company FROM interviews i JOIN applications a ON a.id=i.application_id JOIN jobs j ON j.id=a.job_id JOIN users us ON us.id=j.user_id WHERE a.seeker_id=? AND i.date_time>=? ORDER BY i.date_time`, id, nowLocal());
    const hasResume = scalar("SELECT COUNT(*) FROM resumes WHERE user_id=?", id);
    const recs = all("SELECT j.*,u.company FROM jobs j JOIN users u ON u.id=j.user_id WHERE j.status='Active' AND (j.deadline='' OR j.deadline>=?) AND j.id NOT IN (SELECT job_id FROM applications WHERE seeker_id=?) ORDER BY j.id DESC LIMIT 40", today(), id)
      .map((j) => ({ ...j, pct: match(u.skills, j.skills) })).sort((x, y) => (y.pct ?? -1) - (x.pct ?? -1)).slice(0, 6);
    const nx = iv[0];
    b = `<form action="/jobs" class="card hsearch"><input name="keyword" placeholder="🔎 Search jobs by title, skill or company"><input name="location" placeholder="📍 Location"><button class="btn">Search jobs</button></form>`
      + (hasResume ? "" : `<div class="alert warn">📎 You have not uploaded a resume yet. <a href="/resumes"><b>Upload resume</b></a> to start applying.</div>`)
      + (nx ? `<div class="card next"><div><small>📅 NEXT INTERVIEW · ${when(nx.date_time).toUpperCase()}</small><h3>${e(nx.round_name)} — ${e(nx.title)}</h3><span>${e(nx.company)} · ${e(nx.date_time)} · ${e(nx.mode)}</span></div><a class="btn" href="/interviews">View all</a></div>` : "")
      + `<div class="grid g4">${stat("📨", "Applications", Object.values(m).reduce((a, x) => a + x, 0))}${stat("🔍", "Under review", m["Under Review"] ?? 0)}${stat("⭐", "Shortlisted", m["Shortlisted"] ?? 0, "warn")}${stat("🎉", "Selected", m["Selected"] ?? 0, "ok")}</div>
<div class="grid g2" style="margin-top:16px"><div class="card"><div class="row between" style="margin-bottom:8px"><h3>📅 Upcoming interviews</h3><a href="/interviews">See all</a></div>${iv.length ? iv.slice(0, 4).map((i) => `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row between"><b>${e(i.title)}</b>${badge(i.response || "Pending")}</div><small>${e(i.company)} · ${e(i.round_name)} · ${e(i.date_time)} (${when(i.date_time)}) · ${e(i.mode)}</small></div>`).join("") : `<div class="empty"><b>🗓️</b>No upcoming interviews yet.</div>`}</div>
<div class="card"><div class="row between" style="margin-bottom:8px"><h3>✨ Recommended jobs</h3><a href="/jobs">Browse all</a></div>${recs.map((j) => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)">${avatar(j.company)}<div class="grow"><a href="/job?id=${j.id}"><b>${e(j.title)}</b></a><br><small>${e(j.company)} · ${e(j.location)}</small></div>${matchChip(j.pct)}</div>`).join("") || `<div class="empty">No jobs yet.</div>`}</div></div>`;
    act = `<a class="btn" href="/jobs">Browse jobs</a>`;
  } else if (u.role == "recruiter") {
    const n = (st) => scalar(`SELECT COUNT(*) FROM applications a JOIN jobs j ON j.id=a.job_id WHERE j.user_id=?${st ? " AND a.status=?" : ""}`, ...(st ? [id, st] : [id]));
    const rec = all("SELECT a.*,s.name,j.title,j.id jid FROM applications a JOIN jobs j ON j.id=a.job_id JOIN users s ON s.id=a.seeker_id WHERE j.user_id=? ORDER BY a.id DESC LIMIT 6", id);
    b = (u.is_approved ? "" : `<div class="alert warn">⏳ Your account is waiting for admin approval. You cannot post jobs yet.</div>`) +
      `<div class="grid g4">${stat("💼", "Active jobs", scalar("SELECT COUNT(*) FROM jobs WHERE user_id=? AND status='Active'", id))}${stat("👥", "Total applicants", n())}${stat("⭐", "Shortlisted", n("Shortlisted"), "warn")}${stat("🎉", "Selected", n("Selected"), "ok")}</div>
<div class="card" style="margin-top:16px"><h3 style="margin-bottom:8px">Recent applicants</h3>${rec.length ? `<table><tr><th>Candidate</th><th>Job</th><th>Status</th><th></th></tr>${rec.map((r) => `<tr><td><div class="row">${avatar(r.name)}${e(r.name)}</div></td><td>${e(r.title)}</td><td>${badge(r.status)}</td><td class="right"><a href="/pipeline?job=${r.jid}">Open pipeline →</a></td></tr>`).join("")}</table>` : `<div class="empty"><b>📭</b>No applicants yet.</div>`}</div>`;
    act = `<a class="btn" href="/job/form">+ Post a job</a>`;
  } else {
    const p = all("SELECT * FROM users WHERE role='recruiter' AND is_approved=0");
    b = `<div class="grid g4">${stat("🎓", "Job seekers", scalar("SELECT COUNT(*) FROM users WHERE role='seeker'"))}${stat("🏢", "Recruiters", scalar("SELECT COUNT(*) FROM users WHERE role='recruiter'"))}${stat("⏳", "Pending approvals", p.length, "warn")}${stat("💼", "Jobs", scalar("SELECT COUNT(*) FROM jobs"))}${stat("📨", "Applications", scalar("SELECT COUNT(*) FROM applications"), "ok")}</div>
<div class="card" style="margin-top:16px"><h3 style="margin-bottom:8px">Recruiters waiting for approval</h3>${p.length ? p.map((r) => `<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row">${avatar(r.name)}<div><b>${e(r.name)}</b><br><small>${e(r.company)} · ${e(r.email)}</small></div></div>${btn(c, "/admin/act", { id: r.id, action: "approve" }, "Approve", "ok")}</div>`).join("") : `<div class="empty"><b>✅</b>Nobody is waiting.</div>`}</div>`;
  }
  return shell(c, `Hello, ${u.name.split(" ")[0]} 👋`, b, act);
}

function jobsPage(c) {
  const u = need(c);
  const q = c.url.searchParams, k = (q.get("keyword") ?? "").trim(), l = (q.get("location") ?? "").trim(), t = q.get("type") ?? "", sort = q.get("sort") ?? "new", pg = Math.max(1, +(q.get("page") ?? 1) || 1);
  let w = "j.status='Active' AND (j.deadline='' OR j.deadline>=?)"; const p = [today()];
  if (k) { w += " AND (j.title LIKE ? OR j.skills LIKE ? OR u.company LIKE ?)"; p.push(`%${k}%`, `%${k}%`, `%${k}%`); }
  if (l) { w += " AND j.location LIKE ?"; p.push(`%${l}%`); }
  if (TYPES.includes(t)) { w += " AND j.type=?"; p.push(t); }
  const order = sort == "salary" ? "j.salary_max DESC, j.id DESC" : "j.id DESC";
  const tot = scalar(`SELECT COUNT(*) FROM jobs j JOIN users u ON u.id=j.user_id WHERE ${w}`, ...p);
  const rows = all(`SELECT j.*,u.company FROM jobs j JOIN users u ON u.id=j.user_id WHERE ${w} ORDER BY ${order} LIMIT 10 OFFSET ${(pg - 1) * 10}`, ...p);
  const applied = new Set(u.role == "seeker" ? all("SELECT job_id FROM applications WHERE seeker_id=?", u.id).map((r) => r.job_id) : []);
  const pager = Array.from({ length: Math.max(1, Math.ceil(tot / 10)) }, (_, i) => { const x = new URLSearchParams(q); x.set("page", i + 1); return `<a class="${i + 1 == pg ? "on" : ""}" href="/jobs?${e(x)}">${i + 1}</a>`; }).join("");
  return shell(c, "Find jobs", `<form class="card filters"><div class="field"><input name="keyword" placeholder="🔎 Title, skill or company" value="${e(k)}"></div><div class="field"><input name="location" placeholder="📍 Location" value="${e(l)}"></div>
<div class="field"><select name="type"><option value="">All types</option>${opts(TYPES, t)}</select></div><div class="field"><select name="sort"><option value="new" ${sort == "new" ? "selected" : ""}>Newest first</option><option value="salary" ${sort == "salary" ? "selected" : ""}>Highest salary</option></select></div><button class="btn">Search</button></form>
<p class="muted">${tot} job${tot == 1 ? "" : "s"} found</p>
${rows.length ? rows.map((j) => `<div class="card job">${avatar(j.company)}<div class="grow"><h3><a href="/job?id=${j.id}">${e(j.title)}</a> ${u.role == "seeker" ? matchChip(match(u.skills, j.skills)) : ""}</h3><small>${e(j.company)} · 📍 ${e(j.location)} · ${e(j.type)}${j.salary_max ? ` · ${money(j.salary_min)}–${money(j.salary_max)}` : ""}</small><div>${chips(j.skills)}</div></div>${applied.has(j.id) ? badge("Applied") : `<a class="btn ghost" href="/job?id=${j.id}">View</a>`}</div>`).join("") : `<div class="card empty"><b>🔍</b>No jobs found. Try a different keyword.</div>`}
<div class="pager">${pager}</div>`);
}

function jobDetail(c) {
  const u = need(c), j = get("SELECT j.*,u.company FROM jobs j JOIN users u ON u.id=j.user_id WHERE j.id=?", +(c.url.searchParams.get("id") ?? 0)); if (!j) return NF(c);
  const open = j.status == "Active" && (j.deadline == "" || j.deadline >= today());
  if (!open && !(u.role == "admin" || u.id == j.user_id)) return NF(c);
  const ap = u.role == "seeker" ? get("SELECT * FROM applications WHERE job_id=? AND seeker_id=?", j.id, u.id) : null;
  const rs = u.role == "seeker" ? all("SELECT * FROM resumes WHERE user_id=? ORDER BY is_default DESC, id DESC", u.id) : [];
  const side = ap ? `<div class="alert">✅ You applied — status: ${badge(ap.status)}</div>`
    : u.role == "seeker" && open ? (rs.length ? `<form method="post" action="/apply">${csrf(c)}<input type="hidden" name="job_id" value="${j.id}"><div class="field"><label>Resume</label><select name="resume_id">${rs.map((r) => `<option value="${r.id}">${e(r.title)}${r.is_default ? " (default)" : ""}</option>`).join("")}</select></div>
<div class="field"><label>Cover letter (optional)</label><textarea name="cover_letter" rows="5"></textarea></div><button class="btn block">Apply now</button></form>`
      : `<div class="alert warn">Upload your resume first to apply for this job.</div><a class="btn block" href="/resumes">📎 Upload resume</a>`)
    : `<p class="muted">Only job seekers can apply.</p>`;
  return shell(c, j.title, `<div class="grid" style="grid-template-columns:2fr 1fr;align-items:start"><div class="card"><div class="row">${avatar(j.company)}<div><b>${e(j.company)}</b><br><small>📍 ${e(j.location)} · ${e(j.type)} · ${badge(j.status)}</small></div>${u.role == "seeker" ? matchChip(match(u.skills, j.skills)) : ""}</div>
<p>${j.salary_max ? `<b>${money(j.salary_min)} – ${money(j.salary_max)}</b> / year · ` : ""}Experience: ${e(j.experience)} · Openings: ${j.openings}${j.deadline ? ` · Apply by ${e(j.deadline)}` : ""}</p><div>${chips(j.skills)}</div>
<h3 style="margin:18px 0 6px">About the role</h3><p style="white-space:pre-line">${e(j.description)}</p></div><div class="card"><h3 style="margin-bottom:12px">Apply</h3>${side}</div></div>`, `<a class="btn ghost" href="/jobs">← Back</a>`);
}

function applicationsPage(c) {
  const u = need(c, "seeker");
  const rows = all("SELECT a.*,j.title,us.company FROM applications a JOIN jobs j ON j.id=a.job_id JOIN users us ON us.id=j.user_id WHERE a.seeker_id=? ORDER BY a.id DESC", u.id);
  return shell(c, "My applications", rows.length ? rows.map((r) => `<div class="card"><div class="row between"><div class="row">${avatar(r.company)}<div><h3>${e(r.title)}</h3><small>${e(r.company)} · applied ${e(r.applied_at)}</small></div></div>
<div class="row">${badge(r.status)}${r.status == "Applied" ? btn(c, "/withdraw", { id: r.id }, "Withdraw", "danger", "Withdraw application?") : ""}</div></div>
${all("SELECT * FROM interviews WHERE application_id=? ORDER BY date_time", r.id).map((i) => `<p style="margin:10px 0 0">📅 <b>${e(i.round_name)}</b> — ${e(i.date_time)} · ${e(i.mode)} ${e(i.link)}</p>`).join("")}
<p class="muted" style="margin:10px 0 0;font-size:13px">Timeline: ${e(all("SELECT new_status FROM status_log WHERE application_id=? ORDER BY id", r.id).map((x) => x.new_status).join(" → "))}</p></div>`).join("")
    : `<div class="card empty"><b>📨</b>You have not applied yet.<br><br><a class="btn" href="/jobs">Find jobs</a></div>`);
}

function myJobs(c) {
  const u = need(c, "recruiter");
  const rows = all("SELECT j.*,(SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id) n FROM jobs j WHERE j.user_id=? ORDER BY j.id DESC", u.id);
  const tg = { Active: ["close", "Close"], Closed: ["open", "Reopen"], Draft: ["open", "Publish"] };
  return shell(c, "My jobs", rows.length ? `<div class="card"><table><tr><th>Title</th><th>Status</th><th>Deadline</th><th>Applicants</th><th></th></tr>${rows.map((j) => `<tr><td><a href="/job?id=${j.id}"><b>${e(j.title)}</b></a><br><small>${e(j.location)} · ${e(j.type)}</small></td><td>${badge(j.status)}</td><td>${e(j.deadline || "—")}</td>
<td><a href="/pipeline?job=${j.id}"><b>${j.n}</b> view</a></td><td class="right"><div class="row" style="justify-content:flex-end"><a class="btn sm ghost" href="/job/form?id=${j.id}">Edit</a>${btn(c, "/job/act", { id: j.id, action: tg[j.status][0] }, tg[j.status][1])}${btn(c, "/job/act", { id: j.id, action: "delete" }, "Delete", "danger", "Delete this job?")}</div></td></tr>`).join("")}</table></div>`
    : `<div class="card empty"><b>💼</b>No jobs posted yet.</div>`, `<a class="btn" href="/job/form">+ Post a job</a>`);
}

function jobForm(c) {
  const u = need(c, "recruiter"), F = ["title", "description", "skills", "type", "location", "salary_min", "salary_max", "experience", "openings", "deadline", "status"];
  const id = +(c.url.searchParams.get("id") ?? c.form?.id ?? 0); let err = "";
  let j = { title: "", description: "", skills: "", type: "Full-time", location: "", salary_min: "", salary_max: "", experience: "", openings: 1, deadline: "", status: "Active" };
  if (id) { j = get("SELECT * FROM jobs WHERE id=? AND user_id=?", id, u.id); if (!j) return NF(c); }
  if (c.req.method == "POST") {
    const d = Object.fromEntries(F.map((k) => [k, (c.form[k] ?? "").trim()]));
    if (!d.title || !d.description || !TYPES.includes(d.type) || !["Draft", "Active", "Closed"].includes(d.status)) err = "Title, description and a valid type/status are required.";
    else if (!u.is_approved) err = "Admin approval is pending. You cannot post jobs yet.";
    else if (d.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(d.deadline)) err = "Invalid deadline.";
    else {
      d.salary_min = Math.max(0, +d.salary_min || 0); d.salary_max = Math.max(0, +d.salary_max || 0); d.openings = Math.max(1, +d.openings || 1);
      const v = F.map((k) => d[k]);
      if (id) run(`UPDATE jobs SET ${F.map((k) => k + "=?").join(",")} WHERE id=? AND user_id=?`, ...v, id, u.id);
      else run(`INSERT INTO jobs(user_id,${F.join(",")}) VALUES(?,${F.map(() => "?").join(",")})`, u.id, ...v);
      flash(c, id ? "Job updated." : "Job posted."); return redirect("/my-jobs");
    }
    j = { ...j, ...d };
  }
  return shell(c, id ? "Edit job" : "Post a job", `<div class="card" style="max-width:900px">${err ? `<div class="alert err">${e(err)}</div>` : ""}<form method="post" class="frow">${csrf(c)}<input type="hidden" name="id" value="${id}">
${fld("Job title", "title", j.title, "required", "c8")}<div class="field c4"><label>Type</label><select name="type">${opts(TYPES, j.type)}</select></div>
<div class="field c12"><label>Description</label><textarea name="description" rows="5" required>${e(j.description)}</textarea></div>
${fld("Required skills (comma separated)", "skills", j.skills, "", "c6")}${fld("Location", "location", j.location, "", "c3")}${fld("Experience", "experience", j.experience, "", "c3")}
${fld("Salary min (₹/yr)", "salary_min", j.salary_min, 'type="number"', "c3")}${fld("Salary max (₹/yr)", "salary_max", j.salary_max, 'type="number"', "c3")}${fld("Openings", "openings", j.openings, 'type="number" min="1"', "c2")}${fld("Deadline", "deadline", j.deadline, 'type="date"', "c2")}
<div class="field c2"><label>Status</label><select name="status">${opts(["Draft", "Active", "Closed"], j.status)}</select></div>
<div class="c12 row"><button class="btn">Save job</button><a class="btn ghost" href="/my-jobs">Cancel</a></div></form></div>`);
}

const ownedApp = (c) => {
  const u = need(c, "recruiter"), a = get("SELECT a.* FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=? AND j.user_id=?", +c.form.id, u.id);
  if (!a) throw new Response("Not found", { status: 404 }); return a;
};

/* Recruiter Kanban pipeline with drag & drop */
function pipeline(c) {
  const u = need(c, "recruiter"), jobs = all("SELECT id,title FROM jobs WHERE user_id=? ORDER BY id DESC", u.id);
  if (!jobs.length) { flash(c, "Post a job first to see its pipeline."); return redirect("/job/form"); }
  const jid = +(c.url.searchParams.get("job") || jobs[0].id), job = jobs.find((j) => j.id == jid); if (!job) return NF(c);
  const rows = all("SELECT a.*,s.name,s.email,s.phone,s.skills,s.location FROM applications a JOIN users s ON s.id=a.seeker_id WHERE a.job_id=? ORDER BY a.id DESC", jid);
  const card = (r) => `<div class="kcard" data-id="${r.id}"><div class="row"><span class="grip" draggable="true" title="Drag to move">⠿</span>${avatar(r.name)}<div class="grow"><b>${e(r.name)}</b><br><small>${e(r.location || r.email)}</small></div></div>
<div style="margin-top:6px">${chips(r.skills)}</div>${r.resume_id ? `<a class="btn sm ghost" style="margin-top:6px" href="/resume/download?id=${r.resume_id}">📎 Resume</a>` : ""}${r.rating ? `<div class="star">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</div>` : ""}
<details><summary>Details &amp; actions</summary><p class="muted" style="font-size:13px;margin:8px 0">✉ ${e(r.email)} · ☎ ${e(r.phone)}${r.cover_letter ? `<br><i>${e(r.cover_letter)}</i>` : ""}</p>
<form method="post" action="/app/update">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><div class="field"><select name="status">${opts(STATUSES, r.status)}</select></div>
<div class="field"><select name="rating"><option value="">Rating</option>${opts([1, 2, 3, 4, 5], r.rating)}</select></div><div class="field"><input name="notes" placeholder="Private notes" value="${e(r.notes)}"></div><button class="btn sm block">Save</button></form>
${all("SELECT * FROM interviews WHERE application_id=?", r.id).map((i) => `<p style="font-size:13px;margin:8px 0 0">📅 ${e(i.round_name)} — ${e(i.date_time)} · ${e(i.mode)} ${badge(i.response || "Pending")}</p>`).join("")}
<form method="post" action="/interview/save" style="margin-top:10px">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><div class="field"><input name="round_name" placeholder="Round (HR / Technical)"></div>
<div class="field"><input type="datetime-local" name="date_time" required></div><div class="field"><select name="mode"><option>Online</option><option>Phone</option><option>In person</option></select></div>
<div class="field"><input name="link" placeholder="Meet link / address"></div><button class="btn sm ok block">📅 Schedule interview</button></form></details></div>`;
  const picker = `<form class="row"><select name="job" onchange="this.form.submit()" style="min-width:240px">${jobs.map((j) => `<option value="${j.id}" ${j.id == jid ? "selected" : ""}>${e(j.title)}</option>`).join("")}</select></form>`;
  return shell(c, "Candidate pipeline", `<p class="muted" style="margin-top:-10px">Drag the ⠿ handle of a candidate and drop it in another column to change the status. (On phones use “Details &amp; actions”.)</p>
<div class="board">${STATUSES.map((s) => `<div class="kcol" data-status="${s}"><div class="khead"><span>${badge(s)}</span><em>0</em></div><div class="kbody">${rows.filter((r) => r.status == s).map(card).join("")}</div></div>`).join("")}</div>
<script>
const TOKEN=${JSON.stringify(c.s.csrf)};
const cnt=()=>document.querySelectorAll('.kcol').forEach(k=>k.querySelector('em').textContent=k.querySelectorAll('.kcard').length);cnt();
document.querySelectorAll('.grip').forEach(g=>{g.addEventListener('dragstart',ev=>{const k=g.closest('.kcard');ev.dataTransfer.setData('text/plain',k.dataset.id);ev.dataTransfer.setDragImage(k,20,20);setTimeout(()=>k.classList.add('drag'),0)});
 g.addEventListener('dragend',()=>g.closest('.kcard').classList.remove('drag'))});
document.querySelectorAll('.kcol').forEach(col=>{col.addEventListener('dragover',ev=>{ev.preventDefault();col.classList.add('over')});col.addEventListener('dragleave',()=>col.classList.remove('over'));
 col.addEventListener('drop',async ev=>{ev.preventDefault();col.classList.remove('over');const id=ev.dataTransfer.getData('text/plain'),card=document.querySelector('.kcard[data-id="'+id+'"]');if(!card)return;
  const r=await fetch('/app/move',{method:'POST',body:new URLSearchParams({_t:TOKEN,id,status:col.dataset.status})});
  if(r.ok){col.querySelector('.kbody').prepend(card);cnt();toast('Moved to '+col.dataset.status)}else toast('Could not move candidate')})});
</script>`, picker);
}

function adminUsers(c) {
  need(c, "admin");
  return shell(c, "Users", `<div class="card"><table><tr><th>User</th><th>Role</th><th>Company</th><th>Status</th><th></th></tr>${all("SELECT * FROM users WHERE role!='admin' ORDER BY id DESC").map((r) => `<tr><td><div class="row">${avatar(r.name)}<div><b>${e(r.name)}</b><br><small>${e(r.email)}</small></div></div></td><td>${r.role}</td><td>${e(r.company)}</td>
<td>${r.is_active ? badge("Active") : badge("Closed").replace("Closed", "Blocked")} ${r.role == "recruiter" && !r.is_approved ? badge("Under Review").replace("Under Review", "Pending") : ""}</td><td class="right"><div class="row" style="justify-content:flex-end">
${r.role == "recruiter" && !r.is_approved ? btn(c, "/admin/act", { id: r.id, action: "approve" }, "Approve", "ok") : ""}${btn(c, "/admin/act", { id: r.id, action: "toggle" }, r.is_active ? "Block" : "Unblock")}${btn(c, "/admin/act", { id: r.id, action: "del_user" }, "Delete", "danger", "Delete user and all their data?")}</div></td></tr>`).join("")}</table></div>`);
}
function adminJobs(c) {
  need(c, "admin");
  return shell(c, "All jobs", `<div class="card"><table><tr><th>Job</th><th>Company</th><th>Status</th><th></th></tr>${all("SELECT j.*,u.company FROM jobs j JOIN users u ON u.id=j.user_id ORDER BY j.id DESC").map((j) => `<tr><td><a href="/job?id=${j.id}"><b>${e(j.title)}</b></a></td><td>${e(j.company)}</td><td>${badge(j.status)}</td>
<td class="right"><div class="row" style="justify-content:flex-end">${btn(c, "/admin/act", { id: j.id, action: "close_job" }, "Close")}${btn(c, "/admin/act", { id: j.id, action: "del_job" }, "Delete", "danger", "Delete job?")}</div></td></tr>`).join("")}</table></div>`);
}

/* ---------- EXTRA HELPERS ---------- */
function when(dt) {
  const ms = +new Date(String(dt).replace(" ", "T")) - Date.now();
  if (ms < 0) return "past";
  const m = Math.round(ms / 6e4), h = Math.round(ms / 36e5), d = Math.round(ms / 864e5);
  return m < 60 ? `in ${m} min` : h < 24 ? `in ${h} hr` : `in ${d} day${d > 1 ? "s" : ""}`;
}
function match(have, need_) {
  const A = new Set(String(have ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
  const B = String(need_ ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  if (!A.size || !B.length) return null;
  return Math.round((100 * B.filter((x) => A.has(x)).length) / B.length);
}
const matchChip = (p) => (p == null ? "" : `<span class="chip" style="background:${p >= 60 ? "#dff7e8" : p > 0 ? "#fff1d6" : "#f1f3fb"}">${p}% match</span>`);

/* ---------- RESUMES (seeker) ---------- */
function resumesPage(c) {
  const u = need(c, "seeker"), rs = all("SELECT r.*,(SELECT COUNT(*) FROM applications a WHERE a.resume_id=r.id) used FROM resumes r WHERE user_id=? ORDER BY is_default DESC, id DESC", u.id);
  return shell(c, "My resumes", `<div class="grid g2" style="align-items:start"><div class="card"><h3 style="margin-bottom:12px">⬆ Upload a resume</h3>
<form method="post" action="/resumes/upload" enctype="multipart/form-data">${csrf(c)}${fld("Title (e.g. IT Support resume)", "title", "", "")}
<div class="field"><label>File — PDF or DOCX, max 2 MB</label><input type="file" name="file" accept=".pdf,.docx" required></div><button class="btn block">Upload resume</button></form>
<p class="muted" style="font-size:13px">You can keep up to 5 resumes (for example one for IT jobs and one for design jobs) and pick one when you apply.</p></div>
<div class="card"><h3 style="margin-bottom:12px">📎 Saved resumes</h3>${rs.length ? rs.map((r) => `<div class="row between" style="padding:12px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${e(r.title)}</b> ${r.is_default ? badge("Active").replace("Active", "Default") : ""}<br>
<small>${e(r.orig_name)} · ${(r.size / 1024).toFixed(0)} KB · used in ${r.used} application${r.used == 1 ? "" : "s"}</small></div><div class="row"><a class="btn sm ghost" href="/resume/download?id=${r.id}">Download</a>
${r.is_default ? "" : btn(c, "/resumes/default", { id: r.id }, "Make default")}${btn(c, "/resumes/delete", { id: r.id }, "Delete", "danger", "Delete this resume?")}</div></div>`).join("") : `<div class="empty"><b>📄</b>No resume uploaded yet.</div>`}</div></div>`);
}

function interviewsPage(c) {
  const u = need(c); if (u.role == "admin") return redirect("/dashboard");
  const now = nowLocal(), seeker = u.role == "seeker";
  const rows = seeker
    ? all(`SELECT i.*,j.title,us.company FROM interviews i JOIN applications a ON a.id=i.application_id JOIN jobs j ON j.id=a.job_id JOIN users us ON us.id=j.user_id WHERE a.seeker_id=? ORDER BY i.date_time`, u.id)
    : all(`SELECT i.*,j.title,s.name,s.email FROM interviews i JOIN applications a ON a.id=i.application_id JOIN jobs j ON j.id=a.job_id JOIN users s ON s.id=a.seeker_id WHERE j.user_id=? ORDER BY i.date_time`, u.id);
  const up = rows.filter((r) => r.date_time >= now), past = rows.filter((r) => r.date_time < now).reverse();
  const item = (r, isUp) => `<div class="card"><div class="row between"><div class="row">${avatar(seeker ? r.company : r.name)}<div><h3>${e(r.round_name)} — ${e(r.title)}</h3><small>${seeker ? e(r.company) : `${e(r.name)} · ${e(r.email)}`}</small></div></div>
<div style="text-align:right"><b>${e(r.date_time)}</b><br><small>${isUp ? when(r.date_time) : "completed"}</small></div></div>
<div class="row between" style="margin-top:12px"><div>${e(r.mode)} ${r.link ? (/^https?:\/\//.test(r.link) ? `<a href="${e(r.link)}" target="_blank" rel="noopener">${e(r.link)}</a>` : e(r.link)) : ""}</div>
<div class="row">${badge(r.response || "Pending")}${seeker && isUp ? btn(c, "/interview/respond", { id: r.id, response: "Accepted" }, "✔ Accept", "ok") + btn(c, "/interview/respond", { id: r.id, response: "Reschedule requested" }, "Request reschedule") : ""}</div></div></div>`;
  return shell(c, "Interviews", `<h3 style="margin-bottom:12px">Upcoming (${up.length})</h3>${up.length ? up.map((r) => item(r, true)).join("") : `<div class="card empty"><b>🗓️</b>No upcoming interviews.${seeker ? "<br>Interviews appear here when a recruiter schedules one." : ""}</div>`}
${past.length ? `<h3 style="margin:22px 0 12px">Past</h3>${past.map((r) => item(r, false)).join("")}` : ""}`);
}

Object.assign(routes, {
  "GET /resumes": (c) => resumesPage(c),
  "POST /resumes/upload": async (c) => {
    const u = need(c, "seeker"), f = c.fd.get("file");
    if (!(f instanceof File) || !f.size) { flash(c, "Please choose a file."); return redirect("/resumes"); }
    if (f.size > 2 * 1024 * 1024) { flash(c, "File is too large (max 2 MB)."); return redirect("/resumes"); }
    if (scalar("SELECT COUNT(*) FROM resumes WHERE user_id=?", u.id) >= 5) { flash(c, "You can keep up to 5 resumes. Delete one first."); return redirect("/resumes"); }
    const buf = new Uint8Array(await f.arrayBuffer()), name = f.name.toLowerCase();
    const isPdf = buf[0] == 0x25 && buf[1] == 0x50 && buf[2] == 0x44 && buf[3] == 0x46, isZip = buf[0] == 0x50 && buf[1] == 0x4b;
    const ext = isPdf && name.endsWith(".pdf") ? "pdf" : isZip && name.endsWith(".docx") ? "docx" : "";
    if (!ext) { flash(c, "Only real PDF or DOCX files are allowed."); return redirect("/resumes"); }
    const file = `${rand().slice(0, 32)}.${ext}`; await Bun.write(`${RES_DIR}/${file}`, buf);
    const first = !scalar("SELECT COUNT(*) FROM resumes WHERE user_id=?", u.id);
    run("INSERT INTO resumes(user_id,title,file,orig_name,size,is_default) VALUES(?,?,?,?,?,?)", u.id, (c.form.title ?? "").trim().slice(0, 80) || f.name, file, f.name.slice(0, 120), f.size, first ? 1 : 0);
    flash(c, "Resume uploaded."); return redirect("/resumes");
  },
  "POST /resumes/default": (c) => {
    const u = need(c, "seeker"); if (get("SELECT 1 FROM resumes WHERE id=? AND user_id=?", +c.form.id, u.id)) { run("UPDATE resumes SET is_default=0 WHERE user_id=?", u.id); run("UPDATE resumes SET is_default=1 WHERE id=?", +c.form.id); }
    flash(c, "Default resume changed."); return redirect("/resumes");
  },
  "POST /resumes/delete": async (c) => {
    const u = need(c, "seeker"), r = get("SELECT * FROM resumes WHERE id=? AND user_id=?", +c.form.id, u.id); if (!r) return NF(c);
    run("DELETE FROM resumes WHERE id=?", r.id); try { await unlink(`${RES_DIR}/${r.file}`); } catch {}
    if (r.is_default) run("UPDATE resumes SET is_default=1 WHERE id=(SELECT id FROM resumes WHERE user_id=? ORDER BY id DESC LIMIT 1)", u.id);
    flash(c, "Resume deleted."); return redirect("/resumes");
  },
  "GET /resume/download": (c) => {
    const u = need(c), r = get("SELECT * FROM resumes WHERE id=?", +(c.url.searchParams.get("id") ?? 0)); if (!r) return NF(c);
    const ok = u.role == "admin" || u.id == r.user_id || (u.role == "recruiter" && get("SELECT 1 FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.resume_id=? AND j.user_id=?", r.id, u.id));
    if (!ok) return new Response("Forbidden", { status: 403 });
    const ext = r.file.split(".").pop(), safe = (r.orig_name || `resume.${ext}`).replace(/[^\w.\- ]/g, "_");
    return new Response(Bun.file(`${RES_DIR}/${r.file}`), { headers: { "Content-Type": ext == "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename="${safe}"`, "X-Content-Type-Options": "nosniff" } });
  },
  "GET /interviews": (c) => interviewsPage(c),
  "POST /interview/respond": (c) => {
    const u = need(c, "seeker"), i = get("SELECT i.id FROM interviews i JOIN applications a ON a.id=i.application_id WHERE i.id=? AND a.seeker_id=?", +c.form.id, u.id); if (!i) return NF(c);
    run("UPDATE interviews SET response=? WHERE id=?", ["Accepted", "Reschedule requested"].includes(c.form.response) ? c.form.response : "Accepted", i.id);
    flash(c, "Your response was sent to the recruiter."); return redirect("/interviews");
  },
});

/* ---------- MORE DEMO DATA (jobs, 2 extra companies, demo applications + interview) ---------- */
if (!get("SELECT 1 FROM users WHERE email='hr@brightpath.test'")) {
  const dd = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const mk = (n, em, co) => run("INSERT INTO users(name,email,password,role,company,location,is_approved) VALUES(?,?,?,?,?,?,1)", n, em, Bun.password.hashSync("recruiter123"), "recruiter", co, "India").lastInsertRowid;
  const bp = mk("BrightPath HR", "hr@brightpath.test", "BrightPath Solutions"), cn = mk("CloudNest HR", "hr@cloudnest.test", "CloudNest Technologies");
  const tn = get("SELECT id FROM users WHERE email='recruiter@portal.test'")?.id ?? bp;
  const J = (uid, ...a) => run("INSERT INTO jobs(user_id,title,description,skills,type,location,salary_min,salary_max,experience,openings,deadline) VALUES(?,?,?,?,?,?,?,?,?,?,?)", uid, ...a);
  J(bp, "Frontend Developer", "Build responsive interfaces with modern JavaScript.\nWork with designers and backend developers.", "JavaScript, React, CSS, HTML", "Full-time", "Ahmedabad", 360000, 720000, "1-3 years", 2, dd(25));
  J(bp, "UI/UX Designer", "Design clean app screens and design systems.", "Figma, Photoshop, Illustrator", "Full-time", "Vadodara", 300000, 540000, "1-2 years", 1, dd(30));
  J(bp, "Digital Marketing Executive", "Plan and run SEO and social media campaigns.", "SEO, Social media, Canva", "Full-time", "Surat", 240000, 420000, "0-2 years", 2, dd(18));
  J(bp, "Social Media Manager", "Manage brand pages and create weekly content.", "Social media, Canva, Content writing", "Part-time", "Remote", 180000, 300000, "1-2 years", 1, dd(35));
  J(bp, "Graphic Design Intern", "Create posters, banners and social creatives.", "Photoshop, Canva, Illustrator", "Internship", "Anand", 60000, 120000, "Fresher", 3, dd(20));
  J(cn, "Cybersecurity Analyst", "Monitor alerts, investigate incidents and improve security controls.", "Networking, SIEM, Linux, Security", "Full-time", "Bengaluru", 480000, 900000, "1-3 years", 2, dd(40));
  J(cn, "IT Support Specialist", "First-line support for users, hardware and networks.", "Windows, Networking, Troubleshooting", "Full-time", "Vadodara", 220000, 360000, "0-2 years", 3, dd(28));
  J(cn, "Junior SQL Developer", "Write queries, procedures and reports on Oracle databases.", "Oracle SQL, PL/SQL, Database", "Full-time", "Pune", 300000, 540000, "0-2 years", 2, dd(22));
  J(cn, "C# .NET Developer", "Develop and maintain business apps in C#.", "C#, .NET, SQL", "Full-time", "Hyderabad", 420000, 800000, "2-4 years", 1, dd(45));
  J(cn, "Cloud Support Intern", "Help the cloud team with monitoring and tickets.", "Linux, AWS, Networking", "Internship", "Remote", 72000, 144000, "Fresher", 2, dd(15));
  J(tn, "Data Entry Operator", "Enter and verify data accurately.", "MS Office, Typing, Excel", "Part-time", "Anand", 120000, 200000, "Fresher", 2, dd(12));
  J(tn, "QA Tester", "Test web apps and report bugs.", "Testing, JavaScript, SQL", "Full-time", "Vadodara", 280000, 480000, "0-2 years", 2, dd(26));
  J(tn, "Network Administrator", "Maintain office network, firewall and servers.", "Networking, Linux, Firewall", "Full-time", "Ahmedabad", 360000, 600000, "2-4 years", 1, dd(33));
  const sk = get("SELECT id FROM users WHERE email='seeker@portal.test'");
  if (sk && !scalar("SELECT COUNT(*) FROM applications WHERE seeker_id=?", sk.id)) {
    run("UPDATE users SET phone=?,location=?,skills=? WHERE id=?", "9876543210", "Anand", "HTML, CSS, JavaScript, SQL, Networking, Canva", sk.id);
    const js = all("SELECT id FROM jobs ORDER BY id LIMIT 2");
    const A = (jid, st) => { const r = run("INSERT INTO applications(job_id,seeker_id,status,cover_letter) VALUES(?,?,?,?)", jid, sk.id, st, "I am interested in this role."); statusLog(r.lastInsertRowid, null, "Applied"); if (st != "Applied") statusLog(r.lastInsertRowid, "Applied", st); return r.lastInsertRowid; };
    A(js[0].id, "Under Review"); const a2 = A(js[1].id, "Interview Scheduled");
    run("INSERT INTO interviews(application_id,round_name,date_time,mode,link) VALUES(?,?,?,?,?)", a2, "HR Round", `${dd(3)} 11:00`, "Online", "https://meet.google.com/demo-link");
  }
}

/* ---------- SERVER ---------- */
const sessions = new Map();
Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, "") || "/";
    if (path == "/style.css") return new Response(Bun.file(`${import.meta.dir}/public/style.css`), { headers: { "Content-Type": "text/css", "Cache-Control": "no-cache" } });
    const sid = req.headers.get("cookie")?.match(/(?:^|;\s*)sid=([a-f0-9]+)/)?.[1];
    const c = { req, url, path, form: {}, user: null, sid, setSid: "", clear: false };
    if (!sid || !sessions.has(sid)) { c.sid = rand(); c.setSid = c.sid; sessions.set(c.sid, { csrf: rand() }); }
    c.s = sessions.get(c.sid);
    let res;
    try {
      if (req.method == "POST") {
        c.fd = await req.formData(); c.form = Object.fromEntries([...c.fd.entries()].map(([k, v]) => [k, typeof v == "string" ? v : ""]));
        if (c.form._t !== c.s.csrf) return new Response("Invalid CSRF token", { status: 400 });
      }
      c.user = c.s.uid ? get("SELECT * FROM users WHERE id=? AND is_active=1", c.s.uid) : null;
      res = await (routes[`${req.method} ${path}`] ?? NF)(c);
    } catch (err) {
      if (err instanceof Response) res = err; else { console.error(err); res = new Response("Server error", { status: 500 }); }
    }
    if (c.setSid) res.headers.append("Set-Cookie", `sid=${c.setSid}; Path=/; HttpOnly; SameSite=Lax`);
    if (c.clear) res.headers.append("Set-Cookie", "sid=; Path=/; Max-Age=0");
    return res;
  },
});
console.log(`JobPortal chalu chhe -> http://localhost:${PORT}`);
