# RHS SMM PANEL

A starter web app for managing **legitimate social media marketing services**. It includes customer registration/login, service catalogue, order requests, wallet balance, manual deposit review, and an admin dashboard.

This starter is for services such as content creation, profile optimization, analytics, paid-ad campaign setup, and creator outreach. It does **not** automate fake followers, fake likes/reactions, bot activity, or other inauthentic engagement. Those can violate social platforms' rules and mislead customers.

## Requirements
- Node.js 20 or newer
- npm

## Run locally
1. Download and unzip this project.
2. Open a terminal inside the `rhs-smm-panel` folder.
3. Install packages:
   ```bash
   npm install
   ```
4. Copy `.env.example` to `.env`.
5. Change `SESSION_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `.env`.
6. Start:
   ```bash
   npm start
   ```
7. Open `http://localhost:3000`.

The database is created automatically at `data/rhs-smm.sqlite`. Keep the `data` folder backed up.

## Admin
The first admin account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` on startup if that email does not already exist. Sign in with those credentials to access admin management.

## Current features
- Customer registration and login
- Service catalogue with editable services
- Order submission and status updates
- Wallet balance and manual deposit requests
- Admin approval/rejection of deposits
- Admin order management and service enable/disable
- SQLite persistence and password hashing

## Important before production
This is a starter project, not a finished payment platform. Before accepting real customers:
- Deploy behind HTTPS and set `NODE_ENV=production`.
- Use a long, unique `SESSION_SECRET`.
- Configure a persistent session store (the default Express MemoryStore is not suitable for production).
- Add CSRF protection, email verification, password reset, audit logs, backups, and stronger admin controls.
- Integrate a legitimate payment gateway; do not collect customers' payment PINs or OTPs.
- Publish clear refund, privacy, delivery, and support policies.
- Check each platform's terms and applicable local laws.
- Never promise guaranteed reach, followers, likes, or sales.

## GitHub upload
Create a new GitHub repository named `rhs-smm-panel`, then upload the project files (do not upload `.env`, `node_modules`, or the `data` folder). You can also use Git:
```bash
git init
git add .
git commit -m "Initial RHS SMM Panel"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/rhs-smm-panel.git
git push -u origin main
```
