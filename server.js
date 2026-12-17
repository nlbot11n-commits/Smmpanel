require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CURRENCY = process.env.CURRENCY || "BDT";
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "rhs-smm.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  balance REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  platform TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price REAL NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
  target_url TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending review',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(service_id) REFERENCES services(id)
);
CREATE TABLE IF NOT EXISTS deposits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  amount REAL NOT NULL,
  reference TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

const serviceCount = db.prepare("SELECT COUNT(*) AS n FROM services").get().n;
if (!serviceCount) {
  const insert = db.prepare(`INSERT INTO services
    (title, platform, category, description, price) VALUES (?, ?, ?, ?, ?)`);
  const seed = [
    ["Instagram content calendar", "Instagram", "Content strategy", "Monthly content planning and posting schedule.", 1500],
    ["Facebook page optimization", "Facebook", "Profile optimization", "Bio, page information and call-to-action review.", 800],
    ["TikTok short-video editing", "TikTok", "Content creation", "Editing of customer-supplied short-form videos.", 500],
    ["YouTube channel audit", "YouTube", "Analytics", "Channel review with practical improvement recommendations.", 1200],
    ["Social media ad campaign setup", "Multiple", "Paid advertising", "Campaign setup and audience targeting. Ad spend is separate.", 2000],
    ["Creator outreach campaign", "Multiple", "Influencer marketing", "Outreach to relevant creators; results depend on creator agreement.", 1800]
  ];
  const tx = db.transaction(rows => rows.forEach(r => insert.run(...r)));
  tx(seed);
}

async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) return;
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (!existing) {
    const hash = await bcrypt.hash(password, 12);
    db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'admin')")
      .run("RHS Administrator", email, hash);
    console.log(`Admin account created for ${email}`);
  }
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "30kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  name: "rhs.sid",
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1000 * 60 * 60 * 8 }
}));
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 180 }));
app.use(express.static(path.join(__dirname, "public")));

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Please sign in first." });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") return res.status(403).json({ error: "Admin access required." });
  next();
}
function cleanUser(row) {
  return { id: row.id, name: row.name, email: row.email, role: row.role, balance: row.balance };
}
const emailOk = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ""));
const money = n => Number(Number(n).toFixed(2));

app.get("/api/config", (req, res) => res.json({ currency: CURRENCY }));
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));
app.get("/api/services", (req, res) => {
  const rows = db.prepare("SELECT id,title,platform,category,description,price FROM services WHERE active=1 ORDER BY platform,title").all();
  res.json({ services: rows });
});

app.post("/api/register", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2 || name.length > 60 || !emailOk(email) || password.length < 10) {
    return res.status(400).json({ error: "Enter a valid name/email and a password of at least 10 characters." });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare("INSERT INTO users (name,email,password_hash) VALUES (?,?,?)").run(name, email, hash);
    const user = cleanUser(db.prepare("SELECT * FROM users WHERE id=?").get(result.lastInsertRowid));
    req.session.user = user;
    res.json({ user });
  } catch (e) {
    res.status(409).json({ error: "That email is already registered." });
  }
});

app.post("/api/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const row = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!row || !(await bcrypt.compare(password, row.password_hash))) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  req.session.user = cleanUser(row);
  res.json({ user: req.session.user });
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.post("/api/orders", requireAuth, (req, res) => {
  const serviceId = Number(req.body.serviceId);
  const quantity = Number(req.body.quantity);
  const targetUrl = String(req.body.targetUrl || "").trim();
  const service = db.prepare("SELECT * FROM services WHERE id=? AND active=1").get(serviceId);
  if (!service || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000 || targetUrl.length > 500) {
    return res.status(400).json({ error: "Check the selected service, quantity and target URL." });
  }
  if (!/^https?:\/\/\S+$/i.test(targetUrl)) return res.status(400).json({ error: "Enter a complete http:// or https:// URL." });
  const amount = money(service.price * quantity);
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.user.id);
  if (user.balance < amount) return res.status(400).json({ error: "Insufficient balance. Submit a deposit request first." });
  const tx = db.transaction(() => {
    db.prepare("UPDATE users SET balance=balance-? WHERE id=?").run(amount, user.id);
    const result = db.prepare("INSERT INTO orders (user_id,service_id,target_url,quantity,amount) VALUES (?,?,?,?,?)")
      .run(user.id, service.id, targetUrl, quantity, amount);
    return result.lastInsertRowid;
  });
  const orderId = tx();
  const fresh = cleanUser(db.prepare("SELECT * FROM users WHERE id=?").get(user.id));
  req.session.user = fresh;
  res.json({ orderId, user: fresh, message: "Order submitted for manual review." });
});

