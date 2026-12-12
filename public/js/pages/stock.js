window.Pages = window.Pages || {};

window.Pages.stock = async function renderStock(container) {
  const api = window.PosApi;
  const isOwner = api.user.role === 'owner';
  let statusFilter = 'active';

  async function loadAndDraw() {
    const [batchRes, movRes] = await Promise.all([
      api.request(`/api/stock/batches?status=${encodeURIComponent(statusFilter)}`),
      api.request('/api/stock/movements?limit=60'),
    ]);

    container.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-title" style="flex-wrap:wrap;">
          <span>📦 Stock Batches (FEFO: Oldest Expiry Sold First)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${[
              ['active', 'Active Stock'],
              ['near_expiry', 'Expiring <= 60d'],
              ['expired', 'Expired (Blocked)'],
              ['all', 'All Batches'],
            ].map(([val, lbl]) => `
              <button class="cat-pill ${statusFilter === val ? 'active' : ''}" data-st="${val}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Batch #</th>
                <th>Expiry Date</th>
                <th>Remaining / Received</th>
                <th>Status</th>
                ${isOwner ? '<th>Adjust</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${batchRes.batches.length === 0 ? `<tr><td colspan="6">${api.t('noData')}</td></tr>` : batchRes.batches.map((b) => {
                const badgeClass = b.expiry_status === 'expired'
                  ? 'badge-danger'
                  : b.expiry_status === 'near_expiry'
                    ? 'badge-warn'
                    : b.expiry_status === 'empty'
                      ? 'badge-neutral'
                      : 'badge-ok';
                return `
                  <tr>
                    <td><b>${api.esc(api.pName(b))}</b><br><small style="color:var(--text-muted)">${api.esc(api.pAltName(b))}</small></td>
                    <td><b>${api.esc(b.batch_number)}</b></td>
                    <td>${b.expiry_date ? api.esc(b.expiry_date) : 'No Expiry'}</td>
                    <td><b>${b.quantity_remaining}</b> / ${b.quantity_received} ${api.esc(b.unit)}</td>
                    <td><span class="pill-badge ${badgeClass}">${api.esc(b.expiry_status.toUpperCase())}</span></td>
                    ${isOwner ? `<td><button class="btn btn-sm btn-secondary" data-adj="${b.id}" data-name="${api.esc(api.pName(b))} (${api.esc(b.batch_number)})">Adjust</button></td>` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">📋 Stock Movements Audit Log</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th>Product</th><th>Batch</th><th>Type</th><th>Change</th><th>Before → After</th><th>By</th><th>Notes</th></tr>
            </thead>
            <tbody>
              ${movRes.movements.length === 0 ? `<tr><td colspan="8">${api.t('noData')}</td></tr>` : movRes.movements.map((m) => `
                <tr>
                  <td>${api.esc(m.created_at.slice(0, 16).replace('T', ' '))}</td>
                  <td><b>${api.esc(api.lang === 'km' ? m.product_name_km : m.product_name_en)}</b></td>
                  <td>${api.esc(m.batch_number || '-')}</td>
                  <td><span class="pill-badge badge-neutral">${api.esc(m.movement_type)}</span></td>
                  <td style="font-weight:700;color:${m.quantity_change >= 0 ? 'var(--primary)' : 'var(--danger)'};">
                    ${m.quantity_change > 0 ? `+${m.quantity_change}` : m.quantity_change} ${api.esc(m.unit)}
                  </td>
                  <td>${m.quantity_before} → <b>${m.quantity_after}</b></td>
                  <td>${api.esc(m.full_name)}</td>
                  <td>${api.esc(m.notes)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-st]').forEach((b) =>
      b.addEventListener('click', () => {
        statusFilter = b.dataset.st;
        loadAndDraw();
      })
    );

    container.querySelectorAll('[data-adj]').forEach((b) =>
      b.addEventListener('click', () => {
        api.openModal(`
          <div class="modal-head"><h3>Adjust Batch: ${api.esc(b.dataset.name)}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
          <form id="adj-form">
            <div class="field"><label>Quantity Change (+ add, - remove)</label><input type="number" step="any" class="input" name="quantity_change" required placeholder="e.g. -2 or 5" /></div>
            <div class="field"><label>Reason / Notes</label><input class="input" name="notes" required placeholder="Damaged / Stock count correction" /></div>
            <button class="btn btn-primary" type="submit">${api.t('save')}</button>
          </form>
        `);
        document.getElementById('adj-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          try {
            await api.request('/api/stock/adjust', {
              method: 'POST',
              body: JSON.stringify({
                batch_id: Number(b.dataset.adj),
                quantity_change: Number(fd.get('quantity_change')),
                notes: fd.get('notes'),
              }),
            });
            api.toast('Stock adjusted');
            api.closeModal();
            await loadAndDraw();
          } catch (err) {
            api.toast(err.message, true);
          }
        });
      })
    );
  }

  await loadAndDraw();
};
