(function () {
  const api = window.PosApi;
  let currentTab = 'pos';

  window.showReceiptModal = function showReceiptModal(data) {
    const { sale, items, settings } = data;
    const restrictedItems = items.filter((it) => it.is_restricted);
    const receiptText = [
      `${settings.shop_name_km || ''} / ${settings.shop_name_en || ''}`,
      `Tel: ${settings.shop_phone || ''}`,
      `Receipt: ${sale.receipt_number}`,
      `Date: ${sale.created_at.slice(0, 19).replace('T', ' ')}`,
      `Cashier: ${sale.cashier_name || ''}`,
      `Customer/Buyer: ${sale.customer_name || sale.buyer_name || 'Walk-in'} ${sale.buyer_phone ? `(${sale.buyer_phone})` : ''}`,
      '----------------------------------------',
      ...items.map(
        (it) =>
          `${it.product_name_en} (${it.product_name_km})\n  ${it.quantity} ${it.unit} x $${Number(it.unit_price_usd).toFixed(2)} = $${Number(it.line_total_usd).toFixed(2)} (${api.toKhr(it.line_total_usd, sale.exchange_rate).toLocaleString()} KHR)`
      ),
      '----------------------------------------',
      `Total: $${Number(sale.total_usd).toFixed(2)} / ${Number(sale.total_khr).toLocaleString()} KHR`,
      `Payment: ${sale.payment_method.toUpperCase()}`,
      ...(restrictedItems.length > 0
        ? [
            '*** AGRICULTURAL CHEMICAL SAFETY ***',
            ...restrictedItems.map(
              (r) =>
                `- ${r.product_name_en} | Active: ${r.active_ingredient || '-'} | Reg: ${r.registration_number || '-'}\n  Notes: ${r.safe_use_notes_en || ''} / ${r.safe_use_notes_km || ''}`
            ),
          ]
        : []),
      settings.receipt_footer_en || '',
      settings.receipt_footer_km || '',
    ].join('\n');

    api.openModal(`
      <div class="modal-head no-print">
        <h3>🧾 ${api.esc(sale.receipt_number)}</h3>
        <button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button>
      </div>
      <div id="receipt-print-area" class="receipt-paper">
        <div class="receipt-center">
          <div style="font-weight:700;font-size:1.08rem;">${api.esc(settings.shop_name_km || '')}</div>
          <div style="font-weight:700;">${api.esc(settings.shop_name_en || '')}</div>
          <div style="font-size:0.82rem;color:#475569;">${api.esc(settings.shop_address_km || '')}</div>
          <div style="font-size:0.82rem;color:#475569;">Tel: ${api.esc(settings.shop_phone || '')}</div>
        </div>
        <hr style="border:none;border-top:1px dashed #94a3b8;margin:10px 0;" />
        <div style="font-size:0.84rem;">
          <div><b>Receipt #:</b> ${api.esc(sale.receipt_number)}</div>
          <div><b>Date:</b> ${api.esc(sale.created_at.slice(0, 19).replace('T', ' '))}</div>
          <div><b>Cashier:</b> ${api.esc(sale.cashier_name || '')}</div>
          <div><b>Buyer:</b> ${api.esc(sale.customer_name || sale.buyer_name || 'Walk-in')} ${sale.buyer_phone ? `(${api.esc(sale.buyer_phone)})` : ''}</div>
          <div><b>Status:</b> ${api.esc(sale.status.toUpperCase())}</div>
        </div>
        <hr style="border:none;border-top:1px dashed #94a3b8;margin:10px 0;" />
        <table style="font-size:0.84rem;">
          <thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead>
          <tbody>
            ${items.map((it) => `
              <tr>
                <td>
                  <b>${api.esc(it.product_name_km)}</b><br>
                  <small>${api.esc(it.product_name_en)} (${api.esc(it.batch_number)})</small>
                </td>
                <td>${it.quantity} ${api.esc(it.unit)}</td>
                <td>$${Number(it.line_total_usd).toFixed(2)}<br><small>${api.toKhr(it.line_total_usd, sale.exchange_rate).toLocaleString()} ៛</small></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <hr style="border:none;border-top:1px dashed #94a3b8;margin:10px 0;" />
        <div style="font-size:0.92rem;">
          <div style="display:flex;justify-content:space-between;"><span>Subtotal:</span><span>${api.fmtDual(sale.subtotal_usd, sale.exchange_rate)}</span></div>
          ${sale.discount_usd > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount:</span><span>-${api.fmtDual(sale.discount_usd, sale.exchange_rate)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;font-weight:700;font-size:1.05rem;margin-top:4px;">
            <span>TOTAL:</span>
            <span>$${Number(sale.total_usd).toFixed(2)} / ${Number(sale.total_khr).toLocaleString()} ៛</span>
          </div>
          <div style="display:flex;justify-content:space-between;margin-top:4px;">
            <span>Payment (${api.esc(sale.payment_method.toUpperCase())}):</span>
            <span>${api.fmtDual(sale.paid_usd, sale.exchange_rate)}</span>
          </div>
          ${sale.change_usd > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Change:</span><span>${api.fmtDual(sale.change_usd, sale.exchange_rate)}</span></div>` : ''}
        </div>
        ${restrictedItems.length > 0 ? `
          <div style="margin-top:10px;padding:8px;border:1px solid #ef4444;border-radius:8px;background:#fef2f2;font-size:0.8rem;">
            <b>☠️ សារធាតុពុល / POISONOUS CHEMICALS - SAFE USE:</b>
            ${restrictedItems.map((r) => `
              <div style="margin-top:4px;">
                <b>${api.esc(r.product_name_en)}</b>
                ${r.active_ingredient ? ` • Active: ${api.esc(r.active_ingredient)}` : ''}
                ${r.registration_number ? ` • Reg: ${api.esc(r.registration_number)}` : ''}
                ${r.safe_use_notes_km ? `<div>${api.esc(r.safe_use_notes_km)}</div>` : ''}
                ${r.safe_use_notes_en ? `<div>${api.esc(r.safe_use_notes_en)}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div class="receipt-center" style="margin-top:12px;font-size:0.8rem;color:#475569;">
          <div>${api.esc(settings.receipt_footer_km || '')}</div>
          <div>${api.esc(settings.receipt_footer_en || '')}</div>
        </div>
      </div>
      <div class="no-print" style="display:flex;gap:10px;justify-content:center;margin-top:14px;flex-wrap:wrap;">
        <button class="btn btn-primary" onclick="window.print()">🖨️ ${api.t('printReceipt')}</button>
        <button class="btn btn-secondary" id="btn-dl-receipt">💾 ${api.t('saveReceipt')}</button>
      </div>
    `);

    document.getElementById('btn-dl-receipt').addEventListener('click', () => {
      const blob = new Blob(['\uFEFF' + receiptText], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${sale.receipt_number}.txt`;
      a.click();
    });
  };

  function getNavItems() {
    const isOwner = api.user.role === 'owner';
    const items = [
      { id: 'pos', icon: '🛒', label: api.t('navPos') },
      { id: 'dashboard', icon: '📊', label: api.t('navDashboard') },
      { id: 'products', icon: '🧪', label: api.t('navProducts') },
      { id: 'stock', icon: '📦', label: api.t('navStock') },
    ];
    if (isOwner) items.push({ id: 'purchases', icon: '🚚', label: api.t('navPurchases') });
    items.push({ id: 'customers', icon: '👥', label: api.t('navCustomers') });
    items.push({ id: 'reports', icon: '📈', label: api.t('navReports') });
    if (isOwner) items.push({ id: 'settings', icon: '⚙️', label: api.t('navSettings') });
    return items;
  }

  function renderLogin() {
    document.getElementById('app').innerHTML = `
      <div class="login-wrap">
        <div class="login-card">
          <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
            <button class="lang-btn" id="login-lang-btn">${api.lang === 'km' ? '🇺🇸 English' : '🇰🇭 ខ្មែរ'}</button>
          </div>
          <div class="login-brand">
            <div class="brand-icon">🌱</div>
            <div>
              <h2 style="margin:0;">${api.t('appName')}</h2>
              <div style="color:var(--text-muted);font-size:0.9rem;">${api.t('appSub')}</div>
            </div>
          </div>
          <h3 style="margin:0 0 14px;">${api.t('loginTitle')}</h3>
          <form id="login-form">
            <div class="field">
              <label>${api.t('username')}</label>
              <input class="input" name="username" id="login-user" required autofocus />
            </div>
            <div class="field">
              <label>${api.t('password')}</label>
              <input type="password" class="input" name="password" id="login-pass" required />
            </div>
            <button class="btn btn-primary btn-lg" style="width:100%;margin-top:8px;" type="submit">${api.t('loginBtn')}</button>
          </form>
          <div class="demo-hint">
            <b>Default Accounts:</b><br>
            Owner: <code>owner</code> / <code>owner123</code> &nbsp;
            <button type="button" class="btn btn-sm btn-secondary" id="fill-owner" style="min-height:28px;padding:2px 8px;">Fill</button><br>
            Cashier: <code>cashier</code> / <code>cashier123</code> &nbsp;
            <button type="button" class="btn btn-sm btn-secondary" id="fill-cashier" style="min-height:28px;padding:2px 8px;margin-top:4px;">Fill</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('login-lang-btn').addEventListener('click', () => {
      api.setLang(api.lang === 'km' ? 'en' : 'km');
      renderLogin();
    });
    document.getElementById('fill-owner').addEventListener('click', () => {
      document.getElementById('login-user').value = 'owner';
      document.getElementById('login-pass').value = 'owner123';
    });
    document.getElementById('fill-cashier').addEventListener('click', () => {
      document.getElementById('login-user').value = 'cashier';
      document.getElementById('login-pass').value = 'cashier123';
    });
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.request('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            username: document.getElementById('login-user').value,
            password: document.getElementById('login-pass').value,
          }),
        });
        api.user = res.user;
        await bootMainApp();
      } catch (err) {
        api.toast(err.message, true);
      }
    });
  }

  async function renderPage() {
    const pageEl = document.getElementById('page-content');
    pageEl.innerHTML = '<div class="card">Loading...</div>';
    try {
      const fn = window.Pages[currentTab] || window.Pages.pos;
      await fn(pageEl);
    } catch (err) {
      pageEl.innerHTML = `<div class="card"><div class="warning-box">${api.esc(err.message)}</div></div>`;
    }
  }

  function renderShell() {
    const navItems = getNavItems();
    if (!navItems.some((n) => n.id === currentTab)) currentTab = 'pos';
    const activeItem = navItems.find((n) => n.id === currentTab);
    const shopName = api.lang === 'km'
      ? (api.settings.shop_name_km || api.t('appName'))
      : (api.settings.shop_name_en || api.t('appName'));

    const bottomIds = ['pos', 'dashboard', 'products', 'customers'];
    const bottomNavItems = bottomIds
      .map((id) => navItems.find((n) => n.id === id))
      .filter(Boolean);

    document.getElementById('app').innerHTML = `
      <div class="shell">
        <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
        <aside class="sidebar" id="sidebar">
          <div class="sidebar-brand">
            <div class="brand-icon" style="width:40px;height:40px;font-size:1.2rem;">🌱</div>
            <div style="flex:1;min-width:0;">
              <h1>${api.esc(shopName)}</h1>
              <small>${api.esc(api.user.full_name)}</small>
            </div>
            <button class="btn btn-sm mobile-close-btn" id="btn-close-menu" aria-label="Close menu">✕</button>
          </div>
          <nav class="nav-list">
            ${navItems.map((n) => `
              <button class="nav-btn ${n.id === currentTab ? 'active' : ''}" data-tab="${n.id}">
                <span>${n.icon}</span><span>${api.esc(n.label)}</span>
              </button>
            `).join('')}
          </nav>
          <button class="nav-btn" id="btn-logout" style="margin-top:12px;color:#fecaca;">🚪 ${api.t('logout')}</button>
        </aside>

        <div class="main-col">
          <header class="topbar">
            <div class="topbar-left">
              <button class="btn btn-secondary btn-sm mobile-menu-btn" id="btn-menu" aria-label="Open menu">☰</button>
              <h2 class="topbar-title">${activeItem ? `${activeItem.icon} ${api.esc(activeItem.label)}` : ''}</h2>
            </div>
            <div class="topbar-right">
              <span class="pill-badge badge-neutral role-pill">${api.user.role === 'owner' ? `👑 ${api.t('owner')}` : `🧾 ${api.t('cashier')}`}</span>
              <button class="lang-btn" id="btn-lang">${api.lang === 'km' ? '🇺🇸 EN' : '🇰🇭 ខ្មែរ'}</button>
            </div>
          </header>
          <main class="content" id="page-content"></main>
        </div>

        <nav class="mobile-bottom-nav" aria-label="Quick navigation">
          ${bottomNavItems.map((n) => `
            <button class="bottom-nav-btn ${n.id === currentTab ? 'active' : ''}" data-tab="${n.id}">
              <span class="bottom-nav-icon">${n.icon}</span>
              <span class="bottom-nav-label">${api.esc(n.label)}</span>
            </button>
          `).join('')}
          <button class="bottom-nav-btn" id="btn-bottom-more">
            <span class="bottom-nav-icon">☰</span>
            <span class="bottom-nav-label">${api.lang === 'km' ? 'ផ្សេងទៀត' : 'More'}</span>
          </button>
        </nav>
      </div>
    `;

    const toggleDrawer = (open) => {
      const sb = document.getElementById('sidebar');
      const bd = document.getElementById('sidebar-backdrop');
      if (open === undefined) {
        sb.classList.toggle('open');
        bd.classList.toggle('open');
      } else {
        sb.classList.toggle('open', open);
        bd.classList.toggle('open', open);
      }
    };

    document.getElementById('btn-menu').addEventListener('click', () => toggleDrawer());
    document.getElementById('btn-close-menu').addEventListener('click', () => toggleDrawer(false));
    document.getElementById('sidebar-backdrop').addEventListener('click', () => toggleDrawer(false));
    document.getElementById('btn-bottom-more').addEventListener('click', () => toggleDrawer(true));

    document.querySelectorAll('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        currentTab = btn.dataset.tab;
        renderShell();
        renderPage();
      })
    );

    document.getElementById('btn-lang').addEventListener('click', () => {
      api.setLang(api.lang === 'km' ? 'en' : 'km');
      renderShell();
      renderPage();
    });

    document.getElementById('btn-logout').addEventListener('click', async () => {
      await api.request('/api/auth/logout', { method: 'POST' });
      api.user = null;
      renderLogin();
    });
  }

  async function bootMainApp() {
    const setRes = await api.request('/api/settings');
    api.settings = setRes.settings;
    api.exchangeRate = Number(setRes.settings.exchange_rate) || 4100;
    renderShell();
    await renderPage();
  }

  async function init() {
    api.setLang(api.lang);
    try {
      const me = await api.request('/api/auth/me');
      api.user = me.user;
      await bootMainApp();
    } catch {
      renderLogin();
    }
  }

  init();
})();
