window.Pages = window.Pages || {};

window.PosState = window.PosState || {
  cart: [],
  customerId: '',
  buyerName: '',
  buyerPhone: '',
  discountUsd: 0,
  paymentMethod: 'cash',
  paidUsd: '',
  search: '',
  categoryId: '',
};

window.Pages.pos = async function renderPos(container) {
  const api = window.PosApi;
  const st = window.PosState;

  const [prodRes, catRes, custRes] = await Promise.all([
    api.request('/api/products'),
    api.request('/api/categories'),
    api.request('/api/customers'),
  ]);

  const products = prodRes.products;
  const categories = catRes.categories;
  const customers = custRes.customers;

  function filteredProducts() {
    const q = st.search.trim().toLowerCase();
    return products.filter((p) => {
      if (st.categoryId && String(p.category_id) !== String(st.categoryId)) return false;
      if (!q) return true;
      return (
        p.name_en.toLowerCase().includes(q) ||
        p.name_km.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.active_ingredient && p.active_ingredient.toLowerCase().includes(q))
      );
    });
  }

  function addToCart(product) {
    if (product.sellable_stock <= 0) {
      api.toast(
        product.expired_stock > 0
          ? `${api.pName(product)}: ${api.t('expiredBadge')}`
          : `${api.pName(product)}: ${api.t('outOfStock')}`,
        true
      );
      return;
    }
    const existing = st.cart.find((c) => c.product.id === product.id);
    if (existing) {
      if (existing.quantity + 1 > product.sellable_stock) {
        api.toast(`Max valid stock reached (${product.sellable_stock} ${product.unit})`, true);
        return;
      }
      existing.quantity += 1;
    } else {
      st.cart.push({ product, quantity: 1 });
    }
    draw();
  }

  function calcTotals() {
    const subtotal = st.cart.reduce(
      (sum, item) => sum + item.product.selling_price_usd * item.quantity,
      0
    );
    const discount = Math.min(Math.max(0, Number(st.discountUsd) || 0), subtotal);
    const total = Math.max(0, subtotal - discount);
    const hasRestricted = st.cart.some((item) => item.product.is_restricted);
    return {
      subtotal: Math.round(subtotal * 100) / 100,
      discount: Math.round(discount * 100) / 100,
      total: Math.round(total * 100) / 100,
      hasRestricted,
    };
  }

  function draw() {
    const list = filteredProducts();
    const { subtotal, discount, total, hasRestricted } = calcTotals();
    const cashPaidNum = st.paidUsd === '' ? total : Number(st.paidUsd) || 0;
    const changeUsd = Math.max(0, Math.round((cashPaidNum - total) * 100) / 100);

    container.innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;justify-content:space-between;align-items:center;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="btn-recent-sales">🧾 ${api.t('recentSales')}</button>
          <button class="btn btn-secondary btn-sm" id="btn-restricted-log">☠️ ${api.t('restrictedLog')}</button>
        </div>
        <div class="pill-badge badge-ok">1 USD = ${api.fmtKhr(api.exchangeRate)}</div>
      </div>

      <div class="pos-layout">
        <div>
          <div class="field" style="margin-bottom:10px;">
            <input class="input" id="pos-search" placeholder="${api.esc(api.t('searchPos'))}" value="${api.esc(st.search)}" />
          </div>

          <div class="category-pills">
            <button class="cat-pill ${st.categoryId === '' ? 'active' : ''}" data-cat="">${api.t('allCategories')}</button>
            ${categories.map((c) => `
              <button class="cat-pill ${String(st.categoryId) === String(c.id) ? 'active' : ''}" data-cat="${c.id}">
                ${api.esc(api.lang === 'km' ? c.name_km : c.name_en)}
              </button>
            `).join('')}
          </div>

          <div class="product-grid" id="pos-product-grid">
            ${list.length === 0 ? `<p class="pos-card-sub">${api.t('noData')}</p>` : list.map((p) => {
              const onlyExpired = p.sellable_stock <= 0 && p.expired_stock > 0;
              const disabled = p.sellable_stock <= 0;
              return `
                <button class="pos-card" data-pid="${p.id}" ${disabled ? 'disabled' : ''}>
                  <div>
                    <div class="pos-card-title">${api.esc(api.pName(p))}</div>
                    <div class="pos-card-sub">${api.esc(api.pAltName(p))}</div>
                  </div>
                  ${p.is_restricted ? `<div class="poison-tag">☠️ ${api.esc(api.t('poisonBadge'))}</div>` : ''}
                  <div>
                    <div class="money-usd" style="font-size:1.05rem;">${api.fmtUsd(p.selling_price_usd)} / ${api.esc(p.unit)}</div>
                    <div class="money-khr">${api.fmtKhr(api.toKhr(p.selling_price_usd))}</div>
                    <div style="margin-top:5px;">
                      ${onlyExpired
                        ? `<span class="pill-badge badge-danger">${api.t('expiredBadge')} (${p.expired_stock})</span>`
                        : p.sellable_stock <= 0
                          ? `<span class="pill-badge badge-neutral">${api.t('outOfStock')}</span>`
                          : `<span class="pill-badge ${p.sellable_stock <= p.reorder_level ? 'badge-warn' : 'badge-ok'}">${api.t('inStock')}: ${p.sellable_stock} ${api.esc(p.unit)}</span>`
                      }
                    </div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="cart-panel" id="pos-cart-panel">
          <h3 class="card-title">
            <span>🛒 ${api.t('cart')} (${st.cart.reduce((s, i) => s + i.quantity, 0)})</span>
            ${st.cart.length > 0 ? `<button class="btn btn-sm btn-secondary" id="btn-clear-cart">Clear</button>` : ''}
          </h3>

          ${st.cart.length === 0 ? `<p class="pos-card-sub">${api.t('emptyCart')}</p>` : `
            <div>
              ${st.cart.map((item, idx) => `
                <div class="cart-item">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:700;">${api.esc(api.pName(item.product))} ${item.product.is_restricted ? '☠️' : ''}</div>
                    <div style="font-size:0.82rem;color:var(--text-muted);">
                      ${api.fmtDual(item.product.selling_price_usd)} × ${item.quantity} = <b>${api.fmtDual(item.product.selling_price_usd * item.quantity)}</b>
                    </div>
                  </div>
                  <div class="qty-controls">
                    <button class="qty-btn" data-act="dec" data-idx="${idx}">−</button>
                    <input type="number" min="0.1" step="any" class="input" data-act="qty" data-idx="${idx}" value="${item.quantity}" style="width:62px;min-height:38px;text-align:center;padding:4px;" />
                    <button class="qty-btn" data-act="inc" data-idx="${idx}">+</button>
                    <button class="qty-btn" data-act="del" data-idx="${idx}" style="color:var(--danger);">✕</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}

          ${hasRestricted ? `
            <div class="warning-box">
              ☠️ <b>${api.t('restrictedWarning')}</b>
            </div>
          ` : ''}

          <div class="field" style="margin-top:12px;">
            <label style="display:flex;justify-content:space-between;align-items:center;">
              <span>${api.t('customer')}</span>
              <button type="button" class="btn btn-sm btn-secondary" id="btn-quick-customer" style="min-height:28px;padding:2px 8px;">+ New</button>
            </label>
            <select class="input" id="pos-customer">
              <option value="">${api.esc(api.t('walkIn'))}</option>
              ${customers.map((c) => `
                <option value="${c.id}" ${String(st.customerId) === String(c.id) ? 'selected' : ''}>
                  ${api.esc(c.name)} (${api.esc(c.phone || c.village || '-')}) ${c.credit_balance_usd > 0 ? `[Debt: $${Number(c.credit_balance_usd).toFixed(2)}]` : ''}
                </option>
              `).join('')}
            </select>
          </div>

          ${(!st.customerId && hasRestricted) ? `
            <div class="form-grid">
              <div class="field">
                <label>${api.t('buyerName')} *</label>
                <input class="input" id="pos-buyer-name" value="${api.esc(st.buyerName)}" placeholder="e.g. Sok Dara" />
              </div>
              <div class="field">
                <label>${api.t('buyerPhone')}</label>
                <input class="input" id="pos-buyer-phone" value="${api.esc(st.buyerPhone)}" placeholder="012..." />
              </div>
            </div>
          ` : ''}

          <div class="form-grid" style="margin-top:8px;">
            <div class="field">
              <label>${api.t('discountUsd')}</label>
              <input type="number" min="0" step="0.01" class="input" id="pos-discount" value="${st.discountUsd}" />
            </div>
            ${st.paymentMethod === 'cash' ? `
              <div class="field">
                <label>${api.t('cashReceived')}</label>
                <input type="number" min="0" step="0.01" class="input" id="pos-paid" placeholder="${total.toFixed(2)}" value="${api.esc(st.paidUsd)}" />
              </div>
            ` : ''}
          </div>

          <label style="font-size:0.88rem;font-weight:600;color:var(--text-muted);">${api.t('paymentMethod')}</label>
          <div class="pay-methods">
            <button type="button" class="pay-btn ${st.paymentMethod === 'cash' ? 'active' : ''}" data-pay="cash">💵 ${api.t('cash')}</button>
            <button type="button" class="pay-btn ${st.paymentMethod === 'aba_qr' ? 'active' : ''}" data-pay="aba_qr">📱 ${api.t('abaQr')}</button>
            <button type="button" class="pay-btn ${st.paymentMethod === 'credit' ? 'active' : ''}" data-pay="credit">📒 ${api.t('credit')}</button>
          </div>

          ${st.paymentMethod === 'aba_qr' ? `
            <div style="text-align:center;padding:10px;background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;margin-bottom:10px;">
              ${api.settings.aba_qr_image
                ? `<img src="${api.esc(api.settings.aba_qr_image)}" alt="ABA QR" style="max-width:170px;border-radius:8px;" />`
                : `<div style="font-weight:700;color:var(--accent);">ABA / KHQR Payment: ${api.fmtDual(total)}</div><small style="color:var(--text-muted);">Tip: Upload your shop KHQR image in Settings</small>`
              }
            </div>
          ` : ''}

          <div style="border-top:2px solid var(--border);padding-top:10px;margin-top:8px;">
            <div style="display:flex;justify-content:space-between;"><span>${api.t('subtotal')}</span><span>${api.fmtDual(subtotal)}</span></div>
            ${discount > 0 ? `<div style="display:flex;justify-content:space-between;color:var(--danger);"><span>Discount</span><span>−${api.fmtDual(discount)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-size:1.2rem;font-weight:700;margin-top:6px;">
              <span>${api.t('total')}</span>
              <span>${api.moneyHtml(total)}</span>
            </div>
            ${st.paymentMethod === 'cash' && st.paidUsd !== '' ? `
              <div style="display:flex;justify-content:space-between;margin-top:4px;color:var(--primary-dark);font-weight:700;">
                <span>${api.t('changeDue')}</span>
                <span>${api.fmtDual(changeUsd)}</span>
              </div>
            ` : ''}
          </div>

          <button class="btn btn-primary btn-lg" id="btn-complete-sale" style="width:100%;margin-top:14px;" ${st.cart.length === 0 ? 'disabled' : ''}>
            ✅ ${api.t('completeSale')}
          </button>
        </div>
      </div>
      ${st.cart.length > 0 ? `
        <button type="button" class="floating-cart-btn" id="btn-jump-cart">
          🛒 ${st.cart.reduce((s, i) => s + i.quantity, 0)} • ${api.fmtUsd(total)}
        </button>
      ` : ''}
    `;

    // Bind events
    const jumpCartBtn = document.getElementById('btn-jump-cart');
    if (jumpCartBtn) {
      jumpCartBtn.addEventListener('click', () => {
        document.getElementById('pos-cart-panel')?.scrollIntoView({ behavior: 'smooth' });
      });
    }

    const searchEl = document.getElementById('pos-search');
    searchEl.addEventListener('input', (e) => {
      st.search = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const nextEl = document.getElementById('pos-search');
      nextEl.focus();
      nextEl.setSelectionRange(pos, pos);
    });
    searchEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && st.search.trim()) {
        const exact = products.find(
          (p) => p.barcode && p.barcode.toLowerCase() === st.search.trim().toLowerCase()
        );
        if (exact) {
          addToCart(exact);
          st.search = '';
          draw();
        }
      }
    });

    container.querySelectorAll('[data-cat]').forEach((btn) =>
      btn.addEventListener('click', () => {
        st.categoryId = btn.dataset.cat;
        draw();
      })
    );

    container.querySelectorAll('.pos-card').forEach((btn) =>
      btn.addEventListener('click', () => {
        const prod = products.find((p) => String(p.id) === btn.dataset.pid);
        if (prod) addToCart(prod);
      })
    );

    const clearBtn = document.getElementById('btn-clear-cart');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        st.cart = [];
        draw();
      });
    }

    container.querySelectorAll('[data-act]').forEach((el) => {
      const idx = Number(el.dataset.idx);
      const act = el.dataset.act;
      if (act === 'qty') {
        el.addEventListener('change', () => {
          const val = Number(el.value);
          if (!val || val <= 0) {
            st.cart.splice(idx, 1);
          } else if (val > st.cart[idx].product.sellable_stock) {
            api.toast(`Max valid stock: ${st.cart[idx].product.sellable_stock}`, true);
            st.cart[idx].quantity = st.cart[idx].product.sellable_stock;
          } else {
            st.cart[idx].quantity = val;
          }
          draw();
        });
      } else {
        el.addEventListener('click', () => {
          if (act === 'inc') {
            if (st.cart[idx].quantity + 1 > st.cart[idx].product.sellable_stock) {
              api.toast(`Max valid stock: ${st.cart[idx].product.sellable_stock}`, true);
              return;
            }
            st.cart[idx].quantity += 1;
          } else if (act === 'dec') {
            st.cart[idx].quantity -= 1;
            if (st.cart[idx].quantity <= 0) st.cart.splice(idx, 1);
          } else if (act === 'del') {
            st.cart.splice(idx, 1);
          }
          draw();
        });
      }
    });

    document.getElementById('pos-customer').addEventListener('change', (e) => {
      st.customerId = e.target.value;
      draw();
    });

    const buyerNameEl = document.getElementById('pos-buyer-name');
    if (buyerNameEl) buyerNameEl.addEventListener('input', (e) => { st.buyerName = e.target.value; });
    const buyerPhoneEl = document.getElementById('pos-buyer-phone');
    if (buyerPhoneEl) buyerPhoneEl.addEventListener('input', (e) => { st.buyerPhone = e.target.value; });

    document.getElementById('pos-discount').addEventListener('input', (e) => {
      st.discountUsd = e.target.value;
    });
    document.getElementById('pos-discount').addEventListener('change', () => draw());

    const paidEl = document.getElementById('pos-paid');
    if (paidEl) {
      paidEl.addEventListener('input', (e) => { st.paidUsd = e.target.value; });
      paidEl.addEventListener('change', () => draw());
    }

    container.querySelectorAll('[data-pay]').forEach((btn) =>
      btn.addEventListener('click', () => {
        st.paymentMethod = btn.dataset.pay;
        draw();
      })
    );

    document.getElementById('btn-quick-customer').addEventListener('click', () => {
      api.openModal(`
        <div class="modal-head"><h3>${api.t('addCustomer')}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
        <form id="quick-cust-form">
          <div class="field"><label>Name *</label><input class="input" name="name" required /></div>
          <div class="field"><label>Phone</label><input class="input" name="phone" /></div>
          <div class="field"><label>Village</label><input class="input" name="village" /></div>
          <div class="field"><label>Farm Size</label><input class="input" name="farm_size" placeholder="e.g. 2.5 ha" /></div>
          <button class="btn btn-primary" type="submit">${api.t('save')}</button>
        </form>
      `);
      document.getElementById('quick-cust-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const res = await api.request('/api/customers', {
            method: 'POST',
            body: JSON.stringify(Object.fromEntries(fd.entries())),
          });
          customers.push(res.customer);
          st.customerId = String(res.customer.id);
          api.closeModal();
          api.toast('Customer added');
          draw();
        } catch (err) {
          api.toast(err.message, true);
        }
      });
    });

    document.getElementById('btn-complete-sale').addEventListener('click', async () => {
      try {
        const payload = {
          items: st.cart.map((c) => ({ product_id: c.product.id, quantity: c.quantity })),
          customer_id: st.customerId ? Number(st.customerId) : null,
          buyer_name: st.buyerName,
          buyer_phone: st.buyerPhone,
          discount_usd: Number(st.discountUsd) || 0,
          payment_method: st.paymentMethod,
          paid_usd: st.paymentMethod === 'cash' && st.paidUsd !== '' ? Number(st.paidUsd) : undefined,
        };
        const receiptData = await api.request('/api/sales', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        st.cart = [];
        st.discountUsd = 0;
        st.paidUsd = '';
        st.buyerName = '';
        st.buyerPhone = '';
        api.toast(`Sale completed: ${receiptData.sale.receipt_number}`);
        window.showReceiptModal(receiptData);
        await renderPos(container);
      } catch (err) {
        api.toast(err.message, true);
      }
    });

    document.getElementById('btn-recent-sales').addEventListener('click', async () => {
      const res = await api.request('/api/sales?limit=30');
      const isOwner = api.user.role === 'owner';
      api.openModal(`
        <div class="modal-head"><h3>🧾 ${api.t('recentSales')}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Receipt #</th><th>Date</th><th>Customer</th><th>Total</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${res.sales.map((s) => `
                <tr>
                  <td><b>${api.esc(s.receipt_number)}</b></td>
                  <td>${api.esc(s.created_at.slice(0, 16).replace('T', ' '))}</td>
                  <td>${api.esc(s.customer_name || s.buyer_name || 'Walk-in')}</td>
                  <td>${api.moneyHtml(s.total_usd, s.exchange_rate)}</td>
                  <td><span class="pill-badge ${s.status === 'completed' ? 'badge-ok' : 'badge-danger'}">${api.esc(s.status)}</span></td>
                  <td style="display:flex;gap:6px;">
                    <button class="btn btn-sm btn-secondary" data-view-rcp="${s.id}">Receipt</button>
                    ${isOwner && s.status === 'completed' ? `<button class="btn btn-sm btn-danger" data-refund-sale="${s.id}">${api.t('refund')}</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `);

      document.querySelectorAll('[data-view-rcp]').forEach((b) =>
        b.addEventListener('click', async () => {
          const data = await api.request(`/api/sales/${b.dataset.viewRcp}`);
          window.showReceiptModal(data);
        })
      );

      document.querySelectorAll('[data-refund-sale]').forEach((b) =>
        b.addEventListener('click', async () => {
          const reason = prompt('Refund reason (e.g. Damaged / Returned):', 'Customer return');
          if (reason === null) return;
          try {
            await api.request(`/api/sales/${b.dataset.refundSale}/refund`, {
              method: 'POST',
              body: JSON.stringify({ reason }),
            });
            api.toast('Sale refunded and stock restored');
            api.closeModal();
            await renderPos(container);
          } catch (err) {
            api.toast(err.message, true);
          }
        })
      );
    });

    document.getElementById('btn-restricted-log').addEventListener('click', async () => {
      const res = await api.request('/api/sales/restricted-log');
      api.openModal(`
        <div class="modal-head"><h3>☠️ ${api.t('restrictedLog')}</h3><button class="btn btn-sm btn-secondary" onclick="PosApi.closeModal()">✕</button></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Receipt</th><th>Buyer</th><th>Product</th><th>Active Ingredient / Reg #</th><th>Qty</th></tr></thead>
            <tbody>
              ${res.records.length === 0 ? `<tr><td colspan="6">${api.t('noData')}</td></tr>` : res.records.map((r) => `
                <tr>
                  <td>${api.esc(r.created_at.slice(0, 10))}</td>
                  <td>${api.esc(r.receipt_number)}</td>
                  <td><b>${api.esc(r.customer_name || r.buyer_name)}</b><br><small>${api.esc(r.customer_phone || r.buyer_phone || '')} ${api.esc(r.customer_village || '')}</small></td>
                  <td>${api.esc(api.lang === 'km' ? r.product_name_km : r.product_name_en)}</td>
                  <td>${api.esc(r.active_ingredient)}<br><small>${api.esc(r.registration_number)}</small></td>
                  <td>${r.quantity} ${api.esc(r.unit)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `);
    });

    requestAnimationFrame(fitThreeRows);
  }

  function fitThreeRows() {
    const grid = document.getElementById('pos-product-grid');
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll('.pos-card'));
    if (cards.length === 0) {
      grid.style.maxHeight = 'none';
      return;
    }
    grid.style.maxHeight = 'none';
    const gridTop = grid.getBoundingClientRect().top;
    const rowBottoms = [];
    let currentTop = null;
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      if (currentTop === null || Math.abs(rect.top - currentTop) > 8) {
        currentTop = rect.top;
        rowBottoms.push(rect.bottom - gridTop);
      } else {
        const idx = rowBottoms.length - 1;
        rowBottoms[idx] = Math.max(rowBottoms[idx], rect.bottom - gridTop);
      }
    }
    if (rowBottoms.length > 3) {
      grid.style.maxHeight = `${Math.ceil(rowBottoms[2] + 4)}px`;
    } else {
      grid.style.maxHeight = 'none';
    }
  }

  if (window.__posFitThreeRows) {
    window.removeEventListener('resize', window.__posFitThreeRows);
  }
  window.__posFitThreeRows = fitThreeRows;
  window.addEventListener('resize', fitThreeRows);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(fitThreeRows);
  }

  draw();
};
