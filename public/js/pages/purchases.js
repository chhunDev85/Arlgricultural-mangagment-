window.Pages = window.Pages || {};

window.Pages.purchases = async function renderPurchases(container) {
  const api = window.PosApi;
  if (api.user.role !== 'owner') {
    container.innerHTML = `<div class="card"><p>Owner access required.</p></div>`;
    return;
  }

  let [purchasesRes, productsRes, suppliersRes] = await Promise.all([
    api.request('/api/purchases'),
    api.request('/api/products'),
    api.request('/api/suppliers'),
  ]);

  let purchaseItems = [{ product_id: productsRes.products[0]?.id || '', batch_number: '', expiry_date: '', quantity: 1, unit_cost_usd: '' }];

  function openNewSupplierModal() {
    api.openModal(`
      <div class="modal-head"><h3>+ New Supplier</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
      <form id="sup-form">
        <div class="field"><label>Supplier Name *</label><input class="input" name="name" required /></div>
        <div class="field"><label>Phone</label><input class="input" name="phone" /></div>
        <div class="field"><label>Address</label><input class="input" name="address" /></div>
        <button class="btn btn-primary" type="submit">${api.t('save')}</button>
      </form>
    `);
    document.getElementById('sup-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        const res = await api.request('/api/suppliers', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries())),
        });
        suppliersRes.suppliers.push(res.supplier);
        api.closeModal();
        api.toast('Supplier added');
        draw();
      } catch (err) {
        api.toast(err.message, true);
      }
    });
  }

  function draw() {
    const products = productsRes.products;
    const suppliers = suppliersRes.suppliers;
    const todayStr = new Date().toISOString().slice(0, 10);

    container.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">
          <span>🚚 ${api.t('receiveStock')}</span>
          <button class="btn btn-sm btn-secondary" id="btn-add-supplier">+ New Supplier</button>
        </div>
        <form id="purchase-form">
          <div class="form-grid">
            <div class="field">
              <label>Supplier</label>
              <select class="input" name="supplier_id">
                <option value="">-- Select Supplier --</option>
                ${suppliers.map((s) => `<option value="${s.id}">${api.esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Invoice #</label><input class="input" name="invoice_number" placeholder="INV-2026-01" /></div>
            <div class="field"><label>Purchase Date *</label><input type="date" class="input" name="purchase_date" value="${todayStr}" required /></div>
            <div class="field"><label>Notes</label><input class="input" name="notes" /></div>
          </div>

          <div style="margin-top:10px;">
            <b>Items Received</b>
            <div id="pu-items-list" style="margin-top:8px;display:flex;flex-direction:column;gap:8px;">
              ${purchaseItems.map((it, idx) => `
                <div class="form-grid" style="background:var(--surface-alt);padding:10px;border-radius:10px;border:1px solid var(--border);align-items:end;">
                  <div class="field" style="margin:0;">
                    <label>Product *</label>
                    <select class="input" data-pfield="product_id" data-idx="${idx}" required>
                      ${products.map((p) => `<option value="${p.id}" ${String(it.product_id) === String(p.id) ? 'selected' : ''}>${api.esc(api.pName(p))} (${api.esc(p.unit)})</option>`).join('')}
                    </select>
                  </div>
                  <div class="field" style="margin:0;">
                    <label>Batch # *</label>
                    <input class="input" data-pfield="batch_number" data-idx="${idx}" value="${api.esc(it.batch_number)}" required placeholder="B-2026-01" />
                  </div>
                  <div class="field" style="margin:0;">
                    <label>Expiry Date</label>
                    <input type="date" class="input" data-pfield="expiry_date" data-idx="${idx}" value="${api.esc(it.expiry_date)}" />
                  </div>
                  <div class="field" style="margin:0;">
                    <label>Qty *</label>
                    <input type="number" step="any" min="0.01" class="input" data-pfield="quantity" data-idx="${idx}" value="${it.quantity}" required />
                  </div>
                  <div class="field" style="margin:0;">
                    <label>Unit Cost ($) *</label>
                    <input type="number" step="0.01" min="0" class="input" data-pfield="unit_cost_usd" data-idx="${idx}" value="${it.unit_cost_usd}" required placeholder="0.00" />
                  </div>
                  <div>
                    ${purchaseItems.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-rem-item="${idx}">✕ Remove</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>

            <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary" id="btn-add-pu-row">+ Add Row</button>
              <button type="submit" class="btn btn-primary btn-lg">✅ Save Stock Receipt</button>
            </div>
          </div>
        </form>
      </div>

      <div class="card">
        <h3 class="card-title">Purchase History</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Invoice #</th><th>Supplier</th><th>Items</th><th>Total Cost</th><th>By</th><th>Action</th></tr></thead>
            <tbody>
              ${purchasesRes.purchases.length === 0 ? `<tr><td colspan="7">${api.t('noData')}</td></tr>` : purchasesRes.purchases.map((pu) => `
                <tr>
                  <td>${api.esc(pu.purchase_date)}</td>
                  <td><b>${api.esc(pu.invoice_number || '-')}</b></td>
                  <td>${api.esc(pu.supplier_name || '-')}</td>
                  <td>${pu.item_count}</td>
                  <td>${api.moneyHtml(pu.total_cost_usd, pu.exchange_rate)}</td>
                  <td>${api.esc(pu.received_by_name)}</td>
                  <td><button class="btn btn-sm btn-secondary" data-view-pu="${pu.id}">View</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('btn-add-supplier').addEventListener('click', openNewSupplierModal);

    container.querySelectorAll('[data-pfield]').forEach((el) => {
      el.addEventListener('input', () => {
        purchaseItems[Number(el.dataset.idx)][el.dataset.pfield] = el.value;
      });
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        purchaseItems[idx][el.dataset.pfield] = el.value;
        if (el.dataset.pfield === 'product_id') {
          const p = products.find((x) => String(x.id) === String(el.value));
          if (p && !purchaseItems[idx].unit_cost_usd) {
            purchaseItems[idx].unit_cost_usd = p.cost_price_usd;
          }
        }
      });
    });

    container.querySelectorAll('[data-rem-item]').forEach((b) =>
      b.addEventListener('click', () => {
        purchaseItems.splice(Number(b.dataset.remItem), 1);
        draw();
      })
    );

    document.getElementById('btn-add-pu-row').addEventListener('click', () => {
      purchaseItems.push({ product_id: products[0]?.id || '', batch_number: '', expiry_date: '', quantity: 1, unit_cost_usd: '' });
      draw();
    });

    document.getElementById('purchase-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        await api.request('/api/purchases', {
          method: 'POST',
          body: JSON.stringify({
            supplier_id: fd.get('supplier_id') ? Number(fd.get('supplier_id')) : null,
            invoice_number: fd.get('invoice_number'),
            purchase_date: fd.get('purchase_date'),
            notes: fd.get('notes'),
            items: purchaseItems.map((it) => ({
              product_id: Number(it.product_id),
              batch_number: it.batch_number,
              expiry_date: it.expiry_date || null,
              quantity: Number(it.quantity),
              unit_cost_usd: Number(it.unit_cost_usd),
            })),
          }),
        });
        api.toast('Stock received & cost prices updated');
        purchaseItems = [{ product_id: products[0]?.id || '', batch_number: '', expiry_date: '', quantity: 1, unit_cost_usd: '' }];
        purchasesRes = await api.request('/api/purchases');
        productsRes = await api.request('/api/products');
        draw();
      } catch (err) {
        api.toast(err.message, true);
      }
    });

    container.querySelectorAll('[data-view-pu]').forEach((b) =>
      b.addEventListener('click', async () => {
        const res = await api.request(`/api/purchases/${b.dataset.viewPu}`);
        api.openModal(`
          <div class="modal-head"><h3>Purchase #${res.purchase.id} (${api.esc(res.purchase.invoice_number || '-')})</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
          <p><b>Supplier:</b> ${api.esc(res.purchase.supplier_name || '-')} • <b>Date:</b> ${api.esc(res.purchase.purchase_date)}</p>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Batch #</th><th>Expiry</th><th>Qty</th><th>Unit Cost</th><th>Line Total</th></tr></thead>
              <tbody>
                ${res.items.map((it) => `
                  <tr>
                    <td>${api.esc(api.pName(it))}</td>
                    <td>${api.esc(it.batch_number)}</td>
                    <td>${api.esc(it.expiry_date || '-')}</td>
                    <td>${it.quantity} ${api.esc(it.unit)}</td>
                    <td>${api.moneyHtml(it.unit_cost_usd)}</td>
                    <td>${api.moneyHtml(it.line_total_usd)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `);
      })
    );
  }

  draw();
};
