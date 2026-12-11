/*
 * NexPoD Solar Calculator — reference data (versioned config).
 * Source: "Solar Pricing Engine Spec", 3 Dec 2026.
 * In production this object is served by the Config store (GET /api/catalog)
 * and every quote records `version`. Edit values here, never in engine.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NEXPOD_CONFIG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    version: '2026-12-03',
    effectiveFrom: '2026-05-10',

    // §1 TN LA1A tariff, net of subsidy, per 2-month bill. [upToUnits, rate if bill ≤ 500 units, rate if bill > 500 units]
    tariff: {
      lowSlabMaxUnits: 500,
      slabs: [
        [100, 0, 0],
        [200, 0, 4.7],
        [400, 4.7, 4.7],
        [500, 6.3, 6.3],
        [600, null, 8.4],
        [800, null, 9.45],
        [1000, null, 10.5],
        [50000, null, 11.55]
      ]
    },

    // §2 Solar yield (kWh per kWp per year)
    sizingYield: 1460, // 4 sun-hours/day — internal, never shown to the customer
    districts: {
      Coimbatore: { yield: 1431 }
    },
    defaultDistrict: 'Coimbatore',

    // §3 EV buckets. whKm = real-world (sizing). advertisedWhKm is display-only.
    // models + battery are shown on the size cards (no model list any more). Battery
    // ranges for scooters checked against Autocar India specs, Dec 2026.
    // typicalBatteryKwh is NOT in the spec: kept for a full-charge time estimate.
    ev: {
      bike: [
        { id: '2W-S', label: 'Entry scooter', short: 'Entry', blurb: 'Short city trips', models: 'TVS iQube 2.2, Bajaj Chetak C2501 and similar', battery: 'Up to 2.5 kWh', whKm: 31, advertisedWhKm: 21, chargerKw: 0.75 },
        { id: '2W-M', label: 'Family scooter', short: 'Family', blurb: 'Everyday family rides', models: 'Ather Rizta, Honda Activa e: and similar', battery: '2.5 to 4 kWh', whKm: 32, advertisedWhKm: 23, chargerKw: 0.9 },
        { id: '2W-L', label: 'Long-range scooter or bike', short: 'Long-range', blurb: 'Longer daily rides', models: 'TVS iQube 5.3, Ultraviolette F77 and similar', battery: 'Over 4 kWh', whKm: 31, advertisedWhKm: 22, chargerKw: 1 }
      ],
      car: [
        { id: '4W-S', label: 'Compact car', short: 'Compact', blurb: 'Small city car', models: 'Tata Tiago EV, MG Comet EV and similar', battery: 'Up to 35 kWh', whKm: 109, advertisedWhKm: 76, chargerKw: 3.3, typicalBatteryKwh: 20 },
        { id: '4W-M', label: 'Mid-size car', short: 'Mid-size', blurb: 'Compact SUV or crossover', models: 'Tata Nexon EV, Hyundai Creta Electric and similar', battery: '35 to 50 kWh', whKm: 130, advertisedWhKm: 98, chargerKw: 3.3, optionalChargerKw: 7.2, typicalBatteryKwh: 40 },
        { id: '4W-L', label: 'Long-range car', short: 'Long-range', blurb: 'Big battery, longer trips', models: 'Tata Curvv EV, Mahindra BE 6 and similar', battery: 'Over 50 kWh', whKm: 155, advertisedWhKm: 113, chargerKw: 7.2, optionalChargerKw: 11, typicalBatteryKwh: 58 }
      ],
      drivingBuffer: 1.1,
      chargingEfficiency: 0.9,
      minKm: 1,
      maxKm: 500
    },

    // §4 Daily distance buckets (km/day)
    distance: {
      labels: ['Local', 'Cross-City', 'Outstation'],
      bike: [25, 40, 60],
      car: [45, 60, 100]
    },

    // §5 Appliances (kWh/yr). ACs assume 4-star, 8 h/day, 240 days.
    appliances: {
      ac: [
        { id: '1T', label: '1 ton', kwh: 715, room: 'Small bedroom, up to about 120 sq ft' },
        { id: '1.5T', label: '1.5 ton', kwh: 998, room: 'Bedroom or small hall, 120 to 180 sq ft' },
        { id: '2T', label: '2 ton', kwh: 1314, room: 'Large hall, 180 to 250 sq ft' }
      ],
      induction: [
        { id: 'none', label: 'No change', kwh: 0 },
        { id: 'some', label: 'Some dishes', kwh: 280 },
        { id: 'half', label: 'Half my cooking', kwh: 700 },
        { id: 'all', label: 'All my cooking', kwh: 974 }
      ],
      // Geyser names shown below their silhouettes (the names do not change the sums).
      heaterTypes: [
        { name: 'Storage geyser' },
        { name: 'Instant geyser' }
      ],
      geyserKwh: 480,
      kwhPerLpgCylinder: 140,
      lpgCylinderPrice: 957.5 // Chennai
    },

    // §7 Panels (metres)
    panels: {
      600: { length: 2.278, width: 1.134 },
      700: { length: 2.384, width: 1.303 }
    },
    defaultPanelW: 600,
    systemCapKw: 10,
    panelSizing: { 600: { minPanels: 5, capPanels: 16, maxOutFromPanels: 15 }, 700: { minPanels: 5, capPanels: 14, maxOutFromPanels: 13 } },

    // §6 Inverter lookup for 600 W panels: [maxPanels, inverterKw, phase]
    inverterLookup600: [
      [7, 5, 'single'],
      [8, 6, 'three'],
      [10, 8, 'three'],
      [16, 10, 'three']
    ],
    inverterBrand: 'Deye',

    // §8 Prices and charges
    pricing: {
      basePrice: 75000,
      plantPerKw: 41000,
      dcrPremiumPerKw: 12000,
      threePhasePremium: 34000,
      subsidyMax: 78000,
      subsidyForChoiceCap: 60000,
      sizingLoadBufferPct: 0.1,
      minPlantKw: 3,
      longPaybackYears: 7,
      tariffEscalationRate: 0.034,
      stateSubsidyOn: true,
      stateSubsidyFrom1Kw: 5000,
      stateSubsidyFrom2Kw: 10000,
      stateSubsidyFrom3Kw: 22000,
      microGstRate: 0.05,
      microMarkupRate: 0.05,
      subsidyFirstKwRate: 30000, // per kW, first 2 kW
      subsidyFirstKwCap: 2,
      subsidyThirdKwRate: 18000, // for the 3rd kW (pro-rata)
      networkRateUpTo10Kw: 0.32,
      networkRateAbove10Kw: 1.2
    },
    inverterCost: [
      { kw: 5, phase: 'single', deyeCost: 24328, hoymilesCost: 38000 },
      { kw: 6, phase: 'three', deyeCost: 45189, hoymilesCost: 46500 },
      { kw: 8, phase: 'three', deyeCost: 45934, hoymilesCost: 60500 },
      { kw: 10, phase: 'three', deyeCost: 46680, hoymilesCost: 74500 }
    ],

    // Customer-plan copy and optional quoted items from Nexpod's PDF template.
    report: {
      freeMaintenanceYears: 1,
      microInverterBrand: 'Hoymiles',
    },

    // Report extras — NOT in the Build Spec. Used only for the printed savings report.
    // Confirm before launch.
    lifetime: {
      years: 25,                 // typical panel performance warranty
      degradationPerYear: 0.005  // 0.5% a year panel ageing, applied to lifetime totals only
    },
    impact: {
      co2KgPerKwh: 0.72,         // Indian grid average, CEA CO2 Baseline Database (≈0.72 t/MWh); check the latest edition
      treeKgCo2PerYear: 21.77    // CO2 one mature tree absorbs in a year (commonly cited figure)
    },

    // Roof geometry (§10)
    roof: {
      panelGapM: 0.02,
      clearanceM: 0.5, // on every side
      walkwayM: 0.5,
      maxRowsPerBlock: { portrait: 2, landscape: 3 },
      sqftPerM2: 10.7639
    }
  };
});
