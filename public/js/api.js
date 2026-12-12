window.PosApi = {
  lang: localStorage.getItem('agri_pos_lang') || 'km',
  exchangeRate: 4100,
  user: null,
  settings: {},

  t(key) {
    const dict = window.I18N[this.lang] || window.I18N.en;
    return dict[key] || window.I18N.en[key] || key;
  },

  setLang(next) {
    this.lang = next;
    localStorage.setItem('agri_pos_lang', next);
    document.documentElement.lang = next;
  },

  pName(item) {
    if (!item) return '';
    const km = item.name_km || item.product_name_km || '';
    const en = item.name_en || item.product_name_en || '';
    return this.lang === 'km' ? (km || en) : (en || km);
  },

  pAltName(item) {
    if (!item) return '';
    const km = item.name_km || item.product_name_km || '';
    const en = item.name_en || item.product_name_en || '';
    return this.lang === 'km' ? en : km;
  },

  fmtUsd(amount) {
    return `$${Number(amount || 0).toFixed(2)}`;
  },

  toKhr(usd, rate = this.exchangeRate) {
    return Math.round(Number(usd || 0) * Number(rate || 4100));
  },

  fmtKhr(khr) {
    return `${Number(khr || 0).toLocaleString('en-US')} ៛`;
  },

  fmtDual(usd, rate = this.exchangeRate) {
    const khr = this.toKhr(usd, rate);
    return `${this.fmtUsd(usd)} / ${this.fmtKhr(khr)}`;
  },

  moneyHtml(usd, rate = this.exchangeRate) {
    const khr = this.toKhr(usd, rate);
    return `<span class="money-stack"><span class="money-usd">${this.fmtUsd(usd)}</span><span class="money-khr">${this.fmtKhr(khr)}</span></span>`;
  },

  esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  toast(message, isError = false) {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'toast-err' : 'toast-ok'}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  },

  async request(url, options = {}) {
    const opts = {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin',
      ...options,
    };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.code = data.code;
      err.status = res.status;
      throw err;
    }
    return data;
  },

  openModal(html) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal-card">${html}</div></div>`;
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') this.closeModal();
    });
  },

  closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  },
};
