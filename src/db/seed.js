const { hashPassword } = require('../utils/auth');
const { todayDateStr, addDaysDateStr, toKhr, roundUsd } = require('../utils/helpers');

const DEFAULT_SETTINGS = {
  shop_name_en: 'Sovannaphum Agri-Supply',
  shop_name_km: 'ហាងលក់ថ្នាំកសិកម្ម សុវណ្ណភូមិ',
  shop_phone: '012 888 999',
  shop_address_en: 'National Road 5, Battambang, Cambodia',
  shop_address_km: 'ផ្លូវជាតិលេខ ៥ ខេត្តបាត់ដំបង កម្ពុជា',
  exchange_rate: '4100',
  receipt_footer_en: 'Thank you for supporting Cambodian farmers! Keep chemicals away from children.',
  receipt_footer_km: 'សូមអរគុណ! សូមទុកថ្នាំកសិកម្មឱ្យឆ្ងាយពីកុមារ និងប្រើប្រាស់តាមការណែនាំ។',
  aba_qr_image: '',
};

const DEFAULT_CATEGORIES = [
  { name_en: 'Pesticide', name_km: 'ថ្នាំពុលកសិកម្មទូទៅ', is_restricted_default: 1 },
  { name_en: 'Insecticide', name_km: 'ថ្នាំសម្លាប់សត្វល្អិត', is_restricted_default: 1 },
  { name_en: 'Herbicide', name_km: 'ថ្នាំសម្លាប់ស្មៅ', is_restricted_default: 1 },
  { name_en: 'Fungicide', name_km: 'ថ្នាំសម្លាប់ផ្សិត', is_restricted_default: 1 },
  { name_en: 'Chemical Fertilizer', name_km: 'ជីគីមី', is_restricted_default: 0 },
  { name_en: 'Organic Fertilizer', name_km: 'ជីសរីរាង្គ', is_restricted_default: 0 },
  { name_en: 'Seeds', name_km: 'គ្រាប់ពូជ', is_restricted_default: 0 },
  { name_en: 'Animal Medicine', name_km: 'ថ្នាំព្យាបាលសត្វ', is_restricted_default: 0 },
  { name_en: 'Farm Tools', name_km: 'ឧបករណ៍កសិកម្ម', is_restricted_default: 0 },
];

function ensureDefaults(db) {
  const now = new Date().toISOString();

  db.transaction(() => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      db.run(
        `INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`,
        [key, value, now]
      );
    }

    const userCount = db.get('SELECT COUNT(*) AS cnt FROM users').cnt;
    if (userCount === 0) {
      db.run(
        `INSERT INTO users (username, full_name, role, password_hash, is_active, created_at)
         VALUES (?, ?, 'owner', ?, 1, ?)`,
        ['owner', 'Shop Owner (ម្ចាស់ហាង)', hashPassword('owner123'), now]
      );
      db.run(
        `INSERT INTO users (username, full_name, role, password_hash, is_active, created_at)
         VALUES (?, ?, 'cashier', ?, 1, ?)`,
        ['cashier', 'Cashier (អ្នកគិតលុយ)', hashPassword('cashier123'), now]
      );
    }

    const catCount = db.get('SELECT COUNT(*) AS cnt FROM categories').cnt;
    if (catCount === 0) {
      for (const c of DEFAULT_CATEGORIES) {
        db.run(
          `INSERT INTO categories (name_en, name_km, is_restricted_default, is_sample, created_at)
           VALUES (?, ?, ?, 0, ?)`,
          [c.name_en, c.name_km, c.is_restricted_default, now]
        );
      }
    }
  });
}

