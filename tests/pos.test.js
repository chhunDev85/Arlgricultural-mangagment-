const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDatabase } = require('../src/db');
const { ensureDefaults, seedSampleData } = require('../src/db/seed');
const { runBackup } = require('../src/utils/backup');
const { createApp } = require('../src/app');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agri-pos-test-'));
}

async function startTestServer() {
  const tmpDir = makeTempDir();
  const dbPath = path.join(tmpDir, 'test.db');
  const backupDir = path.join(tmpDir, 'backups');
  const db = createDatabase(dbPath);
  ensureDefaults(db);

  const app = createApp({ db, backupDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function api(route, { method = 'GET', body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  return {
    db,
    tmpDir,
    backupDir,
    api,
    async close() {
      await new Promise((r) => server.close(r));
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('Agri-POS complete business flows', async (t) => {
  const ctx = await startTestServer();
  t.after(async () => {
    await ctx.close();
  });

  let ownerToken;
  let cashierToken;
  let productId;
  let expiredProductId;
  let customerId;
  let saleId;

  await t.test('1. Login & role-based security checks', async () => {
    const ownerRes = await ctx.api('/api/auth/login', {
      method: 'POST',
      body: { username: 'owner', password: 'owner123' },
    });
    assert.equal(ownerRes.status, 200);
    assert.equal(ownerRes.data.user.role, 'owner');
    ownerToken = ownerRes.data.token;

    const cashierRes = await ctx.api('/api/auth/login', {
      method: 'POST',
      body: { username: 'cashier', password: 'cashier123' },
    });
    assert.equal(cashierRes.status, 200);
    assert.equal(cashierRes.data.user.role, 'cashier');
    cashierToken = cashierRes.data.token;

    // Cashier cannot view profit on dashboard
    const dashCashier = await ctx.api('/api/dashboard', { token: cashierToken });
    assert.equal(dashCashier.status, 200);
    assert.equal(dashCashier.data.profit, null);

    // Cashier cannot create products
    const denied = await ctx.api('/api/products', {
      method: 'POST',
      token: cashierToken,
      body: { name_en: 'Hack', name_km: 'សាក', category_id: 1, unit: 'bottle', cost_price_usd: 1, selling_price_usd: 2 },
    });
    assert.equal(denied.status, 403);
  });

  await t.test('2. Add product (owner)', async () => {
    const cats = await ctx.api('/api/categories', { token: ownerToken });
    const insecticideCat = cats.data.categories.find((c) => c.name_en === 'Insecticide');
    assert.ok(insecticideCat);

    const res = await ctx.api('/api/products', {
      method: 'POST',
      token: ownerToken,
      body: {
        name_en: 'Emamectin Benzoate 5%',
        name_km: 'ថ្នាំសម្លាប់ដង្កូវ អេម៉ាម៉ិចទីន',
        category_id: insecticideCat.id,
        unit: 'bottle',
        cost_price_usd: 4.0,
        selling_price_usd: 6.0,
        barcode: '8849990001',
        reorder_level: 5,
        is_restricted: 1,
        active_ingredient: 'Emamectin Benzoate 50g/kg',
        registration_number: 'MAFF-TEST-99',
        safe_use_notes_en: 'Wear mask & gloves',
        safe_use_notes_km: 'ពាក់ម៉ាស់ និងស្រោមដៃ',
      },
    });
    assert.equal(res.status, 201);
    productId = res.data.product.id;

    // Cashier should not see cost_price_usd in product list
    const listCashier = await ctx.api('/api/products', { token: cashierToken });
    const p = listCashier.data.products.find((x) => x.id === productId);
    assert.equal(p.selling_price_usd, 6.0);
    assert.equal(p.cost_price_usd, undefined);
  });

  await t.test('3. Receive stock from supplier (updates batches, cost price & stock_movements)', async () => {
    const futureSoon = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
    const futureLater = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);

    const puRes = await ctx.api('/api/purchases', {
      method: 'POST',
      token: ownerToken,
      body: {
        invoice_number: 'INV-1001',
        items: [
          {
            product_id: productId,
            batch_number: 'BATCH-OLD',
            expiry_date: futureSoon,
            quantity: 3,
            unit_cost_usd: 4.2,
          },
          {
            product_id: productId,
            batch_number: 'BATCH-NEW',
            expiry_date: futureLater,
            quantity: 10,
            unit_cost_usd: 4.5,
          },
        ],
      },
    });
    assert.equal(puRes.status, 201);

    const prodDetail = await ctx.api(`/api/products/${productId}`, { token: ownerToken });
    assert.equal(prodDetail.data.product.cost_price_usd, 4.5);
    assert.equal(prodDetail.data.batches.length, 2);

    const movRes = await ctx.api(`/api/stock/movements?product_id=${productId}`, { token: ownerToken });
    assert.equal(movRes.data.movements.length, 2);
    assert.equal(movRes.data.movements[0].movement_type, 'purchase');
  });

  await t.test('4. Sell product (FEFO oldest-expiry first, server price enforcement, restricted buyer tracking)', async () => {
    // Attempt restricted sale without buyer name -> must be blocked
    const noBuyer = await ctx.api('/api/sales', {
      method: 'POST',
      token: cashierToken,
      body: {
        items: [{ product_id: productId, quantity: 1 }],
        payment_method: 'cash',
      },
    });
    assert.equal(noBuyer.status, 400);
    assert.equal(noBuyer.data.code, 'BUYER_REQUIRED_FOR_RESTRICTED');

    // Create customer
    const custRes = await ctx.api('/api/customers', {
      method: 'POST',
      token: cashierToken,
      body: { name: 'Farmer Sok', phone: '012999888', village: 'Bavel', farm_size: '4 ha' },
    });
    assert.equal(custRes.status, 201);
    customerId = custRes.data.customer.id;

    // Sell 5 bottles (should take 3 from BATCH-OLD and 2 from BATCH-NEW)
    // Also inject a tampered unit_price_usd=0.01 to prove server ignores browser price!
    const saleRes = await ctx.api('/api/sales', {
      method: 'POST',
      token: cashierToken,
      body: {
        customer_id: customerId,
        payment_method: 'cash',
        paid_usd: 35,
        items: [{ product_id: productId, quantity: 5, unit_price_usd: 0.01 }],
      },
    });
    assert.equal(saleRes.status, 201);
    saleId = saleRes.data.sale.id;
    assert.equal(saleRes.data.sale.total_usd, 30.0); // 5 * $6.00
    assert.equal(saleRes.data.sale.total_khr, 123000); // 30 * 4100
    assert.equal(saleRes.data.sale.change_usd, 5.0);
    assert.equal(saleRes.data.items.length, 2);
    assert.equal(saleRes.data.items[0].batch_number, 'BATCH-OLD');
    assert.equal(saleRes.data.items[0].quantity, 3);
    assert.equal(saleRes.data.items[1].batch_number, 'BATCH-NEW');
    assert.equal(saleRes.data.items[1].quantity, 2);
    assert.equal(saleRes.data.items[0].active_ingredient, 'Emamectin Benzoate 50g/kg');

    // Verify batch remaining counts
    const prodDetail = await ctx.api(`/api/products/${productId}`, { token: ownerToken });
    const oldBatch = prodDetail.data.batches.find((b) => b.batch_number === 'BATCH-OLD');
    const newBatch = prodDetail.data.batches.find((b) => b.batch_number === 'BATCH-NEW');
    assert.equal(oldBatch.quantity_remaining, 0);
    assert.equal(newBatch.quantity_remaining, 8);
  });

  await t.test('5. Credit sale & partial debt payment', async () => {
    const creditSale = await ctx.api('/api/sales', {
      method: 'POST',
      token: cashierToken,
      body: {
        customer_id: customerId,
        payment_method: 'credit',
        items: [{ product_id: productId, quantity: 2 }],
      },
    });
    assert.equal(creditSale.status, 201);
    assert.equal(creditSale.data.sale.total_usd, 12.0);

    const payPart = await ctx.api(`/api/customers/${customerId}/pay-debt`, {
      method: 'POST',
      token: cashierToken,
      body: { amount_usd: 5.0, payment_method: 'aba_qr', notes: 'Part 1' },
    });
    assert.equal(payPart.status, 200);
    assert.equal(payPart.data.remaining_balance_usd, 7.0);
  });

  await t.test('6. Refund sale (owner only, restores batch stock & records movement)', async () => {
    // Cashier cannot refund
    const deniedRefund = await ctx.api(`/api/sales/${saleId}/refund`, {
      method: 'POST',
      token: cashierToken,
      body: { reason: 'Test' },
    });
    assert.equal(deniedRefund.status, 403);

    // Owner refunds the 5-bottle sale
    const refundRes = await ctx.api(`/api/sales/${saleId}/refund`, {
      method: 'POST',
      token: ownerToken,
      body: { reason: 'Wrong item' },
    });
    assert.equal(refundRes.status, 200);
    assert.equal(refundRes.data.sale.status, 'refunded');

    // Stock should be restored (13 total - 2 from credit sale = 11)
    const list = await ctx.api('/api/products', { token: ownerToken });
    const p = list.data.products.find((x) => x.id === productId);
    assert.equal(p.sellable_stock, 11);

    const movs = await ctx.api(`/api/stock/movements?product_id=${productId}`, { token: ownerToken });
    assert.ok(movs.data.movements.some((m) => m.movement_type === 'refund' && m.quantity_change > 0));
  });

  await t.test('7. Expired product is strictly blocked from sale', async () => {
    const pastDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const createExp = await ctx.api('/api/products', {
      method: 'POST',
      token: ownerToken,
      body: {
        name_en: 'Old Herbicide',
        name_km: 'ថ្នាំស្មៅផុតកំណត់',
        category_id: 3,
        unit: 'litre',
        cost_price_usd: 3.0,
        selling_price_usd: 4.5,
        initial_stock: 5,
        initial_batch_number: 'EXP-2025',
        initial_expiry_date: pastDate,
      },
    });
    assert.equal(createExp.status, 201);
    expiredProductId = createExp.data.product.id;

    const blockedSale = await ctx.api('/api/sales', {
      method: 'POST',
      token: cashierToken,
      body: {
        customer_id: customerId,
        payment_method: 'cash',
        items: [{ product_id: expiredProductId, quantity: 1 }],
      },
    });
    assert.equal(blockedSale.status, 400);
    assert.equal(blockedSale.data.code, 'EXPIRED_STOCK_BLOCKED');
  });

  await t.test('8. Sample data seed, one-click delete, and database backup', async () => {
    const seeded = seedSampleData(ctx.db);
    assert.equal(seeded.inserted, true);

    const beforeDel = await ctx.api('/api/settings', { token: ownerToken });
    assert.equal(beforeDel.data.sample_product_count, 15);

    const delRes = await ctx.api('/api/settings/delete-sample', {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(delRes.status, 200);

    const afterDel = await ctx.api('/api/settings', { token: ownerToken });
    assert.equal(afterDel.data.sample_product_count, 0);

    // Real product we created must still exist!
    const prods = await ctx.api('/api/products', { token: ownerToken });
    assert.ok(prods.data.products.some((p) => p.id === productId));

    // Backup works
    const backupFile = runBackup(ctx.db, ctx.backupDir);
    assert.ok(fs.existsSync(backupFile));
  });

  await t.test('9. Reports summary & CSV/XLSX exports', async () => {
    const repOwner = await ctx.api('/api/reports/summary?period=monthly', { token: ownerToken });
    assert.equal(repOwner.status, 200);
    assert.ok(typeof repOwner.data.total_profit_usd === 'number');

    const repCashier = await ctx.api('/api/reports/summary?period=monthly', { token: cashierToken });
    assert.equal(repCashier.status, 200);
    assert.equal(repCashier.data.total_profit_usd, null);

    // Cashier blocked from profit export
    const deniedExport = await ctx.api('/api/reports/export?type=profit&format=csv', { token: cashierToken });
    assert.equal(deniedExport.status, 403);
  });
});
