/* Yusuan 预算 - MVP app logic */
(() => {
  'use strict';

  // ---------- CONSTANTS ----------
  const STORAGE_KEY = 'yusuan_v1';
  const SAFETY_BACKUP_KEY = 'yusuan_safety_backup_v1';
  const THRESHOLDS = { warn: 70, danger: 90, over: 100 };
  const NECESSITY = {
    indispensable: { label: 'Indispensable', class: 'indispensable' },
    besoin:        { label: 'Besoin',        class: 'besoin' },
    dispensable:   { label: 'Dispensable',   class: 'dispensable' }
  };
  const STATUS = {
    devis:    { label: 'Devis',    class: 'devis' },
    en_cours: { label: 'En cours', class: 'en_cours' },
    livree:   { label: 'Livrée',   class: 'livree' },
    payee:    { label: 'Payée',    class: 'payee' }
  };
  const DOMAIN = { PRO: 'Pro', PERSO: 'Perso' };

  const DEFAULT_CATEGORIES = [
    { id: 'cat_alimentation',   name: 'Alimentation',    defaultNecessity: 'besoin',        color: '#7a9a6a' },
    { id: 'cat_hygiene',        name: 'Hygiène',         defaultNecessity: 'besoin',        color: '#6a9a9a' },
    { id: 'cat_carburant',      name: 'Carburant',       defaultNecessity: 'besoin',        color: '#9a8a6a' },
    { id: 'cat_transport',      name: 'Transport',       defaultNecessity: 'besoin',        color: '#7a8aa5' },
    { id: 'cat_abonnements',    name: 'Abonnements',     defaultNecessity: 'indispensable', color: '#8a7aa5' },
    { id: 'cat_credit',         name: 'Crédit',          defaultNecessity: 'indispensable', color: '#a06a6a' },
    { id: 'cat_materiel',       name: 'Matériel cuisine',defaultNecessity: 'besoin',        color: '#a58a7a' },
    { id: 'cat_emballage',      name: 'Emballage',       defaultNecessity: 'besoin',        color: '#a59a7a' },
    { id: 'cat_logement',       name: 'Logement',        defaultNecessity: 'indispensable', color: '#7a8a8a' },
    { id: 'cat_sante',          name: 'Santé',           defaultNecessity: 'indispensable', color: '#a57a7a' },
    { id: 'cat_divers',         name: 'Divers',          defaultNecessity: 'besoin',        color: '#8a827d' }
  ];

  // ---------- UTILITIES ----------
  const uid = (p = 'id') => p + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const todayISO = () => {
    const d = new Date();
    const off = d.getTimezoneOffset();
    return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
  };
  const monthKey = (dateISO) => (dateISO || todayISO()).slice(0, 7);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));


  function addMonthsToISODate(iso, months) {
    if (!iso) return '';
    const m = Math.max(1, Math.round(Number(months) || 0));
    const dt = new Date(iso + 'T00:00:00');
    if (isNaN(dt.getTime())) return '';
    const day = dt.getDate();
    dt.setMonth(dt.getMonth() + m);
    if (dt.getDate() < day) dt.setDate(0);
    const off = dt.getTimezoneOffset();
    return new Date(dt.getTime() - off * 60000).toISOString().slice(0, 10);
  }

  function daysUntil(isoDate) {
    if (!isoDate) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const d = new Date(isoDate + 'T00:00:00');
    if (isNaN(d.getTime())) return null;
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((target - today) / 86400000);
  }

  function warrantyStatus(e) {
    if (!e || !e.hasWarranty || !e.warrantyEnd) return null;
    const daysLeft = daysUntil(e.warrantyEnd);
    if (daysLeft == null) return null;
    let level = 'ok';
    if (daysLeft < 0) level = 'expired';
    else if (daysLeft <= 7) level = 'danger';
    else if (daysLeft <= 30) level = 'warn';
    return { level, daysLeft, end: e.warrantyEnd };
  }
  function parseAmountToCents(input) {
    if (input === null || input === undefined) return null;
    let s = String(input).trim();
    if (!s) return null;
    // allow calculator-like expressions: digits, spaces, + - * / ( ) , .
    if (!/^[0-9\s+\-*/().,]+$/.test(s)) return null;
    s = s.replace(/,/g, '.').replace(/\s+/g, '');
    if (!s) return null;
    try {
      // eslint-disable-next-line no-new-func
      const val = Function('"use strict"; return (' + s + ')')();
      if (typeof val !== 'number' || !isFinite(val)) return null;
      return Math.round(val * 100);
    } catch (e) {
      return null;
    }
  }

  function parseQty(input) {
    if (input === null || input === undefined) return null;
    let s = String(input).trim();
    if (!s) return null;
    s = s.replace(/,/g, '.').replace(/\s+/g, '');
    const n = Number(s);
    if (!isFinite(n) || n <= 0) return null;
    return n;
  }

  function formatAmountInput(cents) {
    const n = (Number(cents) || 0) / 100;
    return n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }


  
  function updateWarrantyUi() {
    const has = !!($('expenseHasWarranty') && $('expenseHasWarranty').checked);
    const fields = $('warrantyFields');
    if (fields) fields.style.display = has ? '' : 'none';
    const monthsEl = $('expenseWarrantyMonths');
    const endEl = $('expenseWarrantyEnd');
    const dateEl = $('expenseDate');
    if (!has) return;
    // If months set and end empty (or months changed), auto compute end
    const months = monthsEl ? Math.max(0, Math.round(Number(monthsEl.value) || 0)) : 0;
    const baseDate = (dateEl && dateEl.value) || todayISO();
    if (months > 0 && endEl && !endEl.dataset.manual) {
      endEl.value = addMonthsToISODate(baseDate, months) || endEl.value;
    }
  }

