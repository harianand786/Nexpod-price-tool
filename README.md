# Nexpod Renewable Energy Calculator

## Automatic bill retrieval

The default path asks for the TNPDCL service number and its registered mobile number. With consent, the browser sends them to `POST /api/bills/fetch`. The backend checks both alternating two-month billing cycles, downloads up to six recent e-invoices, parses them, and returns the bill figures. The mobile number is not stored. Customers review the readings before continuing. If the portal is unavailable or an invoice cannot be read, they can enter their usual amount or units. A real invoice from a consenting account is still needed to validate TNPDCL's live PDF layout before production use.

A three-step rooftop solar pricing tool for Tamil Nadu homes (LA1A, on-grid, no battery). It is built from the *TN Solar Calculator — Build Spec* (2 Dec 2026) and the earlier prototype, and styled after nexpodenergy.com (logo, Inter, lime accent) in a light cream theme (white input fields).

The customer retrieves recent bills with their TNPDCL service number and registered mobile number, or enters their usual bill amount or units. Then they add any planned EV or appliances. The calculator uses the phase found on a bill when available and estimates roof area needed; an engineer checks the actual roof at the site visit. Customers get back the system size, panels, inverter, price, subsidy, net cost, bill after solar, yearly saving, payback, roof area and layout, plus any warning flags. "Download PDF" saves the same single-page A4 savings report shown on the Solar plan screen as a PDF file (src/pdf.js, no library; the PDF is an image of the page). "Share PDF" opens the phone's own share sheet (Web Share API: WhatsApp, Gmail, Drive and so on) with that PDF attached and a link to the plan in the message; the link works for 15 days. Browsers without a share sheet download the PDF and copy the link instead. A round WhatsApp button (bottom right, every screen) opens a chat with Nexpod with a short message already typed. Printing the page (Ctrl+P) still prints that report based on Nexpod's compact customer-plan template. It has the logo, the name, service number and date, a green savings banner, and seven numbered sections arranged in three bordered blocks. The report shows actual bill bars when bills were retrieved, or one clearly labelled typical bar for an amount/units estimate.

## Files

