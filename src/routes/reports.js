const express = require('express');
const ExcelJS = require('exceljs');
const {
  getExchangeRate,
  roundUsd,
  toKhr,
  todayDateStr,
  addDaysDateStr,
  startOfDayIso,
  startOfMonthIso,
  sanitizeCsvCell,
} = require('../utils/helpers');

function getPeriodRange(period = 'monthly', startDate, endDate) {
  const now = new Date();
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const startIso = new Date(`${startDate}T00:00:00`).toISOString();
    const endIso = endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
      ? new Date(`${endDate}T23:59:59.999`).toISOString()
      : now.toISOString();
    return { startIso, endIso };
  }

  let startIso;
  if (period === 'daily') {
    startIso = startOfDayIso(now);
  } else if (period === 'weekly') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    startIso = d.toISOString();
  } else {
    startIso = startOfMonthIso(now);
  }
  return { startIso, endIso: now.toISOString() };
}

function createReportsRouter(db) {
  const router = express.Router();

  router.get('/dashboard', (req, res) => {
    const isOwner = req.user.role === 'owner';
    const rate = getExchangeRate(db);
    const today = todayDateStr();
    const expiryLimit = addDaysDateStr(60);
    const todayStart = startOfDayIso();
    const monthStart = startOfMonthIso();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();

    const todayRow = db.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total_usd), 0) AS total_usd
       FROM sales WHERE status = 'completed' AND created_at >= ?`,
      [todayStart]
    );
    const monthRow = db.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total_usd), 0) AS total_usd
       FROM sales WHERE status = 'completed' AND created_at >= ?`,
      [monthStart]
    );

    let todayProfitUsd = null;
    let monthProfitUsd = null;
    if (isOwner) {
      const calcProfitSince = (sinceIso) => {
        const row = db.get(
          `SELECT
            COALESCE((SELECT SUM(total_usd) FROM sales WHERE status = 'completed' AND created_at >= ?), 0)
            - COALESCE((
              SELECT SUM(si.quantity * si.cost_price_usd)
              FROM sale_items si
              JOIN sales s ON s.id = si.sale_id
              WHERE s.status = 'completed' AND s.created_at >= ?
            ), 0) AS profit_usd`,
          [sinceIso, sinceIso]
        );
        return roundUsd(row.profit_usd || 0);
      };
      todayProfitUsd = calcProfitSince(todayStart);
      monthProfitUsd = calcProfitSince(monthStart);
    }

    const lowStockItems = db.all(
      `SELECT
        p.id, p.name_en, p.name_km, p.unit, p.reorder_level,
        COALESCE(SUM(CASE WHEN sb.expiry_date IS NULL OR sb.expiry_date >= ? THEN sb.quantity_remaining ELSE 0 END), 0) AS sellable_stock
      FROM products p
      LEFT JOIN stock_batches sb ON sb.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id
      HAVING sellable_stock <= p.reorder_level
      ORDER BY sellable_stock ASC
      LIMIT 20`,
      [today]
    );

    const expiringSoonBatches = db.all(
      `SELECT
        sb.id, sb.product_id, sb.batch_number, sb.expiry_date, sb.quantity_remaining,
        p.name_en, p.name_km, p.unit
      FROM stock_batches sb
      JOIN products p ON p.id = sb.product_id
      WHERE p.is_active = 1 AND sb.quantity_remaining > 0
        AND sb.expiry_date IS NOT NULL AND sb.expiry_date >= ? AND sb.expiry_date <= ?
      ORDER BY sb.expiry_date ASC
      LIMIT 20`,
      [today, expiryLimit]
    );

    const expiredBatches = db.all(
      `SELECT
        sb.id, sb.product_id, sb.batch_number, sb.expiry_date, sb.quantity_remaining,
        p.name_en, p.name_km, p.unit
      FROM stock_batches sb
      JOIN products p ON p.id = sb.product_id
      WHERE p.is_active = 1 AND sb.quantity_remaining > 0
        AND sb.expiry_date IS NOT NULL AND sb.expiry_date < ?
      ORDER BY sb.expiry_date ASC
      LIMIT 20`,
      [today]
    );

    const topProducts = db.all(
      `SELECT
        si.product_id,
        si.product_name_en,
        si.product_name_km,
        si.unit,
        SUM(si.quantity) AS total_qty,
        SUM(si.line_total_usd) AS total_revenue_usd
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.status = 'completed' AND s.created_at >= ?
      GROUP BY si.product_id
      ORDER BY total_qty DESC, total_revenue_usd DESC
      LIMIT 5`,
      [thirtyDaysAgo]
    );

    // Last 7 days sales chart
    const sevenDaysStart = new Date();
    sevenDaysStart.setDate(sevenDaysStart.getDate() - 6);
    sevenDaysStart.setHours(0, 0, 0, 0);
    const recentSales = db.all(
      `SELECT total_usd, created_at FROM sales WHERE status = 'completed' AND created_at >= ?`,
      [sevenDaysStart.toISOString()]
    );

    const dayBuckets = new Map();
    for (let i = 6; i >= 0; i--) {
      const dStr = addDaysDateStr(-i);
      dayBuckets.set(dStr, { date: dStr, total_usd: 0, total_khr: 0, count: 0 });
    }
    for (const s of recentSales) {
      const dStr = todayDateStr(new Date(s.created_at));
      if (dayBuckets.has(dStr)) {
        const b = dayBuckets.get(dStr);
        b.total_usd = roundUsd(b.total_usd + s.total_usd);
        b.total_khr = toKhr(b.total_usd, rate);
        b.count += 1;
      }
    }

    const debtSummary = db.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(balance_usd), 0) AS total_usd
       FROM debts WHERE status IN ('unpaid', 'partial')`
    );

    const unpaidCustomers = db.all(
      `SELECT
        c.id, c.name, c.phone, c.village,
        SUM(d.balance_usd) AS balance_usd
      FROM debts d
      JOIN customers c ON c.id = d.customer_id
      WHERE d.status IN ('unpaid', 'partial')
      GROUP BY c.id
      ORDER BY balance_usd DESC
      LIMIT 10`
    );

    res.json({
      exchange_rate: rate,
      today_sales: {
        count: todayRow.count,
        usd: roundUsd(todayRow.total_usd),
        khr: toKhr(todayRow.total_usd, rate),
      },
      month_sales: {
        count: monthRow.count,
        usd: roundUsd(monthRow.total_usd),
        khr: toKhr(monthRow.total_usd, rate),
      },
      profit: isOwner
        ? {
            today_usd: todayProfitUsd,
            today_khr: toKhr(todayProfitUsd, rate),
            month_usd: monthProfitUsd,
            month_khr: toKhr(monthProfitUsd, rate),
          }
        : null,
      low_stock_items: lowStockItems,
      expiring_soon_batches: expiringSoonBatches,
      expired_batches: expiredBatches,
      top_products: topProducts.map((p) => ({
        ...p,
        total_revenue_usd: roundUsd(p.total_revenue_usd),
        total_revenue_khr: toKhr(p.total_revenue_usd, rate),
      })),
      last_7_days: Array.from(dayBuckets.values()),
      unpaid_debts: {
        count: debtSummary.count,
        total_usd: roundUsd(debtSummary.total_usd),
        total_khr: toKhr(debtSummary.total_usd, rate),
        customers: unpaidCustomers.map((c) => ({
          ...c,
          balance_usd: roundUsd(c.balance_usd),
          balance_khr: toKhr(c.balance_usd, rate),
        })),
      },
    });
  });

  function buildReportData(period, startDate, endDate, role) {
    const isOwner = role === 'owner';
    const rate = getExchangeRate(db);
    const today = todayDateStr();
    const { startIso, endIso } = getPeriodRange(period, startDate, endDate);

    const salesRows = db.all(
      `SELECT
        s.*,
        c.name AS customer_name,
        u.full_name AS cashier_name
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      JOIN users u ON u.id = s.user_id
      WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?
      ORDER BY s.created_at DESC`,
      [startIso, endIso]
    );

    const totalSalesUsd = roundUsd(salesRows.reduce((s, r) => s + r.total_usd, 0));
    const totalDiscountUsd = roundUsd(salesRows.reduce((s, r) => s + r.discount_usd, 0));

    const byPayment = { cash: 0, aba_qr: 0, credit: 0 };
    for (const r of salesRows) {
      byPayment[r.payment_method] = roundUsd((byPayment[r.payment_method] || 0) + r.total_usd);
    }

    let profitByProduct = [];
    let totalProfitUsd = null;
    if (isOwner) {
      const pRows = db.all(
        `SELECT
          si.product_id,
          si.product_name_en,
          si.product_name_km,
          si.unit,
          SUM(si.quantity) AS qty_sold,
          SUM(si.line_total_usd) AS revenue_usd,
          SUM(si.quantity * si.cost_price_usd) AS cost_usd
        FROM sale_items si
        JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?
        GROUP BY si.product_id
        ORDER BY revenue_usd DESC`,
        [startIso, endIso]
      );
      profitByProduct = pRows.map((r) => {
        const rev = roundUsd(r.revenue_usd);
        const cost = roundUsd(r.cost_usd);
        const profit = roundUsd(rev - cost);
        return {
          ...r,
          revenue_usd: rev,
          revenue_khr: toKhr(rev, rate),
          cost_usd: cost,
          profit_usd: profit,
          profit_khr: toKhr(profit, rate),
        };
      });
      const grossProfit = roundUsd(
        profitByProduct.reduce((s, r) => s + r.profit_usd, 0) - totalDiscountUsd
      );
      totalProfitUsd = grossProfit;
    }

    const stockRows = db.all(
      `SELECT
        p.id, p.name_en, p.name_km, p.unit, p.selling_price_usd, p.cost_price_usd,
        COALESCE(SUM(CASE WHEN sb.expiry_date IS NULL OR sb.expiry_date >= ? THEN sb.quantity_remaining ELSE 0 END), 0) AS sellable_qty,
        COALESCE(SUM(CASE WHEN sb.expiry_date IS NOT NULL AND sb.expiry_date < ? THEN sb.quantity_remaining ELSE 0 END), 0) AS expired_qty
      FROM products p
      LEFT JOIN stock_batches sb ON sb.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id
      ORDER BY p.name_en ASC`,
      [today, today]
    );

    const stockItems = stockRows.map((r) => {
      const sellingValue = roundUsd(r.sellable_qty * r.selling_price_usd);
      const costValue = roundUsd(r.sellable_qty * r.cost_price_usd);
      const item = {
        id: r.id,
        name_en: r.name_en,
        name_km: r.name_km,
        unit: r.unit,
        sellable_qty: r.sellable_qty,
        expired_qty: r.expired_qty,
        selling_price_usd: r.selling_price_usd,
        selling_value_usd: sellingValue,
        selling_value_khr: toKhr(sellingValue, rate),
      };
      if (isOwner) {
        item.cost_price_usd = r.cost_price_usd;
        item.cost_value_usd = costValue;
        item.cost_value_khr = toKhr(costValue, rate);
      }
      return item;
    });

    const totalStockSellingUsd = roundUsd(stockItems.reduce((s, r) => s + r.selling_value_usd, 0));
    const totalStockCostUsd = isOwner
      ? roundUsd(stockItems.reduce((s, r) => s + r.cost_value_usd, 0))
      : null;

    const debts = db.all(
      `SELECT
        d.*, c.name AS customer_name, c.phone AS customer_phone, c.village AS customer_village,
        s.receipt_number
      FROM debts d
      JOIN customers c ON c.id = d.customer_id
      JOIN sales s ON s.id = d.sale_id
      WHERE d.status IN ('unpaid', 'partial')
      ORDER BY d.created_at ASC`
    ).map((d) => ({
      ...d,
      balance_khr: toKhr(d.balance_usd, rate),
    }));

    const totalDebtsUsd = roundUsd(debts.reduce((s, d) => s + d.balance_usd, 0));

    return {
      period,
      start_iso: startIso,
      end_iso: endIso,
      exchange_rate: rate,
      sales_count: salesRows.length,
      total_sales_usd: totalSalesUsd,
      total_sales_khr: toKhr(totalSalesUsd, rate),
      total_discount_usd: totalDiscountUsd,
      payment_breakdown: byPayment,
      total_profit_usd: totalProfitUsd,
      total_profit_khr: totalProfitUsd !== null ? toKhr(totalProfitUsd, rate) : null,
      sales: salesRows,
      profit_by_product: isOwner ? profitByProduct : null,
      stock_valuation: {
        total_selling_value_usd: totalStockSellingUsd,
        total_selling_value_khr: toKhr(totalStockSellingUsd, rate),
        total_cost_value_usd: totalStockCostUsd,
        total_cost_value_khr: totalStockCostUsd !== null ? toKhr(totalStockCostUsd, rate) : null,
        items: stockItems,
      },
      debts: {
        total_usd: totalDebtsUsd,
        total_khr: toKhr(totalDebtsUsd, rate),
        items: debts,
      },
    };
  }

  router.get('/reports/summary', (req, res) => {
    const { period = 'monthly', start_date, end_date } = req.query;
    const data = buildReportData(period, start_date, end_date, req.user.role);
    res.json(data);
  });

  router.get('/reports/export', async (req, res) => {
    const { type = 'sales', format = 'csv', period = 'monthly', start_date, end_date } = req.query;
    if (type === 'profit' && req.user.role !== 'owner') {
      return res.status(403).json({ error: 'Only the owner can export profit reports' });
    }

    const report = buildReportData(period, start_date, end_date, req.user.role);
    let headers = [];
    let rows = [];
    let sheetName = 'Report';

    if (type === 'sales') {
      sheetName = 'Sales';
      headers = ['Receipt #', 'Date', 'Customer / Buyer', 'Payment', 'Total USD', 'Total KHR', 'Cashier'];
      rows = report.sales.map((s) => [
        s.receipt_number,
        s.created_at.slice(0, 19).replace('T', ' '),
        s.customer_name || s.buyer_name || 'Walk-in',
        s.payment_method.toUpperCase(),
        s.total_usd.toFixed(2),
        s.total_khr,
        s.cashier_name,
      ]);
    } else if (type === 'profit') {
      sheetName = 'Profit By Product';
      headers = ['Product (EN)', 'Product (KM)', 'Unit', 'Qty Sold', 'Revenue USD', 'Cost USD', 'Profit USD', 'Profit KHR'];
      rows = (report.profit_by_product || []).map((p) => [
        p.product_name_en,
        p.product_name_km,
        p.unit,
        p.qty_sold,
        p.revenue_usd.toFixed(2),
        p.cost_usd.toFixed(2),
        p.profit_usd.toFixed(2),
        p.profit_khr,
      ]);
    } else if (type === 'stock') {
      sheetName = 'Stock Value';
      headers = req.user.role === 'owner'
        ? ['Product (EN)', 'Product (KM)', 'Unit', 'Valid Stock', 'Expired Stock', 'Cost USD', 'Selling USD', 'Stock Selling Value USD', 'Stock Cost Value USD']
        : ['Product (EN)', 'Product (KM)', 'Unit', 'Valid Stock', 'Expired Stock', 'Selling USD', 'Stock Selling Value USD'];
      rows = report.stock_valuation.items.map((it) =>
        req.user.role === 'owner'
          ? [it.name_en, it.name_km, it.unit, it.sellable_qty, it.expired_qty, it.cost_price_usd.toFixed(2), it.selling_price_usd.toFixed(2), it.selling_value_usd.toFixed(2), it.cost_value_usd.toFixed(2)]
          : [it.name_en, it.name_km, it.unit, it.sellable_qty, it.expired_qty, it.selling_price_usd.toFixed(2), it.selling_value_usd.toFixed(2)]
      );
    } else if (type === 'debts') {
      sheetName = 'Customer Debts';
      headers = ['Receipt #', 'Customer', 'Phone', 'Village', 'Original USD', 'Paid USD', 'Balance USD', 'Balance KHR', 'Status', 'Due Date'];
      rows = report.debts.items.map((d) => [
        d.receipt_number,
        d.customer_name,
        d.customer_phone,
        d.customer_village,
        d.original_amount_usd.toFixed(2),
        d.paid_amount_usd.toFixed(2),
        d.balance_usd.toFixed(2),
        d.balance_khr,
        d.status,
        d.due_date || '',
      ]);
    } else {
      return res.status(400).json({ error: 'Invalid export type (use sales, profit, stock, or debts)' });
    }

    const fileBase = `agri_pos_${type}_${todayDateStr()}`;
    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet(sheetName);
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true };
      for (const r of rows) ws.addRow(r);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.xlsx"`);
      const buffer = await workbook.xlsx.writeBuffer();
      return res.send(Buffer.from(buffer));
    }

    // UTF-8 with BOM so Microsoft Excel displays Khmer Unicode properly
    const csvLines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
    ];
    const csvContent = '\uFEFF' + csvLines.join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.csv"`);
    return res.send(csvContent);
  });

  return router;
}

module.exports = createReportsRouter;
