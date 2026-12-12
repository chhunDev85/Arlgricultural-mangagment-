window.Pages = window.Pages || {};

window.Pages.settings = async function renderSettings(container) {
  const api = window.PosApi;
  if (api.user.role !== 'owner') {
    container.innerHTML = `<div class="card"><p>Owner access required.</p></div>`;
    return;
  }

  async function loadAndDraw() {
    const [setRes, usersRes] = await Promise.all([
      api.request('/api/settings'),
      api.request('/api/users'),
    ]);
    const s = setRes.settings;
    api.settings = s;
    api.exchangeRate = Number(s.exchange_rate) || 4100;

    container.innerHTML = `
      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <h3 class="card-title">🏪 Shop Settings & Exchange Rate</h3>
          <form id="settings-form">
            <div class="field"><label>Shop Name (English)</label><input class="input" name="shop_name_en" value="${api.esc(s.shop_name_en || '')}" /></div>
            <div class="field"><label>Shop Name (Khmer ខ្មែរ)</label><input class="input" name="shop_name_km" value="${api.esc(s.shop_name_km || '')}" /></div>
            <div class="field"><label>Phone</label><input class="input" name="shop_phone" value="${api.esc(s.shop_phone || '')}" /></div>
            <div class="field"><label>Address (English)</label><input class="input" name="shop_address_en" value="${api.esc(s.shop_address_en || '')}" /></div>
            <div class="field"><label>Address (Khmer)</label><input class="input" name="shop_address_km" value="${api.esc(s.shop_address_km || '')}" /></div>
            <div class="field"><label>${api.t('exchangeRateLabel')}</label><input type="number" min="100" step="1" class="input" name="exchange_rate" value="${api.esc(s.exchange_rate || '4100')}" required /></div>
            <div class="field"><label>Receipt Footer (English)</label><textarea class="input" name="receipt_footer_en">${api.esc(s.receipt_footer_en || '')}</textarea></div>
            <div class="field"><label>Receipt Footer (Khmer)</label><textarea class="input" name="receipt_footer_km">${api.esc(s.receipt_footer_km || '')}</textarea></div>
            <div class="field">
              <label>ABA / KHQR Image (Optional Upload)</label>
              <input type="file" accept="image/*" id="qr-file-input" class="input" />
              <input type="hidden" name="aba_qr_image" id="qr-hidden-input" value="${api.esc(s.aba_qr_image || '')}" />
            </div>
            <button class="btn btn-primary btn-lg" type="submit">${api.t('save')}</button>
          </form>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px;">
          <div class="card">
            <div class="card-title">
              <span>👥 Users & Roles</span>
              <button class="btn btn-sm btn-primary" id="btn-add-user">+ Add User</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Username</th><th>Full Name</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${usersRes.users.map((u) => `
                    <tr>
                      <td><b>${api.esc(u.username)}</b></td>
                      <td>${api.esc(u.full_name)}</td>
                      <td><span class="pill-badge ${u.role === 'owner' ? 'badge-ok' : 'badge-neutral'}">${api.esc(u.role)}</span></td>
                      <td>${u.is_active ? 'Active' : 'Disabled'}</td>
                      <td><button class="btn btn-sm btn-secondary" data-edit-user="${u.id}">Edit</button></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <h3 class="card-title">💾 Database Backup & Sample Data</h3>
            <p style="font-size:0.9rem;color:var(--text-muted);margin-top:0;">
              Last automatic/manual backup: <b>${api.esc(s.last_backup_at ? s.last_backup_at.slice(0, 19).replace('T', ' ') : 'Pending')}</b>
            </p>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;">
              <button class="btn btn-primary" id="btn-backup-now">💾 ${api.t('backupNow')}</button>
              ${setRes.sample_product_count > 0
                ? `<button class="btn btn-danger" id="btn-delete-sample">🗑️ ${api.t('deleteSampleBtn')} (${setRes.sample_product_count})</button>`
                : `<button class="btn btn-secondary" id="btn-seed-sample">🌱 ${api.t('seedSampleBtn')}</button>`
              }
            </div>
            ${setRes.backups.length > 0 ? `
              <div style="font-size:0.85rem;color:var(--text-muted);">
                <b>Recent Backups (backups/):</b><br>
                ${setRes.backups.map((b) => `<div>• ${api.esc(b)}</div>`).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    document.getElementById('qr-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('qr-hidden-input').value = reader.result;
        api.toast('QR image loaded - click Save to store');
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('settings-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        await api.request('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(Object.fromEntries(fd.entries())),
        });
        api.toast('Settings saved');
        await loadAndDraw();
      } catch (err) {
        api.toast(err.message, true);
      }
    });

    document.getElementById('btn-backup-now').addEventListener('click', async () => {
      try {
        const res = await api.request('/api/settings/backup', { method: 'POST' });
        api.toast(`Backup saved: ${res.backup_file}`);
        await loadAndDraw();
      } catch (err) {
        api.toast(err.message, true);
      }
    });

    const delSampleBtn = document.getElementById('btn-delete-sample');
    if (delSampleBtn) {
      delSampleBtn.addEventListener('click', async () => {
        if (!confirm('Delete all 15 sample products, sample suppliers, sample customers, and demo sales?')) return;
        try {
          await api.request('/api/settings/delete-sample', { method: 'POST' });
          api.toast('All sample data deleted');
          await loadAndDraw();
        } catch (err) {
          api.toast(err.message, true);
        }
      });
    }

    const seedSampleBtn = document.getElementById('btn-seed-sample');
    if (seedSampleBtn) {
      seedSampleBtn.addEventListener('click', async () => {
        try {
          await api.request('/api/settings/seed-sample', { method: 'POST' });
          api.toast('Sample data loaded');
          await loadAndDraw();
        } catch (err) {
          api.toast(err.message, true);
        }
      });
    }

    document.getElementById('btn-add-user').addEventListener('click', () => {
      api.openModal(`
        <div class="modal-head"><h3>+ Add User</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
        <form id="user-form">
          <div class="field"><label>Username *</label><input class="input" name="username" required /></div>
          <div class="field"><label>Full Name *</label><input class="input" name="full_name" required /></div>
          <div class="field"><label>Role *</label><select class="input" name="role"><option value="cashier">Cashier</option><option value="owner">Owner</option></select></div>
          <div class="field"><label>Password (min 4 chars) *</label><input type="password" class="input" name="password" required minlength="4" /></div>
          <button class="btn btn-primary" type="submit">${api.t('save')}</button>
        </form>
      `);
      document.getElementById('user-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          await api.request('/api/users', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
          api.toast('User created');
          api.closeModal();
          await loadAndDraw();
        } catch (err) {
          api.toast(err.message, true);
        }
      });
    });

    container.querySelectorAll('[data-edit-user]').forEach((b) =>
      b.addEventListener('click', () => {
        const u = usersRes.users.find((x) => String(x.id) === b.dataset.editUser);
        if (!u) return;
        api.openModal(`
          <div class="modal-head"><h3>Edit User: ${api.esc(u.username)}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
          <form id="edit-user-form">
            <div class="field"><label>Full Name *</label><input class="input" name="full_name" required value="${api.esc(u.full_name)}" /></div>
            <div class="field"><label>Role</label><select class="input" name="role"><option value="cashier" ${u.role === 'cashier' ? 'selected' : ''}>Cashier</option><option value="owner" ${u.role === 'owner' ? 'selected' : ''}>Owner</option></select></div>
            <div class="field"><label>Status</label><select class="input" name="is_active"><option value="1" ${u.is_active ? 'selected' : ''}>Active</option><option value="0" ${!u.is_active ? 'selected' : ''}>Disabled</option></select></div>
            <div class="field"><label>New Password (leave blank to keep)</label><input type="password" class="input" name="password" minlength="4" /></div>
            <button class="btn btn-primary" type="submit">${api.t('save')}</button>
          </form>
        `);
        document.getElementById('edit-user-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          try {
            await api.request(`/api/users/${u.id}`, {
              method: 'PUT',
              body: JSON.stringify({
                full_name: fd.get('full_name'),
                role: fd.get('role'),
                is_active: fd.get('is_active') === '1',
                password: fd.get('password') || undefined,
              }),
            });
            api.toast('User updated');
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
