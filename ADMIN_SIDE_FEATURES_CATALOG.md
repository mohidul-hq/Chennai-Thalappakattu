# M Town — Admin Side Comprehensive Features & Architecture Catalog

> **Version:** 2.0 (FlowPOS Enterprise)  
> **Target Audience:** Restaurant Owners, Cashiers, Floor Managers, Kitchen Staff, and Developers  
> **Last Updated:** October 2026  

---

## Table of Contents
1. [Core Architecture & System Engine](#1-core-architecture--system-engine)
2. [Admin Authentication & Security (`/admin/login`)](#2-admin-authentication--security)
3. [Global Admin Shell & Navigation Layout (`/admin/layout.tsx`)](#3-global-admin-shell--navigation-layout)
4. [POS Billing Terminal (`/admin/pos` & `POSClient.tsx`)](#4-pos-billing-terminal)
   - [4.1 Keyboard-First Navigation & Instant Search](#41-keyboard-first-navigation--instant-search)
   - [4.2 Table & Seating Management](#42-table--seating-management)
   - [4.3 Order Modes & Customer Info](#43-order-modes--customer-info)
   - [4.4 Cart & Dish Customization](#44-cart--dish-customization)
   - [4.5 Discounts, Taxes & Financial Calculations](#45-discounts-taxes--financial-calculations)
   - [4.6 Cash Tender & Change Return Calculator](#46-cash-tender--change-return-calculator)
   - [4.7 Payment Modes & Dynamic UPI QR](#47-payment-modes--dynamic-upi-qr)
   - [4.8 Settlement, KOT & Printing Workflows](#48-settlement-kot--printing-workflows)
   - [4.9 Offline Resilience & Automatic Sync](#49-offline-resilience--automatic-sync)
5. [Live Orders & Kitchen Display System (`/admin/orders` & `OrdersClient.tsx`)](#5-live-orders--kitchen-display-system)
6. [Menu Items Management (`/admin/menu-items` & `MenuItemsClient.tsx`)](#6-menu-items-management)
7. [Categories Management (`/admin/categories` & `CategoriesClient.tsx`)](#7-categories-management)
8. [Operations Analytics & Reports Dashboard (`/admin` & `AdminDashboardClient.tsx`)](#8-operations-analytics--reports-dashboard)
9. [Settings & Hardware Configuration (`/admin/settings` & `SettingsClient.tsx`)](#9-settings--hardware-configuration)
   - [9.1 Restaurant Profile & Legal Info](#91-restaurant-profile--legal-info)
   - [9.2 POS Terminal Preferences](#92-pos-terminal-preferences)
   - [9.3 Thermal Printers & ESC/POS Setup](#93-thermal-printers--escpos-setup)
   - [9.4 UPI QR & Digital Payments](#94-upi-qr--digital-payments)
   - [9.5 Desktop App & Spooler Batch Generator](#95-desktop-app--spooler-batch-generator)
   - [9.6 Danger Zone & Database Storage Management](#96-danger-zone--database-storage-management)
10. [Swiggy & 3rd-Party Delivery Bridge (`/admin/swiggy`)](#10-swiggy--3rd-party-delivery-bridge)
11. [Table QR Poster Generator (`TableQrModal.tsx`)](#11-table-qr-poster-generator)
12. [Headless Background Print Spooler (`AdminBackgroundPrinter.tsx`)](#12-headless-background-print-spooler)
13. [Micro-Features, Keyboard Shortcuts & Edge-Case Utilities](#13-micro-features-keyboard-shortcuts--edge-case-utilities)

---

## 1. Core Architecture & System Engine

- **Dual-Persistence Storage Pipeline**:
  - **MongoDB Atlas Cloud (Primary)**: Enterprise NoSQL document database storing items, categories, active orders, archived history, daily reports, and system settings.
  - **Zero-Config Local JSON Fallback (`data.json`, `orders.json`, `orders_history.json`)**: If MongoDB connection is absent or drops, the system automatically falls back to atomic local JSON writes without crashing or dropping a single order.
- **Enterprise Concurrency Mutex (`AsyncMutex`)**:
  - In-process async serialization ensures that rapid-fire simultaneous orders from multiple cashiers and customer QR codes never cause race conditions or duplicate invoice numbering.
  - **Distributed Redis Locking**: When a Redis URL is configured (`REDIS_URL`), mutex operations automatically coordinate across multi-node server clusters using `SET resource lock_val NX PX ttl`.
- **Automated Data Retention Engine**:
  - Configurable retention window (30 / 60 / 90 days) that automatically archives completed and settled orders from active memory into `orders_history` collections to keep the primary working database lightweight (< 512MB MongoDB free-tier safety).
- **Client-Side Progressive Web App (PWA) & Offline Sync Engine**:
  - IndexedDB storage buffers menu catalog and offline placed orders.
  - Seamless background synchronization automatically replays queued orders as soon as network connectivity is restored.
- **Universal Multi-Protocol Thermal Printing Engine**:
  - ESC/POS binary command generator supporting Raw TCP/IP Network printers, Windows Spooler drivers, direct WebUSB, and WebBluetooth.

---

## 2. Admin Authentication & Security

- **Route**: `/admin/login`
- **Session Cookie**: `admin_session` (Signed with HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, `Secure` in production).
- **Features & Micro-Details**:
  - **Cryptographic Session Tokens**: Tamper-proof JWT-style token containing user identifier, creation timestamp, and cryptographic signature.
  - **Timing-Safe Password Comparison**: Uses `crypto.timingSafeEqual` on server-side password validation to eliminate side-channel timing attack vectors.
  - **Sliding-Window Brute-Force Rate Limiting (`checkRateLimit`)**:
    - Tracks failed login attempts by client IP address.
    - Locks out abusive attempts after 5 consecutive failures with a countdown timer.
    - Prevents dictionary attacks and automated bot intrusion.
  - **Password Visibility Toggle**: Interactive eye icon to reveal or conceal the password while typing.
  - **Redirect URL Preservation**: Preserves the original destination URL (e.g. if the user tried to access `/admin/pos` while unauthenticated, they are seamlessly returned to `/admin/pos` immediately upon logging in).
  - **Testing Credentials Helper Alert**: Toggleable reminder alert for developers/staff with default credentials.
  - **Session Expiry**: 7-day automatic session invalidation with graceful redirect.
  - **Secure Sign-Out**: 1-click session purge that deletes the auth cookie and invalidates client cache.

---

## 3. Global Admin Shell & Navigation Layout

- **File**: `src/app/admin/layout.tsx`
- **Features & Micro-Details**:
  - **Dynamic Restaurant Branding**:
    - Reads restaurant name dynamically from `settings.restaurantName` (with seamless fallback to `"M Town"`).
    - Subtitle tag: `FLOWPOS • V2.0`.
    - Custom brand initial avatar with glowing gradient background.
  - **Sidebar Navigation Links**:
    - **Dashboard** (`/admin`): Executive metrics, hourly graphs, and revenue breakdown.
    - **POS Billing** (`/admin/pos`): High-speed cashier billing terminal.
    - **Live Orders** (`/admin/orders`): Real-time KDS and incoming order status queue.
    - **Menu Items** (`/admin/menu-items`): Dish catalog, pricing, availability toggles, and images.
    - **Categories** (`/admin/categories`): Menu sections and display ordering.
    - **Settings** (`/admin/settings`): Restaurant profile, hardware, printers, and storage maintenance.
    - **Swiggy Integration** (`/admin/swiggy`): Third-party delivery webhook bridge.
  - **Live Order Badge Counter**:
    - A pill badge next to "Live Orders" displays the current number of active/unsettled kitchen orders in real-time.
  - **Print Spooler Heartbeat Indicator**:
    - A green pulsing dot in the sidebar footer shows `Print Spooler • Active` when the local Windows spooler service is connected.
  - **Quick Desktop App Launcher**:
    - Direct download button for the standalone native Windows POS Desktop package (`.exe`).
  - **Responsive Drawer for Mobile & Tablet**:
    - Collapsible slide-out drawer on smaller touch screens (< 1024px) with touch-friendly backdrop.
  - **Sign Out Button**:
    - Located in the sidebar bottom with confirmation toast.
  - **Footer Attribution**:
    - Clean `"Designed & Developed by Mohidul"` attribution tag.

---

## 4. POS Billing Terminal

- **Route**: `/admin/pos`
- **Client Component**: `POSClient.tsx`
- **Purpose**: Engineered for counter cashiers, drive-thrus, and table runners to place, modify, print, and settle orders with minimum keystrokes and zero lag.

### 4.1 Keyboard-First Navigation & Instant Search
- **Instant Search Focus**:
  - Press <kbd>/</kbd> or <kbd>F3</kbd> anywhere on screen to focus search.
  - Any existing text is automatically selected (`select()`) so typing immediately overwrites it without needing backspace.
- **Arrow Key Navigation**:
  - <kbd>↓</kbd> (Down Arrow): Highlights the next item in the results grid with an active blue ring and `↵ Enter` badge.
  - <kbd>↑</kbd> (Up Arrow): Highlights the previous item.
  - **Auto-Scroll Into View**: The highlighted dish automatically scrolls smoothly into viewport if offscreen.
- **1-Key Add to Cart (<kbd>↵ Enter</kbd>)**:
  - Pressing <kbd>↵ Enter</kbd> adds the currently highlighted item immediately to the cart.
  - The search text remains selected, enabling the cashier to:
    - Press <kbd>↵ Enter</kbd> again for +1 quantity (e.g. 2×, 3×).
    - Or immediately type the next dish name without touching the mouse.
- **Initials & Acronym Search**:
  - Cashiers can type dish initials for high-speed counter billing:
    - `cm` &rarr; **Chicken Manchurian**
    - `cc` &rarr; **Chilli Chicken**
    - `cb` &rarr; **Chicken Biryani**
    - `fb` &rarr; **Fry Piece Biryani**
    - `tr` &rarr; **Tandoori Roti**
- **Numeric Dish ID Search**:
  - Search by item ID: `#12` or `12` matches dish with catalog ID 12.
  - Each dish card displays a subtle `#ID` badge in the corner so cashiers learn item codes.
- **Food Typo Normalization Dictionary**:
  - Real-time normalization for 40+ common Indian restaurant typos:
    - `chikn`, `chiken`, `chkn` &rarr; `chicken`
    - `briyani`, `biriyani`, `biryany` &rarr; `biryani`
    - `paner`, `panir` &rarr; `paneer`
    - `tandor`, `tandori` &rarr; `tandoor`
    - `nodles`, `noddles` &rarr; `noodles`
    - `parota`, `porotta` &rarr; `paratha`
    - `kabab`, `kebob` &rarr; `kebab`
    - `gravi` &rarr; `gravy`
    - `lolipop` &rarr; `lollipop`
  - Levenshtein fuzzy distance fallback (1–2 edits) for queries &ge; 4 characters.
  - **Typo Banner**: Displays `Matched "chicken" for typo "chikn"` with a 1-click `"Keep exact"` override.
- **Cross-Category Global Search**:
  - Typing in search automatically searches across **all categories**, eliminating category lock-in frustration.
- **1-Tap Quick Keyword Chips**:
  - Fast touch chips directly under search input:
    `⚡ Quick: Biryani | Chicken | Paneer | Tandoor | Noodles | Rice | Paratha | Rolls`
  - 1-tap/click toggles search query on touchscreens or mouse.
- **Dietary Filter Segment**:
  - 3-way toggle: `All` | `Veg` (Green icon) | `Non-Veg` (Red icon).
- **Clear Search**:
  - Press <kbd>Esc</kbd> or click the `✕` icon to clear search and reset highlight.

### 4.2 Table & Seating Management
- **Table Selector Bar**:
  - Horizontal scrollable pills: `T1`, `T2`, `T3` ... up to configured table count.
  - Fast keyboard table switching via <kbd>←</kbd> and <kbd>→</kbd> arrow keys.
- **Table Status Color Coding**:
  - **Blue**: Available / Vacant (`T# Available` with clean white background, subtle border, and vibrant blue status text).
  - **Amber / Orange**: Occupied with active running bill (`T# Occupied ₹Amount` with warm amber background, amber border, and bold rust text).
  - **Active Focus Ring**: The currently selected table displays a prominent active ring while preserving its Occupied or Available identity.
  - **Order Form Header Status Pill**: The right-side Order Card header prominently displays the real-time `Available` or `Occupied ₹Amount` badge and provides seamless quick-actions to add items, fire add-on KOTs, or seat new clients.
- **Seating Monitor**:
  - Badge shows real-time occupancy: `Seating (X Occ / Y Clients)`.
- **Table Seating Modal (`TableSeatingModal.tsx`)**:
  - Displays all running guest orders at the selected table.
  - Shows invoice numbers, items ordered, and running totals.
- **Table Transfer Action**:
  - Transfer an active table order from Table A to Table B with invoice preservation.
- **Table Merge Action (`MultiClientActionModal.tsx`)**:
  - Merge multiple separate client orders at the same table into a single unified invoice.
- **Release / Clear Table**:
  - Safely clears and resets table state after guest departure.

### 4.3 Order Modes & Customer Info
- **Order Mode Toggle**:
  - **Dine-In**: Bound to table numbering and seating occupancy.
  - **Takeaway**: Automatically labels order as `Takeaway` and assigns quick packaging numbering.
- **Customer Information Fields**:
  - Customer / Guest Name input.
  - Customer Phone Number input with auto-formatting.
- **Consecutive Invoice Generator**:
  - Displays next invoice number (`#INV-013`).
  - Auto-increments sequentially across sessions.
- **Draft Cart Auto-Persistence (`hotel_pos_draft_cart`)**:
  - Automatically saves the cart to browser `localStorage` on every keystroke.
  - If the cashier accidentally refreshes or closes the tab, the cart is restored untouched!

### 4.4 Cart & Dish Customization
- **Line Items List**:
  - Displays dietary badge, item name, unit price, quantity steppers, and line total.
  - Trash icon to delete item from cart.
  - Plus/minus steppers directly on catalog cards as well as inside the cart drawer.
- **Kitchen Preparation Notes**:
  - Expandable note input per item (e.g., *"Make extra spicy"*, *"No coriander"*, *"Serve gravy separate"*).
  - Notes print clearly on the kitchen KOT receipt.
- **Multi-Batch KOT Item Tracking**:
  - Differentiates items already fired to the kitchen from newly added items.
  - Firing KOT sends only newly added items to avoid double cooking!
- **Audio Feedback Engine**:
  - Distinct subtle audio chimes for item added, quantity incremented, quantity decremented, and checkout completed.
- **Clear Cart Button**:
  - 1-click `"Reset Cart"` with safety prompt.

### 4.5 Discounts, Taxes & Financial Calculations
- **Discount Calculator**:
  - Supports **Flat Amount (₹)** or **Percentage (%)**.
  - Automatically bounds percentage between 0% and 100%.
  - Recalculates subtotal and taxes in real-time.
- **5% GST Tax Toggle & Breakdown**:
  - Checkbox to toggle 5% GST on or off.
  - Explicit statutory breakdown: **CGST (2.5%)** + **SGST (2.5%)**.
  - Clear statutory disclaimer text: *"5% GST will be added to the total order value."*
- **Banker's Rounding to Whole Rupee**:
  - Computes exact round-off delta (e.g. `₹0.40` or `-₹0.20`).
  - Net Payable is always rounded to a clean integer rupee for cash handling.

### 4.6 Cash Tender & Change Return Calculator
- **Cash Tendered Input**:
  - Cashier enters money handed by customer (e.g. ₹500 for a ₹315 bill).
- **Live Change Return Display**:
  - Instantly computes and displays: `Return Change: ₹185.00`.
- **Quick Denomination Buttons**:
  - 1-click quick add buttons (+₹100, +₹200, +₹500, +₹2000) for rapid counter speed.

### 4.7 Payment Modes & Dynamic UPI QR
- **Single Payment Modes**:
  - **Cash** (<kbd>F1</kbd>)
  - **UPI QR** (<kbd>F2</kbd>)
  - **Card**
  - **Swiggy / Zomato**
- **Dynamic Real-Time UPI QR Code**:
  - Generates an on-screen QR code encoded with merchant UPI VPA, restaurant name, invoice number, and exact payable amount down to the rupee.
  - Customer scans from any UPI app (Google Pay, PhonePe, Paytm, CRED).
- **Split Payment Mode (Cash + UPI)**:
  - Enables customer to pay part in Cash and the remainder via UPI QR code.
  - Automatically calculates remaining balance.

### 4.8 Settlement, KOT & Printing Workflows
- **Shortcuts & Actions**:
  - <kbd>F8</kbd>: **Fire KOT to Kitchen** (prints kitchen ticket and sets order to `New`/`Preparing`).
  - <kbd>F4</kbd>: **Settle & Print Bill** (completes order and prints customer receipt).
  - <kbd>Alt+Q</kbd>: **Quick Cash Settle** (fires KOT and settles cash bill in a single keystroke).
- **Print Preview & Destination Modal (`PrintPreviewModal.tsx`)**:
  - Live thermal preview of the 80mm / 58mm layout.
  - Switch between Bill Receipt view and Kitchen KOT view.
  - Choose destination: **Browser System Dialog**, **ESC/POS Network Thermal Printer**, or **Windows Local Spooler**.
- **POS Shortcuts Modal**:
  - Full keyboard cheatsheet displaying all shortcuts. Press <kbd>Esc</kbd> to close.

### 4.9 Offline Resilience & Automatic Sync
- **IndexedDB Catalog Buffer**:
  - Entire food menu and settings are cached locally.
- **Offline Order Staging Queue**:
  - If the internet goes down, orders are placed in the local queue with an `Offline` badge.
- **Auto-Sync Replay**:
  - As soon as the connection returns, the sync engine fires queued orders to the server in order.
- **Manual Sync Trigger**:
  - 1-click `"Sync Now"` button in the top status bar.

---

## 5. Live Orders & Kitchen Display System

- **Route**: `/admin/orders`
- **Client Component**: `OrdersClient.tsx`
- **Purpose**: Real-time kitchen queue, order tracker, order editor, and counter dispatch monitor.

### Real-Time Ingestion & Audio Alerts
- Auto-polls / streams incoming orders with zero page reloads.
- Plays an audible kitchen bell chime when a new customer order arrives.

### Status Tabs & Counter Badges
1. **All Orders**: Complete log of today's transactions.
2. **New**: Incoming orders awaiting kitchen acknowledgment (pulsing alert badge).
3. **Preparing**: Items currently being cooked on stoves/tandoor.
4. **Ready**: Food plated and waiting for server / pickup.
5. **Completed**: Food served and payment settled.
6. **Cancelled**: Voided orders with documented cancellation rationale.

### Multi-Dimensional Filtering & Search
- **Order Type Filter**: All | Dine-In | Takeaway | Swiggy.
- **Table Number Filter**: View only orders for a specific table (e.g. Table 4).
- **Payment Status Filter**: Paid vs Unpaid / Running Bill.
- **Date Range Selector**: Today | Yesterday | Last 7 Days | Custom Range.
- **Omni-Search Bar**: Search by Invoice # (`#INV-005`), Customer Phone, Customer Name, or Dish Name.

### Order Card Anatomy & Actions
- **Header Info**: Invoice number, table badge / takeaway badge, relative timestamp (*"3 mins ago"*), absolute date/time.
- **Customer Contact**: Customer name and clickable `tel:` phone link.
- **Payment Summary**: Paid badge (with payment method: Cash, UPI, Card, Split) vs Unpaid badge.
- **Expandable KOT Batches**: Chronological log of KOT batch releases (e.g. Starters at 1:15 PM, Main Course at 1:35 PM).
- **Cooking Notes Callout**: Yellow highlight box displaying special kitchen notes.
- **Print Audit Badge**: Displays `Printed 1×` or `Printed 2×` to prevent duplicate cooking.
- **1-Click Status Flow**:
  - New &rarr; Click **"Start Preparing"** &rarr; Preparing &rarr; Click **"Mark Ready"** &rarr; Ready &rarr; Click **"Complete & Settle"**.
- **Reprint Bill & Reprint KOT**: 1-click reprint buttons.
- **Settle Running Order Modal**: Choose payment mode, apply discount, and settle an existing order.
- **Edit Customer Info Modal**: Update customer name, phone number, or table number post-order.
- **Cancel Order Modal**: Requires a mandatory cancellation reason (e.g., *"Customer walked out"*, *"Dish unavailable"*) for financial auditing.
- **Fullscreen KDS View**: Expands the live order board into a large high-contrast display for wall-mounted kitchen monitors.

---

## 6. Menu Items Management

- **Route**: `/admin/menu-items`
- **Client Component**: `MenuItemsClient.tsx`
- **Purpose**: Complete CRUD catalog management, pricing controls, merchandising tags, and image processing.

### Dish Data Fields
- **Item Name**: English dish name.
- **Category Assignment**: Dropdown of all registered categories.
- **Price (₹)**: Current selling price.
- **Description**: Ingredients, flavor profile, and portion details.
- **Dietary Classification**: Veg (Green dot) vs Non-Veg (Red dot).
- **Availability Toggle (86 Item)**:
  - Toggle between **Available** and **Unavailable**.
  - Instantly hides unavailable dishes from customer digital menu and marks them disabled on the POS screen.
- **Merchandising & Highlight Badges**:
  - `Chef's Choice`
  - `Bestseller`
  - `Most Ordered`
  - `Limited Qty`
- **Image Upload & Optimization**:
  - Supports PNG, JPG, and WebP uploads.
  - Interactive client-side preview with replace and remove buttons.
  - Server-side Sharp processing automatically optimizes and compresses images into lightweight modern WebP format.
- **Nutritional & Kitchen Timing Attributes**:
  - Estimated preparation time in minutes.
  - Calorie and protein estimates.

### Table View & Search Tools
- Search bar to filter dishes by name or description.
- Category filter dropdown.
- In-place quick price edit (edit price directly in the table row without opening edit modal).
- Quick availability switch directly on each row.
- **Bulk Actions**: Select multiple dishes to bulk mark unavailable or bulk delete.
- Delete confirmation dialog with safety checks.

---

## 7. Categories Management

- **Route**: `/admin/categories`
- **Client Component**: `CategoriesClient.tsx`
- **Purpose**: Organization of menu sections, ordering sequence, and category banners.

### Category Data Fields
- **Category Name**: e.g., "Starters", "Biryani", "Tandoori Bread".
- **Category Slug**: URL-safe identifier.
- **Description**: Brief explanation of category offerings.
- **Display Sequence Order**: Numerical sort order governing which category appears first on customer menu and POS tabs.
- **Category Hero Banner**: Upload banner image for digital menu section headers.

### Management Controls
- **Live Dish Count**: Shows how many dishes belong to each category (e.g. `Biryani (18 dishes)`).
- **Drag & Drop / Sequence Editing**: Change presentation order easily.
- **Safe Deletion Guard**: Warns if a category contains active dishes before allowing deletion.

---

## 8. Operations Analytics & Reports Dashboard

- **Route**: `/admin`
- **Client Component**: `AdminDashboardClient.tsx`
- **Purpose**: High-level executive overview, revenue auditing, top-seller analytics, and statutory end-of-day reports.

### Executive KPI Cards
- **Today's Gross Sales Revenue (₹)**: Total rupee collection.
- **Net Revenue**: Revenue after deducting discounts.
- **Total Orders Count**: Total completed orders for the selected period.
- **Average Order Value (AOV)**: Average spend per customer order.
- **Dine-In vs Takeaway Distribution**: Order volume split and percentage shares.
- **Payment Collection Split**: Cash vs UPI vs Card revenue shares.
- **Table Occupancy Metrics**: Currently occupied tables vs total capacity.

### Visual Graphs & Peak Dining Trends
- **Hourly Sales Trend Graph**: Visualizes sales spikes (lunch peak 1:00 PM – 3:30 PM, dinner peak 8:00 PM – 11:00 PM).
- **Daily / Weekly Trajectory**: Day-by-day revenue comparison.
- **Top 5 Bestselling Items**: Ranked by volume sold and revenue generated with percentage contribution.

### X-Report & Z-Report End-of-Day Audit Modals (`ZReportModal.tsx`)
- **X-Report**: Mid-day running snapshot of today's sales without closing the register.
- **Z-Report**: End-of-day closing audit report:
  - Total Gross Sales.
  - Total Discounts granted.
  - Net Taxable Amount.
  - Total GST collected (CGST 2.5% + SGST 2.5%).
  - Total Cash in Drawer.
  - Total UPI Collections.
  - Total Card Collections.
  - Voided / Cancelled order count and lost revenue.
- **Thermal Print Z-Report**: 1-click button to print the complete Z-Report directly to the 80mm/58mm thermal receipt printer for the manager's end-of-shift envelope.
- **Download Data**: Export audit reports as formatted **CSV** or **PDF**.

---

## 9. Settings & Hardware Configuration

- **Route**: `/admin/settings`
- **Client Component**: `SettingsClient.tsx`

### 9.1 Restaurant Profile & Legal Info
- **Restaurant Name**: Updates global branding across customer app, admin shell, POS, and print receipts.
- **Tagline**: Brand slogan.
- **Address & Google Maps Link**: Physical location printed on receipt headers and linked on digital menu.
- **Contact Phone & Email**: Customer care numbers.
- **GSTIN Number**: Official 15-digit GST identification number printed on tax invoices.
- **FSSAI License Number**: 14-digit food safety registration printed on legal bills.
- **Receipt Header & Footer Note**: Custom messages (e.g. *"Thank you for dining at M Town! Please visit again."*).

### 9.2 POS Terminal Preferences
- **Table Count**: Configurable table count (e.g. 10, 20, 50 tables) dynamically rendering the table grid.
- **Default Order Type**: Dine-In vs Takeaway.
- **Default Payment Mode**: Cash, UPI QR, Card.
- **Default Tax Setting**: Toggle GST 5% on/off by default.
- **Audio Feedback**: Enable/disable POS sound effects.

### 9.3 Thermal Printers & ESC/POS Setup
- **Windows Spooler Driver Discovery**:
  - Automatically queries and lists all installed Windows printers (e.g., `EPSON TM-T82`, `POS-80`, `TVS RP-3200`).
- **Independent Bill & Kitchen Printer Assignments**:
  - Select one printer for Front Desk Bills.
  - Select a separate printer for Kitchen KOT tickets.
- **Raw Network TCP/IP Printing**:
  - Configure IP address and Port (e.g. `192.168.1.200:9100`) for direct driverless thermal printing over LAN.
- **WebUSB & WebBluetooth Drivers**:
  - Direct connection to USB and Bluetooth receipt printers from Chrome/Edge browsers.
- **Paper Width Selector**:
  - **80mm** (48 character width, standard restaurant receipt).
  - **58mm** (32 character width, compact counter receipt).
- **Automation Toggles**:
  - **Auto-Print KOT on Order Placement**: Automatically fires print command to kitchen printer when order is placed.
  - **Auto-Print Bill on Order Settlement**: Automatically prints bill when marked Completed.
  - **Front Desk Mode**: Print KOT + Bill vs Bill Only.
  - **Auto-Cut Paper**: Sends ESC/POS cut paper command (`GS V 66 0`).
  - **Cash Drawer Kick Pulse**: Sends drawer open pulse (`ESC p 0 25 250`) on cash settlement.
- **Test Print Buttons**:
  - 1-click test print for Bill Printer.
  - 1-click test print for Kitchen KOT Printer.

### 9.4 UPI QR & Digital Payments
- **Merchant UPI VPA**: e.g., `restaurantname@okhdfcbank` or mobile number.
- **Payee Name**: Business name displayed inside Google Pay / PhonePe.
- **UPI Transaction Note**: Default note attached to payments.

### 9.5 Desktop App & Spooler Batch Generator
- **Native Windows Desktop POS App (`.exe`)**:
  - 1-click download of the self-contained Electron / Desktop POS package (`/api/admin/download-pos-app`).
- **One-Click Windows Spooler Batch (`.bat`)**:
  - Generates and downloads a custom Windows batch script (`/api/admin/download-pos-bat`) that configures raw spooler printing in one click.

### 9.6 Danger Zone & Database Storage Management
- **Password-Protected Access**:
  - Requires entering the maintenance password (`verifyMaintenancePassword`) to unlock sensitive controls.
- **MongoDB Atlas 512MB Free Tier Storage Monitor**:
  - Real-time gauge of database storage utilization.
  - Collection breakdown (bytes used by orders, items, reports).
- **Automated Data Retention Engine**:
  - 1-click **"Run Retention Pruning"** button.
  - Automatically moves older orders to archived history, keeping primary storage well below the 512MB limit.
- **Full Database Backup & Export**:
  - Download complete database as a structured JSON file.
- **Database Restore**:
  - Upload JSON backup to restore catalog and configuration.
- **Purge Test Orders**:
  - Utility to clear test orders before launching live operations.

---

## 10. Swiggy & 3rd-Party Delivery Bridge

- **Route**: `/admin/swiggy`
- **Purpose**: Webhook listener and order ingestion bridge for third-party aggregators (Swiggy / Zomato).
- **Features**:
  - Real-time webhook payload simulation and live receiving.
  - Ingests delivery orders directly into the kitchen KDS queue with a distinct orange `Swiggy` badge.
  - Rider pickup tracking and delivery completion logging.

---

## 11. Table QR Poster Generator

- **Component**: `TableQrModal.tsx`
- **API**: `/api/admin/table-qr-poster`
- **Purpose**: Generates high-resolution, print-ready Table QR Code tent cards and posters.
- **Features**:
  - Generates unique QR codes for every table (`?table=1`, `?table=2`, etc.).
  - Includes restaurant name, table number, Wi-Fi details, and scan instructions.
  - Printable layout for table tent cards or acrylic stands.
  - 1-click SVG / PNG download or direct print.

---

## 12. Headless Background Print Spooler

- **Component**: `AdminBackgroundPrinter.tsx`
- **Purpose**: Runs in the background of the admin application to poll for unprinted orders and auto-dispatch them to the physical thermal printer.
- **Features**:
  - Automatic order printing without cashier intervention.
  - Duplicate print protection via database print audit flags (`isPrinted`, `printCount`).
  - Retry mechanism on paper-out or network disconnect.

---

## 13. Micro-Features, Keyboard Shortcuts & Edge-Case Utilities

| Shortcut / Trigger | Action | Context |
| :--- | :--- | :--- |
| <kbd>/</kbd> or <kbd>F3</kbd> | Focus Food Search & Auto-Select Text | POS Billing |
| <kbd>↑</kbd> / <kbd>↓</kbd> Arrows | Navigate through Search Results | POS Billing Search |
| <kbd>↵ Enter</kbd> | Add Highlighted Dish to Cart | POS Billing Search |
| <kbd>↵ Enter</kbd> (Repeat) | Increment Quantity of Highlighted Dish (+1) | POS Billing Search |
| <kbd>Esc</kbd> | Clear Search Query & Dismiss Highlight | POS Billing Search |
| <kbd>←</kbd> / <kbd>→</kbd> Arrows | Switch Table Number | POS Billing |
| <kbd>F1</kbd> | Select Cash Payment Mode | POS Billing |
| <kbd>F2</kbd> | Select UPI QR Payment Mode | POS Billing |
| <kbd>F4</kbd> | Settle & Print Bill | POS Billing |
| <kbd>F8</kbd> | Fire KOT to Kitchen | POS Billing |
| <kbd>Alt + Q</kbd> | Quick Cash Settle (KOT + Cash Bill in 1 Keystroke) | POS Billing |
| `cm`, `cc`, `cb` | Acronym Search (Chicken Manchurian, etc.) | POS Search |
| `#12` or `12` | Numeric Dish ID Search | POS Search |
| `chikn`, `paner`, `briyani` | Auto-Typo Correction with Notice Banner | POS Search |
| `hotel_pos_draft_cart` | LocalStorage Cart Recovery on Browser Crash | POS Terminal |
| 5% GST Checkbox | CGST 2.5% + SGST 2.5% Breakdown with Banker's Rounding | POS Settlement |
| Tendered Amount | Live Return Change Calculation | POS Settlement |
| ESC/POS Raw TCP | Driverless Network Printing via Port 9100 | Hardware Engine |
| WebUSB / WebBluetooth | Direct Driverless Thermal Printing from Browser | Hardware Engine |
| 80mm / 58mm Toggle | Automatic Character Wrap Formatting (48 vs 32 cols) | Printing Engine |
| Cash Drawer Kick | Sends `ESC p 0 25 250` command on Cash Settle | Hardware Engine |
| Z-Report Modal | End-of-Day Financial Closing & Thermal Print | Analytics Dashboard |
| 86 Dish Switch | Instant 1-click Availability Toggle | Menu Items CRUD |
| In-Place Price Edit | Quick Price Adjustment directly in Table Row | Menu Items CRUD |
| Sharp WebP Pipeline | Automatic Image Compression & Resizing on Upload | Menu Items CRUD |
| Table Transfer | Migrate Active Running Order from Table A to Table B | Seating Modal |
| Table Merge | Unify Multiple Guest Orders at Same Table | Multi-Client Modal |
| Brute-Force Rate Limit | Sliding-Window Lockout after 5 Failed Password Attempts | Admin Auth |
| Distributed Mutex | Redis Mutex Locking to prevent Race Conditions | Server Actions |

---

*End of Catalog — M Town FlowPOS Admin Architecture Document.*