function updatePriceRefPreview() {
    const cur = typeof getSelectedExpenseCurrency === 'function' ? getSelectedExpenseCurrency() : 'EUR';
    let cents = parseAmountToCents($('expenseAmount').value);
    if (cur !== 'EUR') {
      const eurCents = parseAmountToCents(($('expenseAmountEur') && $('expenseAmountEur').value) || '');
      const rate = parseQty(($('expenseFxRate') && $('expenseFxRate').value) || '');
      const originalMinor = parseAmountToMinor($('expenseAmount').value, cur);
      if (eurCents != null && eurCents > 0) cents = eurCents;
      else if (originalMinor != null && originalMinor > 0 && rate && rate > 0) cents = Math.round((minorToMajor(originalMinor, cur) / rate) * 100);
      else cents = null;
    }
    const qty = parseQty($('expenseQty').value);
    const unit = $('expenseUnit').value;
    const el = $('priceRefPreview');
    if (!el) return;
    if (!cents || !qty || !unit) {
      el.innerHTML = cur !== 'EUR'
        ? "Saisis l'équivalent EUR + une quantité pour calculer le prix de référence."
        : 'Saisis un montant + une quantité pour calculer le prix de référence.';
      return;
    }
    const ref = computeRefPrice(cents, qty, unit);
    if (!ref) { el.innerHTML = 'Quantité ou unité invalide.'; return; }
    el.innerHTML = `Prix de référence : <strong>${escapeHTML(formatRefPrice(ref))}</strong> <span class="muted">(pour ${escapeHTML(String(qty).replace('.', ','))} ${escapeHTML(unit)} · ${escapeHTML(formatEUR(cents))})</span>`;
  }
  function formatEUR(cents, opts = {}) {
    const n = (Number(cents) || 0) / 100;
    return n.toLocaleString('fr-FR', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: opts.compact ? (Number.isInteger(n) ? 0 : 2) : 2,
      maximumFractionDigits: 2
    });
  }

  function formatNumberFR(n, max = 2) {
    return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: max });
  }

  function formatDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  }
  function formatDateLong(iso) {
    if (!iso) return '—';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function monthLabelFR(ym) {
    const d = new Date(ym + '-01T00:00:00');
    return d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  }
  function dayMonthParts(iso) {
    const d = new Date((iso || todayISO()) + 'T00:00:00');
    return {
      day: d.toLocaleDateString('fr-FR', { day: '2-digit' }),
      mon: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')
    };
  }
  function daysRemainingInMonth(ym) {
    const now = new Date();
    const cur = monthKey(todayISO());
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    if (ym < cur) return 0;
    if (ym > cur) return lastDay;
    return Math.max(1, lastDay - now.getDate() + 1);
  }
  function escapeHTML(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function normalizeName(s) {
    return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  // ---------- PRICE / UNIT LOGIC ----------
  const UNIT_INFO = {
    g:     { kind: 'mass',   toBase: 0.001, base: 'kg',    label: 'g' },
    kg:    { kind: 'mass',   toBase: 1,     base: 'kg',    label: 'kg' },
    ml:    { kind: 'volume', toBase: 0.001, base: 'L',     label: 'ml' },
    cl:    { kind: 'volume', toBase: 0.01,  base: 'L',     label: 'cl' },
    L:     { kind: 'volume', toBase: 1,     base: 'L',     label: 'L' },
    piece: { kind: 'count',  toBase: 1,     base: 'pièce', label: 'pièce' }
  };

  function computeRefPrice(amountCents, qty, unit) {
    const info = UNIT_INFO[unit];
    if (!info || !qty || qty <= 0 || !amountCents || amountCents <= 0) return null;
    const baseQty = qty * info.toBase;
    if (baseQty <= 0) return null;
    const perBase = (amountCents / 100) / baseQty;
    return { perBase, baseUnit: info.base, baseQty, kind: info.kind };
  }

  function formatRefPrice(ref) {
    if (!ref) return '';
    // For very small per-kg prices keep 2-3 decimals; for piece keep 2
    const decimals = ref.perBase < 1 ? 3 : 2;
    return formatNumberFR(ref.perBase, decimals) + ' €/' + ref.baseUnit;
  }

  // ---------- STORAGE ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return seedState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.expenses)) return seedState();
      return migrateState(parsed);
    } catch (e) {
      console.warn('Yusuan: load failed, using seed', e);
      return seedState();
    }
  }

  function buildShoppingWidgetPayload() {
    const lists = Array.isArray(state.shoppingLists) ? state.shoppingLists.slice() : [];
    const list = (currentShoppingListId && lists.find(l => l.id === currentShoppingListId)) || lists[0] || null;
    if (!list) {
      return { title: 'Liste de courses', subtitle: 'Aucune liste', items: [], updatedAt: new Date().toISOString() };
    }
    const items = Array.isArray(list.items) ? list.items : [];
    const remaining = items.filter(it => !it.checked && !it.unavailable).length;
    const total = items.length;
    const subtitle = `${remaining} restant(s) / ${total} article(s)`;
    return {
      title: (list.name || 'Liste de courses').slice(0, 60),
      subtitle,
      items: items.slice(0, 20).map(it => ({
        name: String(it.name || '').slice(0, 60),
        checked: !!it.checked,
        unavailable: !!it.unavailable,
        qty: it.qty ? `${String(it.qty).replace('.', ',')}${it.unit ? ' ' + it.unit : ''}` : ''
      })),
      updatedAt: new Date().toISOString()
    };
  }

  async function syncShoppingWidget() {
    if (!isNativeApp()) return;
    const plugins = window.Capacitor && window.Capacitor.Plugins;
    const ShoppingWidget = plugins && plugins.ShoppingWidget;
    if (!ShoppingWidget || typeof ShoppingWidget.updateShoppingWidget !== 'function') return;
    try {
      await ShoppingWidget.updateShoppingWidget({ data: JSON.stringify(buildShoppingWidgetPayload()) });
    } catch (e) {
      console.warn('Widget sync failed', e);
    }
  }

  async function consumeWidgetLaunch() {
    if (!isNativeApp()) return null;
    const plugins = window.Capacitor && window.Capacitor.Plugins;
    const ShoppingWidget = plugins && plugins.ShoppingWidget;
    if (!ShoppingWidget || typeof ShoppingWidget.consumeOpenPage !== 'function') return null;
    try {
      const res = await ShoppingWidget.consumeOpenPage();
      const page = res && res.page ? String(res.page) : null;
      if (page === 'courses') {
        navigate('courses', { push: false, scroll: false });
        return page;
      }
      return null;
    } catch (e) {
      console.warn('Widget launch consume failed', e);
      return null;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      updateStorageInfo();
      syncShoppingWidget();
    } catch (e) {
      console.error(e);
      const name = String((e && e.name) || '');
      const msg = String((e && e.message) || e || '').toLowerCase();
      const quota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || msg.includes('quota') || msg.includes('storage');
      showToast(quota
        ? 'Stockage local plein : sauvegarde impossible. Exporte une sauvegarde JSON puis supprime des données/photos.'
        : 'Impossible de sauvegarder les données sur cet appareil.', 'error', { duration: 5000 });
    }
  }

  function migrateShoppingTemplate(t) {
    if (!t || typeof t !== 'object') return null;
    const items = Array.isArray(t.items) ? t.items.map(migrateShoppingItem).filter(Boolean).map(it => ({
      id: uid('sitem'),
      name: it.name,
      qty: it.qty,
      unit: it.unit || '',
      priceCents: Math.max(0, Number(it.priceCents) || 0),
      priceMode: it.priceMode === 'total' ? 'total' : 'unit',
      necessity: NECESSITY[it.necessity] ? it.necessity : 'besoin',
      checked: false,
      unavailable: false,
      convertedExpenseId: '',
      categoryId: it.categoryId || 'cat_alimentation',
      note: it.note || ''
    })) : [];
    const name = String(t.name || '').trim();
    if (!name) return null;
    return {
      id: t.id || uid('stpl'),
      name,
      domain: t.domain === 'PRO' ? 'PRO' : 'PERSO',
      prestationId: t.prestationId || '',
      note: t.note || '',
      items,
      createdAt: t.createdAt || todayISO()
    };
  }

  function migrateState(s) {
    s.version = s.version || 1;
    s.categories = Array.isArray(s.categories) && s.categories.length ? s.categories : DEFAULT_CATEGORIES.slice();
    // ensure new default categories exist (non destructive)
    for (const def of DEFAULT_CATEGORIES) {
      if (!s.categories.some(c => c.id === def.id)) s.categories.push(def);
    }
    s.prestations = Array.isArray(s.prestations) ? s.prestations : [];
    s.expenses = Array.isArray(s.expenses) ? s.expenses : [];
    s.envelopes = Array.isArray(s.envelopes) ? s.envelopes : [];
    s.recurring = Array.isArray(s.recurring) ? s.recurring : [];
    s.shoppingLists = Array.isArray(s.shoppingLists) ? s.shoppingLists : [];
    s.fxExchanges = Array.isArray(s.fxExchanges) ? s.fxExchanges : [];
    s.settings = s.settings || {};
    if (typeof s.settings.monthlyBudgetCents !== 'number') s.settings.monthlyBudgetCents = 0;
    if (!s.settings.monthlyBudgets || typeof s.settings.monthlyBudgets !== 'object') s.settings.monthlyBudgets = {};
    // migrate legacy single budget to default
    if (s.settings.monthlyBudgetCents > 0 && !s.settings.defaultMonthlyBudgetCents) {
      s.settings.defaultMonthlyBudgetCents = s.settings.monthlyBudgetCents;
    }
    if (typeof s.settings.defaultMonthlyBudgetCents !== 'number') s.settings.defaultMonthlyBudgetCents = 0;
    if (typeof s.settings.aiApiKey !== 'string') s.settings.aiApiKey = '';
    if (typeof s.settings.aiModel !== 'string') s.settings.aiModel = 'gemini-2.5-flash';
    if (typeof s.settings.travelMode !== 'boolean') s.settings.travelMode = false;
    if (typeof s.settings.travelCurrency !== 'string') s.settings.travelCurrency = 'EUR';
    s.settings.travelCurrency = normalizeCurrency(s.settings.travelCurrency || 'EUR');
    if (!Array.isArray(s.settings.shoppingTemplates)) s.settings.shoppingTemplates = [];
    s.expenses = s.expenses.map(e => isPriceObservation(e) ? enrichPriceObservation(e) : enrichExpense(e));
    s.recurring = s.recurring.map(r => migrateRecurring(r)).filter(Boolean);
    s.fxExchanges = s.fxExchanges.map(x => migrateFxExchange(x)).filter(Boolean);
    s.shoppingLists = s.shoppingLists.map(l => migrateShoppingList(l)).filter(Boolean);
    s.settings.shoppingTemplates = s.settings.shoppingTemplates.map(t => migrateShoppingTemplate(t)).filter(Boolean);
    return s;
  }

  function seedState() {
    const now = new Date();
    const ym = monthKey(todayISO());
    const d = (day) => ym + '-' + String(day).padStart(2, '0');
    // pick reasonable days relative to current month
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const dd = (n) => d(clamp(n, 1, last));
    const ymDate = (offsetMonths, day) => {
      const dt = new Date(now.getFullYear(), now.getMonth() + offsetMonths, day);
      const off = dt.getTimezoneOffset();
      return new Date(dt.getTime() - off * 60000).toISOString().slice(0, 10);
    };

    const prestations = [
      {
        id: uid('prs'), name: 'Buffet anniversaire 30 pers.', client: 'Mme Martin',
        date: dd(12), status: 'en_cours',
        totalCents: 90000, depositCents: 35000, budgetCents: 32000,
        note: 'Acompte reçu, achats à faire le matin. Menu: verrines, quiches, salade composée, dessert.'
      },
      {
        id: uid('prs'), name: 'Déjeuner entreprise 12 pers.', client: 'Atelier Dupont',
        date: dd(24), status: 'devis',
        totalCents: 42000, depositCents: 15000, budgetCents: 14000,
        note: 'Devis envoyé. En attente de validation.'
      }
    ];

    const expenses = [
      { id: uid('exp'), date: dd(2),  amountCents: 2450, label: 'Poulet fermier', categoryId: 'cat_alimentation', necessity: 'indispensable', domain: 'PRO', prestationId: prestations[0].id, qty: 1.2, unit: 'kg', product: 'Poulet fermier', store: 'Marché', note: '' },
      { id: uid('exp'), date: dd(2),  amountCents: 320,  label: 'Tomates grappes', categoryId: 'cat_alimentation', necessity: 'besoin', domain: 'PRO', prestationId: prestations[0].id, qty: 1, unit: 'kg', product: 'Tomates', store: 'Marché', note: '' },
      { id: uid('exp'), date: dd(3),  amountCents: 890,  label: 'Saumon fumé', categoryId: 'cat_alimentation', necessity: 'dispensable', domain: 'PRO', prestationId: prestations[0].id, qty: 200, unit: 'g', product: 'Saumon fumé', store: 'Leclerc', note: 'Option verrines premium' },
      { id: uid('exp'), date: dd(4),  amountCents: 1590, label: 'Beurre AOP', categoryId: 'cat_alimentation', necessity: 'indispensable', domain: 'PRO', prestationId: prestations[0].id, qty: 500, unit: 'g', product: 'Beurre', store: 'Leclerc', note: '' },
      { id: uid('exp'), date: dd(1),  amountCents: 6850, label: 'Courses semaine', categoryId: 'cat_alimentation', necessity: 'besoin', domain: 'PERSO', prestationId: '', qty: null, unit: '', product: '', store: 'Carrefour', note: '' },
      { id: uid('exp'), date: dd(5),  amountCents: 6200, label: 'Plein carburant SP95', categoryId: 'cat_carburant', necessity: 'besoin', domain: 'PERSO', prestationId: '', qty: 38.5, unit: 'L', product: 'SP95', store: 'Intermarché', note: '' },
      { id: uid('exp'), date: dd(6),  amountCents: 1499, label: 'Abonnement mobile', categoryId: 'cat_abonnements', necessity: 'indispensable', domain: 'PERSO', prestationId: '', qty: null, unit: '', product: '', store: '', note: 'Mensuel' },
      { id: uid('exp'), date: dd(3),  amountCents: 495,  label: 'Liquide vaisselle', categoryId: 'cat_hygiene', necessity: 'besoin', domain: 'PERSO', prestationId: '', qty: 750, unit: 'ml', product: 'Liquide vaisselle', store: 'Lidl', note: '' },
      { id: uid('exp'), date: dd(7),  amountCents: 1290, label: 'Barquettes alimentaires', categoryId: 'cat_emballage', necessity: 'besoin', domain: 'PRO', prestationId: prestations[0].id, qty: 50, unit: 'piece', product: 'Barquettes 500ml', store: 'Metro', note: '' },
      { id: uid('exp'), date: dd(8),  amountCents: 2200, label: 'Soda assortiment', categoryId: 'cat_alimentation', necessity: 'dispensable', domain: 'PERSO', prestationId: '', qty: null, unit: '', product: '', store: 'Carrefour', note: '' }
    ].map(e => enrichExpense(e));

    const envelopes = [
      { id: uid('env'), categoryId: 'cat_alimentation', month: ym, amountCents: 45000 },
      { id: uid('env'), categoryId: 'cat_carburant',    month: ym, amountCents: 15000 },
      { id: uid('env'), categoryId: 'cat_hygiene',      month: ym, amountCents: 4000 },
      { id: uid('env'), categoryId: 'cat_abonnements',  month: ym, amountCents: 6000 }
    ];

    const recurring = [
      { id: uid('rec'), type: 'abonnement', label: 'Forfait mobile', amountCents: 1499, categoryId: 'cat_abonnements', domain: 'PERSO', necessity: 'indispensable', startDate: ymDate(-6, 1), endDate: '', dayOfMonth: 6, active: true, note: 'Sans engagement' },
      { id: uid('rec'), type: 'credit', label: 'Crédit véhicule', amountCents: 28500, categoryId: 'cat_credit', domain: 'PERSO', necessity: 'indispensable', startDate: ymDate(-10, 15), endDate: ymDate(14, 15), dayOfMonth: 15, active: true, note: 'Remboursement sur 24 mois' }
    ];

    const shoppingLists = [
      {
        id: uid('slist'),
        name: 'Courses buffet anniversaire',
        domain: 'PRO',
        month: ym,
        prestationId: prestations[0].id,
        note: 'A acheter avant samedi matin',
        createdAt: dd(1),
        items: [
          { id: uid('sitem'), name: 'Tomates', qty: 2, unit: 'kg', priceCents: 640, necessity: 'besoin', checked: false, convertedExpenseId: '', categoryId: 'cat_alimentation', note: '' },
          { id: uid('sitem'), name: 'Oeufs', qty: 30, unit: 'piece', priceCents: 690, necessity: 'indispensable', checked: false, convertedExpenseId: '', categoryId: 'cat_alimentation', note: '' },
          { id: uid('sitem'), name: 'Crème fraîche', qty: 1, unit: 'L', priceCents: 420, necessity: 'indispensable', checked: false, convertedExpenseId: '', categoryId: 'cat_alimentation', note: '' }
        ]
      },
      {
        id: uid('slist'),
        name: 'Courses semaine perso',
        domain: 'PERSO',
        month: ym,
        prestationId: '',
        note: '',
        createdAt: dd(1),
        items: [
          { id: uid('sitem'), name: 'Riz', qty: 1, unit: 'kg', priceCents: 260, necessity: 'indispensable', checked: true, convertedExpenseId: '', categoryId: 'cat_alimentation', note: '' },
          { id: uid('sitem'), name: 'Yaourts', qty: 12, unit: 'piece', priceCents: 450, necessity: 'besoin', checked: false, convertedExpenseId: '', categoryId: 'cat_alimentation', note: '' }
        ]
      }
    ];

    return {
      version: 1,
      categories: DEFAULT_CATEGORIES.slice(),
      prestations,
      expenses,
      envelopes,
      recurring,
      shoppingLists,
      settings: { monthlyBudgetCents: 120000, defaultMonthlyBudgetCents: 120000, monthlyBudgets: {} }
    };
  }

  const CURRENCIES = {
    EUR: { code:'EUR', label:'Euro (€)', symbol:'€', decimals:2, locale:'fr-FR' },
    USD: { code:'USD', label:'Dollar US ($)', symbol:'$', decimals:2, locale:'en-US' },
    GBP: { code:'GBP', label:'Livre (£)', symbol:'£', decimals:2, locale:'en-GB' },
    CHF: { code:'CHF', label:'Franc suisse (CHF)', symbol:'CHF', decimals:2, locale:'fr-CH' },
    JPY: { code:'JPY', label:'Yen (¥)', symbol:'¥', decimals:0, locale:'ja-JP' },
    CNY: { code:'CNY', label:'Yuan (¥)', symbol:'¥', decimals:2, locale:'zh-CN' },
    MAD: { code:'MAD', label:'Dirham (MAD)', symbol:'MAD', decimals:2, locale:'fr-MA' },
    XOF: { code:'XOF', label:'Franc CFA (XOF)', symbol:'XOF', decimals:0, locale:'fr-FR' },
    CAD: { code:'CAD', label:'Dollar canadien (CA$)', symbol:'CA$', decimals:2, locale:'en-CA' },
    AED: { code:'AED', label:'Dirham EAU (AED)', symbol:'AED', decimals:2, locale:'fr-FR' }
  };

  function getCurrency(code) { return CURRENCIES[String(code || 'EUR').toUpperCase()] || CURRENCIES.EUR; }
  function currencyDecimals(code) { return getCurrency(code).decimals; }
  function normalizeCurrency(code) { code = String(code || 'EUR').trim().toUpperCase(); return CURRENCIES[code] ? code : code || 'EUR'; }

  function parseAmountToMinor(input, currency) {
    if (input === null || input === undefined) return null;
    let s = String(input).trim();
    if (!s) return null;
    if (!/^[0-9\s+\-*/().,]+$/.test(s)) return null;
    s = s.replace(/,/g, '.').replace(/\s+/g, '');
    if (!s) return null;
    try {
      // eslint-disable-next-line no-new-func
      const val = Function('"use strict"; return (' + s + ')')();
      if (typeof val !== 'number' || !isFinite(val)) return null;
      const decimals = currencyDecimals(currency || 'EUR');
      const factor = Math.pow(10, decimals);
      return Math.round(val * factor);
    } catch (e) {
      return null;
    }
  }

  function minorToMajor(minor, currency) {
    const decimals = currencyDecimals(currency || 'EUR');
    return (Number(minor) || 0) / Math.pow(10, decimals);
  }

  function formatMoneyMinor(minor, currency, opts = {}) {
    const code = normalizeCurrency(currency || 'EUR');
    const dec = currencyDecimals(code);
    const n = minorToMajor(minor, code);
    try {
      return n.toLocaleString('fr-FR', {
        style: 'currency',
        currency: CURRENCIES[code] ? code : 'EUR',
        minimumFractionDigits: opts.compact ? (Number.isInteger(n) ? 0 : dec) : dec,
        maximumFractionDigits: dec
      });
    } catch (e) {
      return formatNumberFR(n, dec) + ' ' + code;
    }
  }

    function formatFxRate(rate, currency) {
    const code = normalizeCurrency(currency);
    const n = Number(rate);
    if (!n || !isFinite(n) || n <= 0) return '';
    return '1 € = ' + formatNumberFR(n, 4) + ' ' + code;
  }

    function enrichExpense(e) {
    const ref = computeRefPrice(e.amountCents, parseQty(e.qty), e.unit);
    e.refPrice = ref ? ref.perBase : null;
    e.refUnit = ref ? ref.baseUnit : null;
    e.baseQty = ref ? ref.baseQty : null;
    e.product = (e.product || '').trim();
    e.store = (e.store || '').trim();
    e.note = e.note || '';
    e.photoIds = Array.isArray(e.photoIds) ? e.photoIds.filter(Boolean).map(String) : [];
    e.prestationId = e.prestationId || '';
    e.domain = e.domain === 'PRO' ? 'PRO' : 'PERSO';
    e.necessity = NECESSITY[e.necessity] ? e.necessity : 'besoin';
    e.qty = (e.qty === null || e.qty === undefined || e.qty === '') ? null : Number(e.qty);
    e.unit = e.unit || '';
    // recurring metadata (optional)
    e.recurringId = e.recurringId || '';
    e.recurringType = e.recurringType || ''; // 'abonnement' | 'credit'
    e.periodStart = e.periodStart || '';
    e.periodEnd = e.periodEnd || '';
    // currency (offline-friendly): budget uses amountCents (EUR). original currency is optional.
    e.currency = normalizeCurrency(e.currency || 'EUR');
    e.eurPending = !!e.eurPending;
    e.paymentMethod = (e.paymentMethod === 'card' || e.paymentMethod === 'cash' || e.paymentMethod === 'other') ? e.paymentMethod : '';
    // warranty (optional)
    e.hasWarranty = !!e.hasWarranty;
    e.warrantyMonths = (e.warrantyMonths != null && e.warrantyMonths !== '' && isFinite(Number(e.warrantyMonths)) && Number(e.warrantyMonths) > 0) ? Math.round(Number(e.warrantyMonths)) : null;
    e.warrantyEnd = e.warrantyEnd || '';
    if (!e.hasWarranty) { e.warrantyMonths = null; e.warrantyEnd = ''; }
    else if (!e.warrantyEnd && e.warrantyMonths && e.date) { e.warrantyEnd = addMonthsToISODate(e.date, e.warrantyMonths); }
    if (e.currency === 'EUR') {
      e.originalAmountCents = Number(e.amountCents) || 0;
      e.fxRate = 1;
      e.eurPending = false;
    } else {
      const dec = currencyDecimals(e.currency);
      if (e.originalAmountCents == null || e.originalAmountCents === '') {
        e.originalAmountCents = null;
      } else {
        e.originalAmountCents = Math.round(Number(e.originalAmountCents) || 0);
      }
      e.fxRate = (e.fxRate != null && e.fxRate !== '' && isFinite(Number(e.fxRate)) && Number(e.fxRate) > 0) ? Number(e.fxRate) : null;
      if ((!e.amountCents || e.amountCents <= 0) && e.originalAmountCents != null && e.fxRate) {
        const originalMajor = e.originalAmountCents / Math.pow(10, dec);
        e.amountCents = Math.round((originalMajor / e.fxRate) * 100);
      }
      if (!Number.isFinite(Number(e.amountCents)) || Number(e.amountCents) < 0) e.amountCents = 0;
    }
    return e;
  }

  function fxWalletBalances() {
    const out = {};
    for (const x of (state.fxExchanges || [])) {
      const cur = normalizeCurrency(x.toCurrency);
      if (cur === 'EUR') continue;
      out[cur] = (out[cur] || 0) + (Number(x.toMinor) || 0);
    }
    for (const e of realExpenses()) {
      const cur = normalizeCurrency(e.currency || 'EUR');
      if (cur === 'EUR') continue;
      if (e.paymentMethod !== 'cash') continue;
      if (e.originalAmountCents == null) continue;
      out[cur] = (out[cur] || 0) - (Number(e.originalAmountCents) || 0);
    }
    return out;
  }

function isPriceObservation(e) { return e && e.type === 'price_observation'; }
  function isRealExpense(e) { return !isPriceObservation(e); }
  function realExpenses() { return state.expenses.filter(isRealExpense); }

  function enrichPriceObservation(e) {
    const ref = computeRefPrice(e.amountCents, parseQty(e.qty), e.unit);
    e.type = 'price_observation';
    e.amountCents = Math.max(0, Number(e.amountCents) || 0);
    e.refPrice = ref ? ref.perBase : null;
    e.refUnit = ref ? ref.baseUnit : null;
    e.baseQty = ref ? ref.baseQty : null;
    e.product = (e.product || '').trim();
    e.store = (e.store || '').trim();
    e.note = e.note || '';
    e.qty = (e.qty === null || e.qty === undefined || e.qty === '') ? null : Number(e.qty);
    e.unit = e.unit || '';
    e.date = e.date || todayISO();
    return e;
  }

  function migrateRecurring(r) {
    if (!r || typeof r !== 'object') return null;
    return {
      id: r.id || uid('rec'),
      type: r.type === 'credit' ? 'credit' : 'abonnement',
      label: r.label || '',
      amountCents: Number(r.amountCents) || 0,
      categoryId: r.categoryId || (r.type === 'credit' ? 'cat_credit' : 'cat_abonnements'),
      domain: r.domain === 'PRO' ? 'PRO' : 'PERSO',
      necessity: NECESSITY[r.necessity] ? r.necessity : 'indispensable',
      startDate: r.startDate || '',
      endDate: r.endDate || '', // empty = ongoing
      dayOfMonth: clamp(Number(r.dayOfMonth) || 1, 1, 31),
      active: r.active !== false,
      note: r.note || ''
    };
  }

  function shoppingItemUnitPriceCents(it) {
    const price = Math.max(0, Number(it && it.priceCents) || 0);
    if (!price) return 0;
    const qty = Number(it && it.qty);
    const mode = it && it.priceMode === 'total' ? 'total' : 'unit';
    if (mode === 'total' && qty > 0) return Math.round(price / qty);
    return price;
  }
  function shoppingItemLineTotalCents(it) {
    const price = Math.max(0, Number(it && it.priceCents) || 0);
    if (!price) return 0;
    const qty = Number(it && it.qty);
    const mode = it && it.priceMode === 'total' ? 'total' : 'unit';
    if (mode === 'total') return price;
    return Math.round(price * (qty > 0 ? qty : 1));
  }

  function migrateShoppingItem(it) {
    if (!it || typeof it !== 'object') return null;
    const qty = parseQty(it.qty);
    const priceMode = it.priceMode === 'total' ? 'total' : 'unit';
    return {
      id: it.id || uid('sitem'),
      name: String(it.name || '').trim(),
      qty: qty,
      unit: it.unit || '',
      priceCents: Math.max(0, Number(it.priceCents) || 0),
      priceMode, // 'unit' = prix par unité/pièce/kg... ; 'total' = prix total de la ligne
      necessity: NECESSITY[it.necessity] ? it.necessity : 'besoin',
      checked: !!it.checked,
      unavailable: !!it.unavailable,
      convertedExpenseId: it.convertedExpenseId || '',
      categoryId: it.categoryId || 'cat_alimentation',
      note: it.note || ''
    };
  }

  function migrateShoppingList(l) {
    if (!l || typeof l !== 'object') return null;
    const items = Array.isArray(l.items) ? l.items.map(migrateShoppingItem).filter(Boolean) : [];
    return {
      id: l.id || uid('slist'),
      name: String(l.name || 'Liste de courses').trim(),
      domain: l.domain === 'PRO' ? 'PRO' : 'PERSO',
      month: l.month || monthKey(todayISO()),
      prestationId: l.prestationId || '',
      note: l.note || '',
      items,
      createdAt: l.createdAt || todayISO()
    };
  }

  // ---------- UI PREFS ----------
  const UI_PREFS_KEY = 'yusuan_ui_prefs_v1';
  function loadUiPrefs() {
    try {
      const raw = localStorage.getItem(UI_PREFS_KEY);
      if (!raw) return {};
      const p = JSON.parse(raw);
      return (p && typeof p === 'object') ? p : {};
    } catch { return {}; }
  }
  function saveUiPrefs() {
    try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(uiPrefs)); } catch {}
  }
  let uiPrefs = loadUiPrefs();

  // ---------- STATE & DERIVED ----------
  let state = loadState();
  let currentMonth = monthKey(todayISO());
  let currentPage = 'home';
  let prestationFilter = 'all';
  let currentShoppingListId = (state.shoppingLists && state.shoppingLists[0] && state.shoppingLists[0].id) || null;
  let navHistory = [];

  function getCategory(id) { return state.categories.find(c => c.id === id) || { id, name: 'Autre', color: '#8a827d', defaultNecessity: 'besoin' }; }
  function getPrestation(id) { return state.prestations.find(p => p.id === id) || null; }

  function expensesForMonth(ym) { return state.expenses.filter(e => isRealExpense(e) && monthKey(e.date) === ym); }
  function expensesForPrestation(prestationId) { return state.expenses.filter(e => isRealExpense(e) && e.prestationId === prestationId); }

  function centsRound(n) { return Math.round(Number(n) || 0); }
  function sumCents(items) { return items.reduce((a, e) => a + (Number(e.amountCents) || 0), 0); }

  function monthTotals(ym) {
    const items = expensesForMonth(ym);
    const total = sumCents(items);
    const byNecessity = { indispensable: 0, besoin: 0, dispensable: 0 };
    const byDomain = { PRO: 0, PERSO: 0 };
    const byCategory = {};
    for (const e of items) {
      byNecessity[e.necessity] = (byNecessity[e.necessity] || 0) + e.amountCents;
      byDomain[e.domain] = (byDomain[e.domain] || 0) + e.amountCents;
      byCategory[e.categoryId] = (byCategory[e.categoryId] || 0) + e.amountCents;
    }
    return { items, total, byNecessity, byDomain, byCategory };
  }

  function prestationMetrics(p) {
    const spent = sumCents(expensesForPrestation(p.id));
    const deposit = Number(p.depositCents) || 0;
    const total = Number(p.totalCents) || 0;
    const budget = Number(p.budgetCents) || 0;
    const remainingOnDeposit = deposit - spent;
    const ratio = deposit > 0 ? (spent / deposit) * 100 : (budget > 0 ? (spent / budget) * 100 : 0);
    const margin = total - spent;
    const remainingToBill = total - deposit; // simple: total - acompte (encaissements avancés v1.2)
    let level = 'ok';
    if (ratio >= THRESHOLDS.over) level = 'over';
    else if (ratio >= THRESHOLDS.danger) level = 'danger';
    else if (ratio >= THRESHOLDS.warn) level = 'warn';
    return { spent, deposit, total, budget, remainingOnDeposit, ratio, margin, remainingToBill, level };
  }

  function prestationRemaining(prestationId) {
    const p = getPrestation(prestationId);
    if (!p) return null;
    const m = prestationMetrics(p);
    const remaining = (m.deposit > 0 ? m.remainingOnDeposit : (m.budget > 0 ? (m.budget - m.spent) : (m.total - m.spent)));
    return { prestation: p, metrics: m, remaining };
  }

  function budgetForMonth(ym) {
    // global budget + sum of envelopes (envelopes are informative; global is the main cap)
    const envs = state.envelopes.filter(e => e.month === ym);
    const envTotal = sumCents(envs.map(e => ({ amountCents: e.amountCents })));
    const monthOverride = state.settings.monthlyBudgets && typeof state.settings.monthlyBudgets[ym] === 'number'
      ? state.settings.monthlyBudgets[ym]
      : null;
    const defaultBudget = Number(state.settings.defaultMonthlyBudgetCents) || Number(state.settings.monthlyBudgetCents) || 0;
    const globalBudget = monthOverride !== null ? monthOverride : defaultBudget;
    const isOverride = monthOverride !== null;
    return { envs, envTotal, globalBudget, effective: globalBudget > 0 ? globalBudget : envTotal, isOverride, defaultBudget, monthOverride };
  }

  // ---------- RENDERING ----------
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function showToast(message, type = 'info', opts = {}) {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : '');
    const msg = document.createElement('span');
    msg.textContent = message;
    el.appendChild(msg);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 220);
    };
    if (opts && opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = opts.actionLabel;
      btn.addEventListener('click', () => { try { opts.onAction(); } finally { close(); } });
      el.appendChild(btn);
    }
    container.appendChild(el);
    setTimeout(close, opts && opts.duration ? opts.duration : (opts && opts.actionLabel ? 5000 : 3000));
  }

  function navigate(page, opts = {}) {
    const push = opts.push !== false;
    const scroll = opts.scroll !== false;
    if (push && currentPage && currentPage !== page) {
      navHistory.push(currentPage);
      if (navHistory.length > 30) navHistory.shift();
    }
    currentPage = page;
    qsa('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
    // bottom nav: highlight "Plus" when on secondary pages
    const morePages = ['prestations','depenses','prix','analyse','plus'];
    const navActive = morePages.includes(page) ? 'plus' : page;
    qsa('.nav-item[data-page]').forEach(btn => btn.classList.toggle('active', btn.dataset.page === navActive));

    const sub = { home: 'Suivi des dépenses & prestations', prestations: 'Acompte, dépenses et marge', depenses: 'Toutes les dépenses', courses: 'Préparer les achats et respecter le budget', prix: 'Historique des prix de référence', budget: 'Enveloppes et répartition', analyse: 'Comparer les dépenses, budgets et prix', plus: 'Outils, données et réglages' };
    $('topbarSubtitle').textContent = sub[page] || sub.home;
    updateBackButton();
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  function goBack() {
    // close topmost modal first
    const open = qsa('.modal-overlay.open');
    if (open.length) { closeModal(open[open.length - 1].id); return; }
    if (navHistory.length) {
      const prev = navHistory.pop();
      navigate(prev, { push: false });
      return;
    }
    if (currentPage !== 'home') navigate('home', { push: false });
  }

  function updateBackButton() {
    const btn = $('btnBack');
    if (!btn) return;
    const show = navHistory.length > 0 || currentPage !== 'home';
    btn.classList.toggle('visible', show);
  }

  function render() {
    renderMonthLabel();
    renderHome();
    renderPrestations();
    renderExpenses();
    renderShopping();
    renderPrices();
    renderBudget();
    renderAnalysis();
    renderPriceAnalysis();
    renderCategorySelects();
    renderPrestationSelects();
    renderDatalists();
    updateStorageInfo();
  }

  function renderMonthLabel() {
    $('monthLabel').textContent = monthLabelFR(currentMonth);
    $('envelopeMonthLabel').textContent = monthLabelFR(currentMonth);
    const mlb = $('monthLabelBudget');
    if (mlb) mlb.textContent = monthLabelFR(currentMonth);
  }

  function renderHomeFx() {
    const panel = $('homeFxPanel');
    const el = $('homeFxBalances');
    const hint = $('homeFxHint');
    if (!el) return;
    const balances = fxWalletBalances();
    const entries = Object.entries(balances).sort((a,b)=>a[0].localeCompare(b[0]));
    const show = (state.settings && state.settings.travelMode) || entries.length > 0;
    if (panel) panel.style.display = show ? '' : 'none';
    if (!show) return;
    if (!entries.length) {
      el.innerHTML = '<div class="muted small">Aucun solde devise. Ajoute un change dans “Devises & changes”.</div>';
    } else {
      el.innerHTML = entries.map(([cur, minor]) => `
        <div class="fx-balance-item ${minor < 0 ? 'is-neg' : ''}">
          <div class="fx-balance-cur">${escapeHTML(cur)}</div>
          <div class="fx-balance-val">${escapeHTML(formatMoneyMinor(minor, cur))}</div>
          <div class="fx-balance-sub muted small">${minor < 0 ? 'Négatif (à vérifier)' : 'Cash estimé restant'}</div>
        </div>`).join('');
    }
    if (hint) {
      if (state.settings && state.settings.travelMode) {
        const tc = normalizeCurrency(state.settings.travelCurrency || 'EUR');
        hint.textContent = tc !== 'EUR'
          ? `Mode voyage actif : devise par défaut ${tc}. Le taux EUR est proposé automatiquement.`
          : 'Mode voyage actif. Choisis une devise par défaut dans Réglages.';
      } else {
        hint.textContent = 'Astuce : active le mode voyage dans Réglages pour pré-sélectionner ta devise.';
      }
    }
  }

  function renderHome() {
    const t = monthTotals(currentMonth);
    const b = budgetForMonth(currentMonth);

    $('kpiSpent').textContent = formatEUR(t.total);
    const spentMeta = t.items.length + ' dépense' + (t.items.length > 1 ? 's' : '');
    $('kpiSpentMeta').textContent = spentMeta;

    $('kpiBudget').textContent = b.effective > 0 ? formatEUR(b.effective) : '—';
    if (b.globalBudget > 0) {
      $('kpiBudgetMeta').textContent = b.isOverride ? 'Budget spécifique à ce mois' : 'Budget par défaut appliqué';
    } else {
      $('kpiBudgetMeta').textContent = b.envTotal > 0 ? 'Somme des enveloppes' : 'Définir un budget dans Réglages';
    }

    const remaining = b.effective - t.total;
    const days = daysRemainingInMonth(currentMonth);
    if (b.effective > 0) {
      const perDay = Math.round(remaining / Math.max(1, days));
      $('kpiPerDay').textContent = formatEUR(perDay);
      $('kpiPerDayMeta').textContent = (remaining >= 0 ? formatEUR(remaining) + ' restants' : 'Dépassement de ' + formatEUR(Math.abs(remaining))) + ' · ' + days + ' j restants';
      $('kpiPerDay').style.color = remaining < 0 ? 'var(--danger)' : 'var(--red)';
    } else {
      $('kpiPerDay').textContent = '—';
      $('kpiPerDayMeta').textContent = 'Définis un budget mensuel';
      $('kpiPerDay').style.color = '';
    }

    const disp = t.byNecessity.dispensable || 0;
    $('kpiDispensable').textContent = formatEUR(disp);
    const dispPct = t.total > 0 ? Math.round((disp / t.total) * 100) : 0;
    $('kpiDispensableMeta').textContent = t.total > 0 ? dispPct + ' % du total du mois' : 'Sur le mois sélectionné';

    renderDonut(t);
    renderAlerts();
    renderHomeFx();
    renderRecentExpenses(t);
  }

  function renderDonut(t) {
    const total = t.total || 0;
    const parts = [
      { key: 'indispensable', value: t.byNecessity.indispensable || 0 },
      { key: 'besoin',        value: t.byNecessity.besoin || 0 },
      { key: 'dispensable',   value: t.byNecessity.dispensable || 0 }
    ];
    // donut circumference in SVG units with r=15.9155 => C = 100
    const C = 100;
    let offset = 25; // start at top
    const segs = {
      indispensable: document.querySelector('.seg-indispensable'),
      besoin: document.querySelector('.seg-besoin'),
      dispensable: document.querySelector('.seg-dispensable')
    };
    parts.forEach(p => {
      const pct = total > 0 ? (p.value / total) * 100 : 0;
      const seg = segs[p.key];
      seg.setAttribute('stroke-dasharray', pct.toFixed(3) + ' ' + (C - pct).toFixed(3));
      seg.setAttribute('stroke-dashoffset', offset.toFixed(3));
      offset -= pct;
    });
    $('donutCenterValue').textContent = formatEUR(total, { compact: true });
    $('necessityTotal').textContent = total > 0 ? formatEUR(total) : 'Aucune dépense';

    $('necessityLegend').innerHTML = parts.map(p => {
      const pct = total > 0 ? Math.round((p.value / total) * 100) : 0;
      const meta = NECESSITY[p.key];
      return `
        <div class="legend-block">
          <div class="legend-row">
            <span class="legend-dot ${meta.class}"></span>
            <span class="legend-name">${meta.label}</span>
            <span class="legend-value">${formatEUR(p.value)}</span>
            <span class="legend-pct">${pct} %</span>
          </div>
          <div class="legend-bar-track"><div class="legend-bar ${meta.class}" style="width:${pct}%"></div></div>
        </div>`;
    }).join('');
  }

  function renderAlerts() {
    const active = state.prestations
      .map(p => ({ p, m: prestationMetrics(p) }))
      .filter(x => x.m.deposit > 0 && x.m.ratio >= THRESHOLDS.warn && x.p.status !== 'payee');

    $('alertCount').textContent = String(active.length);
    const container = $('alertsList');

    if (active.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">✓</div><div>Aucune alerte</div><p>Les acomptes des prestations en cours sont sous contrôle.</p></div>`;
    } else {
      const levelLabel = { warn: 'Vigilance 70 %', danger: 'Danger 90 %', over: 'Dépassement 100 %' };
      const icon = { warn: '!', danger: '!', over: '×' };
      container.innerHTML = active
        .sort((a, b) => b.m.ratio - a.m.ratio)
        .map(({ p, m }) => {
          const over = m.spent - m.deposit;
          const text = over > 0
            ? `Dépassement de ${formatEUR(over)} sur l'acompte (${formatEUR(m.spent)} / ${formatEUR(m.deposit)}).`
            : `Il reste ${formatEUR(m.remainingOnDeposit)} sur l'acompte (${formatEUR(m.spent)} / ${formatEUR(m.deposit)}).`;
          return `
            <div class="alert-item ${m.level}" data-open-prestation="${p.id}" role="button" tabindex="0">
              <div class="alert-icon">${icon[m.level]}</div>
              <div class="alert-body">
                <div class="alert-title">${escapeHTML(p.name)} <span class="pill ${m.level}" style="margin-left:6px">${levelLabel[m.level]}</span></div>
                <div class="alert-text">${text}</div>
              </div>
            </div>`;
        }).join('');

      container.querySelectorAll('[data-open-prestation]').forEach(el => {
        el.addEventListener('click', () => openPrestationDetail(el.dataset.openPrestation));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openPrestationDetail(el.dataset.openPrestation); });
      });
    }

    renderWarrantyAlerts();
  }

  function renderWarrantyAlerts() {
    const container = $('warrantyAlertsList');
    const countEl = $('warrantyAlertCount');
    if (!container) return;
    const items = realExpenses()
      .map(e => ({ e, w: warrantyStatus(e) }))
      .filter(x => x.w && x.w.level !== 'ok')
      .sort((a,b) => a.w.daysLeft - b.w.daysLeft || (b.e.date||'').localeCompare(a.e.date||''));
    if (countEl) countEl.textContent = String(items.length);
    if (!items.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">✓</div><div>Aucune alerte garantie</div><p>Les garanties enregistrées sont encore valides, ou aucune garantie n'est suivie.</p></div>`;
      return;
    }
    const label = { warn: 'Fin proche', danger: 'Expire très bientôt', expired: 'Expirée' };
    container.innerHTML = items.map(({ e, w }) => {
      const days = w.daysLeft;
      const when = days < 0 ? `expirée depuis ${Math.abs(days)} j` : (days === 0 ? "expire aujourd'hui" : `expire dans ${days} j`);
      const icon = days < 0 ? '!' : '⏰';
      const cls = w.level === 'expired' ? 'over' : w.level;
      const product = e.product || e.label || 'Produit';
      return `
        <div class="alert-item ${cls}" data-edit-expense="${e.id}" role="button" tabindex="0">
          <div class="alert-icon">${icon}</div>
          <div class="alert-body">
            <div class="alert-title">${escapeHTML(product)} <span class="pill ${cls}" style="margin-left:6px">${label[w.level]}</span></div>
            <div class="alert-text">${escapeHTML(when)} (fin : ${escapeHTML(formatDateShort(e.warrantyEnd))}). ${e.store ? 'Enseigne : ' + escapeHTML(e.store) + '.' : ''}</div>
          </div>
        </div>`;
    }).join('');
    container.querySelectorAll('[data-edit-expense]').forEach(el => {
      const open = () => openExpenseModal(el.dataset.editExpense);
      el.addEventListener('click', open);
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') open(); });
    });
  }

  function renderRecentExpenses(t) {
    const container = $('recentExpenses');
    const items = t.items.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id)).slice(0, 6);
    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">+</div><div>Aucune dépense ce mois</div><p>Ajoute ta première dépense avec le bouton +.</p></div>`;
      return;
    }
    container.innerHTML = items.map(expenseRowHTML).join('');
    bindExpenseRowClicks(container);
  }

  function expenseRowHTML(e) {
    const cat = getCategory(e.categoryId);
    const dm = dayMonthParts(e.date);
    const p = e.prestationId ? getPrestation(e.prestationId) : null;
    const metaParts = [`<span>${escapeHTML(cat.name)}</span>`];
    if (p) metaParts.push('<span class="dot"></span><span>Prestation: ' + escapeHTML(p.name) + '</span>');
    else metaParts.push('<span class="dot"></span><span>' + (e.domain === 'PRO' ? 'Pro' : 'Perso') + '</span>');
    if (e.store) metaParts.push('<span class="dot"></span><span>' + escapeHTML(e.store) + '</span>');
    if (e.currency && e.currency !== 'EUR' && e.originalAmountCents != null) {
      metaParts.push('<span class="dot"></span><span>' + escapeHTML(formatMoneyMinor(e.originalAmountCents, e.currency)) + (e.fxRate ? ' · ' + escapeHTML(formatFxRate(e.fxRate, e.currency)) : '') + '</span>');
    }
    if (e.currency && e.currency !== 'EUR' && e.paymentMethod) {
      const pm = e.paymentMethod === 'cash' ? 'Espèces' : (e.paymentMethod === 'card' ? 'CB' : 'Autre');
      metaParts.push('<span class="dot"></span><span>' + pm + '</span>');
    }
    if (e.eurPending) metaParts.push('<span class="dot"></span><span style="color:#b45309;font-weight:700">EUR à confirmer</span>');
    const w = warrantyStatus(e);
    if (w) {
      const cls = w.level==='expired'?'over':(w.level==='danger'?'danger':(w.level==='warn'?'warn':'muted'));
      const txt = w.daysLeft < 0 ? `Garantie expirée (${formatDateShort(e.warrantyEnd)})` : (w.daysLeft===0 ? `Garantie: dernier jour` : `Garantie: ${w.daysLeft} j (fin ${formatDateShort(e.warrantyEnd)})`);
      metaParts.push(`<span class="dot"></span><span class="pill ${cls}" style="padding:2px 8px;font-size:10px">${escapeHTML(txt)}</span>`);
    }
    const n = NECESSITY[e.necessity] || NECESSITY.besoin;
    const ref = (e.refPrice && e.refUnit) ? `<div class="expense-meta" style="margin-top:4px"><span style="color:#8a5a4a">${escapeHTML(formatNumberFR(e.refPrice, e.refPrice < 1 ? 3 : 2))} €/${escapeHTML(e.refUnit)}</span>${e.qty ? '<span class="dot"></span><span>' + escapeHTML(String(e.qty)) + ' ' + escapeHTML(e.unit || '') + '</span>' : ''}</div>` : '';
    return `
      <div class="expense-item" data-edit-expense="${e.id}" role="button" tabindex="0">
        <div class="expense-date-col">
          <span class="expense-day">${dm.day}</span>
          <span class="expense-mon">${dm.mon}</span>
        </div>
        <div class="expense-main">
          <div class="expense-label">${escapeHTML(e.label)}</div>
          <div class="expense-meta">${metaParts.join('')}</div>
          ${ref}
        </div>
        <div class="expense-right">
          <div class="expense-amount">-${formatEUR(e.amountCents)}${(e.currency && e.currency !== 'EUR' && e.originalAmountCents != null) ? `<div class="expense-amount-original">${escapeHTML(formatMoneyMinor(e.originalAmountCents, e.currency))}</div>` : ''}</div>
          <div class="necessity-tag ${n.class}"><span class="n-dot"></span>${n.label}</div>
        </div>
      </div>`;
  }

  function bindExpenseRowClicks(container) {
    container.querySelectorAll('[data-edit-expense]').forEach(el => {
      const open = () => openExpenseModal(el.dataset.editExpense);
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  // ---------- PRESTATIONS PAGE ----------
  function renderPrestations() {
    const container = $('prestationsList');
    const filter = prestationFilter;
    let items = state.prestations.slice();
    if (filter !== 'all') items = items.filter(p => p.status === filter);

    // sort: en_cours first, then devis, livree, payee, then date desc
    const order = { en_cours: 0, devis: 1, livree: 2, payee: 3 };
    items.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (b.date || '').localeCompare(a.date || ''));

    if (items.length === 0) {
      container.innerHTML = `<div class="panel" style="grid-column:1/-1"><div class="empty-state"><div class="empty-icon">📋</div><div>Aucune prestation</div><p>Crée une prestation pour suivre l'acompte et les dépenses associées.</p></div></div>`;
      return;
    }

    container.innerHTML = items.map(p => {
      const m = prestationMetrics(p);
      const st = STATUS[p.status] || STATUS.en_cours;
      const gaugePct = m.deposit > 0 ? (m.spent / m.deposit) * 100 : (m.budget > 0 ? (m.spent / m.budget) * 100 : 0);
      const gaugeWidth = clamp(gaugePct, 0, 100);
      const gaugeClass = m.level === 'ok' ? '' : m.level;
      const ratioLabel = (m.deposit > 0 || m.budget > 0) ? Math.round(gaugePct) + ' %' : '—';
      const basis = m.deposit > 0 ? 'de l\'acompte' : (m.budget > 0 ? 'du budget prévu' : 'aucun plafond défini');
      const overText = m.deposit > 0 && m.spent > m.deposit
        ? `<span class="over-text">Dépassement ${formatEUR(m.spent - m.deposit)}</span>`
        : (m.deposit > 0 ? `<span>Reste ${formatEUR(Math.max(0, m.remainingOnDeposit))}</span>` : '<span></span>');
      const marginClass = m.margin < 0 ? 'neg' : (m.total > 0 ? 'pos' : '');

      return `
        <article class="prestation-card" data-open-prestation="${p.id}" role="button" tabindex="0">
          <div class="prestation-card-top">
            <div style="min-width:0">
              <div class="prestation-name">${escapeHTML(p.name)}</div>
              <div class="prestation-client">${escapeHTML(p.client || 'Client non renseigné')}${p.date ? ' · ' + escapeHTML(formatDateShort(p.date)) : ''}</div>
            </div>
            <span class="status-pill ${st.class}">${st.label}</span>
          </div>

          <div class="gauge-block">
            <div class="gauge-head">
              <span class="gauge-head-label">Dépenses / ${basis}</span>
              <span class="gauge-head-value">${formatEUR(m.spent)} <span style="color:#a8a19c;font-weight:500">/ ${formatEUR(m.deposit > 0 ? m.deposit : m.budget)}</span></span>
            </div>
            <div class="gauge-track">
              <div class="gauge-fill ${gaugeClass}" style="width:${gaugeWidth}%"></div>
            </div>
            <div class="gauge-meta">
              <span>${ratioLabel} consommé</span>
              ${overText}
            </div>
          </div>

          <div class="prestation-figures">
            <div>
              <span class="fig-label">Acompte</span>
              <span class="fig-value">${m.deposit > 0 ? formatEUR(m.deposit) : '—'}</span>
            </div>
            <div>
              <span class="fig-label">Marge</span>
              <span class="fig-value ${marginClass}">${m.total > 0 ? formatEUR(m.margin) : '—'}</span>
            </div>
            <div>
              <span class="fig-label">À facturer</span>
              <span class="fig-value">${m.total > 0 ? formatEUR(Math.max(0, m.remainingToBill)) : '—'}</span>
            </div>
          </div>

          <div class="prestation-footer">
            <span>${expensesForPrestation(p.id).length} dépense(s) liée(s)</span>
            <span style="color:var(--red);font-weight:600">Voir le détail →</span>
          </div>
        </article>`;
    }).join('');

    container.querySelectorAll('[data-open-prestation]').forEach(el => {
      const open = () => openPrestationDetail(el.dataset.openPrestation);
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  // ---------- EXPENSES PAGE ----------
  function getExpenseFilters() {
    return {
      q: ($('expenseSearch') && $('expenseSearch').value) || '',
      domain: ($('filterDomain') && $('filterDomain').value) || 'all',
      necessity: ($('filterNecessity') && $('filterNecessity').value) || 'all',
      cat: ($('filterCategory') && $('filterCategory').value) || 'all',
      prest: ($('filterPrestation') && $('filterPrestation').value) || 'all',
      sort: ($('expenseSort') && $('expenseSort').value) || 'date_desc',
    };
  }

  function applySavedExpenseFilters() {
    const f = (uiPrefs && uiPrefs.expenseFilters) || {};
    if ($('expenseSearch') && typeof f.q === 'string') $('expenseSearch').value = f.q;
    if ($('filterDomain') && f.domain) $('filterDomain').value = f.domain;
    if ($('filterNecessity') && f.necessity) $('filterNecessity').value = f.necessity;
    if ($('expenseSort') && f.sort) $('expenseSort').value = f.sort;
    pendingExpenseFilterValues = { cat: f.cat || 'all', prest: f.prest || 'all' };
  }
  let pendingExpenseFilterValues = null;
  function applyPendingExpenseFilterValues() {
    if (!pendingExpenseFilterValues) return;
    if ($('filterCategory') && pendingExpenseFilterValues.cat && Array.from($('filterCategory').options).some(o=>o.value===pendingExpenseFilterValues.cat)) $('filterCategory').value = pendingExpenseFilterValues.cat;
    if ($('filterPrestation') && pendingExpenseFilterValues.prest && Array.from($('filterPrestation').options).some(o=>o.value===pendingExpenseFilterValues.prest)) $('filterPrestation').value = pendingExpenseFilterValues.prest;
    pendingExpenseFilterValues = null;
  }

  function persistExpenseFilters() {
    uiPrefs = uiPrefs || {};
    uiPrefs.expenseFilters = getExpenseFilters();
    saveUiPrefs();
  }

  function sortExpenses(items, sortKey) {
    const arr = items.slice();
    const byDateDesc = (a,b) => (b.date || '').localeCompare(a.date || '') || String(b.id||'').localeCompare(String(a.id||''));
    const byDateAsc = (a,b) => (a.date || '').localeCompare(b.date || '') || String(a.id||'').localeCompare(String(b.id||''));
    const byAmountDesc = (a,b) => (Number(b.amountCents)||0) - (Number(a.amountCents)||0) || byDateDesc(a,b);
    const byAmountAsc = (a,b) => (Number(a.amountCents)||0) - (Number(b.amountCents)||0) || byDateDesc(a,b);
    const byCategory = (a,b) => getCategory(a.categoryId).name.localeCompare(getCategory(b.categoryId).name,'fr') || byDateDesc(a,b);
    if (sortKey === 'date_asc') arr.sort(byDateAsc);
    else if (sortKey === 'amount_desc') arr.sort(byAmountDesc);
    else if (sortKey === 'amount_asc') arr.sort(byAmountAsc);
    else if (sortKey === 'category') arr.sort(byCategory);
    else arr.sort(byDateDesc);
    return arr;
  }

  function renderExpenses() {
    const container = $('expensesList');
    const f = getExpenseFilters();
    const q = normalizeName(f.q || '');

    let items = state.expenses.slice();
    // show current month by default (existing behavior)
    items = items.filter(e => monthKey(e.date) === currentMonth);

    if (q) {
      items = items.filter(e => {
        const hay = [e.label, e.product, e.store, e.note, getCategory(e.categoryId).name, (getPrestation(e.prestationId) || {}).name || ''].join(' ').toLowerCase();
        return hay.normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q);
      });
    }
    if (f.domain !== 'all') items = items.filter(e => e.domain === f.domain);
    if (f.necessity !== 'all') items = items.filter(e => e.necessity === f.necessity);
    if (f.cat !== 'all') items = items.filter(e => e.categoryId === f.cat);
    if (f.prest !== 'all') {
      if (f.prest === '_none') items = items.filter(e => !e.prestationId);
      else items = items.filter(e => e.prestationId === f.prest);
    }
    items = sortExpenses(items, f.sort);

    const total = sumCents(items);
    const disp = sumCents(items.filter(e => e.necessity === 'dispensable'));
    $('expenseSummary').innerHTML = `
      <span><strong>${items.length}</strong> dépense(s)</span>
      <span class="sep">·</span>
      <span>Total : <strong>${formatEUR(total)}</strong></span>
      <span class="sep">·</span>
      <span>Dont dispensable : <strong style="color:#c44f3a">${formatEUR(disp)}</strong></span>
      <span class="sep">·</span>
      <span class="muted">Mois : ${escapeHTML(monthLabelFR(currentMonth))}</span>
    `;

    if (items.length === 0) {
      container.innerHTML = `<div class="panel"><div class="empty-state"><div class="empty-icon">∅</div><div>Aucune dépense trouvée</div><p>Modifie les filtres ou ajoute une dépense.</p></div></div>`;
      return;
    }
    container.innerHTML = `<div class="panel" style="padding:8px 16px">${items.map(expenseRowHTML).join('')}</div>`;
    bindExpenseRowClicks(container);
  }

  // ---------- PRICES PAGE ----------
  function renderPrices() {
    const container = $('priceList');
    // group expenses + price observations that have a ref price and a product name
    const priced = state.expenses
      .filter(e => e.refPrice && e.refUnit && e.product)
      .slice()
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    if (priced.length === 0) {
      container.innerHTML = `<div class="panel" style="grid-column:1/-1"><div class="empty-state"><div class="empty-icon">🏷</div><div>Aucun prix suivi</div><p>Ajoute une dépense avec quantité/produit, ou un relevé de prix (sans impact budget), pour suivre l'évolution.</p></div></div>`;
      return;
    }

    const groups = new Map();
    for (const e of priced) {
      const key = normalizeName(e.product) + '||' + (e.refUnit || '');
      if (!groups.has(key)) groups.set(key, { product: e.product, refUnit: e.refUnit, items: [] });
      groups.get(key).items.push(e);
    }

    const cards = Array.from(groups.values()).sort((a, b) => a.product.localeCompare(b.product, 'fr'));
    container.innerHTML = cards.map(g => {
      const items = g.items.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const latest = items[0];
      const prev = items[1];
      let deltaHTML = `<span class="price-delta flat">1 relevé</span>`;
      if (prev) {
        const diff = latest.refPrice - prev.refPrice;
        const pct = prev.refPrice > 0 ? (diff / prev.refPrice) * 100 : 0;
        if (Math.abs(pct) < 0.5) {
          deltaHTML = `<span class="price-delta flat">Stable</span>`;
        } else if (diff > 0) {
          deltaHTML = `<span class="price-delta up">▲ +${formatNumberFR(pct, 1)} %</span>`;
        } else {
          deltaHTML = `<span class="price-delta down">▼ ${formatNumberFR(pct, 1)} %</span>`;
        }
      }

      const min = items.reduce((m, e) => Math.min(m, e.refPrice), Infinity);
      const max = items.reduce((m, e) => Math.max(m, e.refPrice), -Infinity);

      const history = items.slice(0, 5).map(e => {
        const obs = isPriceObservation(e);
        const badge = obs ? '<span class="source-badge obs">Relevé</span>' : '<span class="source-badge buy">Achat</span>';
        const action = obs ? ` data-edit-priceobs="${e.id}" role="button" tabindex="0"` : '';
        return `
        <div class="price-hist-row ${obs ? 'clickable' : ''}"${action}>
          <span>${escapeHTML(formatDateShort(e.date))}${e.store ? ' · ' + escapeHTML(e.store) : ''} ${badge}</span>
          <span>${formatNumberFR(e.refPrice, e.refPrice < 1 ? 3 : 2)} €/${escapeHTML(e.refUnit)}${e.qty ? ' <span style="color:#a8a19c">(' + escapeHTML(String(e.qty)) + ' ' + escapeHTML(e.unit || '') + ')</span>' : ''}</span>
        </div>`;
      }).join('');

      return `
        <article class="price-card">
          <div class="price-card-top">
            <div style="min-width:0">
              <div class="price-product">${escapeHTML(g.product)}</div>
              <div class="price-store">${escapeHTML(latest.store || 'Enseigne non renseignée')} · ${items.length} relevé(s)</div>
            </div>
            <div style="text-align:right">
              <div class="price-ref">${formatNumberFR(latest.refPrice, latest.refPrice < 1 ? 3 : 2)} €<span class="price-ref-unit">/${escapeHTML(g.refUnit)}</span></div>
              <div style="margin-top:6px">${deltaHTML}</div>
            </div>
          </div>
          <div class="price-history">
            <div class="price-hist-row"><span>Min / Max observé</span><span>${formatNumberFR(min, min < 1 ? 3 : 2)} € — ${formatNumberFR(max, max < 1 ? 3 : 2)} € / ${escapeHTML(g.refUnit)}</span></div>
            ${history}
          </div>
        </article>`;
    }).join('');

    container.querySelectorAll('[data-edit-priceobs]').forEach(el => {
      const open = () => openPriceObsModal(el.dataset.editPriceobs);
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  // ---------- BUDGET PAGE ----------
  function renderBudgetGlobal(b) {
    const monthName = monthLabelFR(currentMonth);
    const nameEl = $('budgetMonthName');
    if (nameEl) nameEl.textContent = monthName;
    const pill = $('budgetMonthPill');
    if (pill) pill.textContent = b.isOverride ? 'Exception ce mois' : 'Budget par défaut';
    const input = $('monthlyBudgetInput');
    if (input) {
      const v = b.isOverride ? b.monthOverride : b.defaultBudget;
      input.value = v ? formatAmountInput(v) : '';
    }
    const hint = $('budgetGlobalHint');
    if (hint) {
      if (b.isOverride) {
        hint.innerHTML = `Ce mois utilise un budget spécifique de <strong>${escapeHTML(formatEUR(b.monthOverride || 0))}</strong>. Budget par défaut : ${escapeHTML(formatEUR(b.defaultBudget || 0))}.`;
      } else {
        hint.innerHTML = b.defaultBudget > 0
          ? `Budget par défaut appliqué : <strong>${escapeHTML(formatEUR(b.defaultBudget))}</strong>. Tu peux modifier ce mois sans changer le défaut.`
          : `Aucun budget global défini. Saisis un montant puis applique-le à ce mois ou définis-le par défaut.`;
      }
    }
  }

  function recurringGeneratedForMonth(r, ym) {
    if (!r || !r.id) return false;
    return state.expenses.some(e => e.recurringId === r.id && monthKey(e.date) === ym);
  }

  function generateRecurringExpense(id) {
    const r = state.recurring.find(x => x.id === id);
    if (!r) return;
    if (r.endDate && r.endDate < todayISO()) { showToast('Cet abonnement/crédit est terminé.', 'error'); return; }
    if (recurringGeneratedForMonth(r, currentMonth)) { showToast('Dépense déjà générée pour ce mois.', 'error'); return; }
    const day = Math.min(28, Math.max(1, Number(r.dayOfMonth) || 1));
    const date = currentMonth + '-' + String(day).padStart(2, '0');
    const payload = enrichExpense({
      id: uid('exp'),
      date,
      amountCents: Number(r.amountCents) || 0,
      label: r.label || 'Échéance',
      categoryId: r.categoryId || 'cat_divers',
      necessity: r.necessity || 'besoin',
      domain: r.domain || 'PERSO',
      prestationId: '',
      qty: null,
      unit: '',
      product: '',
      store: '',
      note: r.note || '',
      recurringId: r.id
    });
    state.expenses.push(payload);
    saveState();
    render();
    showToast(`Dépense générée : ${payload.label} (${formatEUR(payload.amountCents)}).`, 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        state.expenses = state.expenses.filter(e => e.id !== payload.id);
        saveState();
        render();
        showToast('Génération annulée.', 'success');
      }
    });
  }

  function renderRecurring() {
    const container = $('recurringList');
    if (!container) return;
    if (!state.recurring.length) {
      container.innerHTML = `<div class="empty-state" style="padding:14px 0"><div>Aucun abonnement/crédit</div><p>Ajoute un abonnement ou un crédit pour suivre les échéances.</p></div>`;
      return;
    }
    const items = state.recurring.slice().sort((a,b) => (a.dayOfMonth||1)-(b.dayOfMonth||1) || (a.label||'').localeCompare(b.label||'','fr'));
    container.innerHTML = items.map(r => {
      const cat = getCategory(r.categoryId);
      const type = r.type === 'credit' ? 'Crédit' : 'Abonnement';
      const period = [r.startDate ? formatDateShort(r.startDate) : null, r.endDate ? formatDateShort(r.endDate) : null].filter(Boolean).join(' → ');
      const next = (function(){
        if (r.endDate && r.endDate < todayISO()) return 'Terminé';
        const d = new Date(); d.setDate(1);
        const ym = currentMonth;
        const day = Math.min(28, Math.max(1, Number(r.dayOfMonth)||1));
        return `Échéance: ${String(day).padStart(2,'0')}/${ym.slice(5,7)}`;
      })();
      const active = r.active === false ? '<span class="pill muted">Inactif</span>' : '<span class="pill good">Actif</span>';
      const generated = recurringGeneratedForMonth(r, currentMonth);
      return `<div class="recurring-item">
        <div class="recurring-main">
          <div class="recurring-name">${escapeHTML(r.label || 'Sans nom')}</div>
          <div class="recurring-meta">${escapeHTML(type)} · ${escapeHTML(cat.name)} · ${escapeHTML(period || 'Période non définie')} · ${escapeHTML(next)}</div>
        </div>
        <div class="recurring-amount">${formatEUR(r.amountCents || 0)}</div>
        <div class="recurring-actions">
          ${active}
          ${generated
            ? '<span class="pill muted">Généré ce mois</span>'
            : `<button class="icon-btn tiny" data-generate-recurring="${r.id}" title="Générer la dépense de ce mois" aria-label="Générer la dépense">＋</button>`}
          <button class="icon-btn tiny" data-edit-recurring="${r.id}" title="Modifier" aria-label="Modifier">✎</button>
        </div>
      </div>`;
    }).join('');
    container.querySelectorAll('[data-edit-recurring]').forEach(btn => btn.addEventListener('click', () => openRecurringModal(btn.dataset.editRecurring)));
    container.querySelectorAll('[data-generate-recurring]').forEach(btn => btn.addEventListener('click', () => generateRecurringExpense(btn.dataset.generateRecurring)));
  }

  function renderBudget() {
    const b = budgetForMonth(currentMonth);
    const t = monthTotals(currentMonth);
    renderBudgetGlobal(b);
    renderRecurring();
    const container = $('envelopesList');

    if (b.envs.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">💶</div><div>Aucune enveloppe pour ce mois</div><p>Crée des enveloppes par catégorie (Alimentation, Carburant…) pour suivre tes plafonds.</p></div>`;
    } else {
      container.innerHTML = b.envs.map(env => {
        const cat = getCategory(env.categoryId);
        const spent = t.byCategory[env.categoryId] || 0;
        const budget = Number(env.amountCents) || 0;
        const pct = budget > 0 ? (spent / budget) * 100 : 0;
        const width = clamp(pct, 0, 100);
        const level = pct >= 100 ? 'over' : pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'ok';
        const pctClass = pct >= 100 ? 'over' : '';
        return `
          <div class="envelope-item">
            <div>
              <div class="envelope-name">${escapeHTML(cat.name)}</div>
              <div class="envelope-amounts">${formatEUR(spent)} dépensés sur ${formatEUR(budget)}</div>
            </div>
            <div class="envelope-bar-wrap">
              <div class="gauge-track">
                <div class="gauge-fill ${level === 'ok' ? '' : level}" style="width:${width}%"></div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <div class="envelope-pct ${pctClass}">${Math.round(pct)} %</div>
              <div class="envelope-actions">
                <button class="icon-btn tiny" data-edit-envelope="${env.id}" title="Modifier" aria-label="Modifier">✎</button>
              </div>
            </div>
          </div>`;
      }).join('');

      container.querySelectorAll('[data-edit-envelope]').forEach(btn => {
        btn.addEventListener('click', () => openEnvelopeModal(btn.dataset.editEnvelope));
      });
    }

    // domain split
    const pro = t.byDomain.PRO || 0;
    const perso = t.byDomain.PERSO || 0;
    const domTotal = pro + perso;
    const proPct = domTotal > 0 ? (pro / domTotal) * 100 : 0;
    const persoPct = domTotal > 0 ? (perso / domTotal) * 100 : 0;
    $('domainSplit').innerHTML = `
      <div class="split-row">
        <div class="split-head"><span class="split-label">Pro (prestations / activité)</span><span class="split-value">${formatEUR(pro)}</span></div>
        <div class="split-track"><div class="split-bar pro" style="width:${proPct}%"></div></div>
      </div>
      <div class="split-row">
        <div class="split-head"><span class="split-label">Perso</span><span class="split-value">${formatEUR(perso)}</span></div>
        <div class="split-track"><div class="split-bar perso" style="width:${persoPct}%"></div></div>
      </div>
      <div style="font-size:12px;color:var(--ink-faint);margin-top:4px">Total du mois : ${formatEUR(domTotal)} · ${formatNumberFR(proPct, 0)} % pro / ${formatNumberFR(persoPct, 0)} % perso</div>
    `;

    // category breakdown
    const catRows = Object.entries(t.byCategory)
      .map(([id, amount]) => ({ id, amount, name: getCategory(id).name }))
      .sort((a, b) => b.amount - a.amount);
    const maxCat = catRows.length ? catRows[0].amount : 1;
    $('categoryBreakdown').innerHTML = catRows.length ? catRows.map(r => `
      <div class="cat-row">
        <div class="cat-name" title="${escapeHTML(r.name)}">${escapeHTML(r.name)}</div>
        <div class="cat-track"><div class="cat-bar" style="width:${(r.amount / maxCat) * 100}%"></div></div>
        <div class="cat-amount">${formatEUR(r.amount)}</div>
      </div>`).join('') : `<div class="empty-state" style="padding:12px 0">Aucune dépense sur ce mois.</div>`;
  }

  // ---------- SHOPPING LISTS ----------
  function getShoppingListById(id) { return state.shoppingLists.find(l => l.id === id) || null; }
  function shoppingListTotalCents(list) { return (list.items || []).reduce((s, it) => s + ((Number(it.priceCents)||0) * (Number(it.qty)||1)), 0); }
  function shoppingListCheckedTotalCents(list) { return (list.items || []).filter(it => it.checked).reduce((s, it) => s + ((Number(it.priceCents)||0) * (Number(it.qty)||1)), 0); }

  function renderShopping() {
    const lists = state.shoppingLists.slice().sort((a,b) => (b.createdAt||'').localeCompare(a.createdAt||''));
    const listWrap = $('shoppingLists');
    $('shoppingListsCount').textContent = String(lists.length);
    if (!lists.length) {
      currentShoppingListId = null;
      listWrap.innerHTML = `<div class="empty-state" style="padding:12px 0"><div>Aucune liste</div><p>Crée une liste pour préparer tes achats.</p></div>`;
    } else {
      if (!currentShoppingListId || !lists.some(l => l.id === currentShoppingListId)) currentShoppingListId = lists[0].id;
      listWrap.innerHTML = lists.map(l => {
        const active = l.id === currentShoppingListId ? ' active' : '';
        const metaParts = [];
        if (l.month) metaParts.push(monthLabelFR(l.month));
        if (l.prestationId) { const p = getPrestation(l.prestationId); if (p) metaParts.push(p.name); }
        metaParts.push(`${(l.items||[]).length} article(s)`);
        return `<button class="shopping-list-item${active}" data-shopping-list="${l.id}">
          <div class="name">${escapeHTML(l.name || 'Liste')}</div>
          <div class="meta">${escapeHTML(metaParts.join(' · '))}</div>
        </button>`;
      }).join('');
      listWrap.querySelectorAll('[data-shopping-list]').forEach(btn => btn.addEventListener('click', () => { currentShoppingListId = btn.dataset.shoppingList; renderShopping(); }));
    }

    const list = currentShoppingListId ? getShoppingListById(currentShoppingListId) : null;
    const title = $('shoppingListTitle');
    const meta = $('shoppingListMeta');
    const actions = $('shoppingDetailActions');
    const budgetBox = $('shoppingBudgetBox');
    const budgetDetails = $('shoppingBudgetDetails');
    const addBar = $('shoppingAddBar');
    const addHint = $('shoppingAddHint');
    const addDetails = $('shoppingAddDetails');
    const listsPanel = $('shoppingListsPanel');
    const itemsWrap = $('shoppingItems');
    const footer = $('shoppingFooter');

    if (!list) {
      title.textContent = 'Aucune liste sélectionnée';
      meta.textContent = 'Crée une liste pour préparer un achat (perso ou prestation).';
      actions.style.display = 'none';
      budgetBox.style.display = 'none';
      if (budgetDetails) budgetDetails.style.display = 'none';
      addBar.style.display = 'none';
      addHint.style.display = 'none';
      if (addDetails) { addDetails.style.display = 'none'; addDetails.open = false; }
      if (listsPanel) listsPanel.open = true;
      footer.style.display = 'none';
      itemsWrap.innerHTML = `<div class="empty-state" style="padding:18px 0">Sélectionne ou crée une liste.</div>`;
      return;
    }

    const parts = [];
    if (list.month) parts.push(monthLabelFR(list.month));
    if (list.domain === 'PRO') parts.push('Pro'); else parts.push('Perso');
    if (list.prestationId) { const p = getPrestation(list.prestationId); parts.push('Prestation: ' + (p ? p.name : '—')); }
    title.textContent = list.name || 'Liste';
    meta.textContent = parts.join(' · ') || '—';
    actions.style.display = '';
    addBar.style.display = '';
    addHint.style.display = '';
    if (addDetails) addDetails.style.display = '';
    if (listsPanel) listsPanel.open = false;

    // budget box
    let budgetLines = [];
    if (list.prestationId) {
      const pr = prestationRemaining(list.prestationId);
      if (pr) {
        const listTotal = shoppingListTotalCents(list);
        const after = pr.remaining - listTotal;
        budgetLines.push(`<div class="shopping-budget-line"><span>Acompte restant (${escapeHTML(pr.prestation.name)})</span><span>${formatEUR(pr.remaining)}</span></div>`);
        budgetLines.push(`<div class="shopping-budget-line"><span>Total estimé liste</span><span>${formatEUR(listTotal)}</span></div>`);
        budgetLines.push(`<div class="shopping-budget-line ${after < 0 ? 'bad' : 'good'}"><span>Après liste</span><span>${formatEUR(after)}</span></div>`);
      }
    }
    if (list.month) {
      const b = budgetForMonth(list.month);
      const t = monthTotals(list.month);
      const remaining = b.effective - t.total;
      const listTotal = shoppingListTotalCents(list);
      const after = remaining - listTotal;
      budgetLines.push(`<div class="shopping-budget-line"><span>Budget restant (${escapeHTML(monthLabelFR(list.month))})</span><span>${formatEUR(remaining)}</span></div>`);
      budgetLines.push(`<div class="shopping-budget-line"><span>Total estimé liste</span><span>${formatEUR(listTotal)}</span></div>`);
      budgetLines.push(`<div class="shopping-budget-line ${after < 0 ? 'bad' : 'good'}"><span>Après liste (mois)</span><span>${formatEUR(after)}</span></div>`);
    }
    if (budgetLines.length) {
      budgetBox.style.display = '';
      budgetBox.innerHTML = budgetLines.join('');
      if (budgetDetails) { budgetDetails.style.display = ''; }
    } else {
      budgetBox.style.display = 'none';
      budgetBox.innerHTML = '';
      if (budgetDetails) { budgetDetails.style.display = 'none'; budgetDetails.open = false; }
    }

    // items
    const items = list.items || [];
    if (!items.length) {
      itemsWrap.innerHTML = `<div class="empty-state" style="padding:18px 0">Aucun article. Ajoute un produit ci-dessus.</div>`;
    } else {
      itemsWrap.innerHTML = items.map(it => {
        const qty = it.qty ? `${String(it.qty).replace('.', ',')} ${escapeHTML(it.unit || '')}`.trim() : '';
        const mode = it.priceMode === 'total' ? 'total' : 'unit';
        const unitPrice = shoppingItemUnitPriceCents(it);
        const lineTotalCents = shoppingItemLineTotalCents(it);
        const price = it.priceCents
          ? (mode === 'total' ? `${formatEUR(it.priceCents)} <span class=\"muted small\">total</span>` : `${formatEUR(it.priceCents)} <span class=\"muted small\">/ unité</span>`)
          : '<span class="muted">Prix ?</span>';
        const lineTotal = lineTotalCents ? formatEUR(lineTotalCents) : '';
        const unitHint = (mode === 'total' && qty && unitPrice) ? ` • ${formatEUR(unitPrice)}/u` : '';
        const unavail = it.unavailable ? '<span class="pill muted" style="margin-left:6px">Indisponible</span>' : '';
        const checkedClass = it.checked ? ' checked' : '';
        return `<div class="shopping-item${checkedClass}" data-shop-item="${it.id}">
          <label class="shopping-check"><input type="checkbox" data-shop-toggle="${it.id}" ${it.checked ? 'checked' : ''}></label>
          <div class="shopping-item-main">
            <div class="shopping-item-name">${escapeHTML(it.name || 'Article')}${unavail}</div>
            <div class="shopping-item-meta">${escapeHTML(NECESSITY[it.necessity]?.label || '')}${qty ? ' · ' + qty : ''}${lineTotal ? ' · ' + lineTotal : ''}</div>
          </div>
          <div class="shopping-item-price">${price}</div>
          <div class="shopping-item-actions">
            <button class="icon-btn tiny" data-shop-edit="${it.id}" title="Modifier" aria-label="Modifier">✎</button>
            <button class="icon-btn tiny" data-shop-toggle-unavail="${it.id}" title="Indisponible" aria-label="Indisponible">!</button>
            <button class="icon-btn tiny" data-shop-delete="${it.id}" title="Supprimer" aria-label="Supprimer">×</button>
          </div>
        </div>`;
      }).join('');

      itemsWrap.querySelectorAll('[data-shop-toggle]').forEach(el => el.addEventListener('change', () => toggleShoppingItem(list.id, el.dataset.shopToggle, el.checked)));
      itemsWrap.querySelectorAll('[data-shop-delete]').forEach(el => el.addEventListener('click', () => deleteShoppingItem(list.id, el.dataset.shopDelete)));
      itemsWrap.querySelectorAll('[data-shop-toggle-unavail]').forEach(el => el.addEventListener('click', () => toggleShoppingUnavailable(list.id, el.dataset.shopToggleUnavail)));
      itemsWrap.querySelectorAll('[data-shop-edit]').forEach(el => el.addEventListener('click', () => editShoppingItemPrompt(list.id, el.dataset.shopEdit)));
    }

    const total = shoppingListTotalCents(list);
    const checked = shoppingListCheckedTotalCents(list);
    const missing = (list.items||[]).filter(it => !it.priceCents).length;
    footer.style.display = '';
    $('shoppingTotals').innerHTML = `
      <span><strong>Total estimé :</strong> ${formatEUR(total)}</span>
      <span><strong>Coché :</strong> ${formatEUR(checked)}</span>
      ${missing ? `<span class="muted">${missing} sans prix</span>` : ''}`;
  }

  function shoppingTemplates() {
    const list = (state.settings && Array.isArray(state.settings.shoppingTemplates)) ? state.settings.shoppingTemplates : [];
    return list.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
  }

  function renderShoppingTemplateOptions(selectedId) {
    const sel = $('shoppingListTemplate');
    if (!sel) return;
    const templates = shoppingTemplates();
    sel.innerHTML = '<option value="">— Aucun modèle —</option>' + templates.map(t => {
      const n = (t.items || []).length;
      return `<option value="${escapeHTML(t.id)}">${escapeHTML(t.name)} (${n})</option>`;
    }).join('');
    if (selectedId && templates.some(t => t.id === selectedId)) sel.value = selectedId;
  }

  function openShoppingListModal(id = null) {
    $('shoppingListForm').reset();
    $('shoppingListId').value = '';
    $('shoppingListModalTitle').textContent = 'Nouvelle liste de courses';
    $('btnDeleteListModal').style.display = 'none';
    const saveTpl = $('btnSaveListTemplateFromModal');
    if (saveTpl) saveTpl.style.display = 'none';
    $('shoppingListMonth').value = currentMonth;
    $('shoppingListDomain').value = 'PERSO';
    renderShoppingTemplateOptions('');
    const tplField = $('shoppingListTemplateField');
    if (tplField) tplField.style.display = id ? 'none' : '';
    if (id) {
      const l = getShoppingListById(id);
      if (!l) return;
      $('shoppingListModalTitle').textContent = 'Modifier la liste';
      $('btnDeleteListModal').style.display = '';
      if (saveTpl) saveTpl.style.display = '';
      $('shoppingListId').value = l.id;
      $('shoppingListName').value = l.name || '';
      $('shoppingListMonth').value = l.month || currentMonth;
      $('shoppingListDomain').value = l.domain || 'PERSO';
      if ($('shoppingListPrestation')) $('shoppingListPrestation').value = l.prestationId || '';
      if ($('shoppingListNote')) $('shoppingListNote').value = l.note || '';
    }
    openModal('shoppingListModal');
    setTimeout(() => $('shoppingListName').focus(), 80);
  }

  function saveShoppingListFromForm(e) {
    e.preventDefault();
    const id = $('shoppingListId').value.trim();
    const name = $('shoppingListName').value.trim() || 'Liste de courses';
    const month = $('shoppingListMonth').value || currentMonth;
    const domain = $('shoppingListDomain').value === 'PRO' ? 'PRO' : 'PERSO';
    const prestationId = $('shoppingListPrestation') ? $('shoppingListPrestation').value : '';
    const note = $('shoppingListNote') ? $('shoppingListNote').value.trim() : '';
    const templateId = !id && $('shoppingListTemplate') ? $('shoppingListTemplate').value : '';
    const template = templateId ? shoppingTemplates().find(t => t.id === templateId) : null;
    const templateItems = template ? (template.items || []).map(it => migrateShoppingItem({ ...it, id: uid('sitem'), checked: false, unavailable: false, convertedExpenseId: '' })).filter(Boolean) : [];
    const payload = migrateShoppingList({
      id: id || uid('list'),
      name,
      month,
      domain: prestationId ? 'PRO' : domain,
      prestationId,
      note,
      items: id ? ((getShoppingListById(id) || {}).items || []) : templateItems,
      createdAt: id ? ((getShoppingListById(id) || {}).createdAt || new Date().toISOString()) : new Date().toISOString(),
    });
    if (id) {
      const idx = state.shoppingLists.findIndex(l => l.id === id);
      if (idx >= 0) state.shoppingLists[idx] = payload;
      showToast('Liste modifiée.', 'success');
    } else {
      state.shoppingLists.push(payload);
      currentShoppingListId = payload.id;
      showToast(template ? `Liste créée depuis « ${template.name} ».` : 'Liste créée.', 'success');
    }
    saveState();
    closeModal('shoppingListModal');
    render();
  }

  function saveShoppingListAsTemplate() {
    const list = currentShoppingListId ? getShoppingListById(currentShoppingListId) : null;
    if (!list) { showToast('Aucune liste sélectionnée.', 'error'); return; }
    const defaultName = (list.name || 'Modèle').trim();
    const name = prompt('Nom du modèle :', defaultName);
    if (name === null) return;
    const cleanName = name.trim();
    if (!cleanName) { showToast('Nom du modèle requis.', 'error'); return; }
    state.settings = state.settings || {};
    state.settings.shoppingTemplates = Array.isArray(state.settings.shoppingTemplates) ? state.settings.shoppingTemplates : [];
    const items = (list.items || []).map(it => migrateShoppingItem({
      ...it,
      id: uid('sitem'),
      checked: false,
      unavailable: false,
      convertedExpenseId: ''
    })).filter(Boolean);
    const existingIdx = state.settings.shoppingTemplates.findIndex(t => normalizeName(t.name) === normalizeName(cleanName));
    const payload = migrateShoppingTemplate({
      id: existingIdx >= 0 ? state.settings.shoppingTemplates[existingIdx].id : uid('stpl'),
      name: cleanName,
      domain: list.domain || 'PERSO',
      prestationId: list.prestationId || '',
      note: list.note || '',
      items,
      createdAt: existingIdx >= 0 ? (state.settings.shoppingTemplates[existingIdx].createdAt || todayISO()) : todayISO()
    });
    if (!payload) return;
    const replaced = existingIdx >= 0;
    if (replaced) state.settings.shoppingTemplates[existingIdx] = payload;
    else state.settings.shoppingTemplates.push(payload);
    saveState();
    render();
    renderShoppingTemplateOptions($('shoppingListTemplate') ? $('shoppingListTemplate').value : '');
    renderShoppingTemplatesManager();
    showToast(replaced ? `Modèle « ${cleanName} » mis à jour.` : `Modèle « ${cleanName} » enregistré.`, 'success');
  }

  function deleteSelectedShoppingTemplate() {
    const sel = $('shoppingListTemplate');
    const id = sel ? sel.value : '';
    if (!id) { showToast('Sélectionne un modèle à supprimer.', 'error'); return; }
    const tpl = shoppingTemplates().find(t => t.id === id);
    if (!tpl) return;
    if (!confirm(`Supprimer le modèle « ${tpl.name} » ?`)) return;
    state.settings = state.settings || {};
    state.settings.shoppingTemplates = (state.settings.shoppingTemplates || []).filter(t => t.id !== id);
    saveState();
    renderShoppingTemplateOptions('');
    renderShoppingTemplatesManager();
    showToast('Modèle supprimé.', 'success');
  }

  function renderShoppingTemplatesManager() {
    const wrap = $('shoppingTemplatesManagerList');
    if (!wrap) return;
    const templates = shoppingTemplates();
    if (!templates.length) {
      wrap.innerHTML = `<div class="empty-state" style="padding:18px 0"><div>Aucun modèle</div><p>Ouvre une liste de courses puis clique sur « Modèle » pour en enregistrer un.</p></div>`;
      return;
    }
    wrap.innerHTML = templates.map(t => {
      const count = (t.items || []).length;
      const parts = [t.domain === 'PRO' ? 'Pro' : 'Perso', `${count} article${count > 1 ? 's' : ''}`];
      if (t.prestationId) { const p = getPrestation(t.prestationId); if (p) parts.push(p.name); }
      if (t.note) parts.push(t.note);
      return `<div class="template-manager-item">
        <div class="template-manager-main">
          <div class="template-manager-name">${escapeHTML(t.name || 'Modèle')}</div>
          <div class="template-manager-meta">${escapeHTML(parts.join(' · '))}</div>
        </div>
        <div class="template-manager-actions">
          <button class="btn ghost small-btn" data-template-use="${t.id}">Utiliser</button>
          <button class="btn ghost small-btn" data-template-rename="${t.id}">Renommer</button>
          <button class="btn danger ghost small-btn" data-template-delete="${t.id}">Supprimer</button>
        </div>
      </div>`;
    }).join('');
    wrap.querySelectorAll('[data-template-use]').forEach(btn => btn.addEventListener('click', () => useShoppingTemplate(btn.dataset.templateUse)));
    wrap.querySelectorAll('[data-template-rename]').forEach(btn => btn.addEventListener('click', () => renameShoppingTemplate(btn.dataset.templateRename)));
    wrap.querySelectorAll('[data-template-delete]').forEach(btn => btn.addEventListener('click', () => deleteShoppingTemplateById(btn.dataset.templateDelete)));
  }

  function openShoppingTemplatesManager() {
    renderShoppingTemplatesManager();
    openModal('shoppingTemplatesModal');
  }

  function useShoppingTemplate(id) {
    const t = shoppingTemplates().find(x => x.id === id);
    if (!t) return;
    closeModal('shoppingTemplatesModal');
    openShoppingListModal(null);
    const sel = $('shoppingListTemplate');
    if (sel) { sel.value = t.id; sel.dispatchEvent(new Event('change')); }
  }

  function renameShoppingTemplate(id) {
    state.settings = state.settings || {};
    state.settings.shoppingTemplates = Array.isArray(state.settings.shoppingTemplates) ? state.settings.shoppingTemplates : [];
    const t = state.settings.shoppingTemplates.find(x => x.id === id);
    if (!t) return;
    const name = prompt('Nouveau nom du modèle :', t.name || '');
    if (name === null) return;
    const clean = name.trim();
    if (!clean) { showToast('Nom requis.', 'error'); return; }
    const conflict = state.settings.shoppingTemplates.some(x => x.id !== id && normalizeName(x.name) === normalizeName(clean));
    if (conflict) { showToast('Un modèle porte déjà ce nom.', 'error'); return; }
    t.name = clean;
    saveState();
    renderShoppingTemplatesManager();
    renderShoppingTemplateOptions($('shoppingListTemplate') ? $('shoppingListTemplate').value : '');
    showToast('Modèle renommé.', 'success');
  }

  function deleteShoppingTemplateById(id) {
    state.settings = state.settings || {};
    const list = Array.isArray(state.settings.shoppingTemplates) ? state.settings.shoppingTemplates : [];
    const idx = list.findIndex(t => t.id === id);
    if (idx < 0) return;
    const snapshot = JSON.parse(JSON.stringify(list[idx]));
    if (!confirm(`Supprimer le modèle « ${snapshot.name} » ?`)) return;
    list.splice(idx, 1);
    state.settings.shoppingTemplates = list;
    saveState();
    renderShoppingTemplatesManager();
    renderShoppingTemplateOptions($('shoppingListTemplate') ? $('shoppingListTemplate').value : '');
    showToast(`Modèle « ${snapshot.name} » supprimé.`, 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        state.settings = state.settings || {};
        state.settings.shoppingTemplates = Array.isArray(state.settings.shoppingTemplates) ? state.settings.shoppingTemplates : [];
        if (state.settings.shoppingTemplates.some(t => t.id === snapshot.id)) return;
        state.settings.shoppingTemplates.splice(Math.min(idx, state.settings.shoppingTemplates.length), 0, snapshot);
        saveState();
        renderShoppingTemplatesManager();
        renderShoppingTemplateOptions('');
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  function deleteShoppingListById(id) {
    const l = getShoppingListById(id);
    if (!l) return;
    const snapshot = JSON.parse(JSON.stringify(l));
    const previousCurrent = currentShoppingListId;
    state.shoppingLists = state.shoppingLists.filter(x => x.id !== id);
    if (currentShoppingListId === id) currentShoppingListId = (state.shoppingLists[0] && state.shoppingLists[0].id) || null;
    saveState();
    closeModal('shoppingListModal');
    render();
    showToast(`Liste « ${snapshot.name} » supprimée.`, 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.shoppingLists.some(x => x.id === snapshot.id)) return;
        state.shoppingLists.push(snapshot);
        currentShoppingListId = snapshot.id || previousCurrent;
        saveState();
        render();
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  function addShoppingItemFromBar() {
    const list = currentShoppingListId ? getShoppingListById(currentShoppingListId) : null;
    if (!list) { showToast('Crée d\'abord une liste.', 'error'); return; }
    const name = $('shopItemName').value.trim();
    if (!name) { showToast('Nom d\'article requis.', 'error'); return; }
    const qty = parseQty($('shopItemQty').value);
    const unit = $('shopItemUnit').value;
    const priceCents = parseAmountToCents($('shopItemPrice').value); // optional
    const priceMode = ($('shopItemPriceMode') && $('shopItemPriceMode').value === 'total') ? 'total' : 'unit';
    const necessity = $('shopItemNecessity').value || 'besoin';
    const key = normalizeName(name);
    const existing = (list.items || []).find(it => !it.checked && normalizeName(it.name) === key && (it.unit || '') === (unit || ''));
    if (existing) {
      // merge: keep existing price if new is empty, add qty
      if (qty && existing.qty) existing.qty = Number(existing.qty) + qty;
      else if (qty && !existing.qty) existing.qty = qty;
      if (priceCents) { existing.priceCents = priceCents; existing.priceMode = priceMode; }
      if (unit && !existing.unit) existing.unit = unit;
      showToast('Article fusionné (doublon évité).', 'success');
    } else {
      const known = getKnownProductInfo(name);
      list.items.push(migrateShoppingItem({
        id: uid('sitem'),
        name,
        qty: qty || (known && known.qty) || null,
        unit: unit || (known && known.unit) || '',
        priceCents: priceCents || 0,
        priceMode,
        necessity,
        categoryId: (known && known.categoryId) || 'cat_alimentation',
        checked: false,
        unavailable: false,
      }));
      showToast('Article ajouté.', 'success');
    }
    saveState();
    $('shopItemName').value = '';
    $('shopItemQty').value = '';
    $('shopItemPrice').value = '';
    // keep unit/necessity for faster entry
    $('shopItemName').focus();
    render();
  }

  function toggleShoppingItem(listId, itemId, checked) {
    const list = getShoppingListById(listId); if (!list) return;
    const it = (list.items || []).find(x => x.id === itemId); if (!it) return;
    it.checked = !!checked;
    saveState();
    renderShopping();
  }
  function toggleShoppingUnavailable(listId, itemId) {
    const list = getShoppingListById(listId); if (!list) return;
    const it = (list.items || []).find(x => x.id === itemId); if (!it) return;
    it.unavailable = !it.unavailable;
    if (it.unavailable) it.checked = false;
    saveState(); renderShopping();
  }
  function deleteShoppingItem(listId, itemId) {
    const list = getShoppingListById(listId); if (!list) return;
    const idx = (list.items || []).findIndex(it => it.id === itemId);
    if (idx < 0) return;
    const snapshot = JSON.parse(JSON.stringify(list.items[idx]));
    list.items = (list.items || []).filter(it => it.id !== itemId);
    saveState(); render();
    showToast('Article supprimé.', 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        const l = getShoppingListById(listId); if (!l) return;
        if ((l.items || []).some(it => it.id === snapshot.id)) return;
        l.items = l.items || [];
        const insertAt = Math.min(idx, l.items.length);
        l.items.splice(insertAt, 0, snapshot);
        saveState(); render();
      }
    });
  }

  function editShoppingItemPrompt(listId, itemId) {
    const list = getShoppingListById(listId); if (!list) return;
    const it = (list.items || []).find(x => x.id === itemId); if (!it) return;
    const name = prompt('Nom de l\'article :', it.name || '');
    if (name === null) return;
    const qtyStr = prompt('Quantité (laisser vide si inconnue) :', it.qty != null ? String(it.qty).replace('.', ',') : '');
    if (qtyStr === null) return;
    const priceStr = prompt('Prix € (laisser vide si inconnu) :', it.priceCents ? formatAmountInput(it.priceCents) : '');
    if (priceStr === null) return;
    let priceMode = it.priceMode === 'total' ? 'total' : 'unit';
    if (priceStr.trim() !== '') {
      const modeAns = prompt('Type de prix : "u" = prix par unité/pièce/kg, "t" = prix total de la ligne (ex: plaquette).', priceMode === 'total' ? 't' : 'u');
      if (modeAns === null) return;
      const v = String(modeAns).trim().toLowerCase();
      priceMode = (v.startsWith('t') || v.includes('total') || v.includes('ligne')) ? 'total' : 'unit';
    }
    it.name = name.trim() || it.name;
    const q = parseQty(qtyStr);
    it.qty = (q === null ? it.qty : (q > 0 ? q : null));
    const pc = parseAmountToCents(priceStr);
    it.priceCents = pc || 0;
    it.priceMode = priceMode;
    saveState(); render();
  }

  function convertCheckedShoppingItems() {
    const list = currentShoppingListId ? getShoppingListById(currentShoppingListId) : null;
    if (!list) return;
    const items = (list.items || []).filter(it => it.checked && !it.unavailable);
    if (!items.length) { showToast('Aucun article coché à convertir.', 'error'); return; }
    const missing = items.filter(it => !it.priceCents || it.priceCents <= 0);
    if (missing.length) { showToast(`${missing.length} article(s) coché(s) sans prix. Ajoute un prix avant conversion.`, 'error'); return; }
    if (!confirm(`Convertir ${items.length} article(s) coché(s) en dépenses réelles ?`)) return;
    const date = todayISO();
    let count = 0;
    for (const it of items) {
      const amountCents = shoppingItemLineTotalCents(it);
      const e = enrichExpense({
        id: uid('exp'),
        type: 'expense',
        label: it.name,
        product: it.name,
        amountCents,
        date,
        categoryId: it.categoryId || 'cat_alimentation',
        domain: list.prestationId ? 'PRO' : (list.domain || 'PERSO'),
        necessity: it.necessity || 'besoin',
        prestationId: list.prestationId || '',
        qty: it.qty || null,
        unit: it.unit || '',
        note: `Depuis liste: ${list.name}`,
      });
      state.expenses.push(e);
      count++;
    }
    // keep items but marked checked (user can clear checked)
    saveState(); render();
    showToast(`${count} dépense(s) créée(s).`, 'success');
  }

  function clearCheckedShoppingItems() {
    const list = currentShoppingListId ? getShoppingListById(currentShoppingListId) : null;
    if (!list) return;
    const before = (list.items||[]).length;
    list.items = (list.items||[]).filter(it => !it.checked);
    if (list.items.length === before) { showToast('Aucun article coché.', 'error'); return; }
    saveState(); render();
    showToast('Articles cochés retirés.');
  }

  // ---------- SELECTS / DATALISTS ----------
  function renderCategorySelects() {
    const options = state.categories.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join('');
    const catSelect = $('expenseCategory');
    const prev = catSelect.value;
    catSelect.innerHTML = options;
    if (prev && state.categories.some(c => c.id === prev)) catSelect.value = prev;

    const filterCat = $('filterCategory');
    const prevFilter = filterCat.value || 'all';
    filterCat.innerHTML = `<option value="all">Toutes les catégories</option>` + options;
    if ([...filterCat.options].some(o => o.value === prevFilter)) filterCat.value = prevFilter;

    const envCat = $('envelopeCategory');
    const prevEnv = envCat.value;
    envCat.innerHTML = options;
    if (prevEnv && state.categories.some(c => c.id === prevEnv)) envCat.value = prevEnv;

    const recCat = $('recurringCategory');
    if (recCat) {
      const prevRec = recCat.value;
      recCat.innerHTML = options;
      if (prevRec && state.categories.some(c => c.id === prevRec)) recCat.value = prevRec;
    }
    applyPendingExpenseFilterValues();
  }

  function renderPrestationSelects() {
    const active = state.prestations.slice().sort((a, b) => (a.status === 'payee' ? 1 : 0) - (b.status === 'payee' ? 1 : 0) || (b.date || '').localeCompare(a.date || ''));
    const options = active.map(p => `<option value="${p.id}">${escapeHTML(p.name)}${p.status === 'payee' ? ' (payée)' : ''}</option>`).join('');

    const sel = $('expensePrestation');
    const prev = sel.value;
    sel.innerHTML = `<option value="">— Aucune —</option>` + options;
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;

    const filter = $('filterPrestation');
    const prevF = filter.value || 'all';
    filter.innerHTML = `<option value="all">Toutes les prestations</option><option value="_none">Hors prestation</option>` + options;
    if ([...filter.options].some(o => o.value === prevF)) filter.value = prevF;

    const shopSel = $('shoppingListPrestation');
    if (shopSel) {
      const prevS = shopSel.value;
      shopSel.innerHTML = `<option value="">— Aucune —</option>` + options;
      if ([...shopSel.options].some(o => o.value === prevS)) shopSel.value = prevS;
    }
      applyPendingExpenseFilterValues();
  }
  function getKnownProductNames() {
    const map = new Map();
    const add = (name) => {
      const clean = String(name || '').trim().replace(/\s+/g, ' ');
      if (!clean) return;
      const key = normalizeName(clean);
      if (!map.has(key)) map.set(key, clean);
    };
    state.expenses.forEach(e => add(e.product || e.label));
    state.shoppingLists.forEach(l => (l.items || []).forEach(it => add(it.name)));
    return Array.from(map.values()).sort((a,b)=>a.localeCompare(b,'fr'));
  }

  function getKnownProductInfo(name) {
    const key = normalizeName(name);
    if (!key) return null;
    // prefer latest real expense; fall back to price observation for reference
    const real = state.expenses
      .filter(e => isRealExpense(e) && normalizeName(e.product || e.label) === key)
      .slice()
      .sort((a,b) => (b.date||'').localeCompare(a.date||''));
    const obs = state.expenses
      .filter(e => isPriceObservation(e) && normalizeName(e.product || e.label) === key)
      .slice()
      .sort((a,b) => (b.date||'').localeCompare(a.date||''));
    const e = real[0] || null;
    const o = obs[0] || null;
    const listItems = [];
    state.shoppingLists.forEach(l => (l.items||[]).forEach(it => { if (normalizeName(it.name) === key) listItems.push(it); }));
    const li = listItems[listItems.length - 1];
    const src = e || o || li || null;
    if (!src) return null;
    return {
      name: (e && (e.product || e.label)) || (o && (o.product || o.label)) || (li && li.name) || String(name).trim(),
      unit: (e && e.unit) || (o && o.unit) || (li && li.unit) || '',
      qty: (li && li.qty) || null,
      necessity: (e && e.necessity) || (li && li.necessity) || 'besoin',
      categoryId: (e && e.categoryId) || (li && li.categoryId) || 'cat_alimentation',
      lastPriceCents: (e && e.amountCents) || (li && li.priceCents) || (o && o.amountCents) || 0,
      lastRef: (e && e.refPrice ? { refPrice: e.refPrice, refUnit: e.refUnit } : null)
        || (o && o.refPrice ? { refPrice: o.refPrice, refUnit: o.refUnit } : null)
    };
  }

  function renderDatalists() {
    const products = getKnownProductNames();
    $('productDatalist').innerHTML = products.map(p => `<option value="${escapeHTML(p)}">`).join('');
    const stores = [...new Set(state.expenses.map(e => (e.store || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
    $('storeDatalist').innerHTML = stores.map(s => `<option value="${escapeHTML(s)}">`).join('');
    const shopDl = $('shoppingProductDatalist');
    if (shopDl) shopDl.innerHTML = products.map(p => `<option value="${escapeHTML(p)}">`).join('');
  }

  // ---------- MODAL HELPERS ----------
  function openModal(id) { $(id).classList.add('open'); document.body.style.overflow = 'hidden'; }
  function closeModal(id) {
    if (id === 'expenseModal') {
      const added = (photoState.addedIds || []).slice();
      photoState.addedIds = [];
      photoState.removedIds = [];
      resetExpensePhotoDraft([]);
      if (added.length) idbDeletePhotos(added).catch((e) => console.warn('photo cleanup failed', e));
    }
    $(id).classList.remove('open');
    if (!qsa('.modal-overlay.open').length) document.body.style.overflow = '';
  }
  function closeAllModals() {
    if ($('expenseModal') && $('expenseModal').classList.contains('open')) {
      const added = (photoState.addedIds || []).slice();
      photoState.addedIds = [];
      photoState.removedIds = [];
      resetExpensePhotoDraft([]);
      if (added.length) idbDeletePhotos(added).catch((e) => console.warn('photo cleanup failed', e));
    }
    qsa('.modal-overlay.open').forEach(m => m.classList.remove('open'));
    document.body.style.overflow = '';
  }

  function setNecessityValue(val) {
    const el = document.querySelector(`input[name="necessity"][value="${val}"]`);
    if (el) el.checked = true;
  }
  function getNecessityValue() {
    const el = document.querySelector('input[name="necessity"]:checked');
    return el ? el.value : 'besoin';
  }

  function getSelectedExpenseCurrency() {
    const sel = $('expenseCurrency');
    if (!sel) return 'EUR';
    if (sel.value === 'OTHER') {
      const code = normalizeCurrency((($('expenseCurrencyOther') && $('expenseCurrencyOther').value) || '').trim().toUpperCase());
      return code || 'EUR';
    }
    return normalizeCurrency(sel.value || 'EUR');
  }

  function getSuggestedFxRate(currency, opts = {}) {
    const cur = normalizeCurrency(currency || 'EUR');
    if (cur === 'EUR') return null;
    const paymentMethod = opts.paymentMethod || (($('expensePaymentMethod') && $('expensePaymentMethod').value) || '');
    // 1) latest exchange for this currency (best for cash/travel wallet)
    const exchanges = (state.fxExchanges || [])
      .filter(x => normalizeCurrency(x.toCurrency) === cur && Number(x.rate) > 0)
      .slice()
      .sort((a,b) => (b.date || '').localeCompare(a.date || '') || String(b.id||'').localeCompare(String(a.id||'')));
    const ex = exchanges[0];
    if (ex && Number(ex.rate) > 0) return { rate: Number(ex.rate), source: 'dernier change' };

    // 2) latest expense with known rate in this currency (prefer same payment method)
    const expenses = realExpenses()
      .filter(e => normalizeCurrency(e.currency || 'EUR') === cur && Number(e.fxRate) > 0 && Number(e.originalAmountCents) > 0)
      .slice()
      .sort((a,b) => (b.date || '').localeCompare(a.date || '') || String(b.id||'').localeCompare(String(a.id||'')));
    const same = paymentMethod ? expenses.find(e => e.paymentMethod === paymentMethod) : null;
    const any = expenses[0];
    const picked = same || any;
    if (picked && Number(picked.fxRate) > 0) return { rate: Number(picked.fxRate), source: same ? 'dernière dépense (même moyen)' : 'dernière dépense' };
    return null;
  }

  function ensureSuggestedFxRate(force = false) {
    const cur = getSelectedExpenseCurrency();
    if (cur === 'EUR') return null;
    const rateInput = $('expenseFxRate');
    const eurInput = $('expenseAmountEur');
    if (!rateInput) return null;
    const currentRate = parseQty(rateInput.value || '');
    const currentEur = parseAmountToCents((eurInput && eurInput.value) || '');
    if (!force && ((currentRate && currentRate > 0) || (currentEur && currentEur > 0))) return null;
    const suggestion = getSuggestedFxRate(cur);
    if (suggestion && suggestion.rate > 0) {
      rateInput.value = String(Number(suggestion.rate.toFixed(4))).replace('.', ',');
      return suggestion;
    }
    return null;
  }

  function updateFxUi() {
    const cur = getSelectedExpenseCurrency();
    const isFx = cur !== 'EUR';
    const row = $('fxRow'); if (row) row.style.display = isFx ? '' : 'none';
    const meta = $('fxMetaRow'); if (meta) meta.style.display = isFx ? '' : 'none';
    const hint = $('fxHint'); if (hint) hint.style.display = isFx ? '' : 'none';
    const other = $('expenseCurrencyOtherWrap'); if (other) other.style.display = (($('expenseCurrency') && $('expenseCurrency').value === 'OTHER')) ? '' : 'none';
    const label = $('expenseAmountLabel'); if (label) label.textContent = isFx ? `Montant (${cur})` : 'Montant (€)';
    const rateLabel = $('expenseFxRateLabel'); if (rateLabel) rateLabel.textContent = isFx ? `Taux (1 € = … ${cur})` : 'Taux (1 € = … devise)';
    if (!isFx) {
      if ($('expenseAmountEur')) $('expenseAmountEur').value = '';
      if ($('expenseFxRate')) $('expenseFxRate').value = '';
      if ($('expensePaymentMethod')) $('expensePaymentMethod').value = '';
      if ($('expenseEurPending')) $('expenseEurPending').checked = false;
      if (hint) hint.textContent = '';
      return;
    }

    const suggestion = ensureSuggestedFxRate(false);
    let eurCents = parseAmountToCents(($('expenseAmountEur') && $('expenseAmountEur').value) || '');
    let rate = parseQty(($('expenseFxRate') && $('expenseFxRate').value) || '');
    const originalMinor = parseAmountToMinor($('expenseAmount').value, cur);
    if (originalMinor != null && originalMinor > 0 && rate && rate > 0 && (!eurCents || eurCents <= 0)) {
      const originalMajor = minorToMajor(originalMinor, cur);
      const computed = Math.round((originalMajor / rate) * 100);
      if (computed > 0 && $('expenseAmountEur')) {
        $('expenseAmountEur').value = formatAmountInput(computed);
        eurCents = computed;
      }
    }

    const parts = [];
    if (originalMinor != null && originalMinor > 0) parts.push(`Payé : ${formatMoneyMinor(originalMinor, cur)}`);
    if (eurCents != null && eurCents > 0) parts.push(`Budget : ${formatEUR(eurCents)}`);
    if (rate && rate > 0) parts.push(formatFxRate(rate, cur));
    if (suggestion) parts.push(`taux auto (${suggestion.source})`);
    if ($('expenseEurPending') && $('expenseEurPending').checked) parts.push('EUR à confirmer');
    const balances = fxWalletBalances();
    if (balances[cur] != null && balances[cur] !== 0) parts.push(`Solde cash ${cur} : ${formatMoneyMinor(balances[cur], cur)}`);
    if (hint) {
      if (parts.length) hint.textContent = parts.join(' · ') + ' (hors ligne). Tu peux corriger le taux/EUR si besoin.';
      else hint.textContent = "Saisis le montant en devise. Si tu as déjà enregistré un change, le taux sera proposé automatiquement.";
    }
  }

  function syncFxFromRate() {
    const cur = getSelectedExpenseCurrency();
    if (cur === 'EUR') return;
    const originalMinor = parseAmountToMinor($('expenseAmount').value, cur);
    const rate = parseQty(($('expenseFxRate') && $('expenseFxRate').value) || '');
    if (originalMinor != null && originalMinor > 0 && rate && rate > 0) {
      const originalMajor = minorToMajor(originalMinor, cur);
      const eurCents = Math.round((originalMajor / rate) * 100);
      if (eurCents > 0) $('expenseAmountEur').value = formatAmountInput(eurCents);
    }
    updateFxUi();
    updatePriceRefPreview();
  }

  function syncFxFromEur() {
    const cur = getSelectedExpenseCurrency();
    if (cur === 'EUR') return;
    const originalMinor = parseAmountToMinor($('expenseAmount').value, cur);
    const eurCents = parseAmountToCents(($('expenseAmountEur') && $('expenseAmountEur').value) || '');
    if (originalMinor != null && originalMinor > 0 && eurCents != null && eurCents > 0) {
      const originalMajor = minorToMajor(originalMinor, cur);
      const eurMajor = eurCents / 100;
      if (eurMajor > 0) {
        const rate = originalMajor / eurMajor;
        $('expenseFxRate').value = String(Number(rate.toFixed(4))).replace('.', ',');
      }
    }
    updateFxUi();
    updatePriceRefPreview();
  }

  async function saveExpenseFromForm(e) {
    e.preventDefault();
    const id = $('expenseId').value.trim();
    const currency = getSelectedExpenseCurrency();
    const rawAmount = $('expenseAmount').value;
    let amountCents = null;
    let originalAmountCents = null;
    let fxRate = 1;
    const paymentMethod = ($('expensePaymentMethod') && $('expensePaymentMethod').value) || '';
    let eurPending = !!($('expenseEurPending') && $('expenseEurPending').checked);

    // warranty (optional)
    const hasWarranty = !!($('expenseHasWarranty') && $('expenseHasWarranty').checked);
    const warrantyMonthsRaw = $('expenseWarrantyMonths') ? $('expenseWarrantyMonths').value.trim() : '';
    const warrantyMonths = hasWarranty && warrantyMonthsRaw ? Math.max(1, Math.round(Number(warrantyMonthsRaw) || 0)) : null;
    let warrantyEnd = hasWarranty ? (($('expenseWarrantyEnd') && $('expenseWarrantyEnd').value) || '') : '';
    const expenseDate = ($('expenseDate') && $('expenseDate').value) || todayISO();
    if (hasWarranty && !warrantyEnd && warrantyMonths) {
      warrantyEnd = addMonthsToISODate(expenseDate, warrantyMonths);
    }
    if (hasWarranty && !warrantyEnd) {
      showToast('Garantie : indique une durée (mois) ou une date de fin.', 'error');
      if ($('expenseWarrantyMonths')) $('expenseWarrantyMonths').focus();
      return;
    }

    if (currency === 'EUR') {
      amountCents = parseAmountToCents(rawAmount);
      originalAmountCents = amountCents;
      eurPending = false;
      if (amountCents === null || amountCents <= 0) { showToast('Montant invalide. Exemples : 12,50 ou 3*2,40', 'error'); $('expenseAmount').focus(); return; }
    } else {
      originalAmountCents = parseAmountToMinor(rawAmount, currency);
      if (originalAmountCents === null || originalAmountCents <= 0) { showToast(`Montant invalide en ${currency}.`, 'error'); $('expenseAmount').focus(); return; }
      const eurCents = parseAmountToCents(($('expenseAmountEur') && $('expenseAmountEur').value) || '');
      const rate = parseQty(($('expenseFxRate') && $('expenseFxRate').value) || '');
      if (eurCents != null && eurCents > 0) {
        amountCents = eurCents;
        const originalMajor = minorToMajor(originalAmountCents, currency);
        fxRate = (amountCents > 0) ? (originalMajor / (amountCents / 100)) : (rate || null);
      } else if (rate && rate > 0) {
        const originalMajor = minorToMajor(originalAmountCents, currency);
        amountCents = Math.round((originalMajor / rate) * 100);
        fxRate = rate;
      } else {
        const suggestion = getSuggestedFxRate(currency, { paymentMethod });
        if (suggestion && suggestion.rate > 0) {
          const originalMajor = minorToMajor(originalAmountCents, currency);
          amountCents = Math.round((originalMajor / suggestion.rate) * 100);
          fxRate = suggestion.rate;
          if ($('expenseFxRate')) $('expenseFxRate').value = String(Number(suggestion.rate.toFixed(4))).replace('.', ',');
          if ($('expenseAmountEur')) $('expenseAmountEur').value = formatAmountInput(amountCents);
        } else {
          showToast("Aucun taux connu pour cette devise. Enregistre d'abord un change, ou saisis un taux/EUR une fois.", 'error');
          if ($('expenseFxRate')) $('expenseFxRate').focus();
          return;
        }
      }
      if (eurPending) {
        if (amountCents == null || amountCents <= 0) amountCents = 0;
      } else if (amountCents == null || amountCents <= 0) {
        showToast("Équivalent EUR invalide. Saisis un montant EUR ou un taux.", 'error');
        if ($('expenseAmountEur')) $('expenseAmountEur').focus();
        return;
      }
    }

    const label = $('expenseLabel').value.trim();
    if (!label) { showToast('Le libellé est obligatoire.', 'error'); $('expenseLabel').focus(); return; }
    const date = $('expenseDate').value || todayISO();
    const categoryId = $('expenseCategory').value;
    const domain = $('expenseDomain').value === 'PRO' ? 'PRO' : 'PERSO';
    const necessity = getNecessityValue();
    const prestationId = $('expensePrestation').value || '';
    const qtyRaw = $('expenseQty').value;
    const qty = parseQty(qtyRaw);
    const unit = $('expenseUnit').value || '';
    const product = $('expenseProduct').value.trim();
    const store = $('expenseStore').value.trim();
    const note = $('expenseNote').value.trim();

    if ((qtyRaw.trim() !== '' || unit) && (!qty || !unit)) {
      if (qtyRaw.trim() !== '' && !qty) { showToast('Quantité invalide.', 'error'); return; }
      if (qty && !unit) { showToast("Choisis une unité pour la quantité.", 'error'); return; }
    }

    const existingExpense = id ? state.expenses.find(x => x.id === id) : null;
    const payload = enrichExpense({
      id: id || uid('exp'),
      date: expenseDate, amountCents, label, categoryId, domain, necessity, prestationId,
      qty: qty, unit: qty ? unit : '', product, store, note,
      currency, originalAmountCents, fxRate, paymentMethod, eurPending,
      hasWarranty, warrantyMonths, warrantyEnd,
      photoIds: getExpensePhotoIdsForSave(),
      recurringId: existingExpense ? (existingExpense.recurringId || '') : '',
      recurringType: existingExpense ? (existingExpense.recurringType || '') : '',
      periodStart: existingExpense ? (existingExpense.periodStart || '') : '',
      periodEnd: existingExpense ? (existingExpense.periodEnd || '') : ''
    });

    if (id) {
      const idx2 = state.expenses.findIndex(x => x.id === id);
      if (idx2 >= 0) state.expenses[idx2] = payload;
      showToast('Dépense modifiée.', 'success');
    } else {
      state.expenses.push(payload);
      showToast('Dépense enregistrée.', 'success');
    }
    await commitRemovedExpensePhotos();
    photoState.addedIds = [];
    photoState.removedIds = [];

    if (payload.prestationId && payload.domain !== 'PRO') {
      // keep user's choice; do not override
    }

    saveState();
    closeModal('expenseModal');
    render();
  }

  function deleteExpense() {
    const id = $('expenseId').value.trim();
    if (!id) return;
    const exp = state.expenses.find(x => x.id === id);
    if (!exp) return;
    const idx = state.expenses.findIndex(x => x.id === id);
    const snapshot = JSON.parse(JSON.stringify(exp));
    state.expenses = state.expenses.filter(x => x.id !== id);
    saveState();
    // Keep photo blobs in IndexedDB so undo remains possible (orphan cleanup can be added later).
    closeModal('expenseModal');
    render();
    showToast('Dépense supprimée.', 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.expenses.some(x => x.id === snapshot.id)) return;
        const insertAt = idx >= 0 ? Math.min(idx, state.expenses.length) : state.expenses.length;
        state.expenses.splice(insertAt, 0, snapshot);
        saveState();
        render();
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  // ---------- EXPENSE MODAL ----------
  function duplicateCurrentExpense() {
    const id = ($('expenseId') && $('expenseId').value.trim()) || '';
    if (!id) return;
    const src = state.expenses.find(x => x.id === id);
    if (!src) return;
    openExpenseModal(id, { duplicate: true });
  }

  function openExpenseModal(expenseId = null, opts = {}) {
    renderCategorySelects();
    renderPrestationSelects();
    renderDatalists();
    const form = $('expenseForm');
    form.reset();
    $('expenseId').value = '';
    $('expenseModalTitle').textContent = 'Nouvelle dépense';
    $('btnDeleteExpense').style.display = 'none';
    const dupBtn = $('btnDuplicateExpense'); if (dupBtn) dupBtn.style.display = 'none';
    $('expenseDate').value = todayISO();
    $('expenseDomain').value = 'PERSO';
    $('priceRefPreview').innerHTML = 'Saisis un montant + une quantité pour calculer le prix de référence.';
    $('priceDetails').open = false;
    resetOcrUi();
    resetExpensePhotoDraft([]);
    if ($('expenseCurrency')) $('expenseCurrency').value = 'EUR';
    if ($('expenseCurrencyOther')) $('expenseCurrencyOther').value = '';
    if ($('expenseAmountEur')) $('expenseAmountEur').value = '';
    if ($('expenseFxRate')) $('expenseFxRate').value = '';
    if ($('expensePaymentMethod')) $('expensePaymentMethod').value = '';
    if ($('expenseEurPending')) $('expenseEurPending').checked = false;
    if ($('expenseHasWarranty')) $('expenseHasWarranty').checked = false;
    if ($('expenseWarrantyMonths')) $('expenseWarrantyMonths').value = '';
    if ($('expenseWarrantyEnd')) { $('expenseWarrantyEnd').value = ''; $('expenseWarrantyEnd').dataset.manual = ''; }
    if ($('warrantyFields')) $('warrantyFields').style.display = 'none';
    const wdet = $('warrantyDetails'); if (wdet) wdet.open = false;

    // sensible default category
    if (state.categories.length) $('expenseCategory').value = state.categories[0].id;
    setNecessityValue('besoin');

    // travel mode default currency for new expenses
    if (!expenseId && state.settings && state.settings.travelMode) {
      const tc = normalizeCurrency(state.settings.travelCurrency || 'EUR');
      if (tc && tc !== 'EUR' && $('expenseCurrency')) {
        const hasOption = Array.from($('expenseCurrency').options).some(o => o.value === tc);
        $('expenseCurrency').value = hasOption ? tc : 'OTHER';
        if (!hasOption && $('expenseCurrencyOther')) $('expenseCurrencyOther').value = tc;
        if ($('expensePaymentMethod')) $('expensePaymentMethod').value = 'cash';
      }
    }

    if (expenseId) {
      const e = state.expenses.find(x => x.id === expenseId);
      if (!e) return;
      const isDuplicate = !!opts.duplicate;
      $('expenseModalTitle').textContent = isDuplicate ? 'Dupliquer la dépense' : 'Modifier la dépense';
      $('btnDeleteExpense').style.display = isDuplicate ? 'none' : '';
      const dupBtn2 = $('btnDuplicateExpense'); if (dupBtn2) dupBtn2.style.display = isDuplicate ? 'none' : '';
      $('expenseId').value = isDuplicate ? '' : e.id;
      const cur = normalizeCurrency(e.currency || 'EUR');
      if ($('expenseCurrency')) {
        const hasOption = Array.from($('expenseCurrency').options).some(o => o.value === cur);
        $('expenseCurrency').value = hasOption ? cur : 'OTHER';
        if (!hasOption && $('expenseCurrencyOther')) $('expenseCurrencyOther').value = cur;
      }
      if (cur !== 'EUR' && e.originalAmountCents != null) {
        $('expenseAmount').value = String(minorToMajor(e.originalAmountCents, cur)).replace('.', ',');
        if ($('expenseAmountEur')) $('expenseAmountEur').value = formatAmountInput(e.amountCents);
        if ($('expenseFxRate')) $('expenseFxRate').value = e.fxRate ? String(Number(Number(e.fxRate).toFixed(4))).replace('.', ',') : '';
      } else {
        $('expenseAmount').value = formatAmountInput(e.amountCents);
        if ($('expenseAmountEur')) $('expenseAmountEur').value = '';
        if ($('expenseFxRate')) $('expenseFxRate').value = '';
      }
      if ($('expensePaymentMethod')) $('expensePaymentMethod').value = e.paymentMethod || '';
      if ($('expenseEurPending')) $('expenseEurPending').checked = !!e.eurPending;
      $('expenseDate').value = isDuplicate ? todayISO() : (e.date || todayISO());
      $('expenseLabel').value = e.label || '';
      $('expenseCategory').value = e.categoryId;
      $('expenseDomain').value = e.domain || 'PERSO';
      setNecessityValue(e.necessity || 'besoin');
      $('expensePrestation').value = e.prestationId || '';
      $('expenseQty').value = e.qty != null ? String(e.qty).replace('.', ',') : '';
      $('expenseUnit').value = e.unit || '';
      $('expenseProduct').value = e.product || '';
      $('expenseStore').value = e.store || '';
      $('expenseNote').value = e.note || '';
      if (e.qty || e.product || e.store) $('priceDetails').open = true;
      // warranty
      if ($('expenseHasWarranty')) $('expenseHasWarranty').checked = !!e.hasWarranty;
      if ($('expenseWarrantyMonths')) $('expenseWarrantyMonths').value = e.warrantyMonths != null ? String(e.warrantyMonths) : '';
      if ($('expenseWarrantyEnd')) $('expenseWarrantyEnd').value = e.warrantyEnd || '';
      if ($('warrantyFields')) $('warrantyFields').style.display = e.hasWarranty ? '' : 'none';
      if ($('warrantyDetails')) $('warrantyDetails').open = !!e.hasWarranty;
      resetExpensePhotoDraft(isDuplicate ? [] : (e.photoIds || []));
      const photosDetails = $('photosDetails'); if (photosDetails) photosDetails.open = !isDuplicate && (e.photoIds || []).length > 0;
    }
    updateFxUi();
    updateWarrantyUi();
    updatePriceRefPreview();
    openModal('expenseModal');
    setTimeout(() => $('expenseAmount').focus(), 80);
  }

  function openPrestationModal(prestationId = null) {
    const form = $('prestationForm');
    form.reset();
    $('prestationId').value = '';
    $('prestationModalTitle').textContent = 'Nouvelle prestation';
    $('btnDeletePrestation').style.display = 'none';
    $('prestationDate').value = todayISO();
    $('prestationStatus').value = 'en_cours';

    if (prestationId) {
      const p = state.prestations.find(x => x.id === prestationId);
      if (!p) return;
      $('prestationModalTitle').textContent = 'Modifier la prestation';
      $('btnDeletePrestation').style.display = '';
      $('prestationId').value = p.id;
      $('prestationName').value = p.name || '';
      $('prestationClient').value = p.client || '';
      $('prestationDate').value = p.date || '';
      $('prestationTotal').value = p.totalCents ? formatAmountInput(p.totalCents) : '';
      $('prestationDeposit').value = p.depositCents ? formatAmountInput(p.depositCents) : '';
      $('prestationBudget').value = p.budgetCents ? formatAmountInput(p.budgetCents) : '';
      $('prestationStatus').value = p.status || 'en_cours';
      $('prestationNote').value = p.note || '';
    }
    openModal('prestationModal');
    setTimeout(() => $('prestationName').focus(), 80);
  }

  function savePrestationFromForm(e) {
    e.preventDefault();
    const id = $('prestationId').value.trim();
    const name = $('prestationName').value.trim();
    if (!name) { showToast('Le nom de la prestation est obligatoire.', 'error'); return; }
    const client = $('prestationClient').value.trim();
    const date = $('prestationDate').value || '';
    const totalCents = parseAmountToCents($('prestationTotal').value) || 0;
    const depositCents = parseAmountToCents($('prestationDeposit').value) || 0;
    const budgetCents = parseAmountToCents($('prestationBudget').value) || 0;
    const status = $('prestationStatus').value || 'en_cours';
    const note = $('prestationNote').value.trim();

    if (depositCents > totalCents && totalCents > 0) {
      // not blocking, but warn
      showToast("Note : l'acompte est supérieur au montant total.", 'info');
    }

    const payload = { id: id || uid('prs'), name, client, date, totalCents, depositCents, budgetCents, status, note };
    if (id) {
      const idx = state.prestations.findIndex(x => x.id === id);
      if (idx >= 0) state.prestations[idx] = payload;
      showToast('Prestation modifiée.', 'success');
    } else {
      state.prestations.push(payload);
      showToast('Prestation créée.', 'success');
    }
    saveState();
    closeModal('prestationModal');
    render();
    // if detail was open, refresh it
    if (id && $('prestationDetailModal').classList.contains('open')) openPrestationDetail(id);
  }

  function deletePrestation() {
    const id = $('prestationId').value.trim();
    if (!id) return;
    const p = state.prestations.find(x => x.id === id);
    if (!p) return;
    const snapshot = JSON.parse(JSON.stringify(p));
    const relinked = state.expenses.filter(e => e.prestationId === id).map(e => e.id);
    state.prestations = state.prestations.filter(x => x.id !== id);
    state.expenses = state.expenses.map(e => e.prestationId === id ? { ...e, prestationId: '' } : e);
    saveState();
    closeModal('prestationModal');
    closeModal('prestationDetailModal');
    render();
    showToast(`Prestation « ${snapshot.name} » supprimée.`, 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.prestations.some(x => x.id === snapshot.id)) return;
        state.prestations.push(snapshot);
        const relinkSet = new Set(relinked);
        state.expenses = state.expenses.map(e => (relinkSet.has(e.id) && !e.prestationId) ? { ...e, prestationId: snapshot.id } : e);
        saveState();
        render();
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  // ---------- PRESTATION DETAIL ----------
  function openPrestationDetail(id) {
    const p = state.prestations.find(x => x.id === id);
    if (!p) return;
    const m = prestationMetrics(p);
    const st = STATUS[p.status] || STATUS.en_cours;
    $('prestationDetailTitle').textContent = p.name;
    $('btnEditPrestation').onclick = () => { closeModal('prestationDetailModal'); openPrestationModal(id); };

    const gaugePct = m.deposit > 0 ? (m.spent / m.deposit) * 100 : (m.budget > 0 ? (m.spent / m.budget) * 100 : 0);
    const gaugeWidth = clamp(gaugePct, 0, 100);
    const gaugeClass = m.level === 'ok' ? '' : m.level;
    const basisLabel = m.deposit > 0 ? "Acompte" : (m.budget > 0 ? "Budget prévu" : "Plafond");
    const basisValue = m.deposit > 0 ? m.deposit : m.budget;
    const overLine = m.deposit > 0
      ? (m.spent > m.deposit
          ? `<span class="over-text">Dépassement : ${formatEUR(m.spent - m.deposit)}</span>`
          : `<span>Reste sur acompte : ${formatEUR(m.remainingOnDeposit)}</span>`)
      : '<span>Définis un acompte pour suivre le plafond.</span>';

    const linked = expensesForPrestation(id).slice().sort((a,b) => (b.date||'').localeCompare(a.date||''));
    const linkedTotal = sumCents(linked);
    const disp = sumCents(linked.filter(e => e.necessity === 'dispensable'));

    $('prestationDetailBody').innerHTML = `
      <div class="detail-note">
        <strong>${escapeHTML(p.client || 'Client non renseigné')}</strong>
        ${p.date ? ' · ' + escapeHTML(formatDateLong(p.date)) : ''}
        · <span class="status-pill ${st.class}" style="vertical-align:middle">${st.label}</span>
        ${p.note ? '<div style="margin-top:8px">' + escapeHTML(p.note) + '</div>' : ''}
      </div>

      <div class="detail-gauge">
        <div class="gauge-head">
          <span class="gauge-head-label">Consommation ${escapeHTML(basisLabel.toLowerCase())}</span>
          <span class="gauge-head-value">${formatEUR(m.spent)} <span style="color:#a8a19c;font-weight:500">/ ${formatEUR(basisValue)}</span></span>
        </div>
        <div class="gauge-track" style="height:10px">
          <div class="gauge-fill ${gaugeClass}" style="width:${gaugeWidth}%"></div>
        </div>
        <div class="gauge-meta">
          <span>${basisValue > 0 ? Math.round(gaugePct) + ' % consommé' : 'Pas de plafond'}</span>
          ${overLine}
        </div>
      </div>

      <div class="detail-kpis">
        <div class="detail-kpi">
          <div class="detail-kpi-label">Acompte reçu</div>
          <div class="detail-kpi-value">${m.deposit > 0 ? formatEUR(m.deposit) : '—'}</div>
        </div>
        <div class="detail-kpi">
          <div class="detail-kpi-label">Dépenses</div>
          <div class="detail-kpi-value">${formatEUR(m.spent)}</div>
        </div>
        <div class="detail-kpi">
          <div class="detail-kpi-label">Marge</div>
          <div class="detail-kpi-value ${m.total > 0 ? (m.margin < 0 ? 'neg' : 'pos') : ''}">${m.total > 0 ? formatEUR(m.margin) : '—'}</div>
        </div>
        <div class="detail-kpi">
          <div class="detail-kpi-label">Reste à facturer</div>
          <div class="detail-kpi-value">${m.total > 0 ? formatEUR(Math.max(0, m.remainingToBill)) : '—'}</div>
        </div>
      </div>

      <div class="detail-section">
        <div class="detail-section-head">
          <h3>Dépenses liées</h3>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="pill muted">${linked.length} · ${formatEUR(linkedTotal)}</span>
            <button class="btn primary small-btn" id="btnAddExpenseForPrestation">+ Ajouter</button>
          </div>
        </div>
        ${disp > 0 ? `<div style="margin-bottom:12px;font-size:12px;color:#c44f3a">Dont dispensable : ${formatEUR(disp)} (${linkedTotal > 0 ? Math.round(disp/linkedTotal*100) : 0} %)</div>` : ''}
        <div class="expense-list" id="prestationExpensesList">
          ${linked.length ? linked.map(expenseRowHTML).join('') : `<div class="empty-state" style="padding:18px 0">Aucune dépense rattachée à cette prestation.</div>`}
        </div>
      </div>
    `;

    const addBtn = $('btnAddExpenseForPrestation');
    addBtn.addEventListener('click', () => {
      closeModal('prestationDetailModal');
      openExpenseModal(null);
      $('expensePrestation').value = id;
      $('expenseDomain').value = 'PRO';
      // preselect a food category if exists
      const food = state.categories.find(c => c.id === 'cat_alimentation');
      if (food) $('expenseCategory').value = food.id;
      onCategoryChange();
    });

    bindExpenseRowClicks($('prestationExpensesList'));
    openModal('prestationDetailModal');
  }

  // ---------- ENVELOPE MODAL ----------
  function openEnvelopeModal(envelopeId = null) {
    renderCategorySelects();
    $('envelopeForm').reset();
    $('envelopeId').value = '';
    $('envelopeModalTitle').textContent = 'Enveloppe mensuelle';
    $('btnDeleteEnvelope').style.display = 'none';

    if (envelopeId) {
      const env = state.envelopes.find(e => e.id === envelopeId);
      if (!env) return;
      $('envelopeModalTitle').textContent = 'Modifier l\'enveloppe';
      $('btnDeleteEnvelope').style.display = '';
      $('envelopeId').value = env.id;
      $('envelopeCategory').value = env.categoryId;
      $('envelopeAmount').value = formatAmountInput(env.amountCents);
    }
    openModal('envelopeModal');
  }

  function saveEnvelopeFromForm(e) {
    e.preventDefault();
    const id = $('envelopeId').value.trim();
    const categoryId = $('envelopeCategory').value;
    const amountCents = parseAmountToCents($('envelopeAmount').value);
    if (!amountCents || amountCents <= 0) { showToast('Montant invalide.', 'error'); return; }

    // prevent duplicate category/month
    const dup = state.envelopes.find(x => x.categoryId === categoryId && x.month === currentMonth && x.id !== id);
    if (dup) { showToast('Une enveloppe existe déjà pour cette catégorie ce mois-ci.', 'error'); return; }

    const payload = { id: id || uid('env'), categoryId, month: currentMonth, amountCents };
    if (id) {
      const idx = state.envelopes.findIndex(x => x.id === id);
      if (idx >= 0) state.envelopes[idx] = payload;
      showToast('Enveloppe modifiée.', 'success');
    } else {
      state.envelopes.push(payload);
      showToast('Enveloppe créée.', 'success');
    }
    saveState();
    closeModal('envelopeModal');
    render();
  }

  function deleteEnvelope() {
    const id = $('envelopeId').value.trim();
    if (!id) return;
    const env = state.envelopes.find(x => x.id === id);
    if (!env) return;
    const snapshot = JSON.parse(JSON.stringify(env));
    state.envelopes = state.envelopes.filter(x => x.id !== id);
    saveState();
    closeModal('envelopeModal');
    render();
    showToast('Enveloppe supprimée.', 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.envelopes.some(x => x.id === snapshot.id)) return;
        state.envelopes.push(snapshot);
        saveState();
        render();
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  // ---------- PRICE OBSERVATIONS ----------
  function openPriceObsModal(id = null) {
    renderDatalists();
    $('priceObsForm').reset();
    $('priceObsId').value = '';
    $('priceObsModalTitle').textContent = 'Nouveau relevé de prix';
    $('btnDeletePriceObs').style.display = 'none';
    $('priceObsDate').value = todayISO();
    $('priceObsRefPreview').innerHTML = 'Saisis un prix + une quantité pour calculer le prix de référence.';

    if (id) {
      const e = state.expenses.find(x => x.id === id && isPriceObservation(x));
      if (!e) return;
      $('priceObsModalTitle').textContent = 'Modifier le relevé de prix';
      $('btnDeletePriceObs').style.display = '';
      $('priceObsId').value = e.id;
      $('priceObsProduct').value = e.product || '';
      $('priceObsAmount').value = formatAmountInput(e.amountCents);
      $('priceObsDate').value = e.date || todayISO();
      $('priceObsQty').value = e.qty != null ? String(e.qty).replace('.', ',') : '';
      $('priceObsUnit').value = e.unit || '';
      $('priceObsStore').value = e.store || '';
      $('priceObsNote').value = e.note || '';
      updatePriceObsRefPreview();
    }
    openModal('priceObsModal');
    setTimeout(() => $('priceObsProduct').focus(), 80);
  }

  function updatePriceObsRefPreview() {
    const cents = parseAmountToCents($('priceObsAmount').value);
    const qty = parseQty($('priceObsQty').value);
    const unit = $('priceObsUnit').value;
    const el = $('priceObsRefPreview');
    if (!cents || !qty || !unit) {
      el.innerHTML = 'Saisis un prix + une quantité pour calculer le prix de référence.';
      return;
    }
    const ref = computeRefPrice(cents, qty, unit);
    if (!ref) { el.innerHTML = 'Quantité ou unité invalide.'; return; }
    el.innerHTML = `Prix de référence : <strong>${escapeHTML(formatRefPrice(ref))}</strong> <span class="muted">(pour ${escapeHTML(String(qty).replace('.', ','))} ${escapeHTML(unit)} à ${escapeHTML(formatEUR(cents))})</span>`;
  }

  function savePriceObsFromForm(e) {
    e.preventDefault();
    const id = $('priceObsId').value.trim();
    const product = $('priceObsProduct').value.trim();
    const amountCents = parseAmountToCents($('priceObsAmount').value);
    const date = $('priceObsDate').value || todayISO();
    const qty = parseQty($('priceObsQty').value);
    const unit = $('priceObsUnit').value;
    const store = $('priceObsStore').value.trim();
    const note = $('priceObsNote').value.trim();

    if (!product) { showToast('Le produit est obligatoire.', 'error'); return; }
    if (!amountCents || amountCents <= 0) { showToast('Prix invalide.', 'error'); return; }
    if (!qty || qty <= 0) { showToast('Quantité invalide.', 'error'); return; }
    if (!unit) { showToast('Choisis une unité.', 'error'); return; }

    const payload = enrichPriceObservation({
      id: id || uid('pobs'),
      type: 'price_observation',
      product,
      amountCents,
      date,
      qty,
      unit,
      store,
      note
    });

    if (id) {
      const idx = state.expenses.findIndex(x => x.id === id && isPriceObservation(x));
      if (idx >= 0) state.expenses[idx] = payload;
      showToast('Relevé de prix modifié.', 'success');
    } else {
      state.expenses.push(payload);
      showToast('Relevé de prix enregistré (sans impact budget).', 'success');
    }
    saveState();
    closeModal('priceObsModal');
    render();
  }

  function deletePriceObs() {
    const id = $('priceObsId').value.trim();
    if (!id) return;
    const e = state.expenses.find(x => x.id === id && isPriceObservation(x));
    if (!e) return;
    const idx = state.expenses.findIndex(x => x.id === id);
    const snapshot = JSON.parse(JSON.stringify(e));
    state.expenses = state.expenses.filter(x => x.id !== id);
    saveState();
    closeModal('priceObsModal');
    render();
    showToast('Relevé supprimé.', 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.expenses.some(x => x.id === snapshot.id)) return;
        const insertAt = idx >= 0 ? Math.min(idx, state.expenses.length) : state.expenses.length;
        state.expenses.splice(insertAt, 0, snapshot);
        saveState(); render();
      }
    });
  }

  function openRecurringModal(recurringId = null) {
    renderCategorySelects();
    const form = $('recurringForm');
    form.reset();
    $('recurringId').value = '';
    $('recurringModalTitle').textContent = 'Nouvel abonnement / crédit';
    $('btnDeleteRecurring').style.display = 'none';
    $('recurringType').value = 'abonnement';
    $('recurringDomain').value = 'PERSO';
    $('recurringNecessity').value = 'indispensable';
    $('recurringDay').value = '1';
    $('recurringStart').value = todayISO();
    $('recurringCategory').value = 'cat_abonnements';

    if (recurringId) {
      const r = state.recurring.find(x => x.id === recurringId);
      if (!r) return;
      $('recurringModalTitle').textContent = r.type === 'credit' ? 'Modifier le crédit' : 'Modifier l\'abonnement';
      $('btnDeleteRecurring').style.display = '';
      $('recurringId').value = r.id;
      $('recurringType').value = r.type;
      $('recurringAmount').value = r.amountCents ? formatAmountInput(r.amountCents) : '';
      $('recurringLabel').value = r.label || '';
      $('recurringCategory').value = r.categoryId || (r.type === 'credit' ? 'cat_credit' : 'cat_abonnements');
      $('recurringDomain').value = r.domain || 'PERSO';
      $('recurringStart').value = r.startDate || '';
      $('recurringEnd').value = r.endDate || '';
      $('recurringDay').value = String(r.dayOfMonth || 1);
      $('recurringNecessity').value = r.necessity || 'indispensable';
      $('recurringNote').value = r.note || '';
    }
    openModal('recurringModal');
    setTimeout(() => $('recurringLabel').focus(), 80);
  }

  function onRecurringTypeChange() {
    const type = $('recurringType').value;
    if (!$('recurringId').value) {
      $('recurringCategory').value = type === 'credit' ? 'cat_credit' : 'cat_abonnements';
      $('recurringNecessity').value = 'indispensable';
    }
  }

  function saveRecurringFromForm(e) {
    e.preventDefault();
    const id = $('recurringId').value.trim();
    const type = $('recurringType').value === 'credit' ? 'credit' : 'abonnement';
    const amountCents = parseAmountToCents($('recurringAmount').value);
    const label = $('recurringLabel').value.trim();
    if (!amountCents || amountCents <= 0) { showToast('Montant mensuel invalide.', 'error'); return; }
    if (!label) { showToast('Le libellé est obligatoire.', 'error'); return; }
    const payload = migrateRecurring({
      id: id || uid('rec'),
      type,
      amountCents,
      label,
      categoryId: $('recurringCategory').value,
      domain: $('recurringDomain').value,
      necessity: $('recurringNecessity').value,
      startDate: $('recurringStart').value || '',
      endDate: $('recurringEnd').value || '',
      dayOfMonth: $('recurringDay').value,
      active: true,
      note: $('recurringNote').value.trim()
    });

    if (payload.startDate && payload.endDate && payload.endDate < payload.startDate) {
      showToast('La date de fin doit être après la date de début.', 'error');
      return;
    }

    if (id) {
      const idx = state.recurring.findIndex(x => x.id === id);
      if (idx >= 0) state.recurring[idx] = payload;
      showToast(type === 'credit' ? 'Crédit modifié.' : 'Abonnement modifié.', 'success');
    } else {
      state.recurring.push(payload);
      showToast(type === 'credit' ? 'Crédit ajouté.' : 'Abonnement ajouté.', 'success');
    }
    saveState();
    closeModal('recurringModal');
    render();
  }

  function deleteRecurring() {
    const id = $('recurringId').value.trim();
    if (!id) return;
    const r = state.recurring.find(x => x.id === id);
    if (!r) return;
    const snapshot = JSON.parse(JSON.stringify(r));
    state.recurring = state.recurring.filter(x => x.id !== id);
    saveState();
    closeModal('recurringModal');
    render();
    showToast('Élément supprimé.', 'success', {
      actionLabel: 'Annuler',
      duration: 5000,
      onAction: () => {
        if (state.recurring.some(x => x.id === snapshot.id)) return;
        state.recurring.push(snapshot);
        saveState();
        render();
        showToast('Suppression annulée.', 'success');
      }
    });
  }

  function saveMonthBudgetOnly() {
    const cents = parseAmountToCents($('monthlyBudgetInput').value);
    if (!cents || cents <= 0) { showToast('Montant de budget invalide.', 'error'); return; }
    state.settings.monthlyBudgets[currentMonth] = cents;
    saveState();
    render();
    showToast('Budget appliqué à ' + monthLabelFR(currentMonth) + '.', 'success');
  }

  function saveDefaultBudgetFromMonth() {
    const cents = parseAmountToCents($('monthlyBudgetInput').value);
    if (!cents || cents <= 0) { showToast('Montant de budget invalide.', 'error'); return; }
    state.settings.defaultMonthlyBudgetCents = cents;
    state.settings.monthlyBudgetCents = cents;
    saveState();
    render();
    showToast('Budget par défaut mis à jour.', 'success');
  }

  function clearMonthBudgetOverride() {
    if (state.settings.monthlyBudgets && Object.prototype.hasOwnProperty.call(state.settings.monthlyBudgets, currentMonth)) {
      delete state.settings.monthlyBudgets[currentMonth];
      saveState();
      render();
      showToast('Exception retirée pour ' + monthLabelFR(currentMonth) + '. Le budget par défaut s\'applique.', 'success');
    } else {
      showToast('Aucun budget spécifique pour ce mois.', 'info');
    }
  }

  // ---------- SETTINGS / EXPORT / IMPORT ----------
  function openSettings() {
    const def = Number(state.settings.defaultMonthlyBudgetCents) || 0;
    const defInput = $('settingDefaultMonthlyBudget');
    if (defInput) defInput.value = def > 0 ? formatAmountInput(def) : '';
    const travelMode = $('settingTravelMode');
    if (travelMode) travelMode.checked = !!state.settings.travelMode;
    const travelCurrency = $('settingTravelCurrency');
    if (travelCurrency) travelCurrency.value = normalizeCurrency(state.settings.travelCurrency || 'EUR');
    const keyEl = $('settingAiApiKey');
    if (keyEl) keyEl.value = state.settings.aiApiKey || '';
    const modelEl = $('settingAiModel');
    if (modelEl) modelEl.value = state.settings.aiModel || 'gemini-2.5-flash';
    updateAiSettingsStatus();
    updateStorageInfo();
    openModal('settingsModal');
  }

  function saveSettings() {
    const defInput = $('settingDefaultMonthlyBudget');
    const cents = parseAmountToCents(defInput ? defInput.value : '');
    state.settings.defaultMonthlyBudgetCents = cents && cents > 0 ? cents : 0;
    // keep legacy field in sync for safety
    state.settings.monthlyBudgetCents = state.settings.defaultMonthlyBudgetCents;
    const travelMode = $('settingTravelMode');
    if (travelMode) state.settings.travelMode = !!travelMode.checked;
    const travelCurrency = $('settingTravelCurrency');
    if (travelCurrency) state.settings.travelCurrency = normalizeCurrency(travelCurrency.value || 'EUR');
    const keyEl = $('settingAiApiKey');
    if (keyEl) state.settings.aiApiKey = keyEl.value.trim();
    const modelEl = $('settingAiModel');
    if (modelEl) state.settings.aiModel = modelEl.value.trim() || 'gemini-2.5-flash';
    saveState();
    closeModal('settingsModal');
    render();
    showToast('Réglages enregistrés.', 'success');
  }

  function updateAiSettingsStatus() {
    const el = aiKeyStatus;
    if (!el) return;
    const hasKey = !!(state.settings && state.settings.aiApiKey);
    el.textContent = hasKey
      ? 'Clé enregistrée sur cet appareil. Le scan ticket sera tenté quand une connexion est disponible.'
      : "Aucune clé enregistrée. Le scan ticket sera désactivé, le reste de l'app fonctionne.";
  }

  function formatDateTimeFR(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
  }

  function updateStorageInfo() {
    const el = $('storageInfo');
    if (!el) return;
    const raw = localStorage.getItem(STORAGE_KEY) || '';
    const kb = (new Blob([raw]).size / 1024).toFixed(1);
    const nExp = state.expenses.length;
    const nPrs = state.prestations.length;
    const lastBackupIso = state.settings && state.settings.lastBackupAt ? state.settings.lastBackupAt : '';
    const lastBackup = lastBackupIso ? formatDateTimeFR(lastBackupIso) : '';
    let backupTxt = lastBackup ? `Dernière sauvegarde JSON : ${lastBackup}.` : 'Dernière sauvegarde JSON : aucune (recommandé).';
    if (lastBackupIso) {
      const days = Math.floor((Date.now() - new Date(lastBackupIso).getTime()) / 86400000);
      if (isFinite(days) && days >= 30) backupTxt = `Dernière sauvegarde JSON : ${lastBackup} (ancienne, pensez à exporter).`;
    }
    el.textContent = `Stockage local : ${kb} Ko · ${nExp} dépense(s) · ${nPrs} prestation(s). ${backupTxt} Données conservées sur cet appareil uniquement.`;
  }

  async function exportJSON() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    try {
      await downloadBlob(blob, `yusuan-sauvegarde-${todayISO()}.json`);
      state.settings = state.settings || {};
      state.settings.lastBackupAt = new Date().toISOString();
      saveState();
      showToast('Sauvegarde JSON exportée.', 'success');
    } catch (err) {
      console.error(err);
      showToast("Impossible d'exporter la sauvegarde.", 'error');
    }
  }

  function writeSafetyBackup(reason) {
    try {
      const payload = { at: new Date().toISOString(), reason: reason || '', state };
      localStorage.setItem(SAFETY_BACKUP_KEY, JSON.stringify(payload));
      return payload;
    } catch (e) {
      console.warn('Yusuan: safety backup failed', e);
      return null;
    }
  }

  function readSafetyBackup() {
    try {
      const raw = localStorage.getItem(SAFETY_BACKUP_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.state || !Array.isArray(p.state.expenses)) return null;
      return p;
    } catch { return null; }
  }

  function restoreSafetyBackup() {
    const p = readSafetyBackup();
    if (!p) { showToast('Aucune sauvegarde de sécurité disponible.', 'error'); return; }
    if (!confirm(`Restaurer la sauvegarde de sécurité du ${formatDateTimeFR(p.at)} ? Les données actuelles seront remplacées.`)) return;
    writeSafetyBackup('restauration');
    state = migrateState(p.state);
    saveState();
    closeAllModals();
    currentMonth = monthKey(todayISO());
    render();
    showToast('Sauvegarde de sécurité restaurée.', 'success');
  }

  function mergeImportedState(imported) {
    const incoming = migrateState(imported);
    const counts = { categories: 0, prestations: 0, expenses: 0, envelopes: 0, recurring: 0, shoppingLists: 0, fxExchanges: 0, shoppingTemplates: 0 };
    for (const key of ['categories', 'prestations', 'expenses', 'envelopes', 'recurring', 'shoppingLists', 'fxExchanges']) {
      const existing = new Set((state[key] || []).map(x => x && x.id).filter(Boolean));
      const toAdd = [];
      for (const item of (incoming[key] || [])) {
        if (!item || !item.id || existing.has(item.id)) continue;
        toAdd.push(item);
        existing.add(item.id);
      }
      if (toAdd.length) {
        state[key] = (state[key] || []).concat(toAdd);
        counts[key] = toAdd.length;
      }
    }
    // merge shopping templates stored in settings
    const inTemplates = (incoming.settings && Array.isArray(incoming.settings.shoppingTemplates)) ? incoming.settings.shoppingTemplates : [];
    if (inTemplates.length) {
      state.settings = state.settings || {};
      const existingNames = new Set((state.settings.shoppingTemplates || []).map(t => normalizeName(t && t.name)));
      const toAdd = [];
      for (const t of inTemplates) {
        const nameKey = normalizeName(t && t.name);
        if (!t || !nameKey || existingNames.has(nameKey)) continue;
        toAdd.push(t);
        existingNames.add(nameKey);
      }
      if (toAdd.length) {
        state.settings.shoppingTemplates = (state.settings.shoppingTemplates || []).concat(toAdd);
        counts.shoppingTemplates = toAdd.length;
      }
    }
    return counts;
  }

  function importJSON(file) {
    if (!file) return;
    const merge = !!($('importMergeMode') && $('importMergeMode').checked);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.expenses) || !Array.isArray(parsed.categories)) {
          throw new Error('Format invalide');
        }
        if (merge) {
          const counts = mergeImportedState(parsed);
          saveState();
          closeAllModals();
          render();
          const total = Object.values(counts).reduce((a, b) => a + b, 0);
          showToast(total > 0
            ? `Fusion terminée : ${total} nouvel élément(s) ajouté(s).`
            : 'Fusion terminée : aucun nouvel élément.', 'success');
          return;
        }
        if (!confirm('Importer cette sauvegarde ? Les données actuelles seront remplacées.')) return;
        const previous = JSON.parse(JSON.stringify(state));
        writeSafetyBackup('import');
        state = migrateState(parsed);
        saveState();
        closeAllModals();
        currentMonth = monthKey(todayISO());
        render();
        showToast('Sauvegarde importée.', 'success', {
          actionLabel: 'Annuler',
          duration: 6000,
          onAction: () => {
            state = migrateState(previous);
            saveState();
            render();
            showToast('Import annulé.', 'success');
          }
        });
      } catch (err) {
        console.error(err);
        showToast('Fichier de sauvegarde invalide.', 'error');
      }
    };
    reader.readAsText(file);
  }

    async function exportCSV() {
    const rows = [
      ['Date', 'Libellé', 'Montant_EUR', 'Devise_origine', 'Montant_origine', 'Taux_1EUR_vers_devise', 'Catégorie', 'Nécessité', 'Domaine', 'Prestation', 'Quantité', 'Unité', 'Prix_référence', 'Unité_référence', 'Produit', 'Enseigne', 'Note']
    ];
    const items = realExpenses().slice().sort((a,b) => (a.date||'').localeCompare(b.date||''));
    for (const e of items) {
      const cat = getCategory(e.categoryId);
      const p = e.prestationId ? getPrestation(e.prestationId) : null;
      const cur = normalizeCurrency(e.currency || 'EUR');
      const orig = (cur !== 'EUR' && e.originalAmountCents != null) ? minorToMajor(e.originalAmountCents, cur) : ((e.amountCents || 0) / 100);
      rows.push([
        e.date || '',
        e.label || '',
        ((e.amountCents || 0) / 100).toFixed(2).replace('.', ','),
        cur,
        Number(orig).toFixed(currencyDecimals(cur)).replace('.', ','),
        (cur !== 'EUR' && e.fxRate) ? String(Number(Number(e.fxRate).toFixed(6))).replace('.', ',') : '',
        cat.name,
        (NECESSITY[e.necessity] && NECESSITY[e.necessity].label) || e.necessity || '',
        e.domain,
        p ? p.name : '',
        e.qty != null ? String(e.qty).replace('.', ',') : '',
        e.unit || '',
        e.refPrice != null ? String(Number(e.refPrice.toFixed(4))).replace('.', ',') : '',
        e.refUnit || '',
        e.product || '',
        e.store || '',
        e.note || ''
      ]);
    }
    const csv = '\uFEFF' + rows.map(r => r.map(cell => '"' + String(cell ?? '').replace(/"/g, '""') + '"').join(';')).join('\n');
    try {
      await downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `yusuan-depenses-${todayISO()}.csv`);
      showToast('Export CSV téléchargé.', 'success');
    } catch (err) {
      console.error(err);
      showToast("Impossible d'exporter le fichier CSV.", 'error');
    }
  }

  function isNativeApp() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(reader.error || new Error('Lecture du fichier impossible'));
      reader.readAsDataURL(blob);
    });
  }

  async function downloadBlob(blob, filename) {
    // Dans l'APK, les téléchargements blob:// ne fonctionnent pas : on écrit le
    // fichier dans le cache natif puis on ouvre la feuille de partage Android
    // (l'utilisateur peut l'enregistrer dans Fichiers, Drive, envoyer, etc.).
    if (isNativeApp()) {
      const plugins = window.Capacitor.Plugins || {};
      const Filesystem = plugins.Filesystem;
      const Share = plugins.Share;
      if (Filesystem && Share) {
        const data = await blobToBase64(blob);
        const written = await Filesystem.writeFile({ path: filename, data, directory: 'CACHE' });
        try {
          await Share.share({ title: filename, url: written.uri, dialogTitle: 'Enregistrer ou partager' });
        } catch (err) {
          // Annulation de la feuille de partage : le fichier a bien été écrit.
          if (!/cancel/i.test(String(err && (err.message || err)))) throw err;
        }
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function resetDemoData() {
    if (!confirm('Réinitialiser toutes les données et recharger les exemples de démonstration ?')) return;
    const previous = JSON.parse(JSON.stringify(state));
    writeSafetyBackup('reset');
    state = seedState();
    saveState();
    closeAllModals();
    currentMonth = monthKey(todayISO());
    render();
    showToast('Données de démonstration réinitialisées.', 'success', {
      actionLabel: 'Annuler',
      duration: 6000,
      onAction: () => {
        state = migrateState(previous);
        saveState();
        render();
        showToast('Réinitialisation annulée.', 'success');
      }
    });
  }

  // ---------- PHOTOS (IndexedDB, local/offline) ----------
  const PHOTO_DB = 'yusuan_photos_v1';
  const PHOTO_STORE = 'photos';
  const photoState = { ids: [], addedIds: [], removedIds: [], objectUrls: [] };

  function openPhotoDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB indisponible')); return; }
      const req = indexedDB.open(PHOTO_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB erreur'));
    });
  }
  async function idbPutPhoto(record) {
    const db = await openPhotoDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).put(record);
      tx.oncomplete = () => { db.close(); resolve(record.id); };
      tx.onerror = () => { const err = tx.error; db.close(); reject(err || new Error('IDB put failed')); };
    });
  }
  async function idbGetPhoto(id) {
    const db = await openPhotoDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const req = tx.objectStore(PHOTO_STORE).get(id);
      req.onsuccess = () => { const v = req.result || null; db.close(); resolve(v); };
      req.onerror = () => { const err = req.error; db.close(); reject(err || new Error('IDB get failed')); };
    });
  }
  async function idbDeletePhotos(ids) {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return;
    const db = await openPhotoDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      const store = tx.objectStore(PHOTO_STORE);
      list.forEach(id => store.delete(id));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { const err = tx.error; db.close(); reject(err || new Error('IDB delete failed')); };
    });
  }
  async function idbClearPhotos() {
    if (!('indexedDB' in window)) return;
    const db = await openPhotoDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).clear();
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { const err = tx.error; db.close(); reject(err || new Error('IDB clear failed')); };
    });
  }

  function revokePhotoObjectUrls() {
    (photoState.objectUrls || []).forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
    photoState.objectUrls = [];
  }

  function resetExpensePhotoDraft(ids) {
    revokePhotoObjectUrls();
    photoState.ids = Array.isArray(ids) ? ids.slice() : [];
    photoState.addedIds = [];
    photoState.removedIds = [];
    renderExpensePhotoDraft();
  }

  async function cleanupAddedExpensePhotos() {
    const ids = (photoState.addedIds || []).slice();
    photoState.addedIds = [];
    if (ids.length) try { await idbDeletePhotos(ids); } catch (e) { console.warn('photo cleanup failed', e); }
  }

  async function commitRemovedExpensePhotos() {
    const ids = (photoState.removedIds || []).slice();
    photoState.removedIds = [];
    if (ids.length) try { await idbDeletePhotos(ids); } catch (e) { console.warn('photo delete failed', e); }
  }

  function renderExpensePhotoDraft() {
    const wrap = $('expensePhotosList');
    if (!wrap) return;
    revokePhotoObjectUrls();
    const ids = photoState.ids || [];
    if (!ids.length) {
      wrap.innerHTML = '<div class="muted small" style="margin-top:8px">Aucune photo.</div>';
      return;
    }
    wrap.innerHTML = ids.map((id, idx) => `
      <div class="photo-thumb" data-photo-id="${escapeHTML(id)}">
        <button type="button" class="photo-thumb-btn" data-photo-open="${idx}" title="Ouvrir la photo">
          <img alt="Photo ${idx + 1}" data-photo-img="${idx}">
          <span class="photo-thumb-loading">...</span>
        </button>
        <button type="button" class="photo-thumb-remove" data-photo-remove="${idx}" aria-label="Supprimer la photo">&times;</button>
      </div>`).join('');
    wrap.querySelectorAll('[data-photo-remove]').forEach(btn => btn.addEventListener('click', () => removeExpensePhotoAt(Number(btn.dataset.photoRemove))));
    wrap.querySelectorAll('[data-photo-open]').forEach(btn => btn.addEventListener('click', () => openExpensePhotoAt(Number(btn.dataset.photoOpen))));
    // load thumbs async
    ids.forEach(async (id, idx) => {
      try {
        const rec = await idbGetPhoto(id);
        const img = wrap.querySelector(`[data-photo-img="${idx}"]`);
        const loading = img ? img.parentElement.querySelector('.photo-thumb-loading') : null;
        if (!img) return;
        if (!rec || !rec.blob) { if (loading) loading.textContent = 'Introuvable'; return; }
        const url = URL.createObjectURL(rec.blob);
        photoState.objectUrls.push(url);
        img.src = url;
        img.onload = () => { img.classList.add('loaded'); if (loading) loading.remove(); };
      } catch (e) {
        const img = wrap.querySelector(`[data-photo-img="${idx}"]`);
        const loading = img ? img.parentElement.querySelector('.photo-thumb-loading') : null;
        if (loading) loading.textContent = 'Erreur';
      }
    });
  }

  async function addExpensePhotosFromInput() {
    const input = $('expensePhotosInput');
    const files = input && input.files ? Array.from(input.files) : [];
    if (!files.length) { showToast('Choisis une photo.', 'error'); return; }
    const btn = $('btnAddExpensePhotos');
    if (btn) { btn.disabled = true; btn.textContent = 'Ajout...'; }
    let added = 0;
    try {
      for (const file of files) {
        const { blob, dataUrl, mimeType } = await fileToImageBlob(file, 1600);
        const id = uid('ph');
        await idbPutPhoto({ id, blob, mimeType: mimeType || blob.type || 'image/jpeg', name: file.name || '', createdAt: new Date().toISOString(), size: blob.size || 0 });
        photoState.ids.push(id);
        photoState.addedIds.push(id);
        added += 1;
        // small preview warmup not necessary; render will load
      }
      if (input) input.value = '';
      renderExpensePhotoDraft();
      showToast(added > 1 ? `${added} photos ajoutées.` : 'Photo ajoutée.', 'success');
    } catch (e) {
      console.error('add photo failed', e);
      const msg = String(e && e.message || e || '').toLowerCase();
      if (msg.includes('quota') || msg.includes('storage')) showToast('Stockage photo insuffisant sur cet appareil.', 'error');
      else showToast("Impossible d'ajouter la photo.", 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Ajouter'; }
    }
  }

  function fileToImageBlob(file, maxDim) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error('Lecture fichier impossible'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Image invalide'));
        img.onload = () => {
          try {
            let w = img.width || 1, h = img.height || 1;
            const scale = Math.min(1, (maxDim || 1600) / Math.max(w, h));
            w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob((blob) => {
              if (!blob) { reject(new Error('Conversion image impossible')); return; }
              resolve({ blob, mimeType: blob.type || 'image/jpeg', dataUrl: '' });
            }, 'image/jpeg', 0.82);
          } catch (err) { reject(err); }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function removeExpensePhotoAt(idx) {
    const id = photoState.ids[idx];
    if (!id) return;
    photoState.ids.splice(idx, 1);
    const addedIdx = photoState.addedIds.indexOf(id);
    if (addedIdx >= 0) {
      photoState.addedIds.splice(addedIdx, 1);
      try { await idbDeletePhotos([id]); } catch (e) { console.warn(e); }
    } else {
      photoState.removedIds.push(id);
    }
    renderExpensePhotoDraft();
  }

  async function openExpensePhotoAt(idx) {
    const id = photoState.ids[idx];
    if (!id) return;
    try {
      const rec = await idbGetPhoto(id);
      if (!rec || !rec.blob) { showToast('Photo introuvable sur cet appareil.', 'error'); return; }
      const url = URL.createObjectURL(rec.blob);
      // open in new tab/window; revoke later
      const w = window.open(url, '_blank');
      setTimeout(() => { try { if (!w || w.closed) URL.revokeObjectURL(url); else { /* leave */ } } catch {} URL.revokeObjectURL(url); }, 60000);
      // fallback: if popup blocked, trigger download-like open
      if (!w) {
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      console.error(e);
      showToast("Impossible d'ouvrir la photo.", 'error');
    }
  }

  function getExpensePhotoIdsForSave() {
    return (photoState.ids || []).slice();
  }

  // ---------- OCR TICKET (optional, network required) ----------
  const ocrState = { result: null, busy: false };

  function setOcrStatus(message, kind) {
    const el = $('ocrStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'ocr-status' + (kind ? ' ' + kind : '');
  }

  function clearOcrResult() {
    ocrState.result = null;
    const box = $('ocrResult');
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  }

  function fileToDataUrl(file, maxDim) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error('Lecture du fichier impossible'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Image invalide'));
        img.onload = () => {
          try {
            let w = img.width || 1;
            let h = img.height || 1;
            const scale = Math.min(1, (maxDim || 1600) / Math.max(w, h));
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            const base64 = dataUrl.split(',')[1] || '';
            resolve({ base64, mimeType: 'image/jpeg', dataUrl });
          } catch (err) { reject(err); }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function friendlyOcrError(err) {
    const msg = String(err && err.message || err || '').toLowerCase();
    if (msg.includes('clé api') || msg.includes('api key') || msg.includes('no_api_key')) {
      return "Aucune clé API configurée. Ajoute ta clé AI Studio dans Réglages, ou saisis la dépense manuellement.";
    }
    if (!navigator.onLine || msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed')) {
      return "Connexion indisponible. Le scan ticket a besoin d'Internet ; tu peux saisir la dépense manuellement maintenant et réessayer plus tard.";
    }
    if (msg.includes('timeout') || msg.includes('aborted')) {
      return "Le scan a pris trop de temps (connexion lente ?). Réessaie, ou saisis la dépense manuellement.";
    }
    if (msg.includes('401') || msg.includes('403') || msg.includes('permission') || msg.includes('unauth')) {
      return "Clé API refusée. Vérifie ta clé AI Studio dans Réglages.";
    }
    if (msg.includes('429') || msg.includes('quota') || msg.includes('rate')) {
      return "Quota/limite API atteint. Réessaie plus tard, ou saisis la dépense manuellement.";
    }
    return "Impossible d'analyser le ticket. Tu peux saisir la dépense manuellement.";
  }

  function parseOcrJsonText(text) {
    let t = String(text || '').trim();
    if (!t) throw new Error('Réponse vide');
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const first = t.indexOf('{');
    const last = t.lastIndexOf('}');
    if (first >= 0 && last > first) t = t.slice(first, last + 1);
    return JSON.parse(t);
  }

  function normalizeOcrResult(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const items = Array.isArray(r.items) ? r.items : [];
    const normItems = items.map(it => {
      const label = String(it && (it.label || it.name || it.description) || '').trim();
      const amount = Number(it && (it.amount_eur ?? it.amount ?? it.total ?? it.price));
      const qty = it && it.qty != null ? Number(it.qty) : null;
      const unit = String(it && (it.unit || '') || '').trim().toLowerCase();
      return { label, amount: Number.isFinite(amount) ? amount : null, qty: Number.isFinite(qty) ? qty : null, unit };
    }).filter(it => it.label || (it.amount != null && it.amount > 0));
    const total = Number(r.total_eur ?? r.total ?? r.amount_eur);
    const date = String(r.date || '').trim();
    const merchant = String(r.merchant || r.store || r.vendor || '').trim();
    const currency = String(r.currency || 'EUR').trim().toUpperCase();
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      merchant,
      currency,
      total_eur: Number.isFinite(total) ? total : null,
      items: normItems.slice(0, 40)
    };
  }

  function suggestCategoryIdFromText(text) {
    const t = String(text || '').toLowerCase();
    const rules = [
      ['cat_restauration', /restaurant|café|cafe|boulanger|pizza|kebab|menu|snack|brasserie/],
      ['cat_transport', /uber|taxi|sncf|ratp|essence|carburant|péage|peage|parking|autoroute|gasoil|diesel|sp95|e10/],
      ['cat_logement', /loyer|edf|engie|électricité|electricite|gaz|eau|internet|orange|sfr|free|bouygues/],
      ['cat_sante', /pharm|médec|medec|dent|optiq|mutuelle|clinique|hopital|hôpital/],
      ['cat_hygiene', /shampo|savon|dentifrice|lessive|hygi|parfum|cosm/],
      ['cat_courses', /super|marché|marche|carrefour|leclerc|auchan|lidl|aldi|intermarch|monoprix|casino|franprix/],
      ['cat_alimentation', /lait|pain|poulet|riz|pomme|fruit|légume|legume|viande|poisson|fromage|oeuf|yaourt|eau/]
    ];
    for (const [id, rx] of rules) { if (rx.test(t)) return id; }
    return 'cat_courses';
  }

  function renderOcrResult(res) {
    const box = $('ocrResult');
    if (!box) return;
    const items = res.items || [];
    const total = res.total_eur != null ? formatEUR(centsRound(res.total_eur * 100)) : '-';
    const date = res.date ? formatDateShort(res.date) : '-';
    const merchant = res.merchant || '-';
    const lines = items.length
      ? '<div class="ocr-lines">' + items.map((it, idx) => {
          const amt = it.amount != null ? formatEUR(centsRound(it.amount * 100)) : '<span class="muted">sans montant</span>';
          const qty = (it.qty != null && it.unit) ? ` (${String(it.qty).replace('.', ',')} ${escapeHTML(it.unit)})` : '';
          const checked = it.amount != null && it.amount > 0 ? 'checked' : '';
          return `<label class="ocr-line ocr-line-select"><input type="checkbox" class="ocr-line-check" data-ocr-line="${idx}" ${checked}><span class="ocr-line-name">${escapeHTML(it.label || 'Article')}${qty}</span><span class="ocr-line-amt">${amt}</span></label>`;
        }).join('') + '</div>'
      : '<div class="muted small" style="margin-top:8px">Aucune ligne détaillée détectée (le total peut quand même être utilisé).</div>';
    box.style.display = 'block';
    box.innerHTML = `
      <div class="ocr-result-head">Ticket détecté</div>
      <div class="ocr-result-meta">Date : <strong>${escapeHTML(date)}</strong> · Marchand : <strong>${escapeHTML(merchant)}</strong> · Total : <strong>${escapeHTML(total)}</strong>${items.length ? ` · ${items.length} ligne(s)` : ''}</div>
      ${lines}
      <div class="ocr-apply-row">
        <button type="button" class="btn primary" id="btnApplyOcr">Appliquer au formulaire</button>
        ${items.length ? '<button type="button" class="btn secondary" id="btnCreateOcrExpenses">Créer les lignes en dépenses</button>' : ''}
        <button type="button" class="btn ghost" id="btnClearOcr">Effacer</button>
      </div>
      <p class="muted small" style="margin-top:8px">Vérifie les montants avant d'enregistrer (l'IA peut se tromper). "Créer les lignes" ajoute une dépense par ligne cochée.</p>`;
    const applyBtn = $('btnApplyOcr');
    if (applyBtn) applyBtn.addEventListener('click', applyOcrResultToExpenseForm);
    const createBtn = $('btnCreateOcrExpenses');
    if (createBtn) createBtn.addEventListener('click', createExpensesFromOcrLines);
    const clearBtn = $('btnClearOcr');
    if (clearBtn) clearBtn.addEventListener('click', () => { clearOcrResult(); setOcrStatus('Résultat effacé.'); });
  }

  function createExpensesFromOcrLines() {
    const res = ocrState.result;
    if (!res || !Array.isArray(res.items) || !res.items.length) { showToast('Aucune ligne de ticket à créer.', 'error'); return; }
    const checks = Array.from(document.querySelectorAll('[data-ocr-line]'));
    const selected = checks.length ? checks.filter(c => c.checked).map(c => Number(c.dataset.ocrLine)) : res.items.map((_, i) => i);
    const items = selected.map(i => res.items[i]).filter(it => it && it.amount != null && Number(it.amount) > 0);
    if (!items.length) { showToast('Sélectionne au moins une ligne avec un montant.', 'error'); return; }

    const date = res.date || (($('expenseDate') && $('expenseDate').value) || todayISO());
    const store = (res.merchant || (($('expenseStore') && $('expenseStore').value) || '')).trim();
    const domain = ($('expenseDomain') && $('expenseDomain').value === 'PRO') ? 'PRO' : 'PERSO';
    const prestationId = ($('expensePrestation') && $('expensePrestation').value) || '';
    const paymentMethod = ($('expensePaymentMethod') && $('expensePaymentMethod').value) || '';
    const noteBase = 'Import ticket OCR' + (store ? ` (${store})` : '');
    const created = [];
    for (const it of items) {
      const amountCents = centsRound(Number(it.amount) * 100);
      if (!amountCents || amountCents <= 0) continue;
      const label = String(it.label || 'Article ticket').trim() || 'Article ticket';
      const categoryId = suggestCategoryIdFromText(`${store} ${label}`);
      const qty = (it.qty != null && isFinite(Number(it.qty)) && Number(it.qty) > 0) ? Number(it.qty) : null;
      const unit = it.unit || '';
      const payload = enrichExpense({
        id: uid('exp'),
        date,
        amountCents,
        label,
        categoryId,
        necessity: (getCategory(categoryId).defaultNecessity) || 'besoin',
        domain: prestationId ? 'PRO' : domain,
        prestationId,
        qty,
        unit: qty ? unit : '',
        product: label,
        store,
        note: noteBase,
        currency: 'EUR',
        originalAmountCents: amountCents,
        fxRate: 1,
        paymentMethod,
        eurPending: false,
        hasWarranty: false,
        warrantyMonths: null,
        warrantyEnd: '',
        photoIds: []
      });
      state.expenses.push(payload);
      created.push(payload);
    }
    if (!created.length) { showToast('Aucune dépense créée (montants invalides).', 'error'); return; }
    saveState();
    closeModal('expenseModal');
    render();
    const total = created.reduce((s, e) => s + (e.amountCents || 0), 0);
    showToast(`${created.length} dépense(s) créée(s) (${formatEUR(total)}).`, 'success', {
      actionLabel: 'Annuler',
      duration: 7000,
      onAction: () => {
        const ids = new Set(created.map(e => e.id));
        const before = state.expenses.length;
        state.expenses = state.expenses.filter(e => !ids.has(e.id));
        if (state.expenses.length === before) return;
        saveState();
        render();
        showToast('Création OCR annulée.', 'success');
      }
    });
  }

  function applyOcrResultToExpenseForm() {
    const res = ocrState.result;
    if (!res) { showToast('Aucun résultat de scan à appliquer.', 'error'); return; }
    if (res.date) $('expenseDate').value = res.date;
    if (res.merchant) $('expenseStore').value = res.merchant;
    if (res.total_eur != null && res.total_eur > 0) $('expenseAmount').value = formatAmountInput(centsRound(res.total_eur * 100));

    const items = Array.isArray(res.items) ? res.items : [];
    if (items.length === 1) {
      $('expenseLabel').value = items[0].label || $('expenseLabel').value;
      if (items[0].amount != null && items[0].amount > 0) $('expenseAmount').value = formatAmountInput(centsRound(items[0].amount * 100));
    } else if (items.length > 1) {
      const names = items.map(it => it.label).filter(Boolean).slice(0, 3);
      const label = (res.merchant ? `Courses ${res.merchant}` : 'Courses ticket') + (names.length ? ` (${names.join(', ')}${items.length > 3 ? ', ...' : ''})` : '');
      $('expenseLabel').value = label;
    } else if (res.merchant && !$('expenseLabel').value.trim()) {
      $('expenseLabel').value = `Ticket ${res.merchant}`;
    }

    const hintText = [res.merchant, ...items.map(i => i.label)].join(' ');
    const suggested = suggestCategoryIdFromText(hintText);
    if (suggested && $('expenseCategory')) $('expenseCategory').value = suggested;

    if (!$('expenseDomain').value) $('expenseDomain').value = 'PERSO';
    if ($('ocrDetails')) $('ocrDetails').open = false;
    $('expenseAmount').dispatchEvent(new Event('input', { bubbles: true }));
    showToast('Informations du ticket appliquées. Vérifie puis enregistre.', 'success');
    setOcrStatus('Données appliquées au formulaire. Vérifie les montants avant d’enregistrer.', 'success');
  }

  async function scanTicketFromFile() {
    if (ocrState.busy) return;
    const fileInput = $('ocrTicketInput');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) { setOcrStatus('Choisis d’abord une photo de ticket.', 'error'); return; }

    const apiKey = (state.settings && state.settings.aiApiKey || '').trim();
    if (!apiKey) {
      setOcrStatus("Aucune clé AI Studio configurée. Ouvre Réglages pour ajouter ta clé, ou saisis la dépense manuellement.", 'error');
      showToast('Scan indisponible sans clé API (mode manuel OK).', 'error');
      return;
    }
    if (!navigator.onLine) {
      setOcrStatus("Pas de connexion Internet. Le scan ticket n'est pas possible hors ligne ; saisis la dépense manuellement.", 'error');
      return;
    }

    ocrState.busy = true;
    const btn = $('btnScanTicket');
    if (btn) { btn.disabled = true; btn.textContent = 'Analyse…'; }
    clearOcrResult();
    setOcrStatus('Préparation de l’image…');

    try {
      const { base64, mimeType, dataUrl } = await fileToDataUrl(file, 1600);
      const preview = $('ocrPreview');
      const wrap = $('ocrPreviewWrap');
      if (preview && wrap) { preview.src = dataUrl; wrap.style.display = 'block'; }

      setOcrStatus('Analyse du ticket en cours (connexion requise)…');
      const model = (state.settings.aiModel || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const prompt = [
        "Tu extrais les informations d'un ticket de caisse / facture.",
        "Réponds UNIQUEMENT avec un JSON valide (sans markdown).",
        'Schéma:',
        '{"date":"YYYY-MM-DD ou vide","merchant":"enseigne ou vide","currency":"EUR","total_eur":number|null,"items":[{"label":"string","amount_eur":number|null,"qty":number|null,"unit":"kg|g|L|ml|piece|vide"}]}',
        'Règles: montants en euros (nombre décimal), date au format YYYY-MM-DD si visible sinon "", ne mets pas de texte hors JSON.'
      ].join('\n');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      let resp;
      try {
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
            generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
          }),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!resp.ok) {
        let detail = '';
        try { const errJson = await resp.json(); detail = errJson && errJson.error && errJson.error.message ? String(errJson.error.message) : ''; } catch (_) {}
        throw new Error(`HTTP ${resp.status}${detail ? ' ' + detail : ''}`);
      }
      const data = await resp.json();
      const text = (((data || {}).candidates || [])[0] || {}).content?.parts?.map(p => p.text || '').join('') || '';
      const parsed = parseOcrJsonText(text);
      const normalized = normalizeOcrResult(parsed);
      if (!normalized.total_eur && (!normalized.items || !normalized.items.length) && !normalized.merchant && !normalized.date) {
        throw new Error('Réponse OCR inutilisable');
      }
      ocrState.result = normalized;
      renderOcrResult(normalized);
      setOcrStatus('Ticket analysé. Vérifie les informations puis applique-les au formulaire.', 'success');
    } catch (err) {
      console.error('OCR ticket error', err);
      setOcrStatus(friendlyOcrError(err), 'error');
    } finally {
      ocrState.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Analyser le ticket'; }
    }
  }

  function resetOcrUi() {
    clearOcrResult();
    setOcrStatus('');
    const input = $('ocrTicketInput'); if (input) input.value = '';
    const wrap = $('ocrPreviewWrap'); if (wrap) wrap.style.display = 'none';
    const preview = $('ocrPreview'); if (preview) preview.removeAttribute('src');
    const details = $('ocrDetails'); if (details) details.open = false;
  }

  // ---------- EVENTS ----------
  function onCategoryChange() {
    const cat = getCategory($('expenseCategory').value);
    // only auto-set necessity for new expenses (no id)
    if (!$('expenseId').value) {
      setNecessityValue(cat.defaultNecessity || 'besoin');
    }
    // auto set domain if prestation selected
  }


  // ---------- FX / DEVISES ----------
  function getSelectedFxCurrency() {
    const sel = $('fxToCurrency');
    if (!sel) return 'JPY';
    if (sel.value === 'OTHER') {
      const code = normalizeCurrency((($('fxToCurrencyOther') && $('fxToCurrencyOther').value) || '').trim().toUpperCase());
      return code || 'JPY';
    }
    return normalizeCurrency(sel.value || 'JPY');
  }

  function updateFxFormUi() {
    const otherWrap = $('fxToCurrencyOtherWrap');
    if (otherWrap) otherWrap.style.display = ($('fxToCurrency') && $('fxToCurrency').value === 'OTHER') ? '' : 'none';
    const cur = getSelectedFxCurrency();
    const fromCents = parseAmountToCents(($('fxFromEur') && $('fxFromEur').value) || '');
    const feeCents = parseAmountToCents(($('fxFeeEur') && $('fxFeeEur').value) || '') || 0;
    const toMinor = parseAmountToMinor(($('fxToAmount') && $('fxToAmount').value) || '', cur);
    const preview = $('fxRatePreview');
    if (!preview) return;
    if (fromCents > 0 && toMinor != null && toMinor > 0) {
      const netCents = Math.max(1, fromCents - feeCents);
      const rate = minorToMajor(toMinor, cur) / (netCents / 100);
      const grossRate = minorToMajor(toMinor, cur) / (fromCents / 100);
      preview.textContent = `Taux réel (hors frais) : 1 € = ${formatNumberFR(rate, 4)} ${cur}` + (feeCents > 0 ? ` · taux brut : 1 € = ${formatNumberFR(grossRate, 4)} ${cur}` : '') + ' · Hors ligne.';
    } else {
      preview.textContent = 'Saisis les montants pour voir le taux.';
    }
  }

  function renderFxModal() {
    if ($('fxDate') && !$('fxDate').value) $('fxDate').value = todayISO();
    updateFxFormUi();
    const balances = fxWalletBalances();
    const entries = Object.entries(balances).sort((a,b)=>a[0].localeCompare(b[0]));
    const balEl = $('fxBalances');
    if (balEl) {
      balEl.innerHTML = entries.length ? entries.map(([cur, minor]) => `
        <div class="fx-balance-item">
          <div class="fx-balance-cur">${escapeHTML(cur)}</div>
          <div class="fx-balance-val">${escapeHTML(formatMoneyMinor(minor, cur))}</div>
          <div class="fx-balance-sub muted small">${minor < 0 ? 'Solde négatif (vérifie les saisies)' : 'Cash estimé restant'}</div>
        </div>`).join('') : '<div class="muted small">Aucun solde devise. Enregistre un échange ou une dépense en espèces.</div>';
    }
    const hist = $('fxHistory');
    if (hist) {
      const items = (state.fxExchanges || []).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||'') || b.id.localeCompare(a.id));
      hist.innerHTML = items.length ? items.map(x => {
        const cur = normalizeCurrency(x.toCurrency);
        const rate = x.rate ? ` · 1 € = ${formatNumberFR(x.rate, 4)} ${escapeHTML(cur)}` : '';
        const fee = x.feeCents ? ` · frais ${escapeHTML(formatEUR(x.feeCents))}` : '';
        return `<div class="fx-history-item">
          <div class="fx-history-main">
            <div class="fx-history-title">${escapeHTML(formatEUR(x.fromCents))} → ${escapeHTML(formatMoneyMinor(x.toMinor, cur))}</div>
            <div class="muted small">${escapeHTML(formatDateShort(x.date))}${x.place ? ' · ' + escapeHTML(x.place) : ''}${rate}${fee}${x.note ? ' · ' + escapeHTML(x.note) : ''}</div>
          </div>
          <button class="btn ghost tiny" data-del-fx="${x.id}">Suppr.</button>
        </div>`;
      }).join('') : '<div class="muted small">Aucun échange enregistré.</div>';
      hist.querySelectorAll('[data-del-fx]').forEach(btn => btn.addEventListener('click', () => {
        const id = btn.dataset.delFx;
        if (!confirm('Supprimer cet échange ?')) return;
        state.fxExchanges = (state.fxExchanges || []).filter(x => x.id !== id);
        saveState();
        renderFxModal();
        showToast('Échange supprimé.');
      }));
    }
  }

  function openFxModal() {
    if ($('fxDate') && !$('fxDate').value) $('fxDate').value = todayISO();
    renderFxModal();
    openModal('fxModal');
  }

  function saveFxFromForm(e) {
    e.preventDefault();
    const cur = getSelectedFxCurrency();
    const fromCents = parseAmountToCents(($('fxFromEur') && $('fxFromEur').value) || '');
    const toMinor = parseAmountToMinor(($('fxToAmount') && $('fxToAmount').value) || '', cur);
    const feeCents = parseAmountToCents(($('fxFeeEur') && $('fxFeeEur').value) || '') || 0;
    if (!fromCents || fromCents <= 0) { showToast('Montant EUR invalide.', 'error'); return; }
    if (toMinor == null || toMinor <= 0) { showToast(`Montant reçu invalide en ${cur}.`, 'error'); return; }
    const netCents = Math.max(1, fromCents - feeCents);
    const rate = minorToMajor(toMinor, cur) / (netCents / 100);
    const item = migrateFxExchange({
      id: uid('fx'),
      date: ($('fxDate') && $('fxDate').value) || todayISO(),
      fromCurrency: 'EUR',
      toCurrency: cur,
      fromCents,
      toMinor,
      feeCents,
      rate,
      place: (($('fxPlace') && $('fxPlace').value) || '').trim(),
      note: ''
    });
    state.fxExchanges = state.fxExchanges || [];
    state.fxExchanges.push(item);
    saveState();
    const form = $('fxForm');
    if (form) form.reset();
    if ($('fxDate')) $('fxDate').value = todayISO();
    renderFxModal();
    showToast(feeCents > 0 ? 'Échange enregistré. Pense à saisir les frais en dépense si besoin.' : 'Échange enregistré.', 'success');
  }
  function bindEvents() {
    // nav
    qsa('.nav-item[data-page]').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.page)));
    $('fabAdd').addEventListener('click', () => openExpenseModal());
    $('brandHome').addEventListener('click', () => navigate('home'));
    $('brandHome').addEventListener('keydown', (e) => { if (e.key === 'Enter') navigate('home'); });
    qsa('[data-nav]').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.nav)));
    $('btnBack').addEventListener('click', goBack);
    const moreSettings = $('moreSettings');
    if (moreSettings) moreSettings.addEventListener('click', openSettings);
    const moreExportCsv = $('moreExportCsv');
    if (moreExportCsv) moreExportCsv.addEventListener('click', exportCSV);
    const moreFx = $('moreFx');
    if (moreFx) moreFx.addEventListener('click', openFxModal);
    const btnOpenFxFromHome = $('btnOpenFxFromHome');
    if (btnOpenFxFromHome) btnOpenFxFromHome.addEventListener('click', openFxModal);

    // month picker
    $('prevMonth').addEventListener('click', () => { currentMonth = shiftMonth(currentMonth, -1); render(); });
    $('nextMonth').addEventListener('click', () => { currentMonth = shiftMonth(currentMonth, 1); render(); });
    $('prevMonthBudget').addEventListener('click', () => { currentMonth = shiftMonth(currentMonth, -1); render(); });
    $('nextMonthBudget').addEventListener('click', () => { currentMonth = shiftMonth(currentMonth, 1); render(); });

    // top actions
    $('btnExport').addEventListener('click', exportCSV);
    $('btnSettings').addEventListener('click', openSettings);
    $('btnSaveSettings').addEventListener('click', saveSettings);
    $('btnExportJson').addEventListener('click', exportJSON);
    $('btnExportCsvSettings').addEventListener('click', exportCSV);
    $('btnResetData').addEventListener('click', resetDemoData);
    const btnRestoreSafety = $('btnRestoreSafety');
    if (btnRestoreSafety) btnRestoreSafety.addEventListener('click', restoreSafetyBackup);
    $('importJsonInput').addEventListener('change', (e) => { importJSON(e.target.files[0]); e.target.value = ''; });

    // prestation page
    $('btnNewPrestation').addEventListener('click', () => openPrestationModal());
    qsa('#prestationStatusFilter .seg').forEach(btn => {
      btn.addEventListener('click', () => {
        qsa('#prestationStatusFilter .seg').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        prestationFilter = btn.dataset.status;
        renderPrestations();
      });
    });

    // expenses page
    applySavedExpenseFilters();
    $('btnNewExpense').addEventListener('click', () => openExpenseModal());
    $('expenseSearch').addEventListener('input', debounce(() => { persistExpenseFilters(); renderExpenses(); }, 180));
    ['filterDomain','filterNecessity','filterCategory','filterPrestation','expenseSort'].forEach(id => {
      const el = $(id); if (!el) return;
      el.addEventListener('change', () => { persistExpenseFilters(); renderExpenses(); });
    });

    // budget page
    $('btnNewEnvelope').addEventListener('click', () => openEnvelopeModal());
    $('btnNewRecurring').addEventListener('click', () => openRecurringModal());
    $('btnSaveMonthBudget').addEventListener('click', saveMonthBudgetOnly);
    $('btnSaveDefaultBudget').addEventListener('click', saveDefaultBudgetFromMonth);
    $('btnClearMonthBudget').addEventListener('click', clearMonthBudgetOverride);

    // shopping
    $('btnNewList').addEventListener('click', () => openShoppingListModal());
    const btnManageTpl = $('btnManageShoppingTemplates');
    if (btnManageTpl) btnManageTpl.addEventListener('click', openShoppingTemplatesManager);
    $('shoppingListForm').addEventListener('submit', saveShoppingListFromForm);
    $('btnDeleteListModal').addEventListener('click', () => { const id = $('shoppingListId').value.trim(); if (id) deleteShoppingListById(id); });
    const btnSaveTemplateModal = $('btnSaveListTemplateFromModal');
    if (btnSaveTemplateModal) btnSaveTemplateModal.addEventListener('click', saveShoppingListAsTemplate);
    $('btnEditList').addEventListener('click', () => { if (currentShoppingListId) openShoppingListModal(currentShoppingListId); });
    const tplSel = $('shoppingListTemplate');
    if (tplSel) tplSel.addEventListener('change', () => {
      const t = shoppingTemplates().find(x => x.id === tplSel.value);
      if (!t) return;
      if (!$('shoppingListName').value.trim()) $('shoppingListName').value = t.name;
      if ($('shoppingListDomain') && t.domain) $('shoppingListDomain').value = t.domain;
      if ($('shoppingListPrestation')) $('shoppingListPrestation').value = t.prestationId || '';
      if ($('shoppingListNote') && t.note && !$('shoppingListNote').value.trim()) $('shoppingListNote').value = t.note;
      if (t.prestationId && $('shoppingListDomain')) $('shoppingListDomain').value = 'PRO';
    });
    const btnDeleteTemplate = $('btnDeleteShoppingTemplate');
    if (btnDeleteTemplate) btnDeleteTemplate.addEventListener('click', deleteSelectedShoppingTemplate);

    const btnAddPhotos = $('btnAddExpensePhotos');
    if (btnAddPhotos) btnAddPhotos.addEventListener('click', addExpensePhotosFromInput);
    $('btnAddShopItem').addEventListener('click', addShoppingItemFromBar);
    $('shopItemName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addShoppingItemFromBar(); } });
    $('shopItemPrice').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addShoppingItemFromBar(); } });

    // Mini calculatrice pour champs montant (utile sur mobile: clavier numérique sans + - * /)
    document.querySelectorAll('[data-calc-ins]').forEach(btn => {
      btn.addEventListener('click', () => {
        const wrap = btn.closest('[data-calc-for]');
        const id = wrap ? wrap.getAttribute('data-calc-for') : null;
        const input = id ? $(id) : null;
        if (!input) return;
        const ins = btn.getAttribute('data-calc-ins') || '';
        const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
        const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;
        const v = String(input.value || '');
        input.value = v.slice(0, start) + ins + v.slice(end);
        const pos = start + ins.length;
        try { input.focus(); input.setSelectionRange(pos, pos); } catch {}
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    function evalAmountInput(input) {
      if (!input) return false;
      const raw = String(input.value || '').trim();
      if (!raw) return false;
      if (!/[+*/()\-]/.test(raw.replace(/^-/, ''))) return false; // plain number, no calc
      const cents = parseAmountToCents(raw);
      if (cents == null) { showToast('Calcul invalide.', 'error'); return false; }
      const n = cents / 100;
      input.value = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    document.querySelectorAll('[data-calc-eval]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-calc-eval');
        const input = id ? $(id) : null;
        if (!input) return;
        const raw = String(input.value || '').trim();
        if (!raw) return;
        if (!/[+*/()\-]/.test(raw.replace(/^-/, ''))) {
          // still normalize plain number
          const cents = parseAmountToCents(raw);
          if (cents == null) { showToast('Calcul invalide.', 'error'); return; }
          const n = cents / 100;
          input.value = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
          return;
        }
        if (evalAmountInput(input)) input.focus();
      });
    });

    ['expenseAmount', 'expenseAmountEur'].forEach(id => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('blur', () => { evalAmountInput(el); });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && /[+*/()\-]/.test(String(el.value||'').replace(/^-/, ''))) {
          e.preventDefault();
          evalAmountInput(el);
        }
      });
    });
    $('shopItemName').addEventListener('input', () => {
      const info = getKnownProductInfo($('shopItemName').value);
      if (!info) return;
      if (!$('shopItemUnit').value && info.unit) $('shopItemUnit').value = info.unit;
      if (!$('shopItemNecessity').value || $('shopItemNecessity').value === 'besoin') $('shopItemNecessity').value = info.necessity || 'besoin';
      // don't force price; leave empty so user can enter real price in store
    });
    $('btnConvertChecked').addEventListener('click', convertCheckedShoppingItems);
    $('btnClearChecked').addEventListener('click', clearCheckedShoppingItems);
    $('shoppingListPrestation').addEventListener('change', () => { if ($('shoppingListPrestation').value) $('shoppingListDomain').value = 'PRO'; });

    // analysis page
    $('anaPreset').addEventListener('change', () => { const v = $('anaPreset').value; if (v !== 'custom') setAnaPreset(v); renderAnalysis(); });
    $('anaFrom').addEventListener('change', () => { $('anaPreset').value = 'custom'; anaState.preset='custom'; anaState.from=$('anaFrom').value; renderAnalysis(); });
    $('anaTo').addEventListener('change', () => { $('anaPreset').value = 'custom'; anaState.preset='custom'; anaState.to=$('anaTo').value; renderAnalysis(); });

    // price observations
    const btnNewPriceObs = $('btnNewPriceObs');
    if (btnNewPriceObs) btnNewPriceObs.addEventListener('click', () => openPriceObsModal());
    const priceObsForm = $('priceObsForm');
    if (priceObsForm) priceObsForm.addEventListener('submit', savePriceObsFromForm);

    // FX modal
    const fxForm = $('fxForm');
    if (fxForm) fxForm.addEventListener('submit', saveFxFromForm);
    ['fxFromEur','fxToAmount','fxFeeEur'].forEach(id => { const el=$(id); if(el) el.addEventListener('input', updateFxFormUi); });
    const fxToCurrency = $('fxToCurrency');
    if (fxToCurrency) fxToCurrency.addEventListener('change', updateFxFormUi);
    const fxToOther = $('fxToCurrencyOther');
    if (fxToOther) fxToOther.addEventListener('input', updateFxFormUi);
    const btnDeletePriceObs = $('btnDeletePriceObs');
    if (btnDeletePriceObs) btnDeletePriceObs.addEventListener('click', deletePriceObs);
    ['priceObsAmount','priceObsQty','priceObsUnit'].forEach(id => {
      const el = $(id);
      if (!el) return;
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, updatePriceObsRefPreview);
    });
    $('anaGroup').addEventListener('change', renderAnalysis);
    $('anaDomain').addEventListener('change', renderAnalysis);

    $('priceProduct').addEventListener('change', () => { priceState.product = $('priceProduct').value; persistPriceFilters(); renderPriceAnalysis(); });
    $('priceStore').addEventListener('change', () => { persistPriceFilters(); renderPriceAnalysis(); });
    $('pricePreset').addEventListener('change', () => { const v = $('pricePreset').value; if (v !== 'custom') { setPricePreset(v); } else { priceState.preset='custom'; } persistPriceFilters(); renderPriceAnalysis(); });
    $('priceFrom').addEventListener('change', () => { $('pricePreset').value='custom'; priceState.preset='custom'; priceState.from=$('priceFrom').value; persistPriceFilters(); renderPriceAnalysis(); });
    $('priceTo').addEventListener('change', () => { $('pricePreset').value='custom'; priceState.preset='custom'; priceState.to=$('priceTo').value; persistPriceFilters(); renderPriceAnalysis(); });
    $('priceProjection').addEventListener('change', () => { persistPriceFilters(); renderPriceAnalysis(); });

    // modals close
    qsa('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
    qsa('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(overlay.id); });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const open = qsa('.modal-overlay.open');
        if (open.length) closeModal(open[open.length - 1].id);
      }
    });

    // forms
    $('expenseForm').addEventListener('submit', saveExpenseFromForm);
    $('btnDeleteExpense').addEventListener('click', deleteExpense);
    const dupExp = $('btnDuplicateExpense');
    if (dupExp) dupExp.addEventListener('click', duplicateCurrentExpense);
    $('expenseCategory').addEventListener('change', onCategoryChange);
    $('expenseAmount').addEventListener('input', () => { updatePriceRefPreview(); if (getSelectedExpenseCurrency() !== 'EUR') updateFxUi(); });
    $('expenseQty').addEventListener('input', updatePriceRefPreview);
    $('expenseUnit').addEventListener('change', updatePriceRefPreview);
    const hasW = $('expenseHasWarranty');
    if (hasW) hasW.addEventListener('change', () => { const end=$('expenseWarrantyEnd'); if(end) end.dataset.manual=''; updateWarrantyUi(); });
    const wMonths = $('expenseWarrantyMonths');
    if (wMonths) wMonths.addEventListener('input', () => { const end=$('expenseWarrantyEnd'); if(end){ end.dataset.manual=''; } updateWarrantyUi(); });
    const wEnd = $('expenseWarrantyEnd');
    if (wEnd) wEnd.addEventListener('input', () => { wEnd.dataset.manual = wEnd.value ? '1' : ''; });
    const expDate = $('expenseDate');
    if (expDate) expDate.addEventListener('change', () => { const end=$('expenseWarrantyEnd'); if(end && !end.dataset.manual) updateWarrantyUi(); });
    const curSel = $('expenseCurrency');
    if (curSel) curSel.addEventListener('change', () => { ensureSuggestedFxRate(true); updateFxUi(); syncFxFromRate(); updatePriceRefPreview(); });
    const curOther = $('expenseCurrencyOther');
    if (curOther) curOther.addEventListener('input', () => { updateFxUi(); });
    const fxEur = $('expenseAmountEur');
    if (fxEur) fxEur.addEventListener('input', syncFxFromEur);
    const fxRateEl = $('expenseFxRate');
    if (fxRateEl) fxRateEl.addEventListener('input', syncFxFromRate);
    const pm = $('expensePaymentMethod');
    if (pm) pm.addEventListener('change', () => { ensureSuggestedFxRate(true); updateFxUi(); syncFxFromRate(); });
    const pend = $('expenseEurPending');
    if (pend) pend.addEventListener('change', updateFxUi);
    const btnScan = btnScanTicket;
    if (btnScan) btnScan.addEventListener('click', scanTicketFromFile);
    const ocrInput = ocrTicketInput;
    if (ocrInput) ocrInput.addEventListener('change', () => {
      clearOcrResult();
      const f = ocrInput.files && ocrInput.files[0];
      if (f) setOcrStatus('Photo sélectionnée : ' + f.name + '. Prêt à analyser (connexion requise).');
      else setOcrStatus('');
    });
    $('expensePrestation').addEventListener('change', () => {
      if ($('expensePrestation').value) $('expenseDomain').value = 'PRO';
    });

    $('prestationForm').addEventListener('submit', savePrestationFromForm);
    $('btnDeletePrestation').addEventListener('click', deletePrestation);

    $('envelopeForm').addEventListener('submit', saveEnvelopeFromForm);
    $('btnDeleteEnvelope').addEventListener('click', deleteEnvelope);

    $('recurringForm').addEventListener('submit', saveRecurringFromForm);
    $('btnDeleteRecurring').addEventListener('click', deleteRecurring);
    $('recurringType').addEventListener('change', onRecurringTypeChange);
  }

  function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  // ---------- ANALYSIS / COMPARISON ----------
  const anaState = { preset: '6m', from: '', to: '', group: 'month', domain: 'all' };
  const priceState = { product: '', store: 'all', preset: '12m', from: '', to: '', projectionDays: 90 };

  function ymAdd(ym, delta) { return shiftMonth(ym, delta); }
  function ymRange(from, to) {
    const out = [];
    if (!from || !to || from > to) return out;
    let cur = from;
    let guard = 0;
    while (cur <= to && guard < 240) { out.push(cur); cur = ymAdd(cur, 1); guard++; }
    return out;
  }
  function monthsInYear(year) {
    const out = [];
    for (let m=1;m<=12;m++) out.push(year + '-' + String(m).padStart(2,'0'));
    return out;
  }

  function setAnaPreset(preset) {
    const now = monthKey(todayISO());
    const [y] = now.split('-').map(Number);
    let from = now, to = now;
    if (preset === '3m') { from = ymAdd(now, -2); to = now; }
    else if (preset === '6m') { from = ymAdd(now, -5); to = now; }
    else if (preset === '12m') { from = ymAdd(now, -11); to = now; }
    else if (preset === 'ytd') { from = y + '-01'; to = y + '-12'; }
    else if (preset === 'prevyear') { from = (y-1) + '-01'; to = (y-1) + '-12'; }
    anaState.preset = preset;
    anaState.from = from;
    anaState.to = to;
    const fromEl = $('anaFrom'); const toEl = $('anaTo');
    if (fromEl) fromEl.value = from;
    if (toEl) toEl.value = to;
  }

  function getAnaMonths() {
    let from = $('anaFrom')?.value || anaState.from;
    let to = $('anaTo')?.value || anaState.to;
    if (!from || !to) setAnaPreset(anaState.preset || '6m');
    from = $('anaFrom')?.value || anaState.from;
    to = $('anaTo')?.value || anaState.to;
    if (from > to) { const t = from; from = to; to = t; }
    anaState.from = from; anaState.to = to;
    return ymRange(from, to);
  }

  function monthTotalsFiltered(ym, domain) {
    const items = expensesForMonth(ym).filter(e => domain === 'all' ? true : e.domain === domain);
    const total = sumCents(items);
    const byNecessity = { indispensable: 0, besoin: 0, dispensable: 0 };
    for (const e of items) byNecessity[e.necessity] = (byNecessity[e.necessity] || 0) + e.amountCents;
    return { items, total, byNecessity };
  }

  function computeBudgetForScope(months, domain) {
    // Budget global is household-level (not split pro/perso). Show it only for "all".
    // For pro/perso, budget comparison is not defined; return 0 and mark as not applicable.
    if (domain !== 'all') return { amount: 0, applicable: false };
    let sum = 0;
    for (const ym of months) sum += budgetForMonth(ym).effective || 0;
    return { amount: sum, applicable: true };
  }

  function buildAnalysisRows() {
    const months = getAnaMonths();
    const domain = $('anaDomain')?.value || anaState.domain || 'all';
    const group = $('anaGroup')?.value || anaState.group || 'month';
    anaState.domain = domain; anaState.group = group;

    const monthRows = months.map(ym => {
      const t = monthTotalsFiltered(ym, domain);
      const b = budgetForMonth(ym).effective || 0;
      return {
        key: ym,
        label: new Date(ym + '-01T00:00:00').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }).replace('.', ''),
        fullLabel: monthLabelFR(ym),
        spent: t.total,
        budget: domain === 'all' ? b : 0,
        budgetApplicable: domain === 'all',
        indispensable: t.byNecessity.indispensable || 0,
        besoin: t.byNecessity.besoin || 0,
        dispensable: t.byNecessity.dispensable || 0,
        monthsCount: 1
      };
    });

    if (group === 'year') {
      const byYear = new Map();
      for (const r of monthRows) {
        const y = r.key.slice(0,4);
        if (!byYear.has(y)) byYear.set(y, { key: y, label: y, fullLabel: y, spent:0, budget:0, budgetApplicable: domain==='all', indispensable:0, besoin:0, dispensable:0, monthsCount:0 });
        const a = byYear.get(y);
        a.spent += r.spent; a.budget += r.budget; a.indispensable += r.indispensable; a.besoin += r.besoin; a.dispensable += r.dispensable; a.monthsCount += 1;
      }
      return Array.from(byYear.values()).sort((a,b)=>a.key.localeCompare(b.key));
    }
    return monthRows;
  }

  function renderAnalysis() {
    if (!$('anaBarChart')) return;
    // Ensure defaults
    if (!$('anaFrom').value || !$('anaTo').value) setAnaPreset($('anaPreset')?.value || '6m');
    const rows = buildAnalysisRows();
    const domain = anaState.domain;
    const budgetApplicable = domain === 'all';

    const totalSpent = rows.reduce((s,r)=>s+r.spent,0);
    const totalBudget = rows.reduce((s,r)=>s+r.budget,0);
    const monthsCount = rows.reduce((s,r)=>s + (r.monthsCount || 1), 0) || 1;
    const gap = totalBudget - totalSpent;
    const avg = Math.round(totalSpent / monthsCount);

    $('anaSpent').textContent = formatEUR(totalSpent);
    $('anaSpentMeta').textContent = rows.length + ' période(s) · ' + (domain === 'all' ? 'Pro & Perso' : (domain === 'PRO' ? 'Pro' : 'Perso'));
    $('anaBudget').textContent = budgetApplicable ? formatEUR(totalBudget) : '—';
    $('anaBudgetMeta').textContent = budgetApplicable ? 'Somme des budgets mensuels (défaut ou exception)' : 'Budget global non séparé Pro/Perso';
    $('anaGap').textContent = budgetApplicable ? (gap >= 0 ? '+ ' + formatEUR(gap) : '- ' + formatEUR(Math.abs(gap))) : '—';
    $('anaGap').style.color = !budgetApplicable ? '' : (gap < 0 ? 'var(--danger)' : '#25634a');
    $('anaGapMeta').textContent = budgetApplicable ? (gap >= 0 ? 'Sous le budget sur la période' : 'Dépassement sur la période') : 'Choisir "Pro & Perso" pour comparer au budget';
    $('anaAvg').textContent = formatEUR(avg);
    $('anaAvgMeta').textContent = 'Dépense moyenne mensuelle';

    renderAnaChart(rows, budgetApplicable);
    renderAnaTable(rows, budgetApplicable);
  }

  function renderAnaChart(rows, budgetApplicable) {
    const el = $('anaBarChart');
    if (!rows.length) { el.innerHTML = '<div class="chart-empty">Aucune donnée sur la période sélectionnée.</div>'; return; }
    const max = Math.max(1, ...rows.map(r => Math.max(r.spent, budgetApplicable ? r.budget : 0)));
    el.innerHTML = rows.map(r => {
      const hSpent = Math.max(2, Math.round((r.spent / max) * 170));
      const hBudget = Math.max(2, Math.round((r.budget / max) * 170));
      const spentTitle = escapeHTML(r.fullLabel + ' — Dépenses: ' + formatEUR(r.spent));
      const budgetTitle = escapeHTML(r.fullLabel + ' — Budget: ' + formatEUR(r.budget));
      return `
        <div class="bar-group">
          <div class="bar-value">${r.spent > 0 ? escapeHTML(formatEUR(r.spent)) : ''}</div>
          <div class="bar-pair">
            <div class="bar spent" style="height:${hSpent}px" title="${spentTitle}"></div>
            ${budgetApplicable ? `<div class="bar budget" style="height:${hBudget}px" title="${budgetTitle}"></div>` : ''}
          </div>
          <div class="bar-label">${escapeHTML(r.label)}</div>
        </div>`;
    }).join('');
  }

  function renderAnaTable(rows, budgetApplicable) {
    const body = $('anaTableBody');
    if (!rows.length) { body.innerHTML = '<tr><td colspan="8" class="muted">Aucune donnée.</td></tr>'; return; }
    body.innerHTML = rows.map(r => {
      const gap = r.budget - r.spent;
      const pct = r.budget > 0 ? Math.round((r.spent / r.budget) * 100) : null;
      const gapHtml = !budgetApplicable ? '<span class="muted">—</span>' : (gap >= 0 ? `<span class="pos">+${escapeHTML(formatEUR(gap))}</span>` : `<span class="neg">-${escapeHTML(formatEUR(Math.abs(gap)))}</span>`);
      const pctHtml = !budgetApplicable || pct === null ? '<span class="muted">—</span>' : (pct > 100 ? `<span class="neg">${pct} %</span>` : `<span>${pct} %</span>`);
      return `<tr>
        <td>${escapeHTML(r.fullLabel)}</td>
        <td class="num">${escapeHTML(formatEUR(r.spent))}</td>
        <td class="num">${budgetApplicable ? escapeHTML(formatEUR(r.budget)) : '<span class="muted">—</span>'}</td>
        <td class="num">${gapHtml}</td>
        <td class="num">${pctHtml}</td>
        <td class="num">${escapeHTML(formatEUR(r.indispensable))}</td>
        <td class="num">${escapeHTML(formatEUR(r.besoin))}</td>
        <td class="num">${escapeHTML(formatEUR(r.dispensable))}</td>
      </tr>`;
    }).join('');
  }

  // ---------- PRICE EVOLUTION ----------
  function getAllPricedProducts() {
    const map = new Map();
    for (const e of state.expenses) { // include observations too (price tracking)
      if (!e.product || !e.refPrice || !e.refUnit) continue;
      const key = normalizeName(e.product) + '||' + e.refUnit;
      if (!map.has(key)) map.set(key, { key, product: e.product, refUnit: e.refUnit, count: 0 });
      map.get(key).count++;
    }
    return Array.from(map.values()).sort((a,b)=> a.product.localeCompare(b.product,'fr') || a.refUnit.localeCompare(b.refUnit));
  }

  function setPricePreset(preset) {
    const today = todayISO();
    let from = '';
    let to = today;
    const d = new Date();
    const iso = (dt) => { const off = dt.getTimezoneOffset(); return new Date(dt.getTime() - off*60000).toISOString().slice(0,10); };
    if (preset === '3m') { const dt = new Date(d.getFullYear(), d.getMonth()-3, d.getDate()); from = iso(dt); }
    else if (preset === '6m') { const dt = new Date(d.getFullYear(), d.getMonth()-6, d.getDate()); from = iso(dt); }
    else if (preset === '12m') { const dt = new Date(d.getFullYear(), d.getMonth()-12, d.getDate()); from = iso(dt); }
    else if (preset === '24m') { const dt = new Date(d.getFullYear(), d.getMonth()-24, d.getDate()); from = iso(dt); }
    else if (preset === 'all') { from = ''; to = ''; }
    priceState.preset = preset;
    priceState.from = from;
    priceState.to = to;
    if ($('priceFrom')) $('priceFrom').value = from;
    if ($('priceTo')) $('priceTo').value = to;
  }

  function persistPriceFilters() {
    uiPrefs = uiPrefs || {};
    uiPrefs.priceFilters = {
      product: $('priceProduct') ? $('priceProduct').value : (priceState.product || ''),
      store: $('priceStore') ? $('priceStore').value : 'all',
      preset: $('pricePreset') ? $('pricePreset').value : '12m',
      from: $('priceFrom') ? $('priceFrom').value : '',
      to: $('priceTo') ? $('priceTo').value : '',
      projection: $('priceProjection') ? $('priceProjection').value : '30',
    };
    saveUiPrefs();
  }

  function applySavedPriceFilters() {
    const f = (uiPrefs && uiPrefs.priceFilters) || {};
    if (f.preset && $('pricePreset')) $('pricePreset').value = f.preset;
    if (f.from && $('priceFrom')) $('priceFrom').value = f.from;
    if (f.to && $('priceTo')) $('priceTo').value = f.to;
    if (f.projection && $('priceProjection')) $('priceProjection').value = f.projection;
    if (f.product) priceState.product = f.product;
    if (f.store) priceState.store = f.store;
  }

  function renderPriceProductSelect() {
    const sel = $('priceProduct');
    if (!sel) return;
    const products = getAllPricedProducts();
    const prev = priceState.product || sel.value;
    sel.innerHTML = products.length
      ? products.map(p => `<option value="${escapeHTML(p.key)}">${escapeHTML(p.product)} (${escapeHTML(p.refUnit)}) · ${p.count}</option>`).join('')
      : '<option value="">Aucun produit suivi</option>';
    if (prev && products.some(p => p.key === prev)) sel.value = prev;
    else if (products.length) sel.value = products[0].key;
    priceState.product = sel.value;
  }

  function renderPriceStoreSelect(items) {
    const sel = $('priceStore');
    if (!sel) return;
    const prev = sel.value || ((uiPrefs && uiPrefs.priceFilters && uiPrefs.priceFilters.store) || 'all');
    const stores = [...new Set(items.map(e => (e.store || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
    sel.innerHTML = '<option value="all">Toutes</option>' + stores.map(s => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
    else sel.value = 'all';
  }

  function getPriceAnalysisItems() {
    const key = $('priceProduct')?.value || priceState.product || '';
    if (!key || !key.includes('||')) {
      renderPriceStoreSelect([]);
      return [];
    }
    const [nameKey, refUnit] = key.split('||');
    let items = state.expenses.filter(e => e.product && e.refPrice && e.refUnit && normalizeName(e.product) === nameKey && e.refUnit === refUnit);
    // store select based on all items for product
    renderPriceStoreSelect(items);
    const store = $('priceStore')?.value || 'all';
    if (store !== 'all') items = items.filter(e => (e.store || '') === store);
    // date filter
    const preset = $('pricePreset')?.value || '12m';
    if (preset !== 'custom') {
      // apply preset values to inputs if changed
      // but don't overwrite custom
    }
    const from = $('priceFrom')?.value || '';
    const to = $('priceTo')?.value || '';
    if (from) items = items.filter(e => (e.date || '') >= from);
    if (to) items = items.filter(e => (e.date || '') <= to);
    items.sort((a,b) => (a.date||'').localeCompare(b.date||'') || a.id.localeCompare(b.id));
    return items;
  }

  function linearRegression(points) {
    // points: [{x: daysSinceFirst, y: price}]
    const n = points.length;
    if (n < 2) return null;
    let sumX=0,sumY=0,sumXY=0,sumXX=0;
    for (const p of points) { sumX+=p.x; sumY+=p.y; sumXY+=p.x*p.y; sumXX+=p.x*p.x; }
    const denom = (n*sumXX - sumX*sumX);
    if (denom === 0) return { slope: 0, intercept: sumY/n };
    const slope = (n*sumXY - sumX*sumY) / denom;
    const intercept = (sumY - slope*sumX) / n;
    return { slope, intercept };
  }

  function renderPriceAnalysis() {
    if (!$('priceLineChart')) return;
    renderPriceProductSelect();
    const items = getPriceAnalysisItems();
    const projDays = Number($('priceProjection')?.value || 0);

    const last = items[items.length - 1];
    const first = items[0];
    if (!items.length) {
      $('priceLast').textContent = '—'; $('priceLastMeta').textContent = 'Aucun relevé sur la période';
      $('priceChange').textContent = '—'; $('priceChangeMeta').textContent = '';
      $('priceMinMax').textContent = '—'; $('priceMinMaxMeta').textContent = '';
      $('priceBestStore').textContent = '—'; $('priceBestStoreMeta').textContent = '';
      $('priceProjValue').textContent = '—'; $('priceProjMeta').textContent = 'Estimation linéaire (indicative)';
      const alertEl = $('priceStoreAlert');
      if (alertEl) { alertEl.textContent = ''; alertEl.style.color = ''; }
      $('priceLineChart').innerHTML = '<div class="chart-empty">Ajoute des dépenses avec produit + quantité pour voir l’évolution des prix.</div>';
      $('priceTableBody').innerHTML = '<tr><td colspan="6" class="muted">Aucune donnée.</td></tr>';
      return;
    }

    const refUnit = last.refUnit || '';
    $('priceLast').textContent = formatNumberFR(last.refPrice, last.refPrice < 1 ? 3 : 2) + ' €/' + refUnit;
    $('priceLastMeta').textContent = formatDateLong(last.date) + (last.store ? ' · ' + last.store : '');

    if (items.length >= 2) {
      const diff = last.refPrice - first.refPrice;
      const pct = first.refPrice > 0 ? (diff / first.refPrice) * 100 : 0;
      const sign = diff > 0 ? '+' : '';
      $('priceChange').textContent = sign + formatNumberFR(pct, 1) + ' %';
      $('priceChange').style.color = diff > 0.001 ? 'var(--danger)' : (diff < -0.001 ? '#25634a' : '');
      $('priceChangeMeta').textContent = (diff >= 0 ? '+' : '') + formatNumberFR(diff, 3) + ' €/' + refUnit + ' depuis ' + formatDateShort(first.date);
    } else {
      $('priceChange').textContent = '—';
      $('priceChange').style.color = '';
      $('priceChangeMeta').textContent = 'Un seul relevé';
    }

    const min = Math.min(...items.map(e => e.refPrice));
    const max = Math.max(...items.map(e => e.refPrice));
    $('priceMinMax').textContent = formatNumberFR(min, min < 1 ? 3 : 2) + ' / ' + formatNumberFR(max, max < 1 ? 3 : 2);
    $('priceMinMaxMeta').textContent = '€/' + refUnit + ' sur la période';

    // cheapest store + alert vs average
    const overallAvg = items.reduce((a, e) => a + e.refPrice, 0) / items.length;
    const byStore = new Map();
    for (const e of items) {
      const store = (e.store || '').trim();
      if (!store) continue;
      if (!byStore.has(store)) byStore.set(store, { store, sum: 0, n: 0 });
      const g = byStore.get(store);
      g.sum += e.refPrice;
      g.n++;
    }
    const groups = Array.from(byStore.values())
      .map(g => ({ ...g, avg: g.sum / g.n }))
      .sort((a, b) => a.avg - b.avg);
    const bestEl = $('priceBestStore');
    const bestMeta = $('priceBestStoreMeta');
    if (bestEl && bestMeta) {
      if (groups.length) {
        const best = groups[0];
        const diffPct = overallAvg > 0 ? ((best.avg - overallAvg) / overallAvg) * 100 : 0;
        bestEl.textContent = best.store;
        bestMeta.textContent = `${formatNumberFR(best.avg, best.avg < 1 ? 3 : 2)} €/${refUnit} · ${best.n} relevé(s)`
          + (groups.length > 1 ? ` · ${diffPct >= 0 ? '+' : ''}${formatNumberFR(diffPct, 1)} % vs moyenne` : '');
      } else {
        bestEl.textContent = '—';
        bestMeta.textContent = 'Renseigne l’enseigne pour comparer.';
      }
    }
    const alertEl = $('priceStoreAlert');
    if (alertEl) {
      const lastPct = overallAvg > 0 ? ((last.refPrice - overallAvg) / overallAvg) * 100 : 0;
      if (items.length >= 2 && lastPct > 5) {
        alertEl.innerHTML = `Dernier prix <strong>${formatNumberFR(lastPct, 1)} % au-dessus</strong> de la moyenne (${formatNumberFR(overallAvg, overallAvg < 1 ? 3 : 2)} €/${escapeHTML(refUnit)}).`;
        alertEl.style.color = 'var(--danger)';
      } else if (groups.length > 1) {
        alertEl.innerHTML = `Moins cher : <strong>${escapeHTML(groups[0].store)}</strong> (${formatNumberFR(groups[0].avg, groups[0].avg < 1 ? 3 : 2)} €/${escapeHTML(refUnit)} sur ${groups[0].n} relevé(s)).`;
        alertEl.style.color = '';
      } else {
        alertEl.textContent = '';
        alertEl.style.color = '';
      }
    }

    // regression / projection
    const t0 = new Date(first.date + 'T00:00:00').getTime();
    const points = items.map(e => ({ x: (new Date(e.date + 'T00:00:00').getTime() - t0) / 86400000, y: e.refPrice, e }));
    const reg = linearRegression(points);
    let proj = null;
    if (reg && projDays > 0) {
      const lastX = points[points.length - 1].x;
      const projX = lastX + projDays;
      proj = { x: projX, y: Math.max(0, reg.intercept + reg.slope * projX), days: projDays };
      $('priceProjValue').textContent = formatNumberFR(proj.y, proj.y < 1 ? 3 : 2) + ' €/' + refUnit;
      const delta = proj.y - last.refPrice;
      const pct = last.refPrice > 0 ? (delta / last.refPrice) * 100 : 0;
      $('priceProjMeta').textContent = (delta >= 0 ? '+' : '') + formatNumberFR(pct, 1) + ' % dans ' + projDays + ' j (tendance linéaire)';
    } else {
      $('priceProjValue').textContent = '—';
      $('priceProjMeta').textContent = projDays > 0 ? 'Pas assez de relevés pour projeter' : 'Projection désactivée';
    }

    renderPriceLineChart(points, proj, refUnit);
    renderPriceTable(items, refUnit);
  }

  function renderPriceLineChart(points, proj, refUnit) {
    const el = $('priceLineChart');
    const W = 900, H = 320, pad = { l: 58, r: 24, t: 18, b: 36 };
    const allY = points.map(p=>p.y).concat(proj ? [proj.y] : []);
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);
    const yPad = Math.max(0.05, (maxY - minY) * 0.15);
    const y0 = Math.max(0, minY - yPad);
    const y1 = maxY + yPad || 1;
    const minX = 0;
    const maxX = Math.max(...points.map(p=>p.x), proj ? proj.x : 0, 1);
    const x = (vx) => pad.l + ((vx - minX) / (maxX - minX || 1)) * (W - pad.l - pad.r);
    const y = (vy) => pad.t + (1 - (vy - y0) / (y1 - y0 || 1)) * (H - pad.t - pad.b);

    const path = points.map((p,i) => (i===0?'M':'L') + x(p.x).toFixed(1) + ' ' + y(p.y).toFixed(1)).join(' ');
    const projPath = (proj && points.length) ? ('M' + x(points[points.length-1].x).toFixed(1) + ' ' + y(points[points.length-1].y).toFixed(1) + ' L' + x(proj.x).toFixed(1) + ' ' + y(proj.y).toFixed(1)) : '';
    const dots = points.map(p => `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="3.5" fill="#c94b4b"><title>${escapeHTML(p.e.date + ' : ' + formatNumberFR(p.y,3) + ' €/' + refUnit + (p.e.store ? ' ('+p.e.store+')':''))}</title></circle>`).join('');

    // y grid
    const ticks = 4;
    let grid = '';
    for (let i=0;i<=ticks;i++) {
      const vy = y0 + ((y1-y0) * i / ticks);
      const yy = y(vy);
      grid += `<line x1="${pad.l}" y1="${yy.toFixed(1)}" x2="${W-pad.r}" y2="${yy.toFixed(1)}" stroke="#efe7e3" />`;
      grid += `<text x="${pad.l-8}" y="${(yy+4).toFixed(1)}" text-anchor="end" font-size="11" fill="#8a827d">${escapeHTML(formatNumberFR(vy, vy < 1 ? 3 : 2))}</text>`;
    }
    // x labels (first/middle/last)
    const labels = [];
    const labelIdx = [0, Math.floor((points.length-1)/2), points.length-1].filter((v,i,a)=>a.indexOf(v)===i);
    for (const i of labelIdx) {
      const p = points[i];
      labels.push(`<text x="${x(p.x).toFixed(1)}" y="${H-8}" text-anchor="middle" font-size="11" fill="#8a827d">${escapeHTML(formatDateShort(p.e.date))}</text>`);
    }
    if (proj) {
      labels.push(`<text x="${x(proj.x).toFixed(1)}" y="${H-8}" text-anchor="middle" font-size="11" fill="#b07a76">+${proj.days}j</text>`);
    }

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Évolution du prix">
      ${grid}
      <path d="${path}" fill="none" stroke="#c94b4b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      ${projPath ? `<path d="${projPath}" fill="none" stroke="#d08a84" stroke-width="2" stroke-dasharray="6 5"/>` : ''}
      ${proj ? `<circle cx="${x(proj.x).toFixed(1)}" cy="${y(proj.y).toFixed(1)}" r="3.5" fill="#fff" stroke="#d08a84" stroke-width="2"><title>Projection: ${escapeHTML(formatNumberFR(proj.y,3))} €/${escapeHTML(refUnit)}</title></circle>` : ''}
      ${dots}
      ${labels.join('')}
    </svg>`;
  }

  function renderPriceTable(items, refUnit) {
    const body = $('priceTableBody');
    const rows = items.slice().reverse();
    body.innerHTML = rows.map((e, idx) => {
      const prev = rows[idx + 1]; // previous in time (older)
      let evo = '<span class="muted">—</span>';
      if (prev) {
        const diff = e.refPrice - prev.refPrice;
        const pct = prev.refPrice ? (diff / prev.refPrice) * 100 : 0;
        if (Math.abs(pct) < 0.5) evo = '<span class="muted">Stable</span>';
        else if (diff > 0) evo = `<span class="neg">▲ +${formatNumberFR(pct,1)} %</span>`;
        else evo = `<span class="pos">▼ ${formatNumberFR(pct,1)} %</span>`;
      }
      const qty = e.qty != null ? (String(e.qty).replace('.', ',') + ' ' + (e.unit || '')) : '—';
      return `<tr>
        <td>${escapeHTML(formatDateShort(e.date))}</td>
        <td>${escapeHTML(e.store || '—')}</td>
        <td>${escapeHTML(qty)}</td>
        <td class="num">${escapeHTML(formatEUR(e.amountCents))}</td>
        <td class="num">${escapeHTML(formatNumberFR(e.refPrice, e.refPrice < 1 ? 3 : 2))} €/${escapeHTML(refUnit)}</td>
        <td class="num">${evo}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="muted">Aucune donnée.</td></tr>';
  }

  // ---------- INIT ----------
  function bindNativeNavigation() {
    if (!isNativeApp()) return;
    const AppPlugin = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!AppPlugin) return;
    AppPlugin.addListener('backButton', () => {
      const openModals = qsa('.modal-overlay.open');
      if (openModals.length || navHistory.length || currentPage !== 'home') {
        goBack();
        return;
      }
      // Déjà sur l'accueil : le bouton retour quitte l'application.
      AppPlugin.exitApp();
    });
  }

  function setupWidgetLaunchHandling() {
    if (!isNativeApp()) return;
    const AppPlugin = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (AppPlugin && typeof AppPlugin.addListener === 'function') {
      AppPlugin.addListener('appStateChange', (st) => { if (st && st.isActive) consumeWidgetLaunch(); });
      AppPlugin.addListener('resume', () => { consumeWidgetLaunch(); });
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) consumeWidgetLaunch(); });
  }

  async function init() {
    bindEvents();
    bindNativeNavigation();
    setAnaPreset('6m');
    applySavedPriceFilters();
    if (!(uiPrefs && uiPrefs.priceFilters && uiPrefs.priceFilters.preset === 'custom')) {
      setPricePreset((uiPrefs && uiPrefs.priceFilters && uiPrefs.priceFilters.preset) || '12m');
    } else {
      setPricePreset('custom');
      if ($('priceFrom') && uiPrefs.priceFilters.from) $('priceFrom').value = uiPrefs.priceFilters.from;
      if ($('priceTo') && uiPrefs.priceFilters.to) $('priceTo').value = uiPrefs.priceFilters.to;
    }
    // initial navigation state (no history) unless widget asked for a page.
    const launchedPage = await consumeWidgetLaunch();
    if (!launchedPage) navigate('home', { push: false, scroll: false });
    setupWidgetLaunchHandling();
    syncShoppingWidget();
    // Register service worker? No, file:// breaks it; skip.
    console.log('Yusuan ready', { expenses: state.expenses.length, prestations: state.prestations.length });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
