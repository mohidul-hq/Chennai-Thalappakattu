# FlowPOS — Official Minimal & High-Speed Landing Page

A clean, minimal, distraction-free landing page for **FlowPOS Enterprise**. Built and audited according to **UI/UX Pro Max** design intelligence and the **Unslop** craft framework. Engineered to clearly communicate the exact operational problems FlowPOS solves for busy restaurant operators, cashiers, and managers, presenting only essential, high-relevance information with zero unnecessary data or gimmicks.

---

## 🎨 Design System & Unslopped Craft Pass

### 1. Palette & Surfaces
- **Obsidian Neutral Ramp**:
  - Dark Mode: Canvas `#090d16`, Surface `#0f1626`, Card `#131c2e`, Card Hover `#182338`.
  - Light Mode: Canvas `#f8fafc`, Surface/Card `#ffffff`, Card Hover `#f1f5f9`.
- **Quiet Chrome & Reserved Accents**:
  - Single primary accent: Antique gold (`#c59b27`) with dark text (`#0b0f19`) providing **6.8:1 AAA contrast**.
  - Utility indicators: Muted emerald (`#10b981`) for uptime status and muted rose (`#f43f5e`) for operational failure modes.
- **Zero Slop Elements**:
  - No purple or fuchsia gradients.
  - No colored neon glows or colored drop-shadows.
  - No radial color washes, blobs, or floating orbs behind content.
  - Crisp hairline borders (`0.08` to `0.14` opacity) and soft neutral depth.

### 2. Typography & Hierarchy
- **Type Families**:
  - Body & Display: `Plus Jakarta Sans` (400, 500, 600).
  - Code, Keycaps & Metrics: `JetBrains Mono` with `tabular-nums`.
- **Zero Slop Typography**:
  - No 800 or 900 shouting weights — large display headings set at `font-weight: 600`.
  - Converted loud uppercase tracked labels to clean sentence case.
  - Trailing periods removed from headings, subheads, and labels.
  - Numbers in one consistent format with tabular figures.

### 3. Motion & Interaction (UI/UX Pro Max)
- **Zero Looping Distractions**: Removed all looping CSS animations (e.g. `pulse-dot`) and infinite breathing glows.
- **Quiet Motion**: Removed `transition: all` and bouncy `hover: translateY(-2px)` card jumps. Replaced with explicit named property transitions (`color`, `background-color`, `border-color`).
- **Accessibility & Focus**:
  - Explicit `:focus-visible` ring (`2px solid var(--accent-gold); outline-offset: 2px`).
  - WCAG ARIA attributes (`aria-expanded`, `aria-controls`, `role="region"`) dynamically updated on interactive controls.
  - `@media (prefers-reduced-motion: reduce)` respected globally.
  - Minimum 44px tap targets for mobile usability.

---

## 🎯 The 6 Core Problems FlowPOS Solves

| # | Operational Challenge | The FlowPOS Solution |
|---|---|---|
| **01** | **Internet Outages Freeze Counter Billing**<br>Cloud-only POS apps freeze when Wi-Fi drops during dinner rush, locking counters and losing bills. | **100% Offline-First Local Engine**<br>Orders write atomically to local disk with sub-millisecond speed. Counter never freezes, and automatically syncs to cloud upon reconnection. |
| **02** | **Slow Cashier Checkout & Counter Crowds**<br>10+ nested taps per dish create long queues, customer frustration, and walkaways. | **Sub-Second Keyboard Shortcuts**<br>Cashiers hit `[F2]` (fuzzy search), `[F4]` (settle), and `[Enter]` (print) in under 0.4 seconds. 3x faster than touch screens. |
| **03** | **Kitchen Delays & Lost Food Chits**<br>Handwritten chits get lost, orders are delayed, and kitchen arguments happen during dinner rush. | **Headless Instant KOT & Digital KDS**<br>Direct silent ESC/POS thermal printing to kitchen stations in 0.2s without print preview popups, plus real-time Kitchen Display screens with timers. |
| **04** | **Expensive Hardware Lock-In**<br>Legacy POS vendors force expensive proprietary machines and high monthly device rentals. | **Zero Hardware Lock-In**<br>Runs on any standard Windows 10/11 PC, laptop, touch terminal, or tablet with any standard USB, LAN, or Bluetooth thermal receipt printer. |
| **05** | **Midnight Cash Leaks & GST Headaches**<br>Closing the register at 11 PM requires hours of manual bill tallying and tax mismatch reconciliation. | **Automated 2:00 AM Z-Reports**<br>Shift closures lock into tamper-proof archives with cash, UPI, and card splits, plus one-click GST tax exports. |
| **06** | **Cashier Payment Errors & Disputed Tabs**<br>Cashiers manually type invoice totals into card machines or rely on static QR standees, causing amount entry errors. | **Dynamic Exact-Amount UPI QR**<br>Each receipt prints a dynamic UPI QR with the exact invoice total locked in for error-free scanning with GPay/PhonePe. |

---

## 📁 Directory Structure

```text
flowpos-landing/
├── assets/
│   └── images/
│       ├── flowpos-logo.png    # FlowPOS official wing mark & brand
│       ├── hero-img.webp       # Real production cashier console screenshot
│       └── icon.png            # Favicon & touch icon
├── styles/
│   └── main.css                # Hand-crafted design system (~880 lines, zero slop, responsive)
├── scripts/
│   └── main.js                 # Lightweight vanilla JS (theme, drawer, modal, WCAG ARIA accordion, toast)
├── index.html                  # Accessible semantic HTML5 page with zero bloat
├── package.json                # Project manifest & dev scripts
└── README.md                   # Documentation & UI/UX audit report
```

---

## 🚀 How to Run & Preview

### Option 1: Direct Browser Launch (Zero Install)
Open `index.html` in any modern web browser (Google Chrome, Edge, Safari, Firefox). No build step required.

### Option 2: Local HTTP Server
```bash
# Using Node / npx:
npx serve -l 4000 flowpos-landing

# Or using Python 3:
python -m http.server 4000 --directory flowpos-landing
```
Open [http://localhost:4000](http://localhost:4000) in your browser.
