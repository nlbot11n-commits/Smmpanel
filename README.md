# RHS SMM PANEL v2 — Employee Commission Edition

Own-provider SMM business management starter with customer ordering, admin controls, employee accounts, order assignment, completion approval, and commission ledger.

The starter supports legitimate services such as content creation, page/profile optimization, analytics, advertising campaign setup, and creator outreach. It does not automate fake followers, fake likes/reactions, bots, or inauthentic engagement.

## Run locally
1. Install Node.js 20+.
2. Extract this ZIP and open a terminal in the project folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Set a strong `SESSION_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
6. Run `npm start`.
7. Open `http://localhost:3000`.

Database is created at `data/rhs-smm.sqlite`. Back it up.

## Admin workflow
- Sign in using credentials from `.env`.
- Create employee accounts and set each employee's commission percentage.
- Assign new customer orders to employees.
- Employees sign in and submit work as completed.
- Admin changes the order to `Completed` to calculate and record commission once.
- In Admin Control Centre, mark commission ledger entries as paid after actually paying the employee.

Commission formula: `order amount × employee commission rate ÷ 100`. Commission is based on the order's full charged amount in this starter. Decide whether your real business should calculate commission on gross revenue or net profit before going live.

## Existing v1 database
The app adds missing columns to an existing v1 SQLite database automatically. Back up your database before upgrading.

## GitHub upload
Create a GitHub repository named `rhs-smm-panel`, then upload these project files. Do not upload `.env`, `node_modules`, or `data/`.
```bash
git init
git add .
git commit -m "RHS SMM Panel v2 employee commissions"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/rhs-smm-panel.git
git push -u origin main
```

## Before production
This is a starter, not a production-ready payment system. Before accepting real customers:
- Deploy behind HTTPS and set `NODE_ENV=production`.
- Use a long, unique session secret and a persistent session store (Express MemoryStore is not production-ready).
- Add CSRF protection, email verification, password reset, audit logs, role-based access review, backups, and monitoring.
- Integrate a legitimate payment gateway; never collect payment PINs or OTPs.
- Publish privacy, refund, delivery, and support policies.
- Follow applicable laws and each social platform's terms.
