# Nexpod Solar Calculator

A six-step rooftop solar pricing tool for Tamil Nadu homes (LA1A, on-grid, no battery). It is built from the *TN Solar Calculator — Build Spec* (2 Dec 2026) and the earlier prototype, and styled after nexpodenergy.com (logo, Inter, lime accent) in a light cream theme (white input fields).

The customer either uploads their bill PDFs (which give the units, amounts, max demand, sanctioned load, phase, name and service number) or types their usual bill amount and, optionally, their name and service number. Then they add any planned EV or appliances, and their phase and roof size. They get back the system size, panels, inverter, price, subsidy, net cost, bill after solar, yearly saving, payback, roof area and layout, plus any warning flags. "Print or save PDF" produces a 2–3 page A4 savings report laid out like Nexpod's own customer plans. Each section is its own full-width card, kept roomy so it reads easily, and no card is split across a page. It has the logo, then the name, service number and date top right, and a green banner with the yearly saving and payback. Numbered sections follow: electricity use now (with bill bars when bills were entered), what they're adding (EV, charger and charge time, appliances), total units, the solar plant, the price and subsidy, the EB bill every 2 months, and money back with a 10-year chart. Sections with nothing to show are left out and the rest renumbered.

## Files

| Path | What it is |
| --- | --- |
| `src/engine.js` | The calculation engine: pure functions with no DOM or I/O. It runs the same in the browser and in Node, so the backend can serve `plan(inputs, config)` from this file. |
| `src/config.js` | All reference data (tariff, yield, EV buckets, appliances, inverter table, prices, report assumptions), versioned. Change rates here, never in the engine. |
| `src/vendor/gsap/` | GSAP 3.15.1 and its ScrollTo plugin (free under GSAP's standard licence), copied by `npm install`. Animates the vehicle and appliance pickers. Without it, or when the visitor asks for reduced motion, the pickers work without animation. |
| `src/app.js` | The user interface and the printed report. It only collects inputs and shows the engine's results. |
| `src/api.js` | Calls to the backend endpoints (`/api/bills/upload`, `/api/plan`, `/api/leads`). |
| `backend/billparse.js` | Optional helper for the backend, not loaded by the page. It turns the text of a bill PDF into bill figures (Consumption, Bill Amount, Max Dmd, service number, name, sanctioned load, phase, Solar RTS). Pure functions, tested in Node. A Node backend can use it after extracting the PDF text. |
| `src/index.html`, `src/styles.css`, `src/assets/` | The page, the Nexpod logo (light and dark versions) and favicon, plus the **settings block** the website team fills in. `assets/ev/` and `assets/appliances/` hold the picker photos. |
| `tests/` | `engine.test.js`: every acceptance row from the spec, plus the report figures. `billparse.test.js`: bill text layouts for `backend/billparse.js`. |
| `dist/nexpod-solar-calculator.html` | A one-file build (`npm run build`), handy for a CMS or an iframe. It embeds GSAP and the picker photos. |

## Run and test

```bash
npm install       # also copies GSAP into src/vendor/
npm run dev       # local server for src/ at http://localhost:5173, reloads on save
npm test          # 26 tests: engine acceptance rows, report figures, bill text layouts
npm run build     # writes dist/nexpod-solar-calculator.html
```

Open the calculator through a web server (`npm run dev`, or XAMPP at `http://localhost/NexPod/Nexpod-price-tool/src/`). Bill upload needs `apiBaseUrl` pointing at a backend that serves `POST /api/bills/upload` (see "Bill upload API").

## Putting it on the website

1. Check `window.NEXPOD_SETTINGS` in `src/index.html`:
   - `apiBaseUrl`: the backend. Bills are uploaded to `POST /api/bills/upload` and site-visit requests go to `POST /api/leads`. If the backend is on another origin, it must allow this page's origin (CORS). Leave it empty and bill upload is off: pressing Upload asks the customer to use "I know my bill amount".
   - `whatsappNumber` / `contactPhone`: set to the website's own number (+91 98402-17047). With no backend, a site-visit request opens WhatsApp with the customer's plan typed in.
2. Either host the `src/` folder as is (for example at `/solar-calculator/`), or embed the single file from `dist/`.
3. The backend should `require('./engine.js')` and `require('./config.js')`, so the quote a customer sees and the quote you store always match. Every result carries `configVersion`.

## Pictures: vehicles (step 3) and appliances (step 4)

Customers choose by picture, never by technical figures:

- **Step 3, EV.** Tap a size (cars: Compact, Mid-size, Long-range; scooters and bikes: Entry, Family, Long-range). A gallery of models slides in; tap yours, or "Mine isn't listed". The pick is confirmed with its photo, then "How many kilometres do you travel per day?" (number, slider, or Local / Cross-city / Outstation). Change or Remove at any time.
- **Step 4, appliances.** Three short sub-steps, one per appliance: air conditioner (pick 1, 1.5 or 2 Ton by room size, then split or window, then how many), induction stove (pick the type, then how much cooking moves to it), water heater (pick storage or instant).

The model only changes the picture and the name on the report. The size you tap decides the sums, so `engine.js` is unchanged. Solar kW and watts are not shown on these steps.

**Models and photos live in `src/config.js`**: `catalogue` on each size in `config.ev.car` and `config.ev.bike`, and `acTypes`, `inductionTypes` and `heaterTypes` in `config.appliances`. Each entry is `{ name, image?, credit? }`. A model with no `image` shows a clean drawing.

To add or replace a photo:

1. Use a photo you are allowed to publish: your own, one the brand or dealer has licensed to Nexpod in writing, or a free-licence one. Product photos copied from brand or shopping sites are copyrighted.
2. Save it as a 4:3 JPG of about 640 × 480 in `src/assets/ev/` or `src/assets/appliances/`.
3. Set `image: 'assets/ev/<file>.jpg'` on the model. If the photo's licence asks for credit, add `credit: { by, licence, url }`. Credited photos are listed under "Photo credits" on the step.

`npm run build` embeds every photo in the one-file build, and the build stops if any `assets/` path is left unembedded.

The photos shipped now come from Wikimedia Commons (CC0, CC BY and CC BY-SA). They were cropped and resized, and each one's author, licence and source are in `config.js` and on the page. These models still show a drawing, because no free photo was found: TVS iQube, Ola S1 X, Ather Rizta, Honda Activa e:, Ather 450X, Revolt RV400, Ultraviolette F77, TVS iQube ST, MG Comet EV, Tata Tigor EV, MG Windsor EV, the two-burner induction cooktop and the instant geyser.

## Uploading bills

- With **I have my bills**, uploading is the only way in: there is no table to type into. **Browse** picks several bills at once (PDF, JPG or PNG, up to 10 MB each, 12 in all), and can be pressed again to add more. Dragging files onto the box works too. Each file is listed with × to remove it.
- **Upload** sends every listed file to the backend in one request. The button reads "Upload 3 bills" while there are files to send, "Uploading…" while it waits, then "Uploaded". Nothing is read in the browser.
- The backend's answer fills step 1: units, amount and max demand per bill, sanctioned load, phase, Solar RTS, the name and the service number. A bill's name and service number replace anything typed earlier. "What we read from your bills" shows it all read-only. A missing amount is worked out from the tariff (marked *). A missing max demand, sanctioned load or phase is listed and checked at the site visit.
- Adding or removing a file after an upload means pressing Upload again: until then the customer can't continue, and the card says the files have changed.
- Bills from more than one service number are flagged, and the customer can't continue until they remove the ones that aren't for this home and upload again.
- The files are kept only while the page is open. After a refresh the bills already read are still used, but the file list is empty.

## Bill upload API

`POST {apiBaseUrl}/api/bills/upload`, `multipart/form-data`, one part named `bills` per file (with its file name). The page sends at most 12 files of up to 10 MB each. Reply with JSON:

```json
{
  "connection": { "serviceNo": "04-123-456-789", "name": "R. Kumar", "sanctionedLoadKw": 5, "phase": "three", "solarRts": false },
  "bills": [
    { "date": "2026-03-12", "units": 610, "amount": 2890, "maxDemandKw": 4.2, "serviceNo": "04-123-456-789" },
    { "date": "2026-05-12", "units": 742, "amount": null, "maxDemandKw": 4.6, "serviceNo": "04-123-456-789" }
  ],
  "files": [
    { "name": "bill-mar.pdf", "bills": 1, "serviceNo": "04-123-456-789" },
    { "name": "scan.jpg", "error": "No bill figures found in this file." }
  ],
  "warnings": ["Optional text shown to the customer as a warning."]
}
```

- `bills`: one entry per bill across all the files, at most the latest 6. `date` is `YYYY-MM-DD` (the assessment date), `units` is Consumption in kWh. Use `null` for anything not on the bill: a missing `amount` is worked out from the tariff. If every bill has a date, the page sorts them oldest first; otherwise it keeps your order.
- `connection`: `phase` is `"single"` or `"three"`. `serviceNo` may be 11 digits or `NN-NNN-NNN-NNN`. `name` is optional.
- `files` (optional): one entry per uploaded file, matched by `name`. An entry with `error` is shown in red on that file. Without `files`, every file is shown as read.
- Bills or files with different `serviceNo` values make the page ask the customer to remove the extra connection's bills.
- On failure, reply with a non-2xx status and `{ "message": "…" }`. The page shows the message and asks the customer to press Upload again.
- The page also accepts `consumption`, `billAmount`, `maxDemand`, `billDate`, `serviceNumber` and `consumerName` as field names.

`backend/billparse.js` can do the reading in a Node backend once the PDF's text is extracted (for example with pdf.js in Node). It understands three layouts: `Label : value` lines, a value in the cell under its label, and a history table, and its `merge()` sorts and keeps the latest 6 bills. **Its test layouts are made up**: test it on real TNEB bills before relying on it.

## Privacy

- The customer's name and service number are kept for the current browser tab only (`sessionStorage`), so a refresh doesn't lose them. They're gone when the tab closes and are never written to the device's long-term storage. Other answers are remembered between visits. If a returning customer reaches the plan without a name, the plan screen asks for it, so the report always carries one.
- Bills are uploaded to Nexpod's backend to be read; the page tells the customer so. Decide how long the backend keeps the files (ideally only as long as it takes to read them).

## Decisions to confirm before launch

- **The report uses today's EB rates, flat.** Nexpod's own plans assume rates rise (about 3.4% a year), which shortens payback. Adding that would need a rate-rise figure in config.
- **Not on the report yet:** free maintenance and the micro-inverter add-on, because neither is in config. CO₂, trees, 25-year saving and ROI were dropped for a cleaner page. The engine still works them out (`r.lifetime`, `r.money.roiPercent`), from assumptions that are *not in the spec*: 25-year lifetime, 0.5% a year panel ageing, 0.72 kg CO₂ per unit, 21.77 kg CO₂ a tree a year (`config.lifetime`, `config.impact`).
- **Typical EV battery sizes** (`config.ev.car[].typicalBatteryKwh` = 20 / 40 / 58 kWh) are *not in the spec*. They let the car card show a full-charge time. Confirm or remove them.
- **Name and service number are both optional.** With bills, they come from the uploaded bills only. With a bill amount, the customer can type them, or leave them blank: the report then shows only the date.
- **₹0 bill amount** is rejected, and the customer is asked to enter bills instead. A free bill can mean anything up to 200 units.
- **Roof fit:** the spec's sample API response says a 12.47 × 4.44 m layout fits a 10 × 6 m roof. It doesn't, so the engine returns `fits: false`. The test documents this.
- **District:** only Coimbatore yield is loaded, so every customer gets Coimbatore figures. Add other districts to `config.districts` and they appear in the dropdown automatically.
- The spec's open questions are unchanged and each sits in config: network-charge basis, the 10 kW cap basis, net-metering carry-forward, the DCR break-point at 4–5 kW, 4.8 kWp phase pricing, subsidy pro-rata and inverter stock.
