# Agri-POS Cambodia (ប្រព័ន្ធលក់ថ្នាំកសិកម្ម)

A complete, working **Point of Sale (POS) & Inventory System** built for Cambodian agricultural medicine shops (**ថ្នាំកសិកម្ម**).

- **Dual Currency:** Every price, cart total, receipt, and report shows **USD (`$`)** and **Cambodian Riel (`៛`)** (default `4,100 ៛ = $1`, editable in Settings).
- **Bilingual UI:** Switch anytime between **Khmer (ខ្មែរ)** and **English** with proper Khmer Unicode font support.
- **Batch & Expiry Safety (FEFO):** Automatically sells the **oldest non-expired batch first** and **blocks expired stock** from being sold.
- **Chemical Safety Compliance:** Shows poison warnings on pesticide products, prints active ingredient, registration number, and safe-use notes on receipts, and records who bought restricted chemicals.
- **Database:** SQLite (`data/agri_pos.db`) with full ACID transactions, `stock_movements` audit trail, automatic daily backups (`backups/`), and a PostgreSQL migration schema (`src/db/schema.pg.sql`).

---

## 1. Step-by-Step Setup for Beginners on Windows

### Step 1: Install Node.js
1. Go to [https://nodejs.org](https://nodejs.org) and download the **LTS** version for Windows.
2. Run the installer and click **Next** until **Finish** (keep default options checked).

### Step 2: Open the Project Folder in Command Prompt
1. Press the **Windows Key**, type **`cmd`**, and open **Command Prompt** (using `cmd` avoids PowerShell script-policy errors with `npm`).
2. Move into this project folder:
   ```bat
   cd /d "D:\medicine agricultural sale"
   ```
   *(If you move the folder elsewhere, replace the path with your new folder path.)*

### Step 3: Install Required Packages
Run:
```bat
npm install
```
*(If using PowerShell instead of Command Prompt, run `npm.cmd install`.)*

### Step 4: Start the POS App
Run:
```bat
npm start
```
You should see:
```text
Agri-POS server running on http://localhost:3000
Default logins -> Owner: owner / owner123 | Cashier: cashier / cashier123
```
Leave this black Command Prompt window open while using the shop POS.

### Step 5: Open the POS in Your Browser
1. Open Google Chrome or Microsoft Edge.
2. Go to: **`http://localhost:3000`**
3. Log in:
   - **Owner (Admin):** `owner` / `owner123` *(can edit prices, see profits, receive stock, refund, manage users, delete sample data)*
   - **Cashier:** `cashier` / `cashier123` *(can sell, add customers, collect debt payments — cannot see cost/profit, edit prices, or delete records)*
4. **Important:** Go to **Settings -> Users & Roles** and change the default passwords!

### Step 6: Use on a Phone or Tablet in the Shop (Same Wi-Fi)
1. In Command Prompt, run `ipconfig` and find your Windows PC's **IPv4 Address** (example: `192.168.1.25`).
2. On your phone or tablet connected to the **same shop Wi-Fi**, open Chrome/Safari and go to:
   `http://192.168.1.25:3000`
3. If Windows asks about Firewall access when Node starts, click **Allow access on Private networks**.

### Removing the 15 Sample Products
The app starts with 15 sample Cambodian agricultural products so you can test right away. When you are ready for real shop data:
1. Log in as **Owner**.
2. Open **Settings**.
3. Click **Delete All Sample Data**.

---

## 2. Database Schema & Backups

- **SQLite Schema:** [src/db/schema.sql](src/db/schema.sql)
- **PostgreSQL Schema (for later scaling):** [src/db/schema.pg.sql](src/db/schema.pg.sql)
- **Tables:** `settings`, `users`, `categories`, `suppliers`, `products`, `purchases`, `purchase_items`, `stock_batches`, `customers`, `sales`, `sale_items`, `debts`, `payments`, `stock_movements`.
- **Automatic Daily Backups:** Every 24 hours (and anytime via **Settings -> Backup Database Now** or `npm run backup`), a clean snapshot is saved in `backups/agri_pos_YYYYMMDD_HHMMSS.db`.

---

## 3. Running Automated Tests

Run the end-to-end test suite (tests adding products, receiving stock, FEFO selling, server-side price security, restricted chemical buyer logging, credit & partial debt payments, refunds, expired product blocking, backups, and sample deletion):
```bat
npm test
```

---

## 4. How to Put This App Online (Cloud Hosting)

If you want to access your shop POS over the internet from anywhere:

### Option A: Single Small Cloud Server (Easiest, Keeps SQLite)
1. Rent a low-cost Windows or Linux VPS (e.g., DigitalOcean Droplet, Vultr, AWS Lightsail — ~$5–$6/month) or a persistent disk service like **Render** / **Railway** with a mounted volume.
2. Upload the project folder (via Git or SCP) and install Node.js 22+.
3. Set environment variables before starting:
   - `PORT=3000`
   - `SESSION_SECRET=a-long-random-secret-string`
   - `DB_PATH=/var/data/agri_pos.db` *(must be on persistent storage, not ephemeral container disk)*
4. Run with a process manager like **PM2** (`npm install -g pm2 && pm2 start src/server.js --name agri-pos`).
5. Put **Nginx** or **Caddy** in front of port `3000` to enable **HTTPS** with a free Let's Encrypt SSL certificate (required for password security over the internet).

### Option B: Cloud PaaS + Managed PostgreSQL (Recommended for Multi-Branch Growth)
1. Provision a managed **PostgreSQL** database (e.g., Supabase, Neon, Render Postgres, or RDS).
2. Run `src/db/schema.pg.sql` on your PostgreSQL database.
3. Replace the SQLite implementation in `src/db/index.js` with a PostgreSQL driver (`pg`) implementing `all`, `get`, `run`, and `transaction` (note: parameterized queries in `src/routes/` would convert `?` placeholders to `$1, $2, ...`).
4. Deploy the Node.js app to Render, Railway, or Fly.io with `DATABASE_URL` and `SESSION_SECRET` set in environment variables.

---

## 5. Main REST API Endpoints

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET/POST /api/products`, `PUT/DELETE /api/products/:id`, `GET /api/categories`, `GET/POST /api/suppliers`
- `GET /api/stock/batches`, `POST /api/stock/adjust`, `GET /api/stock/movements`
- `GET/POST /api/purchases`, `GET /api/purchases/:id`
- `GET/POST /api/sales`, `GET /api/sales/:id`, `POST /api/sales/:id/refund`, `GET /api/sales/restricted-log`
- `GET/POST /api/customers`, `PUT /api/customers/:id`, `POST /api/customers/:id/pay-debt`
- `GET /api/dashboard`, `GET /api/reports/summary`, `GET /api/reports/export`
- `GET/PUT /api/settings`, `GET/POST/PUT /api/users`, `POST /api/settings/backup`, `POST /api/settings/delete-sample`
