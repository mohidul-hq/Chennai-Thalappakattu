# Shifa Hotel POS & Restaurant Management System

A high-performance Restaurant Point of Sale (POS), Kitchen Order Ticket (KOT), Digital Menu, and Multi-Outlet Management application built with Next.js, React, Tailwind CSS, and MongoDB Atlas.

---

## Database Architecture & Multi-Outlet Scalability

The application is powered by **MongoDB Atlas** (designed to run indefinitely within the Free M0 512 MB tier) with multi-outlet data isolation.

### 1. Collections & Data Model
- **`outlets`**: Registry of restaurant branches (e.g. `shifa-hotel`, `shifa-express`).
- **`categories`**: Menu categories scoped per outlet.
- **`menu_items`**: Dish catalog and pricing scoped per outlet.
- **`orders_active`**: Real-time hot orders currently active on tables, in the kitchen, or pending payment.
- **`orders_history`**: Closed, settled, and paid historical receipts (kept for a minimum of 365 days).
- **`daily_sales_reports`**: Pre-aggregated daily Z-reports (sales totals, cash/UPI split, GST tax, and item quantities). Stored **permanently** (~750 KB/year).
- **`outlet_settings`**: Thermal printer configuration, table counts, UPI IDs, and brand profiles.
- **`system_maintenance_logs`**: Audit trail of automated retention checks and capacity pruners.

---

## 1-Year Retention Guarantee & 85% Auto-Pruner Policy

The system enforces an automated **Sliding-Window Retention & Capacity Safety Valve**:

1. **365-Day Iron Shield**:
   - Every order placed within the last 365 days is strictly protected against deletion.
2. **Nightly 02:00 AM Shift Rollover (FIFO Rolling Deletion)**:
   - At the 02:00 AM restaurant business day changeover, the shift Z-report is permanently compiled into `daily_sales_reports`.
   - Historical orders older than 365 days (`createdAt < Now - 365 days`) roll off on a daily basis.
3. **85% Storage Capacity Threshold (~435 MB of 512 MB)**:
   - If total database storage reaches or exceeds 85%, the system immediately checks for eligible records older than 365 days and purges a **30-day block (1 month)** to relieve pressure.
   - If all records are younger than 365 days (e.g. unexpected surge across multiple branches), non-essential transient metadata (tracking tokens, idempotency arrays) older than 90 days is compacted while **100% preserving invoices, items, and tax records**.
4. **Permanent Financial History**:
   - `daily_sales_reports` is never deleted, ensuring annual and multi-year financial summaries remain intact.

---

## Environment Configuration

Add the following to your `.env` (or Vercel Environment Variables):

```env
# Admin & POS Authentication
ADMIN_USER=admin
ADMIN_PASS=password123
MAINTENANCE_PASSWORD=Mohidul@2005

# Multi-Outlet Branch ID (Unique slug per branch deployment)
RESTAURANT_ID=shifa-hotel

# MongoDB Atlas M0 (512 MB) Connection String
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=shifa_hotel_db
```

> **Note on Offline Resilience:** If `MONGODB_URI` is omitted or MongoDB Atlas is momentarily unreachable, the application automatically falls back to local JSON files (`data.json`, `orders.json`, `daily_reports.json`) so counter billing never stops.

---

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Run the development server:
   ```bash
   npm run dev
   ```

3. Open [http://localhost:3000](http://localhost:3000) to view the customer menu or [http://localhost:3000/admin](http://localhost:3000/admin) for the POS and Admin console.
