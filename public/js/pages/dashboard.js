window.Pages = window.Pages || {};

window.Pages.dashboard = async function renderDashboard(container) {
  const api = window.PosApi;
  const data = await api.request('/api/dashboard');
  api.exchangeRate = data.exchange_rate;

  const isOwner = api.user.role === 'owner';
  const maxDayUsd = Math.max(1, ...data.last_7_days.map((d) => d.total_usd));

  const chartBars = data.last_7_days
    .map((d) => {
      const pct = Math.round((d.total_usd / maxDayUsd) * 100);
      const label = d.date.slice(5);
      return `
        <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;min-width:42px;">
          <div style="font-size:0.76rem;font-weight:700;color:var(--text-muted);">${api.fmtUsd(d.total_usd)}</div>
          <div style="width:100%;max-width:44px;height:130px;background:var(--surface-alt);border:1px solid var(--border);border-radius:10px;display:flex;align-items:flex-end;overflow:hidden;">
            <div style="width:100%;height:${Math.max(pct, d.total_usd > 0 ? 6 : 0)}%;background:var(--primary);border-radius:8px 8px 0 0;" title="${api.esc(d.date)}: ${api.fmtDual(d.total_usd)}"></div>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted);">${api.esc(label)}</div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="grid-4" style="margin-bottom:16px;">
      <div class="stat-card">
        <div class="stat-label">${api.t('todaySales')} (${data.today_sales.count})</div>
        <div class="stat-usd">${api.fmtUsd(data.today_sales.usd)}</div>
        <div class="stat-khr">${api.fmtKhr(data.today_sales.khr)}</div>
      </div>

      <div class="stat-card">
        <div class="stat-label">${api.t('monthSales')} (${data.month_sales.count})</div>
        <div class="stat-usd">${api.fmtUsd(data.month_sales.usd)}</div>
        <div class="stat-khr">${api.fmtKhr(data.month_sales.khr)}</div>
      </div>

      ${isOwner && data.profit ? `
        <div class="stat-card" style="border-color:#86efac;background:#f0fdf4;">
          <div class="stat-label">${api.t('profitTitle')} (${api.t('todayProfit')} / ${api.t('monthProfit')})</div>
          <div class="stat-usd">${api.fmtUsd(data.profit.today_usd)} <span style="font-size:0.95rem;color:var(--text-muted);">/ ${api.fmtUsd(data.profit.month_usd)}</span></div>
          <div class="stat-khr">${api.fmtKhr(data.profit.today_khr)} / ${api.fmtKhr(data.profit.month_khr)}</div>
        </div>
      ` : ''}

      <div class="stat-card" style="${data.unpaid_debts.total_usd > 0 ? 'border-color:#fcd34d;background:#fffbeb;' : ''}">
        <div class="stat-label">${api.t('unpaidDebts')} (${data.unpaid_debts.count})</div>
        <div class="stat-usd">${api.fmtUsd(data.unpaid_debts.total_usd)}</div>
        <div class="stat-khr">${api.fmtKhr(data.unpaid_debts.total_khr)}</div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:16px;">
      <div class="card">
        <h3 class="card-title">${api.t('last7Days')}</h3>
        <div style="display:flex;align-items:flex-end;gap:6px;padding-top:10px;overflow-x:auto;">
          ${chartBars}
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">${api.t('topSelling')}</h3>
        ${data.top_products.length === 0 ? `<p class="pos-card-sub">${api.t('noData')}</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Product</th><th>Qty</th><th>Total</th></tr></thead>
              <tbody>
                ${data.top_products.map((p, idx) => `
                  <tr>
                    <td><b>${idx + 1}</b></td>
                    <td><b>${api.esc(api.pName(p))}</b><br><small style="color:var(--text-muted)">${api.esc(api.pAltName(p))}</small></td>
                    <td>${p.total_qty} ${api.esc(p.unit)}</td>
                    <td>${api.moneyHtml(p.total_revenue_usd)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:16px;">
      <div class="card">
        <h3 class="card-title">
          <span>⚠️ ${api.t('lowStockItems')}</span>
          <span class="pill-badge badge-warn">${data.low_stock_items.length}</span>
        </h3>
        ${data.low_stock_items.length === 0 ? `<p class="pos-card-sub">${api.t('noData')}</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Stock</th><th>Reorder</th></tr></thead>
              <tbody>
                ${data.low_stock_items.map((it) => `
                  <tr>
                    <td><b>${api.esc(api.pName(it))}</b></td>
                    <td><span class="pill-badge badge-danger">${it.sellable_stock} ${api.esc(it.unit)}</span></td>
                    <td>${it.reorder_level} ${api.esc(it.unit)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="card">
        <h3 class="card-title">
          <span>⏳ ${api.t('expiringSoon')}</span>
          <span class="pill-badge badge-danger">${data.expiring_soon_batches.length + data.expired_batches.length}</span>
        </h3>
        ${data.expired_batches.length > 0 ? `
          <div class="warning-box">
            <b>🚫 ${api.t('expiredStock')}:</b>
            ${data.expired_batches.map((b) => `${api.esc(api.pName(b))} (${api.esc(b.batch_number)}: ${b.quantity_remaining} ${api.esc(b.unit)}, exp ${api.esc(b.expiry_date)})`).join(' • ')}
          </div>
        ` : ''}
        ${data.expiring_soon_batches.length === 0 ? `<p class="pos-card-sub">${api.t('noData')}</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead>
              <tbody>
                ${data.expiring_soon_batches.map((b) => `
                  <tr>
                    <td><b>${api.esc(api.pName(b))}</b></td>
                    <td>${api.esc(b.batch_number)}</td>
                    <td><span class="pill-badge badge-warn">${api.esc(b.expiry_date)}</span></td>
                    <td>${b.quantity_remaining} ${api.esc(b.unit)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">${api.t('unpaidDebts')}</h3>
      ${data.unpaid_debts.customers.length === 0 ? `<p class="pos-card-sub">${api.t('noData')}</p>` : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Customer</th><th>Phone</th><th>Village</th><th>Balance</th></tr></thead>
            <tbody>
              ${data.unpaid_debts.customers.map((c) => `
                <tr>
                  <td><b>${api.esc(c.name)}</b></td>
                  <td>${api.esc(c.phone)}</td>
                  <td>${api.esc(c.village)}</td>
                  <td>${api.moneyHtml(c.balance_usd)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
};
