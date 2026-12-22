# FlowPOS — Smart Restaurant POS & Management System

FlowPOS is a modern, aerodynamic, high-performance Restaurant Point of Sale (POS), Kitchen Order Ticket (KOT), Digital QR Ordering Menu, and Multi-Outlet Management platform built with Next.js, React, Tailwind CSS, and MongoDB Atlas.

Designed for lightning-fast cashier operation, table tracking, instant UPI bill settlement, and resilient offline capabilities.

---

## Key Features

- **High-Speed Counter Billing & POS**: Designed for rapid order entry with keyboard shortcuts, typo-tolerant search, category filters, and custom item additions.
- **Table Management**: Visual dine-in table layout with real-time status indicators (Available, Occupied, Billed).
- **Kitchen Order Tickets (KOT)**: Real-time ticket management with kitchen alerts and status transitions.
- **Contactless QR Menu & Ordering**: Dynamic customer-facing mobile menu with auto-ranking popular dishes, dietary filters, and direct bill generation.
- **Standee & QR Code Generator**: Built-in template generator for printing table-specific QR stands with direct download and WhatsApp sharing.
- **Audio Order Alerts**: Configurable sound notifications for new orders with browser auto-unlocking.
- **Financial Analytics & Z-Reports**: Detailed daily sales aggregation, payment method splits (Cash, UPI, Card), GST tracking, and exportable reports.
- **Multi-Outlet Scoping**: Multi-tenant database isolation supporting multiple branches under a unified codebase.
- **Offline Resilience**: Automatic fallback to local storage files (`data.json`, `orders.json`, `daily_reports.json`) if network or database connection is momentarily lost.

---

## Database Architecture & Multi-Outlet Scalability

FlowPOS is powered by **MongoDB Atlas** (architected to operate within free/starter tiers) with full multi-outlet data isolation.

### Collections & Data Model
- **`outlets`**: Registry of restaurant branches (e.g., `chennai-thalappakattu`, `flowpos-main`).
- **`categories`**: Menu categories scoped per outlet.
- **`menu_items`**: Dish catalog, dietary tags, descriptions, and pricing scoped per outlet.
- **`orders_active`**: Real-time hot orders active on tables, in the kitchen, or pending payment.
- **`orders_history`**: Closed, settled, and paid historical receipts (retained for 365 days).
- **`daily_sales_reports`**: Pre-aggregated daily Z-reports (sales totals, cash/UPI splits, GST breakdown, item volume). Stored permanently.
- **`outlet_settings`**: Thermal printer parameters, table counts, UPI IDs, branding, and auto-bill timers.
- **`system_maintenance_logs`**: Audit trail of automated retention checks and capacity pruners.

---

## 1-Year Retention Guarantee & Safety Valve

1. **365-Day Iron Shield**:
   - Every order placed within the last 365 days is protected against deletion.
2. **Nightly 02:00 AM Shift Rollover (FIFO Rolling Deletion)**:
   - At the 02:00 AM business day changeover, the shift Z-report is permanently compiled into `daily_sales_reports`.
   - Historical orders older than 365 days (`createdAt < Now - 365 days`) roll off automatically.
3. **85% Storage Capacity Threshold**:
   - If total database storage reaches 85%, the system safely purges historical orders older than 365 days in 30-day blocks.
4. **Permanent Financial History**:
   - `daily_sales_reports` is never purged, preserving permanent annual tax and revenue summaries.

---

## Environment Configuration

Configure your environment variables in `.env` (or in your hosting provider's settings):

```env
# Admin & POS Authentication
ADMIN_USER=admin
ADMIN_PASS=password123
MAINTENANCE_PASSWORD=YourMaintenancePassword
SESSION_SECRET=replace_with_a_random_secret_at_least_32_characters

# Multi-Outlet Branch ID (Unique slug per branch)
RESTAURANT_ID=chennai-thalappakattu

# MongoDB Atlas Connection
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=flowpos_db
```

`SESSION_SECRET` must be set in production and must be identical across all running app instances. Generate a unique random value and configure it in the hosting provider; do not commit a real secret.

> **Note on Offline Resilience:** If `MONGODB_URI` is omitted or temporarily unreachable, FlowPOS automatically falls back to local data stores (`data.json`, `orders.json`, `daily_reports.json`) so counter billing never stops.

---

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Run the development server:**
   ```bash
   npm run dev
   ```

3. **Access FlowPOS:**
   - **Customer Digital Menu**: [http://localhost:3000](http://localhost:3000)
   - **Cashier POS & Admin Console**: [http://localhost:3000/admin](http://localhost:3000/admin)
   - **Kitchen Display System (KDS)**: [http://localhost:3000/kitchen](http://localhost:3000/kitchen)

---

## Author & Attribution

Designed and developed with precision by **Mohidul Haque**.
