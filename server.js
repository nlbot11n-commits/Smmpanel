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
const DEFAULT_COMMISSION = Number(process.env.DEFAULT_EMPLOYEE_COMMISSION || 10);
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "rhs-smm.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer',
 balance REAL NOT NULL DEFAULT 0, commission_rate REAL NOT NULL DEFAULT 10,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS services (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, platform TEXT NOT NULL,
 category TEXT NOT NULL, description TEXT NOT NULL, price REAL NOT NULL,
 active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, service_id INTEGER NOT NULL,
 target_url TEXT NOT NULL, quantity INTEGER NOT NULL, amount REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'Pending review', assigned_to INTEGER,
 commission_amount REAL NOT NULL DEFAULT 0, commission_paid INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(service_id) REFERENCES services(id),
 FOREIGN KEY(assigned_to) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS deposits (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, method TEXT NOT NULL,
 amount REAL NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS commission_ledger (
 id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, order_id INTEGER NOT NULL UNIQUE,
 amount REAL NOT NULL, status TEXT NOT NULL DEFAULT 'Unpaid',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(employee_id) REFERENCES users(id), FOREIGN KEY(order_id) REFERENCES orders(id)
);
`);

// Safe schema upgrades for databases created by v1.
function addColumnIfMissing(table, column, definition) {
 const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(x => x.name);
 if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumnIfMissing("users", "commission_rate", "REAL NOT NULL DEFAULT 10");
addColumnIfMissing("orders", "assigned_to", "INTEGER");
addColumnIfMissing("orders", "commission_amount", "REAL NOT NULL DEFAULT 0");
addColumnIfMissing("orders", "commission_paid", "INTEGER NOT NULL DEFAULT 0");

if (!db.prepare("SELECT COUNT(*) n FROM services").get().n) {
 const insert = db.prepare("INSERT INTO services (title,platform,category,description,price) VALUES (?,?,?,?,?)");
 [
  ["Instagram content calendar","Instagram","Content strategy","Monthly content planning and posting schedule.",1500],
  ["Facebook page optimization","Facebook","Profile optimization","Bio, page information and call-to-action review.",800],
  ["TikTok short-video editing","TikTok","Content creation","Editing of customer-supplied short-form videos.",500],
  ["YouTube channel audit","YouTube","Analytics","Channel review with practical improvement recommendations.",1200],
  ["Social media ad campaign setup","Multiple","Paid advertising","Campaign setup and audience targeting. Ad spend is separate.",2000],
  ["Creator outreach campaign","Multiple","Influencer marketing","Outreach to relevant creators; results depend on creator agreement.",1800]
 ].forEach(x => insert.run(...x));
}

async function ensureAdmin() {
 const email=(process.env.ADMIN_EMAIL||"").trim().toLowerCase(), password=process.env.ADMIN_PASSWORD||"";
 if (!email || !password) return;
 if (!db.prepare("SELECT id FROM users WHERE email=?").get(email)) {
  const hash=await bcrypt.hash(password,12);
  db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'admin')").run("RHS Administrator",email,hash);
  console.log("Admin account created:",email);
 }
}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"30kb"}));
app.use(express.urlencoded({extended:false}));
app.use(session({
 name:"rhs.sid", secret:process.env.SESSION_SECRET||"development-only-change-me",
 resave:false, saveUninitialized:false,
 cookie:{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:28800000}
}));
app.use("/api",rateLimit({windowMs:900000,limit:180}));
app.use(express.static(path.join(__dirname,"public")));

const emailOk=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s||""));
const money=n=>Number(Number(n).toFixed(2));
const publicUser=u=>({id:u.id,name:u.name,email:u.email,role:u.role,balance:u.balance,commission_rate:u.commission_rate});
function auth(req,res,next){if(!req.session.user)return res.status(401).json({error:"Please sign in first."});next();}
function admin(req,res,next){if(!req.session.user||req.session.user.role!=="admin")return res.status(403).json({error:"Admin access required."});next();}
function employee(req,res,next){if(!req.session.user||!["employee","admin"].includes(req.session.user.role))return res.status(403).json({error:"Employee access required."});next();}
function refreshSession(req){req.session.user=publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(req.session.user.id));}

app.get("/api/config",(req,res)=>res.json({currency:CURRENCY}));
app.get("/api/me",(req,res)=>res.json({user:req.session.user||null}));
app.get("/api/services",(req,res)=>res.json({services:db.prepare("SELECT id,title,platform,category,description,price FROM services WHERE active=1 ORDER BY platform,title").all()}));

app.post("/api/register",async(req,res)=>{
 const name=String(req.body.name||"").trim(),email=String(req.body.email||"").trim().toLowerCase(),password=String(req.body.password||"");
 if(name.length<2||name.length>60||!emailOk(email)||password.length<10)return res.status(400).json({error:"Enter a valid name/email and password of at least 10 characters."});
 try{
  const hash=await bcrypt.hash(password,12);
  const r=db.prepare("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)").run(name,email,hash);
  req.session.user=publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid));
  res.json({user:req.session.user});
 }catch(e){res.status(409).json({error:"That email is already registered."});}
});
app.post("/api/login",async(req,res)=>{
 const email=String(req.body.email||"").trim().toLowerCase(),password=String(req.body.password||"");
 const u=db.prepare("SELECT * FROM users WHERE email=?").get(email);
 if(!u||!(await bcrypt.compare(password,u.password_hash)))return res.status(401).json({error:"Incorrect email or password."});
 req.session.user=publicUser(u);res.json({user:req.session.user});
});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));

app.post("/api/orders",auth,(req,res)=>{
 const service=db.prepare("SELECT * FROM services WHERE id=? AND active=1").get(Number(req.body.serviceId));
 const quantity=Number(req.body.quantity),url=String(req.body.targetUrl||"").trim();
 if(!service||!Number.isInteger(quantity)||quantity<1||quantity>100000||url.length>500||!/^https?:\/\/\S+$/i.test(url))return res.status(400).json({error:"Check service, quantity and complete target URL."});
 const amount=money(service.price*quantity),u=db.prepare("SELECT * FROM users WHERE id=?").get(req.session.user.id);
 if(u.balance<amount)return res.status(400).json({error:"Insufficient balance. Submit a deposit request first."});
 const id=db.transaction(()=>{
  db.prepare("UPDATE users SET balance=balance-? WHERE id=?").run(amount,u.id);
  return db.prepare("INSERT INTO orders(user_id,service_id,target_url,quantity,amount) VALUES(?,?,?,?,?)").run(u.id,service.id,url,quantity,amount).lastInsertRowid;
 })();
 refreshSession(req);res.json({orderId:id,user:req.session.user,message:"Order submitted for manual review."});
});
app.get("/api/orders",auth,(req,res)=>{
 const rows=db.prepare(`SELECT o.*,s.title service_title,s.platform,e.name employee_name
 FROM orders o JOIN services s ON s.id=o.service_id LEFT JOIN users e ON e.id=o.assigned_to
 WHERE o.user_id=? ORDER BY o.id DESC`).all(req.session.user.id);
 res.json({orders:rows});
});
app.post("/api/deposits",auth,(req,res)=>{
 const method=String(req.body.method||""),amount=Number(req.body.amount),reference=String(req.body.reference||"").trim();
 if(!["bKash","Nagad","Bank transfer"].includes(method)||!Number.isFinite(amount)||amount<50||amount>1000000||reference.length<4||reference.length>100)return res.status(400).json({error:"Enter a valid method, amount (minimum ৳50) and reference."});
 const r=db.prepare("INSERT INTO deposits(user_id,method,amount,reference) VALUES(?,?,?,?)").run(req.session.user.id,method,money(amount),reference);
 res.json({depositId:r.lastInsertRowid,message:"Deposit request submitted for admin review."});
});
app.get("/api/deposits",auth,(req,res)=>res.json({deposits:db.prepare("SELECT * FROM deposits WHERE user_id=? ORDER BY id DESC").all(req.session.user.id)}));

// Employee workspace: only assigned orders are visible.
app.get("/api/employee/orders",employee,(req,res)=>{
 const rows=db.prepare(`SELECT o.id,o.target_url,o.quantity,o.amount,o.status,o.commission_amount,o.created_at,s.title service_title,s.platform
 FROM orders o JOIN services s ON s.id=o.service_id WHERE o.assigned_to=? ORDER BY o.id DESC`).all(req.session.user.id);
 res.json({orders:rows});
});
app.get("/api/employee/commissions",employee,(req,res)=>{
 const rows=db.prepare("SELECT * FROM commission_ledger WHERE employee_id=? ORDER BY id DESC").all(req.session.user.id);
 const totals=db.prepare("SELECT COALESCE(SUM(amount),0) total, COALESCE(SUM(CASE WHEN status='Unpaid' THEN amount ELSE 0 END),0) unpaid, COALESCE(SUM(CASE WHEN status='Paid' THEN amount ELSE 0 END),0) paid FROM commission_ledger WHERE employee_id=?").get(req.session.user.id);
 res.json({commissions:rows,totals});
});
app.post("/api/employee/orders/:id/complete",employee,(req,res)=>{
 const order=db.prepare("SELECT * FROM orders WHERE id=? AND assigned_to=?").get(Number(req.params.id),req.session.user.id);
 if(!order)return res.status(404).json({error:"Assigned order not found."});
 if(order.status==="Completed")return res.status(400).json({error:"This order is already completed."});
 if(order.status==="Cancelled")return res.status(400).json({error:"Cancelled orders cannot be completed."});
 db.prepare("UPDATE orders SET status='Awaiting admin approval' WHERE id=?").run(order.id);
 res.json({ok:true,message:"Completion submitted for admin approval."});
});

// Admin overview and workforce management.
app.get("/api/admin/overview",admin,(req,res)=>{
 const users=db.prepare("SELECT id,name,email,balance,created_at FROM users WHERE role='customer' ORDER BY id DESC").all();
 const employees=db.prepare("SELECT id,name,email,commission_rate,created_at FROM users WHERE role='employee' ORDER BY id DESC").all();
 const orders=db.prepare(`SELECT o.*,u.name customer,s.title service_title,e.name employee_name
 FROM orders o JOIN users u ON u.id=o.user_id JOIN services s ON s.id=o.service_id
 LEFT JOIN users e ON e.id=o.assigned_to ORDER BY o.id DESC LIMIT 150`).all();
 const deposits=db.prepare(`SELECT d.*,u.name customer,u.email FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 100`).all();
 const services=db.prepare("SELECT * FROM services ORDER BY id DESC").all();
 const commissionSummary=db.prepare("SELECT COALESCE(SUM(amount),0) total,COALESCE(SUM(CASE WHEN status='Unpaid' THEN amount ELSE 0 END),0) unpaid,COALESCE(SUM(CASE WHEN status='Paid' THEN amount ELSE 0 END),0) paid FROM commission_ledger").get();
 const revenue=db.prepare("SELECT COALESCE(SUM(amount),0) total FROM orders WHERE status='Completed'").get().total;
 res.json({users,employees,orders,deposits,services,commissionSummary,completedRevenue:revenue});
});
app.post("/api/admin/employees",admin,async(req,res)=>{
 const name=String(req.body.name||"").trim(),email=String(req.body.email||"").trim().toLowerCase(),password=String(req.body.password||"");
 const rate=Number(req.body.commissionRate);
 if(name.length<2||!emailOk(email)||password.length<10||!Number.isFinite(rate)||rate<0||rate>100)return res.status(400).json({error:"Enter name, valid email, password (10+ chars), and commission rate from 0 to 100%."});
 try{
  const hash=await bcrypt.hash(password,12);
  const r=db.prepare("INSERT INTO users(name,email,password_hash,role,commission_rate) VALUES(?,?,?,'employee',?)").run(name,email,hash,rate);
  res.json({id:r.lastInsertRowid,message:"Employee account created."});
 }catch(e){res.status(409).json({error:"That email is already registered."});}
});
app.post("/api/admin/orders/:id/assign",admin,(req,res)=>{
 const id=Number(req.params.id),employeeId=Number(req.body.employeeId);
 const emp=db.prepare("SELECT id FROM users WHERE id=? AND role='employee'").get(employeeId);
 const order=db.prepare("SELECT * FROM orders WHERE id=?").get(id);
 if(!emp||!order)return res.status(400).json({error:"Choose a valid employee and order."});
 if(["Completed","Cancelled"].includes(order.status))return res.status(400).json({error:"Completed or cancelled orders cannot be reassigned."});
 db.prepare("UPDATE orders SET assigned_to=?,status='In progress' WHERE id=?").run(employeeId,id);
 res.json({ok:true});
});
app.post("/api/admin/orders/:id/status",admin,(req,res)=>{
 const id=Number(req.params.id),status=String(req.body.status||"");
 if(!["Pending review","In progress","Completed","Cancelled"].includes(status))return res.status(400).json({error:"Invalid status."});
 const order=db.prepare("SELECT * FROM orders WHERE id=?").get(id);
 if(!order)return res.status(404).json({error:"Order not found."});
 if(status==="Completed"){
  if(!order.assigned_to)return res.status(400).json({error:"Assign this order to an employee before completing it."});
  const emp=db.prepare("SELECT commission_rate FROM users WHERE id=? AND role='employee'").get(order.assigned_to);
  if(!emp)return res.status(400).json({error:"Assigned employee no longer exists."});
  const commission=money(order.amount*emp.commission_rate/100);
  db.transaction(()=>{
   db.prepare("UPDATE orders SET status='Completed',commission_amount=?,commission_paid=1 WHERE id=?").run(commission,id);
   db.prepare("INSERT OR IGNORE INTO commission_ledger(employee_id,order_id,amount,status) VALUES(?,?,?,'Unpaid')").run(order.assigned_to,id,commission);
  })();
 } else {
  if(order.status==="Completed")return res.status(400).json({error:"A completed order cannot be reopened here; handle a correction manually."});
  if(status==="Cancelled"&&order.status!=="Cancelled")db.prepare("UPDATE users SET balance=balance+? WHERE id=?").run(order.amount,order.user_id);
  db.prepare("UPDATE orders SET status=? WHERE id=?").run(status,id);
 }
 res.json({ok:true});
});
app.get("/api/admin/commissions",admin,(req,res)=>{
 const rows=db.prepare(`SELECT c.*,u.name employee_name FROM commission_ledger c JOIN users u ON u.id=c.employee_id ORDER BY c.id DESC`).all();
 res.json({rows});
});
app.post("/api/admin/commissions/:id/paid",admin,(req,res)=>{
 const r=db.prepare("UPDATE commission_ledger SET status='Paid' WHERE id=? AND status='Unpaid'").run(Number(req.params.id));
 if(!r.changes)return res.status(400).json({error:"Commission not found or already marked paid."});
 res.json({ok:true});
});
app.post("/api/admin/deposits/:id/approve",admin,(req,res)=>{
 const d=db.prepare("SELECT * FROM deposits WHERE id=?").get(Number(req.params.id));
 if(!d||d.status!=="Pending")return res.status(400).json({error:"Deposit not found or already reviewed."});
 db.transaction(()=>{db.prepare("UPDATE users SET balance=balance+? WHERE id=?").run(d.amount,d.user_id);db.prepare("UPDATE deposits SET status='Approved' WHERE id=?").run(d.id);})();
 res.json({ok:true});
});
app.post("/api/admin/deposits/:id/reject",admin,(req,res)=>{
 const r=db.prepare("UPDATE deposits SET status='Rejected' WHERE id=? AND status='Pending'").run(Number(req.params.id));
 if(!r.changes)return res.status(400).json({error:"Deposit not found or already reviewed."});
 res.json({ok:true});
});
app.post("/api/admin/services",admin,(req,res)=>{
 const title=String(req.body.title||"").trim(),platform=String(req.body.platform||"").trim(),category=String(req.body.category||"").trim(),description=String(req.body.description||"").trim(),price=Number(req.body.price);
 if(!title||!platform||!category||!description||!Number.isFinite(price)||price<=0)return res.status(400).json({error:"Complete all service fields with a positive price."});
 const r=db.prepare("INSERT INTO services(title,platform,category,description,price) VALUES(?,?,?,?,?)").run(title,platform,category,description,money(price));
 res.json({id:r.lastInsertRowid});
});
app.post("/api/admin/services/:id/toggle",admin,(req,res)=>{
 const s=db.prepare("SELECT * FROM services WHERE id=?").get(Number(req.params.id));
 if(!s)return res.status(404).json({error:"Service not found."});
 db.prepare("UPDATE services SET active=? WHERE id=?").run(s.active?0:1,s.id);res.json({ok:true});
});

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
ensureAdmin().then(()=>app.listen(PORT,()=>console.log(`RHS SMM Panel v2 running at http://localhost:${PORT}`))).catch(e=>{console.error(e);process.exit(1)});
