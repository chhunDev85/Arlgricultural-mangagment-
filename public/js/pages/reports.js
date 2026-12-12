window.Pages = window.Pages || {};

window.Pages.reports = async function renderReports(container) {
  const api = window.PosApi;
  const isOwner = api.user.role === 'owner';
  let period = 'monthly';

  async function loadAndDraw() {
    const data = await api.request(`/api/reports/summary?period=${period}`);

    container.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-title" style="flex-wrap:wrap;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${[['daily', 'Daily (Today)'], ['weekly', 'Weekly (7 Days)'], ['monthly', 'Monthly']].map(([p, lbl]) => `
              <button class="cat-pill ${period === p ? 'active' : ''}" data-period="${p}">${lbl}</button>
            `).join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-sm btn-secondary" href="/api/reports/export?type=sales&format=csv&period=${period}" download>📄 Sales CSV</a>
            <a class="btn btn-sm btn-primary" href="/api/reports/export?type=sales&format=xlsx&period=${period}" download>📊 Sales Excel</a>
            ${isOwner ? `<a class="btn btn-sm btn-primary" href="/api/reports/export?type=profit&format=xlsx&period=${period}" download>💰 Profit Excel</a>` : ''}
            <a class="btn btn-sm btn-secondary" href="/api/reports/export?type=stock&format=xlsx&period=${period}" download>📦 Stock Excel</a>
            <a class="btn btn-sm btn-secondary" href="/api/reports/export?type=debts&format=csv&period=${period}" download>📒 Debts CSV</a>
          </div>
        </div>

        <div class="grid-4">
          <div class="stat-card">
            <div class="stat-label">Sales (${data.sales_count})</div>
            <div class="stat-usd">${api.fmtUsd(data.total_sales_usd)}</div>
            <div class="stat-khr">${api.fmtKhr(data.total_sales_khr)}</div>
          </div>
          ${isOwner ? `
            <div class="stat-card" style="background:#f0fdf4;border-color:#86efac;">
              <div class="stat-label">Net Profit</div>
              <div class="stat-usd">${api.fmtUsd(data.total_profit_usd)}</div>
              <div class="stat-khr">${api.fmtKhr(data.total_profit_khr)}</div>
            </div>
          ` : ''}
          <div class="stat-card">
            <div class="stat-label">Stock Value (Selling)</div>
            <div class="stat-usd">${api.fmtUsd(data.stock_valuation.total_selling_value_usd)}</div>
            <div class="stat-khr">${api.fmtKhr(data.stock_valuation.total_selling_value_khr)}</div>
            ${isOwner ? `<small style="color:var(--text-muted)">Cost Value: ${api.fmtDual(data.stock_valuation.total_cost_value_usd)}</small>` : ''}
          </div>
          <div class="stat-card">
            <div class="stat-label">Open Customer Debts</div>
            <div class="stat-usd">${api.fmtUsd(data.debts.total_usd)}</div>
            <div class="stat-khr">${api.fmtKhr(data.debts.total_khr)}</div>
          </div>
        </div>

        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:14px;font-size:0.92rem;">
          <span>💵 Cash: <b>${api.fmtDual(data.payment_breakdown.cash || 0)}</b></span>
          <span>📱 ABA/QR: <b>${api.fmtDual(data.payment_breakdown.aba_qr || 0)}</b></span>
          <span>📒 Credit: <b>${api.fmtDual(data.payment_breakdown.credit || 0)}</b></span>
        </div>
      </div>

      ${isOwner ? `
        <div class="card" style="margin-bottom:16px;">
          <h3 class="card-title">💰 Profit by Product</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Qty Sold</th><th>Revenue</th><th>Cost</th><th>Profit</th></tr></thead>
              <tbody>
                ${data.profit_by_product.length === 0 ? `<tr><td colspan="5">${api.t('noData')}</td></tr>` : data.profit_by_product.map((p) => `
                  <tr>
                    <td><b>${api.esc(api.lang === 'km' ? p.product_name_km : p.product_name_en)}</b></td>
                    <td>${p.qty_sold} ${api.esc(p.unit)}</td>
                    <td>${api.moneyHtml(p.revenue_usd)}</td>
                    <td>${api.moneyHtml(p.cost_usd)}</td>
                    <td><b style="color:var(--primary);">${api.moneyHtml(p.profit_usd)}</b></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <h3 class="card-title">📦 Stock Valuation</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Product</th><th>Valid Qty</th><th>Expired Qty</th>${isOwner ? '<th>Cost Value</th>' : ''}<th>Selling Value</th></tr>
            </thead>
            <tbody>
              ${data.stock_valuation.items.map((it) => `
                <tr>
                  <td><b>${api.esc(api.pName(it))}</b></td>
                  <td>${it.sellable_qty} ${api.esc(it.unit)}</td>
                  <td>${it.expired_qty > 0 ? `<span class="pill-badge badge-danger">${it.expired_qty}</span>` : '0'}</td>
                  ${isOwner ? `<td>${api.moneyHtml(it.cost_value_usd)}</td>` : ''}
                  <td>${api.moneyHtml(it.selling_value_usd)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-period]').forEach((b) =>
      b.addEventListener('click', () => {
        period = b.dataset.period;
        loadAndDraw();
      })
    );
  }

  await loadAndDraw();
};