function seedSampleData(db) {
  ensureDefaults(db);

  const existingSample = db.get('SELECT COUNT(*) AS cnt FROM products WHERE is_sample = 1').cnt;
  if (existingSample > 0) {
    return { inserted: false, message: 'Sample data already exists' };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const owner = db.get("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1");
  const ownerId = owner.id;
  const categories = db.all('SELECT id, name_en FROM categories');
  const catByName = Object.fromEntries(categories.map((c) => [c.name_en, c.id]));

  db.transaction(() => {
    // 1. Sample Suppliers
    const suppliersData = [
      { name: 'Angkor Agro Import Co.', phone: '012 345 101', address: 'Phnom Penh', notes: 'Pesticides & seeds' },
      { name: 'Mekong Fertilizer Supply', phone: '017 555 202', address: 'Battambang', notes: 'Urea, DAP, Organic' },
      { name: 'Khmer Vet & Farm Tools', phone: '096 777 303', address: 'Kampong Cham', notes: 'Animal medicine & sprayers' },
    ];
    const supplierIds = suppliersData.map((s) =>
      db.run(
        `INSERT INTO suppliers (name, phone, address, notes, is_sample, created_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
        [s.name, s.phone, s.address, s.notes, nowIso]
      ).lastInsertRowid
    );

    // 2. 15 Sample Products (Khmer & English)
    const sampleProducts = [
      {
        name_en: 'Abamectin 1.8% EC',
        name_km: 'ថ្នាំសម្លាប់ដង្កូវ អាបាម៉ិចទីន ១.៨%',
        category: 'Insecticide',
        supplierIdx: 0,
        unit: 'bottle',
        cost: 3.2,
        price: 4.5,
        barcode: '8840001001',
        reorder: 8,
        restricted: 1,
        active_ingredient: 'Abamectin 18g/L',
        reg: 'MAFF-KH-1042',
        notes_en: 'Mix 15ml per 16L water. Wear gloves & mask. Wait 7 days before harvest.',
        notes_km: 'លាយ ១៥ម.ល ក្នុងទឹក ១៦លីត្រ។ ពាក់ស្រោមដៃ និងម៉ាស់។ ឈប់បាញ់ ៧ថ្ងៃមុនប្រមូលផល។',
        batches: [
          { batch: 'ABA-26A', expiry: addDaysDateStr(40, now), qty: 18 },
          { batch: 'ABA-26B', expiry: addDaysDateStr(365, now), qty: 24 },
        ],
      },
      {
        name_en: 'Chlorpyrifos + Cypermethrin',
        name_km: 'ថ្នាំសម្លាប់សត្វល្អិត ក្លរពីរីហ្វូស',
        category: 'Insecticide',
        supplierIdx: 0,
        unit: 'bottle',
        cost: 4.0,
        price: 5.5,
        barcode: '8840001002',
        reorder: 10,
        restricted: 1,
        active_ingredient: 'Chlorpyrifos 50% + Cypermethrin 5%',
        reg: 'MAFF-KH-1108',
        notes_en: 'Highly toxic to bees & fish. Spray early morning or late afternoon.',
        notes_km: 'ពុលខ្លាំងចំពោះត្រី និងឃ្មុំ។ បាញ់ពេលព្រឹកព្រលឹម ឬល្ងាច។',
        batches: [
          { batch: 'CHL-24X', expiry: addDaysDateStr(-15, now), qty: 3 }, // Expired sample batch!
          { batch: 'CHL-26C', expiry: addDaysDateStr(240, now), qty: 15 },
        ],
      },
      {
        name_en: 'Glyphosate 48% SL',
        name_km: 'ថ្នាំសម្លាប់ស្មៅ ហ្គ្លីហ្វូសេត ៤៨%',
        category: 'Herbicide',
        supplierIdx: 0,
        unit: 'litre',
        cost: 3.5,
        price: 5.0,
        barcode: '8840001003',
        reorder: 10,
        restricted: 1,
        active_ingredient: 'Glyphosate Isopropylamine 480g/L',
        reg: 'MAFF-KH-2015',
        notes_en: 'Non-selective herbicide. Avoid drift onto rice or vegetables.',
        notes_km: 'ថ្នាំបាញ់ស្មៅទូទៅ។ ប្រយ័ត្នកុំឱ្យហុយត្រូវដំណាំស្រូវ ឬបន្លែ។',
        batches: [{ batch: 'GLY-26A', expiry: addDaysDateStr(400, now), qty: 30 }],
      },
      {
        name_en: 'Paraquat Alternative Glufosinate 15%',
        name_km: 'ថ្នាំសម្លាប់ស្មៅ ហ្គ្លូហ្វូស៊ីណាត ១៥%',
        category: 'Herbicide',
        supplierIdx: 0,
        unit: 'bottle',
        cost: 4.5,
        price: 6.25,
        barcode: '8840001004',
        reorder: 6,
        restricted: 1,
        active_ingredient: 'Glufosinate-ammonium 150g/L',
        reg: 'MAFF-KH-2089',
        notes_en: 'Wear protective boots and goggles. Keep out of reach of children.',
        notes_km: 'ពាក់ស្បែកជើងកវែង និងវ៉ែនតាការពារ។ ទុកឱ្យឆ្ងាយពីកុមារ។',
        batches: [{ batch: 'GLU-26A', expiry: addDaysDateStr(28, now), qty: 5 }], // Low stock + near expiry!
      },
      {
        name_en: 'Mancozeb 80% WP Fungicide',
        name_km: 'ថ្នាំការពារផ្សិត ម៉ាន់កូហ្សេប ៨០%',
        category: 'Fungicide',
        supplierIdx: 0,
        unit: 'bag',
        cost: 4.8,
        price: 6.5,
        barcode: '8840001005',
        reorder: 8,
        restricted: 1,
        active_ingredient: 'Mancozeb 800g/kg',
        reg: 'MAFF-KH-3021',
        notes_en: 'Mix 30g per 16L water. Do not mix with alkaline solutions.',
        notes_km: 'លាយ ៣០ក្រាម ក្នុងទឹក ១៦លីត្រ។ ហាមលាយជាមួយថ្នាំជាតិកំបោរ។',
        batches: [{ batch: 'MAN-26A', expiry: addDaysDateStr(320, now), qty: 20 }],
      },
      {
        name_en: 'Azoxystrobin Rice Blast Control',
        name_km: 'ថ្នាំកម្ចាត់ជំងឺរលួយកួរស្រូវ អាហ្សុកស៊ី',
        category: 'Fungicide',
        supplierIdx: 0,
        unit: 'bottle',
        cost: 6.0,
        price: 8.5,
        barcode: '8840001006',
        reorder: 6,
        restricted: 1,
        active_ingredient: 'Azoxystrobin 250g/L',
        reg: 'MAFF-KH-3104',
        notes_en: 'Apply at booting stage. Pre-harvest interval: 14 days.',
        notes_km: 'បាញ់ពេលស្រូវផើម។ ឈប់បាញ់ ១៤ថ្ងៃមុនច្រូតកាត់។',
        batches: [{ batch: 'AZO-26A', expiry: addDaysDateStr(45, now), qty: 12 }],
      },
      {
        name_en: 'Imidacloprid 70% WG',
        name_km: 'ថ្នាំកម្ចាត់មមាចត្នោត អ៊ីមីដាក្លូព្រីត',
        category: 'Pesticide',
        supplierIdx: 0,
        unit: 'box',
        cost: 2.4,
        price: 3.5,
        barcode: '8840001007',
        reorder: 10,
        restricted: 1,
        active_ingredient: 'Imidacloprid 700g/kg',
        reg: 'MAFF-KH-1255',
        notes_en: 'Effective against brown planthopper and aphids. Keep away from food.',
        notes_km: 'កម្ចាត់មមាចត្នោត និងចៃ។ ទុកឱ្យឆ្ងាយពីអាហារ និងទឹកផឹក។',
        batches: [{ batch: 'IMI-26A', expiry: addDaysDateStr(290, now), qty: 25 }],
      },
      {
        name_en: 'Urea 46-0-0 Fertilizer (50kg)',
        name_km: 'ជីអ៊ុយរ៉េ ៤៦-០-០ (៥០គីឡូ)',
        category: 'Chemical Fertilizer',
        supplierIdx: 1,
        unit: 'bag',
        cost: 21.5,
        price: 25.0,
        barcode: '8840001008',
        reorder: 15,
        restricted: 0,
        active_ingredient: 'Nitrogen 46%',
        reg: 'MAFF-FERT-01',
        notes_en: 'Store in a dry place away from moisture.',
        notes_km: 'រក្សាទុកកន្លែងស្ងួត កុំឱ្យត្រូវសំណើម។',
        batches: [{ batch: 'URE-26A', expiry: addDaysDateStr(700, now), qty: 45 }],
      },
      {
        name_en: 'DAP 18-46-0 Fertilizer (50kg)',
        name_km: 'ជីដេអាប៉េ ១៨-៤៦-០ (៥០គីឡូ)',
        category: 'Chemical Fertilizer',
        supplierIdx: 1,
        unit: 'bag',
        cost: 28.0,
        price: 32.0,
        barcode: '8840001009',
        reorder: 10,
        restricted: 0,
        active_ingredient: 'N 18%, P2O5 46%',
        reg: 'MAFF-FERT-02',
        notes_en: 'Basal fertilizer for rice and corn.',
        notes_km: 'ជីទ្រាប់បាតសម្រាប់ស្រូវ និងពោត។',
        batches: [{ batch: 'DAP-26A', expiry: addDaysDateStr(700, now), qty: 30 }],
      },
      {
        name_en: 'NPK 15-15-15 Compound Fertilizer',
        name_km: 'ជីអិនភីខេ ១៥-១៥-១៥ (៥០គីឡូ)',
        category: 'Chemical Fertilizer',
        supplierIdx: 1,
        unit: 'bag',
        cost: 25.0,
        price: 29.0,
        barcode: '8840001010',
        reorder: 10,
        restricted: 0,
        active_ingredient: 'N 15%, P 15%, K 15%',
        reg: 'MAFF-FERT-03',
        notes_en: 'Balanced nutrients for fruit trees and vegetables.',
        notes_km: 'ជីបំប៉នដំណាំហូបផ្លែ និងបន្លែ។',
        batches: [{ batch: 'NPK-26A', expiry: addDaysDateStr(600, now), qty: 22 }],
      },
      {
        name_en: 'Humic Organic Compost Pellets',
        name_km: 'ជីសរីរាង្គ ហ៊ុយមិច',
        category: 'Organic Fertilizer',
        supplierIdx: 1,
        unit: 'bag',
        cost: 8.5,
        price: 11.5,
        barcode: '8840001011',
        reorder: 8,
        restricted: 0,
        active_ingredient: 'Organic Matter 65% + Humic Acid',
        reg: 'MAFF-ORG-09',
        notes_en: 'Improves soil fertility and root growth.',
        notes_km: 'ជួយកែលម្អដី និងជួយឫសលូតលាស់ល្អ។',
        batches: [{ batch: 'ORG-26A', expiry: addDaysDateStr(500, now), qty: 28 }],
      },
      {
        name_en: 'Sen Kra Oub Jasmine Rice Seed (25kg)',
        name_km: 'គ្រាប់ពូជស្រូវ សែនក្រអូប (២៥គីឡូ)',
        category: 'Seeds',
        supplierIdx: 0,
        unit: 'bag',
        cost: 19.0,
        price: 23.0,
        barcode: '8840001012',
        reorder: 10,
        restricted: 0,
        active_ingredient: 'Pure Rice Seed >98%',
        reg: 'CARDI-SEED-05',
        notes_en: 'Germination rate >= 85%. Keep in cool dry storage.',
        notes_km: 'អត្រាដុះ >= ៨៥%។ ទុកកន្លែងត្រជាក់ និងស្ងួត។',
        batches: [{ batch: 'SEED-26A', expiry: addDaysDateStr(180, now), qty: 20 }],
      },
      {
        name_en: 'Hybrid Sweet Corn Seed',
        name_km: 'គ្រាប់ពូជពោតផ្អែមកូនកាត់',
        category: 'Seeds',
        supplierIdx: 0,
        unit: 'kg',
        cost: 11.0,
        price: 14.5,
        barcode: '8840001013',
        reorder: 5,
        restricted: 0,
        active_ingredient: 'F1 Hybrid Corn Seed',
        reg: 'MAFF-SEED-18',
        notes_en: 'Harvest in 68-72 days.',
        notes_km: 'ប្រមូលផលក្នុងរយៈពេល ៦៨-៧២ ថ្ងៃ។',
        batches: [{ batch: 'CORN-26A', expiry: addDaysDateStr(250, now), qty: 4 }], // Low stock!
      },
      {
        name_en: 'Ivermectin Livestock Injection (50ml)',
        name_km: 'ថ្នាំចាក់សត្វពាហនៈ អ៊ីវ័រម៉ិចទីន',
        category: 'Animal Medicine',
        supplierIdx: 2,
        unit: 'bottle',
        cost: 3.8,
        price: 5.5,
        barcode: '8840001014',
        reorder: 6,
        restricted: 0,
        active_ingredient: 'Ivermectin 1%',
        reg: 'DAHP-KH-402',
        notes_en: '1ml per 50kg body weight for cattle & pigs.',
        notes_km: '១ម.ល សម្រាប់ទម្ងន់សត្វ ៥០គីឡូ (គោ ជ្រូក)។',
        batches: [{ batch: 'VET-26A', expiry: addDaysDateStr(360, now), qty: 16 }],
      },
      {
        name_en: '16L Manual Knapsack Sprayer',
        name_km: 'ធុងបាញ់ថ្នាំដៃ ១៦លីត្រ',
        category: 'Farm Tools',
        supplierIdx: 2,
        unit: 'box',
        cost: 14.0,
        price: 19.0,
        barcode: '8840001015',
        reorder: 4,
        restricted: 0,
        active_ingredient: '',
        reg: '',
        notes_en: 'Wash tank thoroughly after spraying herbicides.',
        notes_km: 'លាងសម្អាតធុងឱ្យស្អាតបន្ទាប់ពីបាញ់ថ្នាំស្មៅ។',
        batches: [{ batch: 'TOOL-26A', expiry: null, qty: 10 }],
      },
    ];

    const productIds = [];
    const firstBatchByProductId = {};

    for (const p of sampleProducts) {
      const pRes = db.run(
        `INSERT INTO products (
          name_en, name_km, category_id, supplier_id, unit,
          cost_price_usd, selling_price_usd, barcode, reorder_level,
          is_restricted, active_ingredient, registration_number,
          safe_use_notes_en, safe_use_notes_km, is_active, is_sample, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
        [
          p.name_en,
          p.name_km,
          catByName[p.category],
          supplierIds[p.supplierIdx],
          p.unit,
          p.cost,
          p.price,
          p.barcode,
          p.reorder,
          p.restricted,
          p.active_ingredient,
          p.reg,
          p.notes_en,
          p.notes_km,
          nowIso,
          nowIso,
        ]
      );
      const pid = pRes.lastInsertRowid;
      productIds.push({ id: pid, ...p });

      let runningQty = 0;
      for (const b of p.batches) {
        const bRes = db.run(
          `INSERT INTO stock_batches (
            product_id, purchase_item_id, batch_number, expiry_date,
            quantity_received, quantity_remaining, cost_price_usd, received_at, is_sample
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 1)`,
          [pid, b.batch, b.expiry, b.qty, b.qty, p.cost, nowIso]
        );
        if (!firstBatchByProductId[pid]) {
          firstBatchByProductId[pid] = {
            batchId: bRes.lastInsertRowid,
            expiry: b.expiry,
            qty: b.qty,
          };
        }
        const before = runningQty;
        runningQty += b.qty;
        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'purchase', ?, ?, ?, 'sample_seed', NULL, ?, 1, ?)`,
          [pid, bRes.lastInsertRowid, ownerId, b.qty, before, runningQty, `Sample batch ${b.batch}`, nowIso]
        );
      }
    }

    // 3. Sample Customers
    const customersData = [
      { name: 'Sokha Chan (ចាន់ សុខា)', phone: '012 456 789', village: 'Prek Pnov', farm_size: '3.5 ha' },
      { name: 'Dara Pich (ពេជ្រ តារា)', phone: '097 222 334', village: 'Bavel', farm_size: '5.0 ha' },
      { name: 'Vannak Keo (កែវ វណ្ណៈ)', phone: '015 889 441', village: 'Sangkae', farm_size: '2.0 ha' },
      { name: 'Sophea Meas (មាស សុភា)', phone: '088 331 990', village: 'Moung Ruessei', farm_size: '1.5 ha' },
    ];
    const customerIds = customersData.map((c) =>
      db.run(
        `INSERT INTO customers (name, phone, village, farm_size, notes, is_sample, created_at)
         VALUES (?, ?, ?, ?, 'Sample farmer customer', 1, ?)`,
        [c.name, c.phone, c.village, c.farm_size, nowIso]
      ).lastInsertRowid
    );

    // 4. Sample Sales across recent days so Dashboard chart & top products look helpful
    const rate = 4100;
    const sampleSalesSpec = [
      { daysAgo: 4, customerIdx: 0, method: 'cash', items: [{ idx: 7, qty: 3 }, { idx: 0, qty: 2 }] },
      { daysAgo: 3, customerIdx: 1, method: 'aba_qr', items: [{ idx: 8, qty: 2 }, { idx: 2, qty: 3 }] },
      { daysAgo: 2, customerIdx: 2, method: 'credit', items: [{ idx: 9, qty: 2 }, { idx: 4, qty: 2 }] },
      { daysAgo: 1, customerIdx: 3, method: 'cash', items: [{ idx: 11, qty: 2 }, { idx: 14, qty: 1 }] },
      { daysAgo: 0, customerIdx: 0, method: 'cash', items: [{ idx: 0, qty: 2 }, { idx: 10, qty: 3 }] },
    ];

    sampleSalesSpec.forEach((spec, idx) => {
      const saleDate = new Date(now.getTime() - spec.daysAgo * 86400000);
      const saleIso = saleDate.toISOString();
      const receiptNo = `RCP-DEMO-${todayDateStr(saleDate).replace(/-/g, '')}-${idx + 1}`;
      const custId = customerIds[spec.customerIdx];
      const cust = customersData[spec.customerIdx];

      let subtotal = 0;
      let hasRestricted = 0;
      const lines = spec.items.map((it) => {
        const prod = productIds[it.idx];
        const lineTotal = roundUsd(prod.price * it.qty);
        subtotal = roundUsd(subtotal + lineTotal);
        if (prod.restricted) hasRestricted = 1;
        return { prod, qty: it.qty, lineTotal };
      });

      const totalKhr = toKhr(subtotal, rate);
      const paidUsd = spec.method === 'credit' ? 0 : subtotal;

      const sRes = db.run(
        `INSERT INTO sales (
          receipt_number, customer_id, user_id, buyer_name, buyer_phone, has_restricted_items,
          subtotal_usd, discount_usd, total_usd, exchange_rate, total_khr,
          payment_method, paid_usd, change_usd, status, notes, is_sample, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, 'completed', 'Sample sale', 1, ?)`,
        [
          receiptNo,
          custId,
          ownerId,
          cust.name,
          cust.phone,
          hasRestricted,
          subtotal,
          subtotal,
          rate,
          totalKhr,
          spec.method,
          paidUsd,
          saleIso,
        ]
      );
      const saleId = sRes.lastInsertRowid;

      for (const l of lines) {
        const batchRow = db.get(
          `SELECT id, quantity_remaining FROM stock_batches
           WHERE product_id = ? AND (expiry_date IS NULL OR expiry_date >= ?)
           ORDER BY expiry_date ASC LIMIT 1`,
          [l.prod.id, todayDateStr(now)]
        );
        const totalBefore = db.get(
          'SELECT COALESCE(SUM(quantity_remaining), 0) AS total FROM stock_batches WHERE product_id = ?',
          [l.prod.id]
        ).total;

        db.run(
          'UPDATE stock_batches SET quantity_remaining = quantity_remaining - ? WHERE id = ?',
          [l.qty, batchRow.id]
        );
        db.run(
          `INSERT INTO sale_items (
            sale_id, product_id, batch_id, product_name_en, product_name_km, unit,
            quantity, unit_price_usd, cost_price_usd, line_total_usd,
            is_restricted, active_ingredient, registration_number, safe_use_notes_en, safe_use_notes_km
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            saleId,
            l.prod.id,
            batchRow.id,
            l.prod.name_en,
            l.prod.name_km,
            l.prod.unit,
            l.qty,
            l.prod.price,
            l.prod.cost,
            l.lineTotal,
            l.prod.restricted,
            l.prod.active_ingredient,
            l.prod.reg,
            l.prod.notes_en,
            l.prod.notes_km,
          ]
        );
        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'sale', ?, ?, ?, 'sale', ?, ?, 1, ?)`,
          [
            l.prod.id,
            batchRow.id,
            ownerId,
            -l.qty,
            totalBefore,
            totalBefore - l.qty,
            saleId,
            `Sample sale ${receiptNo}`,
            saleIso,
          ]
        );
      }

      if (spec.method === 'credit') {
        db.run(
          `INSERT INTO debts (
            sale_id, customer_id, original_amount_usd, paid_amount_usd, balance_usd,
            status, due_date, is_sample, created_at, updated_at
          ) VALUES (?, ?, ?, 0, ?, 'unpaid', ?, 1, ?, ?)`,
          [saleId, custId, subtotal, subtotal, addDaysDateStr(30, saleDate), saleIso, saleIso]
        );
      } else {
        db.run(
          `INSERT INTO payments (
            sale_id, customer_id, debt_id, user_id, amount_usd, exchange_rate, amount_khr,
            payment_method, payment_type, notes, is_sample, created_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'sale', 'Sample payment', 1, ?)`,
          [saleId, custId, ownerId, subtotal, rate, totalKhr, spec.method, saleIso]
        );
      }
    });
  });

  return { inserted: true, message: 'Sample data seeded (15 products)' };
}

function deleteSampleData(db) {
  return db.transaction(() => {
    db.run('DELETE FROM stock_movements WHERE is_sample = 1');
    db.run('DELETE FROM payments WHERE is_sample = 1');
    db.run('DELETE FROM debts WHERE is_sample = 1');
    db.run('DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE is_sample = 1)');
    db.run('DELETE FROM sales WHERE is_sample = 1');
    db.run('DELETE FROM purchase_items WHERE purchase_id IN (SELECT id FROM purchases WHERE is_sample = 1)');
    db.run('DELETE FROM purchases WHERE is_sample = 1');

    // Only delete sample batches not referenced by non-sample sales
    db.run(
      `DELETE FROM stock_batches
       WHERE is_sample = 1
       AND id NOT IN (SELECT DISTINCT batch_id FROM sale_items)`
    );

    // Delete sample products not referenced by real sales/purchases; soft-deactivate if referenced
    const usedSampleProducts = db.all(
      `SELECT id FROM products WHERE is_sample = 1 AND (
         id IN (SELECT DISTINCT product_id FROM sale_items)
         OR id IN (SELECT DISTINCT product_id FROM purchase_items)
       )`
    );
    const usedIds = new Set(usedSampleProducts.map((r) => r.id));

    const allSampleProducts = db.all('SELECT id FROM products WHERE is_sample = 1');
    for (const p of allSampleProducts) {
      if (usedIds.has(p.id)) {
        db.run('UPDATE products SET is_active = 0, is_sample = 0 WHERE id = ?', [p.id]);
      } else {
        db.run('DELETE FROM stock_movements WHERE product_id = ?', [p.id]);
        db.run('DELETE FROM stock_batches WHERE product_id = ?', [p.id]);
        db.run('DELETE FROM products WHERE id = ?', [p.id]);
      }
    }

    db.run(
      `DELETE FROM customers
       WHERE is_sample = 1
       AND id NOT IN (SELECT DISTINCT customer_id FROM sales WHERE customer_id IS NOT NULL)
       AND id NOT IN (SELECT DISTINCT customer_id FROM debts)`
    );
    db.run(
      `DELETE FROM suppliers
       WHERE is_sample = 1
       AND id NOT IN (SELECT DISTINCT supplier_id FROM products WHERE supplier_id IS NOT NULL)
       AND id NOT IN (SELECT DISTINCT supplier_id FROM purchases WHERE supplier_id IS NOT NULL)`
    );

    return { ok: true };
  });
}

if (require.main === module) {
  const { createDatabase } = require('./index');
  const db = createDatabase();
  const res = seedSampleData(db);
  console.log(res.message);
  db.close();
}

module.exports = {
  ensureDefaults,
  seedSampleData,
  deleteSampleData,
};
