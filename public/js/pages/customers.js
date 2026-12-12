window.Pages = window.Pages || {};

window.Pages.customers = async function renderCustomers(container) {
  const api = window.PosApi;
  let search = '';
  let customers = (await api.request('/api/customers')).customers;

  async function reload() {
    customers = (await api.request('/api/customers')).customers;
    draw();
  }

  function openCustomerForm(customer = null) {
    const isEdit = Boolean(customer);
    api.openModal(`
      <div class="modal-head"><h3>${isEdit ? 'Edit Customer' : api.t('addCustomer')}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
      <form id="cust-form">
        <div class="field"><label>Name *</label><input class="input" name="name" required value="${api.esc(customer?.name || '')}" /></div>
        <div class="field"><label>Phone</label><input class="input" name="phone" value="${api.esc(customer?.phone || '')}" /></div>
        <div class="field"><label>Village</label><input class="input" name="village" value="${api.esc(customer?.village || '')}" /></div>
        <div class="field"><label>Farm Size</label><input class="input" name="farm_size" placeholder="e.g. 3.5 ha" value="${api.esc(customer?.farm_size || '')}" /></div>
        <div class="field"><label>Notes</label><textarea class="input" name="notes">${api.esc(customer?.notes || '')}</textarea></div>
        <button class="btn btn-primary" type="submit">${api.t('save')}</button>
      </form>
    `);
    document.getElementById('cust-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const body = Object.fromEntries(fd.entries());
      try {
        if (isEdit) {
          await api.request(`/api/customers/${customer.id}`, { method: 'PUT', body: JSON.stringify(body) });
          api.toast('Customer updated');
        } else {
          await api.request('/api/customers', { method: 'POST', body: JSON.stringify(body) });
          api.toast('Customer added');
        }
        api.closeModal();
        await reload();
      } catch (err) {
        api.toast(err.message, true);
      }
    });
  }

  async function openCustomerDetail(id) {
    const data = await api.request(`/api/customers/${id}`);
    const openDebts = data.debts.filter((d) => d.status === 'unpaid' || d.status === 'partial');
    const totalBal = openDebts.reduce((s, d) => s + d.balance_usd, 0);

    api.openModal(`
      <div class="modal-head">
        <h3>👤 ${api.esc(data.customer.name)}</h3>
        <button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button>
      </div>
      <p style="margin-top:0;color:var(--text-muted);">
        📞 ${api.esc(data.customer.phone || '-')} • 🏘️ ${api.esc(data.customer.village || '-')} • 🌾 ${api.esc(data.customer.farm_size || '-')}
      </p>

      ${totalBal > 0 ? `
        <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:14px;margin-bottom:14px;">
          <div style="font-weight:700;margin-bottom:8px;">Unpaid Credit Balance: ${api.fmtDual(totalBal)}</div>
          <form id="debt-pay-form" class="form-grid" style="align-items:end;">
            <div class="field" style="margin:0;">
              <label>Pay Amount (USD) *</label>
              <input type="number" step="0.01" min="0.01" max="${totalBal.toFixed(2)}" class="input" name="amount_usd" value="${totalBal.toFixed(2)}" required />
            </div>
            <div class="field" style="margin:0;">
              <label>Method</label>
              <select class="input" name="payment_method">
                <option value="cash">Cash</option>
                <option value="aba_qr">ABA / QR</option>
              </select>
            </div>
            <div class="field" style="margin:0;">
              <label>Notes</label>
              <input class="input" name="notes" placeholder="Partial payment" />
            </div>
            <button class="btn btn-primary" type="submit">💵 ${api.t('payDebt')}</button>
          </form>
        </div>
      ` : '<div class="pill-badge badge-ok" style="margin-bottom:12px;">No unpaid debts</div>'}

      <h4>Purchase History (${data.sales.length})</h4>
      <div class="table-wrap" style="margin-bottom:12px;">
        <table>
          <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Total</th><th>Status</th></tr></thead>
          <tbody>
            ${data.sales.length === 0 ? `<tr><td colspan="5">${api.t('noData')}</td></tr>` : data.sales.map((s) => `
              <tr>
                <td><b>${api.esc(s.receipt_number)}</b></td>
                <td>${api.esc(s.created_at.slice(0, 10))}</td>
                <td>${api.esc(s.payment_method.toUpperCase())}</td>
                <td>${api.moneyHtml(s.total_usd, s.exchange_rate)}</td>
                <td>${api.esc(s.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <h4>Debt & Payment Records</h4>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Receipt</th><th>Original</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
          <tbody>
            ${data.debts.length === 0 ? `<tr><td colspan="5">${api.t('noData')}</td></tr>` : data.debts.map((d) => `
              <tr>
                <td>${api.esc(d.receipt_number)}</td>
                <td>${api.fmtDual(d.original_amount_usd)}</td>
                <td>${api.fmtDual(d.paid_amount_usd)}</td>
                <td><b>${api.fmtDual(d.balance_usd)}</b></td>
                <td><span class="pill-badge ${d.status === 'paid' ? 'badge-ok' : 'badge-warn'}">${api.esc(d.status)}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `);

    const payForm = document.getElementById('debt-pay-form');
    if (payForm) {
      payForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          await api.request(`/api/customers/${id}/pay-debt`, {
            method: 'POST',
            body: JSON.stringify({
              amount_usd: Number(fd.get('amount_usd')),
              payment_method: fd.get('payment_method'),
              notes: fd.get('notes'),
            }),
          });
          api.toast('Debt payment recorded');
          await reload();
          await openCustomerDetail(id);
        } catch (err) {
          api.toast(err.message, true);
        }
      });
    }
  }

  function draw() {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.village.toLowerCase().includes(q)
      );
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-title" style="flex-wrap:wrap;">
          <input class="input" id="cust-search" style="max-width:300px;" placeholder="Search customer, phone, village..." value="${api.esc(search)}" />
          <button class="btn btn-primary" id="btn-add-cust">${api.t('addCustomer')}</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Phone</th><th>Village</th><th>Farm Size</th><th>Orders</th><th>Credit Balance</th><th>Action</th></tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `<tr><td colspan="7">${api.t('noData')}</td></tr>` : list.map((c) => `
                <tr>
                  <td><b>${api.esc(c.name)}</b></td>
                  <td>${api.esc(c.phone || '-')}</td>
                  <td>${api.esc(c.village || '-')}</td>
                  <td>${api.esc(c.farm_size || '-')}</td>
                  <td>${c.total_orders}</td>
                  <td>
                    ${c.credit_balance_usd > 0
                      ? `<span class="pill-badge badge-warn">${api.fmtDual(c.credit_balance_usd)}</span>`
                      : `<span class="pill-badge badge-ok">$0.00</span>`
                    }
                  </td>
                  <td>
                    <div style="display:flex;gap:6px;">
                      <button class="btn btn-sm btn-primary" data-detail="${c.id}">History / ${api.t('payDebt')}</button>
                      ${api.user.role === 'owner' ? `<button class="btn btn-sm btn-secondary" data-edit-c="${c.id}">${api.t('edit')}</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('cust-search').addEventListener('input', (e) => {
      search = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const next = document.getElementById('cust-search');
      next.focus();
      next.setSelectionRange(pos, pos);
    });
    document.getElementById('btn-add-cust').addEventListener('click', () => openCustomerForm(null));
    container.querySelectorAll('[data-detail]').forEach((b) =>
      b.addEventListener('click', () => openCustomerDetail(Number(b.dataset.detail)))
    );
    container.querySelectorAll('[data-edit-c]').forEach((b) =>
      b.addEventListener('click', () => {
        const c = customers.find((x) => String(x.id) === b.dataset.editC);
        if (c) openCustomerForm(c);
      })
    );
  }

  draw();
};