| Path | What it is |
| --- | --- |
| `src/engine.js` | The calculation engine: pure functions with no DOM or I/O. It runs the same in the browser and in Node, so the backend can serve `plan(inputs, config)` from this file. |
| `src/config.js` | All reference data (tariff, yield, EV buckets, appliances, inverter table, prices, report assumptions), versioned. Change rates here, never in the engine. |
| `src/vendor/gsap/` | GSAP 3.15.1 and its ScrollTo plugin (free under GSAP's standard licence), copied by `npm install`. Animates the vehicle and appliance pickers. Without it, or when the visitor asks for reduced motion, the pickers work without animation. |
| `src/app.js` | The user interface and the printed report. It only collects inputs and shows the engine's results. |
| `src/api.js` | Calls to the backend endpoints (`/api/bills/fetch`, `/api/plan/share`, `/api/leads`). |
| `src/index.html`, `src/styles.css`, `src/assets/` | The page, SVG silhouettes, the Nexpod logo and favicon, plus the **settings block** the website team fills in. |
| `tests/` | `engine.test.js`: engine acceptance rows and report figures. |
| `dist/nexpod-solar-calculator.html`, `dist/plan.html` | The calculator and a redirect for older shared links, produced by `npm run build`. Publish both in the same directory. |

## Run and test

```bash
npm install       # also copies GSAP into src/vendor/
npm run dev       # local server for src/ at http://localhost:5173, reloads on save
npm test          # engine acceptance rows and report figures
npm run build     # writes dist/nexpod-solar-calculator.html
```

Open the calculator through a web server (`npm run dev`, or XAMPP at `http://localhost/NexPod/Nexpod-price-tool/src/`). Automatic bill retrieval needs `apiBaseUrl` pointing at the Nexpod backend's `POST /api/bills/fetch` endpoint.

## Putting it on the website

1. Set `window.NEXPOD_SETTINGS.apiBaseUrl` in `src/index.html` before building:
   - `apiBaseUrl`: the backend. Bill retrieval uses `POST /api/bills/fetch` and site-visit requests use `POST /api/leads`. If the backend is on another origin, it must allow this page's origin (CORS). Without it, customers can use the amount or units path.
   - `whatsappNumber` / `contactPhone`: set to the website's own number (+91 98402-17047). With no backend, a site-visit request opens WhatsApp with the customer's plan typed in.
   - `whatsappChatNumber`: the number the round WhatsApp chat button opens (currently 91 63794 45002). Leave it empty to hide the button.
   - `shareLinkDays`: how long a shared plan link works (15). The calculator sends it as `expiresInDays` with `POST /api/plan/share` and refuses to open a link older than that (from the plan's `createdAt`, or `expiresAt` if the backend sends one). **The backend should also stop serving the plan after that** (`GET /api/leads/shared/:code` returns 404 or 410), because the browser check alone can be bypassed.
2. Either host the `src/` folder as is (for example at `/solar-calculator/`), or publish both HTML files from `dist/` in the same directory. The final page creates a share link on the calculator URL through `POST /api/plan/share`; refreshing it reloads the saved result in the calculator. `plan.html` forwards older links. PDF download opens directly. A site-visit request still requires contact consent.
3. The backend should `require('./engine.js')` and `require('./config.js')`, so the quote a customer sees and the quote you store always match. Every result carries `configVersion`.

## Future energy needs (step 2)

EVs and appliances share one scrollable page. EV size cards show a silhouette, example models and the battery range; one tap picks the size (there is no separate model list):

- **Step 1, connection and usage.** Find bills with a service number and registered mobile, or enter a typical bill amount or units. With bills, "What we read from your bills" lists them with a sub total. In every mode the EV and appliance questions are on the same page below, with one "Build my solar plan" button.
- **Step 2, future energy needs.** Choose EV sizes, then scroll to air conditioners (tap a size card once per AC), induction stoves (Yes / No, then how much cooking moves over) and water heaters (Yes / No, then how many). All additions are optional.
- **Step 3, solar plan.** See the system estimate, savings, roof space needed, and site visit option.

The size and the km a day determine the calculations; the EV and appliance silhouettes are presentation only.

Example models and battery ranges (`models`, `battery` on each `config.ev` size) live in `src/config.js`. Cars: up to 35 kWh / 35 to 50 kWh / over 50 kWh. Scooters: up to 2.5 kWh / 2.5 to 4 kWh / over 4 kWh. The car silhouettes are in `src/assets/ev/car-silhouettes.png`, ordered long-range, mid-size, compact from left to right. The scooter silhouettes are in `src/assets/ev/bike-silhouettes.png`, ordered long-range, family, entry from left to right. Appliance SVG silhouettes are drawn by `src/app.js`.

## Privacy

- The customer's name, service number and amount/units-path mobile number are kept for the current browser tab only (`sessionStorage`), so a refresh doesn't lose them. They're gone when the tab closes and are never written to the device's long-term storage. Other answers are remembered between visits. EV selections reset when the future energy needs page is refreshed.
- The registered mobile number is sent to Nexpod's backend for the TNPDCL lookup and is not stored. Downloaded invoices are deleted after parsing; the extracted connection and bill figures are saved in the backend database.

## Decisions to confirm before launch

- **The report uses today's EB rates, flat.** Nexpod's own plans assume rates rise (about 3.4% a year), which shortens payback. Adding that would need a rate-rise figure in config.
- **Report offer details:** the PDF template's one-year free maintenance and ₹15,100 optional Hoymiles micro-inverter price are configured in `config.report`. They are quoted as supplied in the template and are not included in the solar-plan calculation. The government subsidy box uses the calculator's configured PM Surya Ghar subsidy; the template's separate ₹22,000 Tamil Nadu component is not in the calculator's reference data. CO₂, trees, 25-year saving and ROI remain out of the one-page report. The engine still works them out (`r.lifetime`, `r.money.roiPercent`) using `config.lifetime` and `config.impact`.
- **Typical EV battery sizes** (`config.ev.car[].typicalBatteryKwh` = 20 / 40 / 58 kWh) are *not in the spec*. They let the car card show a full-charge time. Confirm or remove them.
- **Name and mobile number are required** on the amount and units paths. Fetched bills supply the service number and name when available. Shared plans exclude contact details; site-visit requests save them only after consent.
- **₹0 bill amount** is rejected, and the customer is asked to enter bills instead. A free bill can mean anything up to 200 units.
- **Roof fit:** the spec's sample API response says a 12.47 × 4.44 m layout fits a 10 × 6 m roof. It doesn't, so the engine returns `fits: false`. The test documents this.
- **District:** only Coimbatore yield is loaded, so every customer gets Coimbatore figures. The calculator uses `config.defaultDistrict` until district selection returns.
- The spec's open questions are unchanged and each sits in config: network-charge basis, the 10 kW cap basis, net-metering carry-forward, the DCR break-point at 4–5 kW, 4.8 kWp phase pricing, subsidy pro-rata and inverter stock.
