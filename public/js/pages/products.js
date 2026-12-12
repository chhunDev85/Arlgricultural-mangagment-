window.Pages = window.Pages || {};

window.Pages.products = async function renderProducts(container) {
  const api = window.PosApi;
  const isOwner = api.user.role === 'owner';

  let searchTerm = '';
  let catFilter = '';

  const [prodRes, catRes, supRes] = await Promise.all([
    api.request('/api/products'),
    api.request('/api/categories'),
    api.request('/api/suppliers'),
  ]);

  let products = prodRes.products;
  const categories = catRes.categories;
  const suppliers = supRes.suppliers;

  async function reload() {
    const r = await api.request('/api/products');
    products = r.products;
    draw();
  }

  function openProductForm(product = null) {
    const isEdit = Boolean(product);
    api.openModal(`
      <div class="modal-head">
        <h3>${isEdit ? 'Edit Product' : api.t('addProduct')}</h3>
        <button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button>
      </div>
      <form id="product-form">
        <div class="form-grid">
          <div class="field"><label>Name (English) *</label><input class="input" name="name_en" required value="${api.esc(product?.name_en || '')}" /></div>
          <div class="field"><label>Name (Khmer ខ្មែរ) *</label><input class="input" name="name_km" required value="${api.esc(product?.name_km || '')}" /></div>
          <div class="field">
            <label>Category *</label>
            <select class="input" name="category_id" required>
              ${categories.map((c) => `<option value="${c.id}" ${product?.category_id === c.id ? 'selected' : ''}>${api.esc(c.name_en)} / ${api.esc(c.name_km)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Supplier</label>
            <select class="input" name="supplier_id">
              <option value="">-- None --</option>
              ${suppliers.map((s) => `<option value="${s.id}" ${product?.supplier_id === s.id ? 'selected' : ''}>${api.esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Unit *</label>
            <select class="input" name="unit" required>
              ${['bottle', 'bag', 'kg', 'litre', 'box'].map((u) => `<option value="${u}" ${product?.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Barcode</label><input class="input" name="barcode" value="${api.esc(product?.barcode || '')}" /></div>
          <div class="field"><label>Cost Price (USD) *</label><input type="number" step="0.01" min="0" class="input" name="cost_price_usd" required value="${product?.cost_price_usd ?? ''}" /></div>
          <div class="field"><label>Selling Price (USD) *</label><input type="number" step="0.01" min="0" class="input" name="selling_price_usd" required value="${product?.selling_price_usd ?? ''}" /></div>
          <div class="field"><label>Reorder Level *</label><input type="number" step="1" min="0" class="input" name="reorder_level" required value="${product?.reorder_level ?? 5}" /></div>
        </div>

        ${!isEdit ? `
          <div class="form-grid" style="background:var(--surface-alt);padding:10px;border-radius:10px;margin:8px 0;">
            <div class="field"><label>Initial Stock Qty</label><input type="number" step="any" min="0" class="input" name="initial_stock" value="0" /></div>
            <div class="field"><label>Initial Batch #</label><input class="input" name="initial_batch_number" placeholder="BATCH-01" /></div>
            <div class="field"><label>Initial Expiry Date</label><input type="date" class="input" name="initial_expiry_date" /></div>
          </div>
        ` : ''}

        <div style="background:#fef2f2;border:1px solid #fecaca;padding:12px;border-radius:12px;margin:10px 0;">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;color:#991b1b;margin-bottom:8px;">
            <input type="checkbox" name="is_restricted" ${product?.is_restricted ? 'checked' : ''} style="width:20px;height:20px;" />
            ☠️ Restricted Chemical / Pesticide (Show poison warning & log buyers)
          </label>
          <div class="form-grid">
            <div class="field"><label>Active Ingredient</label><input class="input" name="active_ingredient" value="${api.esc(product?.active_ingredient || '')}" /></div>
            <div class="field"><label>Registration Number</label><input class="input" name="registration_number" value="${api.esc(product?.registration_number || '')}" /></div>
            <div class="field"><label>Safe-Use Notes (EN)</label><textarea class="input" name="safe_use_notes_en">${api.esc(product?.safe_use_notes_en || '')}</textarea></div>
            <div class="field"><label>Safe-Use Notes (KM)</label><textarea class="input" name="safe_use_notes_km">${api.esc(product?.safe_use_notes_km || '')}</textarea></div>
          </div>
        </div>

        <button class="btn btn-primary btn-lg" type="submit">${api.t('save')}</button>
      </form>
    `);

    document.getElementById('product-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const body = Object.fromEntries(fd.entries());
      body.is_restricted = fd.get('is_restricted') === 'on' ? 1 : 0;
      if (!body.supplier_id) body.supplier_id = null;
      try {
        if (isEdit) {
          await api.request(`/api/products/${product.id}`, { method: 'PUT', body: JSON.stringify(body) });
          api.toast('Product updated');
        } else {
          await api.request('/api/products', { method: 'POST', body: JSON.stringify(body) });
          api.toast('Product created');
        }
        api.closeModal();
        await reload();
      } catch (err) {
        api.toast(err.message, true);
      }
    });
  }

  function draw() {
    const q = searchTerm.trim().toLowerCase();
    const list = products.filter((p) => {
      if (catFilter && String(p.category_id) !== String(catFilter)) return false;
      if (!q) return true;
      return (
        p.name_en.toLowerCase().includes(q) ||
        p.name_km.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-title" style="flex-wrap:wrap;">
          <div style="display:flex;gap:10px;flex-wrap:wrap;flex:1;">
            <input class="input" id="prod-search" style="max-width:280px;" placeholder="Search name or barcode..." value="${api.esc(searchTerm)}" />
            <select class="input" id="prod-cat" style="max-width:220px;">
              <option value="">${api.t('allCategories')}</option>
              ${categories.map((c) => `<option value="${c.id}" ${String(catFilter) === String(c.id) ? 'selected' : ''}>${api.esc(api.lang === 'km' ? c.name_km : c.name_en)}</option>`).join('')}
            </select>
          </div>
          ${isOwner ? `<button class="btn btn-primary" id="btn-add-prod">${api.t('addProduct')}</button>` : ''}
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Unit</th>
                ${isOwner ? '<th>Cost</th>' : ''}
                <th>Selling Price</th>
                <th>Valid Stock</th>
                <th>Safety</th>
                ${isOwner ? '<th>Actions</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `<tr><td colspan="8">${api.t('noData')}</td></tr>` : list.map((p) => `
                <tr>
                  <td>
                    <b>${api.esc(api.pName(p))}</b><br>
                    <small style="color:var(--text-muted)">${api.esc(api.pAltName(p))} ${p.barcode ? `• ${api.esc(p.barcode)}` : ''}</small>
                  </td>
                  <td>${api.esc(api.lang === 'km' ? p.category_name_km : p.category_name_en)}</td>
                  <td>${api.esc(p.unit)}</td>
                  ${isOwner ? `<td>${api.moneyHtml(p.cost_price_usd)}</td>` : ''}
                  <td>${api.moneyHtml(p.selling_price_usd)}</td>
                  <td>
                    <span class="pill-badge ${p.sellable_stock <= p.reorder_level ? 'badge-warn' : 'badge-ok'}">${p.sellable_stock} ${api.esc(p.unit)}</span>
                    ${p.expired_stock > 0 ? `<br><span class="pill-badge badge-danger" style="margin-top:4px;">Exp: ${p.expired_stock}</span>` : ''}
                  </td>
                  <td>
                    ${p.is_restricted ? `<span class="poison-tag">☠️ Restricted</span><br><small>${api.esc(p.active_ingredient)}</small>` : '<span class="pill-badge badge-neutral">Standard</span>'}
                  </td>
                  ${isOwner ? `
                    <td>
                      <div style="display:flex;gap:6px;">
                        <button class="btn btn-sm btn-secondary" data-edit="${p.id}">${api.t('edit')}</button>
                        <button class="btn btn-sm btn-danger" data-del="${p.id}">${api.t('delete')}</button>
                      </div>
                    </td>
                  ` : ''}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('prod-search').addEventListener('input', (e) => {
      searchTerm = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const next = document.getElementById('prod-search');
      next.focus();
      next.setSelectionRange(pos, pos);
    });
    document.getElementById('prod-cat').addEventListener('change', (e) => {
      catFilter = e.target.value;
      draw();
    });

    const addBtn = document.getElementById('btn-add-prod');
    if (addBtn) addBtn.addEventListener('click', () => openProductForm(null));

    container.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = products.find((x) => String(x.id) === b.dataset.edit);
        if (p) openProductForm(p);
      })
    );

    container.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Delete this product?')) return;
        try {
          await api.request(`/api/products/${b.dataset.del}`, { method: 'DELETE' });
          api.toast('Product removed');
          await reload();
        } catch (err) {
          api.toast(err.message, true);
        }
      })
    );
  }

  draw();
};