app.get("/api/orders", requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT o.*, s.title AS service_title, s.platform
    FROM orders o JOIN services s ON s.id=o.service_id
    WHERE o.user_id=? ORDER BY o.id DESC`).all(req.session.user.id);
  res.json({ orders: rows });
});

app.post("/api/deposits", requireAuth, (req, res) => {
  const method = String(req.body.method || "").trim();
  const amount = Number(req.body.amount);
  const reference = String(req.body.reference || "").trim();
  if (!["bKash", "Nagad", "Bank transfer"].includes(method) || !Number.isFinite(amount) || amount < 50 || amount > 1000000 || reference.length < 4 || reference.length > 100) {
    return res.status(400).json({ error: "Enter a valid method, amount (minimum ৳50) and transaction/reference ID." });
  }
  const result = db.prepare("INSERT INTO deposits (user_id,method,amount,reference) VALUES (?,?,?,?)")
    .run(req.session.user.id, method, money(amount), reference);
  res.json({ depositId: result.lastInsertRowid, message: "Deposit request submitted. Admin approval is required." });
});
app.get("/api/deposits", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM deposits WHERE user_id=? ORDER BY id DESC").all(req.session.user.id);
  res.json({ deposits: rows });
});

app.get("/api/admin/overview", requireAdmin, (req, res) => {
  const users = db.prepare("SELECT id,name,email,balance,created_at FROM users WHERE role='customer' ORDER BY id DESC").all();
  const orders = db.prepare(`SELECT o.*,u.name AS customer,s.title AS service_title
    FROM orders o JOIN users u ON u.id=o.user_id JOIN services s ON s.id=o.service_id
    ORDER BY o.id DESC LIMIT 100`).all();
  const deposits = db.prepare(`SELECT d.*,u.name AS customer,u.email
    FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 100`).all();
  const services = db.prepare("SELECT * FROM services ORDER BY id DESC").all();
  res.json({ users, orders, deposits, services });
});
app.post("/api/admin/orders/:id/status", requireAdmin, (req, res) => {
  const status = String(req.body.status || "");
  if (!["Pending review", "In progress", "Completed", "Cancelled"].includes(status)) return res.status(400).json({ error: "Invalid status." });
  const order = db.prepare("SELECT * FROM orders WHERE id=?").get(Number(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  const tx = db.transaction(() => {
    if (status === "Cancelled" && order.status !== "Cancelled") {
      db.prepare("UPDATE users SET balance=balance+? WHERE id=?").run(order.amount, order.user_id);
    }
    db.prepare("UPDATE orders SET status=? WHERE id=?").run(status, order.id);
  });
  tx();
  res.json({ ok: true });
});
app.post("/api/admin/deposits/:id/approve", requireAdmin, (req, res) => {
  const deposit = db.prepare("SELECT * FROM deposits WHERE id=?").get(Number(req.params.id));
  if (!deposit) return res.status(404).json({ error: "Deposit not found." });
  if (deposit.status !== "Pending") return res.status(400).json({ error: "This deposit has already been reviewed." });
  const tx = db.transaction(() => {
    db.prepare("UPDATE users SET balance=balance+? WHERE id=?").run(deposit.amount, deposit.user_id);
    db.prepare("UPDATE deposits SET status='Approved' WHERE id=?").run(deposit.id);
  });
  tx();
  res.json({ ok: true });
});
app.post("/api/admin/deposits/:id/reject", requireAdmin, (req, res) => {
  const result = db.prepare("UPDATE deposits SET status='Rejected' WHERE id=? AND status='Pending'").run(Number(req.params.id));
  if (!result.changes) return res.status(400).json({ error: "Deposit not found or already reviewed." });
  res.json({ ok: true });
});
app.post("/api/admin/services", requireAdmin, (req, res) => {
  const title = String(req.body.title || "").trim();
  const platform = String(req.body.platform || "").trim();
  const category = String(req.body.category || "").trim();
  const description = String(req.body.description || "").trim();
  const price = Number(req.body.price);
  if (!title || !platform || !category || !description || !Number.isFinite(price) || price <= 0 || title.length > 100) {
    return res.status(400).json({ error: "Complete all service fields with a positive price." });
  }
  const result = db.prepare("INSERT INTO services (title,platform,category,description,price) VALUES (?,?,?,?,?)")
    .run(title, platform, category, description, money(price));
  res.json({ id: result.lastInsertRowid });
});
app.post("/api/admin/services/:id/toggle", requireAdmin, (req, res) => {
  const service = db.prepare("SELECT * FROM services WHERE id=?").get(Number(req.params.id));
  if (!service) return res.status(404).json({ error: "Service not found." });
  db.prepare("UPDATE services SET active=? WHERE id=?").run(service.active ? 0 : 1, service.id);
  res.json({ ok: true });
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

ensureAdmin().then(() => {
  app.listen(PORT, () => console.log(`RHS SMM Panel running at http://localhost:${PORT}`));
}).catch(err => {
  console.error(err);
  process.exit(1);
});
