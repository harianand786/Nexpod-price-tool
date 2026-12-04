/*
 * NexPoD Solar Calculator — reference data (versioned config).
 * Source: "TN Solar Calculator — Build Spec", 2 Dec 2026, Reference data §1–§8.
 * In production this object is served by the Config store (GET /api/catalog)
 * and every quote records `version`. Edit values here, never in engine.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NEXPOD_CONFIG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    version: '2026-12-02',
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
    // typicalBatteryKwh is NOT in the spec: added so the UI can show an approximate
    // full-charge time. Confirm or remove before launch.
    ev: {
      bike: [
        { id: '2W-S', label: 'Entry scooter', short: 'Entry', blurb: 'Short city trips', models: 'iQube 2.2 · Chetak C2501 · Vida VX2 2.2 · Ola S1 X 2', whKm: 31, advertisedWhKm: 21, chargerKw: 0.75,
          catalogue: [
            { name: 'Bajaj Chetak', image: 'assets/ev/bajaj-chetak.jpg', credit: { by: 'Gpkp', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Bajaj_Chetak_electric_scooters_(2026)_05.jpg' } },
            { name: 'TVS iQube' },
            { name: 'Ola S1 X' },
            { name: 'Hero Vida VX2', image: 'assets/ev/hero-vida-vx2.jpg', credit: { by: '802xr', licence: 'CC BY 4.0', url: 'https://commons.wikimedia.org/wiki/File:Hero_Vida_VX2_Go.jpg' } }
          ] },
        { id: '2W-M', label: 'Family scooter', short: 'Family', blurb: 'Everyday family rides', models: 'Rizta · Ather 450X · iQube 3.5 · Chetak 3.5 · Vida VX2 3.4', whKm: 32, advertisedWhKm: 23, chargerKw: 0.9,
          catalogue: [
            { name: 'Suzuki e-Access', image: 'assets/ev/suzuki-e-access.jpg', credit: { by: 'Kntc', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Suzuki_E-Access_2026.jpg' } },
            { name: 'Ather Rizta' },
            { name: 'Honda Activa e:' },
            { name: 'Ather 450X' }
          ] },
        { id: '2W-L', label: 'Long-range scooter or bike', short: 'Long-range', blurb: 'Longer daily rides', models: 'Ola S1 Pro · iQube ST · Revolt RV400 · Ultraviolette F77', whKm: 31, advertisedWhKm: 22, chargerKw: 1,
          catalogue: [
            { name: 'Ola S1 Pro', image: 'assets/ev/ola-s1-pro.jpg', credit: { by: 'SnapMeUp', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:OLA_S1_Pro_Gen_1_Electric_Scooter.jpg' } },
            { name: 'Revolt RV400' },
            { name: 'Ultraviolette F77' },
            { name: 'TVS iQube ST' }
          ] }
      ],
      car: [
        { id: '4W-S', label: 'Compact car', short: 'Compact', blurb: 'Small city car', models: 'MG Comet · Tata Tiago EV', whKm: 109, advertisedWhKm: 76, chargerKw: 3.3, typicalBatteryKwh: 20,
          catalogue: [
            { name: 'Tata Tiago EV', image: 'assets/ev/tata-tiago-ev.jpg', credit: { by: 'DriveSpark', licence: 'CC BY 3.0', url: 'https://commons.wikimedia.org/wiki/File:2022_Tata_Tiago_EV_IB_XZ%2B_Tech_LR_front_view.png' } },
            { name: 'MG Comet EV' },
            { name: 'Tata Tigor EV' }
          ] },
        { id: '4W-M', label: 'Mid-size car', short: 'Mid-size', blurb: 'Compact SUV or crossover', models: 'Punch EV · Nexon EV · Windsor · Creta 42 kWh', whKm: 130, advertisedWhKm: 98, chargerKw: 7.2, typicalBatteryKwh: 40,
          catalogue: [
            { name: 'Tata Nexon EV', image: 'assets/ev/tata-nexon-ev.jpg', credit: { by: 'DriveSpark', licence: 'CC BY 3.0', url: 'https://commons.wikimedia.org/wiki/File:2020_Tata_Nexon_EV_(India)_front_view.png' } },
            { name: 'Tata Punch EV', image: 'assets/ev/tata-punch-ev.jpg', credit: { by: 'VideshiBhaktNRI', licence: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:Tata_punch.ev.jpg' } },
            { name: 'Hyundai Creta Electric', image: 'assets/ev/hyundai-creta-electric.jpg', credit: { by: 'Avante2025', licence: 'CC BY 4.0', url: 'https://commons.wikimedia.org/wiki/File:Hyundai_Creta_Electric_SU2_EV_PE.jpg' } },
            { name: 'MG ZS EV', image: 'assets/ev/mg-zs-ev.jpg', credit: { by: 'Alexander Migl', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:MG_ZS_EV_Facelift_1X7A5867.jpg' } },
            { name: 'MG Windsor EV' }
          ] },
        { id: '4W-L', label: 'Long-range car', short: 'Long-range', blurb: 'Big battery, longer trips', models: 'Curvv EV 55 · Creta 51.4 · BE 6 · XEV 9e · Atto 3', whKm: 155, advertisedWhKm: 113, chargerKw: 7.2, optionalChargerKw: 11, typicalBatteryKwh: 58,
          catalogue: [
            { name: 'Tata Curvv EV', image: 'assets/ev/tata-curvv-ev.jpg', credit: { by: 'VideshiBhaktNRI', licence: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:Tata_Curvv.EV.jpg' } },
            { name: 'Mahindra XEV 9e', image: 'assets/ev/mahindra-xev-9e.jpg', credit: { by: 'Cppfront', licence: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:Mahindra_XEV_9E.jpg' } },
            { name: 'Mahindra BE 6', image: 'assets/ev/mahindra-be-6.jpg', credit: { by: 'SerChevalerie', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Mahindra_BE_6_Batman_Edition.jpg' } },
            { name: 'BYD Atto 3', image: 'assets/ev/byd-atto-3.jpg', credit: { by: 'Alexander Migl', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:BYD_Atto_3_1X7A6495.jpg' } }
          ] }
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
      // Pictures customers choose from (they don't change the sums). Add your own: see README, "Pictures".
      acTypes: [
        { name: 'Split AC', image: 'assets/appliances/split-ac.jpg', credit: { by: 'Dinkun Chen', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Panasonic_AIR_CONDITIONER_INDOOR_UNIT_CS-C10KJ2_(2).jpg' } },
        { name: 'Window AC', image: 'assets/appliances/window-ac.jpg', credit: { by: 'Kskhh', licence: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Wall_mount_air_conditioner.jpg' } }
      ],
      inductionTypes: [
        { name: 'Induction cooktop', image: 'assets/appliances/induction-cooktop.jpg', credit: { by: 'Qurren', licence: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Eupa_TSI-IH1880.jpg' } },
        { name: 'Built-in induction hob', image: 'assets/appliances/induction-hob.jpg', credit: { by: 'Erik1980 at Dutch Wikipedia', licence: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Kookplaat_inductie.JPG' } },
        { name: 'Two-burner cooktop' }
      ],
      heaterTypes: [
        { name: 'Storage geyser', image: 'assets/appliances/water-heater.jpg', credit: { by: 'DryPot', licence: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Japanese_Electric_Water_Heater.jpg' } },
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

    // §6 Inverter lookup for 600 W panels: [maxPanels, inverterKw, phase]
    inverterLookup600: [
      [4, 5, 'single'],
      [5, 5, 'single'],
      [6, 6, 'single'],
      [7, 6.2, 'single'],
      [8, 7, 'three'],
      [10, 8, 'three'],
      [16, 10, 'three']
    ],
    // Deye on-grid catalogue for other panel sizes (rule: smallest ≥ kWp + 2, cap 10)
    inverterCatalogue: {
      single: [1.5, 2.2, 2.7, 3, 3.3, 3.6, 4, 4.2, 5, 5.2, 6, 6.2],
      three: [4, 5, 6, 7, 8, 10, 12, 15]
    },
    inverterHeadroomKw: 2,
    inverterBrand: 'Deye',

    // §8 Prices and charges
    pricing: {
      dcrMaxKw: 5,
      dcrPricePerKw: 60000,
      nonDcrPricePerKw: 40000,
      subsidyFirstKwRate: 30000, // per kW, first 2 kW
      subsidyFirstKwCap: 2,
      subsidyThirdKwRate: 18000, // for the 3rd kW (pro-rata)
      networkRateUpTo10Kw: 0.32,
      networkRateAbove10Kw: 1.2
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
