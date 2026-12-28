const STORAGE = {
  URL: 'fintracker_api_url',
  TOKEN: 'fintracker_api_token',
  CACHE: 'fintracker_cache_v2'
};

const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxAmRvMv_qBlPLRp6fNHw8qEaJmJW7dPIueBL2q44b7wYBLDIMcLcDlZ7jGFAVp0cQljg/exec';

const nowInit = new Date();
const state = {
  view: 'cockpit',
  data: null,
  calYear: nowInit.getFullYear(),
  calMonth: nowInit.getMonth(), // 0..11
  selectedDay: null, // 'YYYY-MM-DD' or null
  expScope: 'month', // 'month' | 'all'
  expLimit: 30,
  collapsedDays: new Set()
};

const $ = (id) => document.getElementById(id);
const eur = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
const todayIso = () => new Date().toISOString().slice(0, 10);

function getApiUrl() { return (localStorage.getItem(STORAGE.URL) || DEFAULT_API_URL || '').trim(); }
function getApiToken() { return (localStorage.getItem(STORAGE.TOKEN) || '').trim(); }

function showToast(msg, type = '') {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3800);
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function apiPost(body) {
  const url = getApiUrl();
  const token = getApiToken();
  if (!url || !token) {
    openModal('settingsModal');
    throw new Error("Configure d'abord l'URL et le code secret (⚙️).");
  }
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ ...body, token }) });
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(json.message || 'Erreur API');
  return json;
}

async function loadAll(silent = false) {
  if (!getApiUrl() || !getApiToken()) {
    $('syncBadge').textContent = 'Non connecté — clique sur ⚙️';
    openModal('settingsModal');
    return;
  }
  try {
    const data = await apiPost({ action: 'bootstrap' });
    state.data = data;
    try { localStorage.setItem(STORAGE.CACHE, JSON.stringify(data)); } catch {}
    renderAll();
    if (!silent) showToast('✅ Finances synchronisées (BDD V2)', 'ok');
  } catch (err) {
    showToast('❌ ' + err.message, 'err');
  }
}

function switchView(v) {
  state.view = v;
  document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
  if (v === 'patrimoine') renderSimulator();
}

function renderAll() {
  const d = state.data;
  if (!d) return;
  const k = d.kpis || {};
  const budgetCap = Number(k.budgetMensuel || d.config?.budgetMensuel || 100);
  $('syncBadge').textContent = `Connecté • Sync ${d.updatedAt || ''}`;

  // Hero
  $('heroNet').textContent = eur(k.patrimoineNet);
  $('heroCash').textContent = eur(k.tresorerie);
  $('valSg').textContent = eur(k.sgSolde);
  $('valBourso').textContent = eur(k.boursoSolde);
  $('heroSave').textContent = eur(k.epargnePea);
  $('valLivret').textContent = eur(k.livretASolde);
  $('valPea').textContent = eur(k.peaSolde);

  // Budget mensuel
  $('budgetCapLbl').textContent = `Plafond ${eur(budgetCap)}`;
  const pct = budgetCap > 0 ? Math.min(100, Math.max(0, Math.round(((budgetCap - k.resteBudget) / budgetCap) * 100))) : 0;
  const bar = $('budgetBar');
  bar.style.width = pct + '%';
  bar.className = 'progress-fill' + (pct >= 80 ? ' warn' : '');
  const rb = $('budgetResteBadge');
  rb.textContent = `Reste : ${eur(k.resteBudget)}`;
  rb.className = 'pill-badge ' + (k.resteBudget < 15 ? 'err' : k.resteBudget < 35 ? 'warn' : 'ok');

  $('statAchats').textContent = eur(k.achatsMois);
  $('statAbosPaid').textContent = eur(k.abosPrelevesMois);
  $('statAbosLeft').textContent = eur(k.abosRestantsMois);
  $('statRunway').textContent = `${Number(k.runwayMois || 0).toFixed(1)} mois`;
  $('statAbosTotal').textContent = `Abos : ${eur(k.abosMois)}/mois (${eur(k.abosAn)}/an)`;

  // Catégories
  const cats = (d.categories || []).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
  const maxCat = cats.length ? cats[0].total : 1;
  $('categoryBars').innerHTML = cats.length
    ? cats.map((c) => `
      <div class="cat-row">
        <div class="cat-top"><span>${esc(c.name)}</span><b>${eur(c.total)}</b></div>
        <div class="cat-track"><div class="cat-fill" style="width:${Math.round((c.total / maxCat) * 100)}%"></div></div>
      </div>`).join('')
    : '<div class="empty-mini">Aucune dépense confirmée enregistrée.</div>';

  renderFundsDonut();
  renderCockpitActivity();
  renderSubscriptions();
  renderExpenses();
  renderIncomes();
  renderPatrimoine();
  renderTransfers();
}

function renderFundsDonut() {
  const d = state.data;
  if (!d) return;
  const k = d.kpis || {};
  const pat = d.patrimoine || {};
  const peaCash = Number(pat.peaCash || 0);
  const peaTitles = Math.max(0, Number(pat.peaTotal || 0) - peaCash);

  const slices = [
    { id: 'livret', name: 'Livret A (SG)', value: Math.max(0, Number(k.livretASolde || 0)), color: '#10b981' },
    { id: 'bourso', name: 'BoursoBank', value: Math.max(0, Number(k.boursoSolde || 0)), color: '#3b82f6' },
    { id: 'sg', name: 'SG **** 3234', value: Math.max(0, Number(k.sgSolde || 0)), color: '#f59e0b' },
    peaTitles > 0
      ? { id: 'pea_cash', name: 'PEA Espèces', value: Math.max(0, peaCash), color: '#8b5cf6' }
      : { id: 'pea', name: 'PEA BoursoBank', value: Math.max(0, Number(k.peaSolde || 0)), color: '#8b5cf6' }
  ];
  if (peaTitles > 0) {
    slices.push({ id: 'pea_etf', name: 'PEA Titres ETF', value: peaTitles, color: '#ec4899' });
  }

  const total = slices.reduce((s, x) => s + x.value, 0);
  const savePct = total > 0 ? Math.round(((Number(k.epargnePea || 0)) / total) * 100) : 0;
  $('donutRatioBadge').textContent = `Épargne & PEA : ${savePct} %`;

  const wrap = $('fundsDonutWrap');
  const legend = $('fundsDonutLegend');
  if (total <= 0) {
    wrap.innerHTML = '<div class="empty-mini">Aucun fond</div>';
    legend.innerHTML = '';
    return;
  }

  const r = 68;
  const C = 2 * Math.PI * r;
  const nonZero = slices.filter((s) => s.value > 0);
  const gap = nonZero.length > 1 ? 3 : 0;
  let offset = 0;

  const paths = nonZero.map((s) => {
    const rawLen = (s.value / total) * C;
    const drawLen = Math.max(2, rawLen - gap);
    const seg = `<circle class="donut-seg" data-slice="${s.id}" cx="92" cy="92" r="${r}" fill="none"
      stroke="${s.color}" stroke-width="24" stroke-linecap="butt"
      stroke-dasharray="${drawLen.toFixed(2)} ${(C - drawLen).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 92 92)"/>`;
    offset += rawLen;
    return seg;
  }).join('');

  wrap.innerHTML = `
    <svg class="donut-svg" viewBox="0 0 184 184" aria-label="Répartition de tous tes fonds">
      <circle cx="92" cy="92" r="${r}" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="24"/>
      ${paths}
    </svg>
    <div class="donut-center">
      <span class="donut-center-lbl" id="donutCenterLbl">Total fonds</span>
      <span class="donut-center-val" id="donutCenterVal">${eur(total)}</span>
      <span class="donut-center-pct" id="donutCenterPct">100 %</span>
    </div>`;

  legend.innerHTML = slices.map((s) => {
    const pct = total > 0 ? ((s.value / total) * 100).toFixed(1) : '0.0';
    return `
      <div class="legend-row" data-slice="${s.id}">
        <div class="legend-left">
          <span class="legend-dot" style="background:${s.color}"></span>
          <span class="legend-name">${esc(s.name)}</span>
        </div>
        <div class="legend-right">
          <span class="legend-amt">${eur(s.value)}</span>
          <span class="legend-pct">${pct} %</span>
        </div>
      </div>`;
  }).join('');

  const setFocus = (id) => {
    const s = slices.find((x) => x.id === id);
    wrap.querySelectorAll('.donut-seg').forEach((el) => {
      const match = el.dataset.slice === id;
      el.classList.toggle('dim', Boolean(id) && !match);
      el.setAttribute('stroke-width', match ? '28' : '24');
    });
    legend.querySelectorAll('.legend-row').forEach((el) => {
      el.classList.toggle('active', el.dataset.slice === id);
    });
    if (s) {
      $('donutCenterLbl').textContent = s.name;
      $('donutCenterVal').textContent = eur(s.value);
      $('donutCenterPct').textContent = `${((s.value / total) * 100).toFixed(1)} %`;
    } else {
      $('donutCenterLbl').textContent = 'Total fonds';
      $('donutCenterVal').textContent = eur(total);
      $('donutCenterPct').textContent = '100 %';
    }
  };

  wrap.querySelectorAll('.donut-seg').forEach((el) => {
    el.addEventListener('mouseenter', () => setFocus(el.dataset.slice));
    el.addEventListener('mouseleave', () => setFocus(null));
    el.addEventListener('click', () => setFocus(el.dataset.slice));
  });
  legend.querySelectorAll('.legend-row').forEach((el) => {
    el.addEventListener('mouseenter', () => setFocus(el.dataset.slice));
    el.addEventListener('mouseleave', () => setFocus(null));
    el.addEventListener('click', () => setFocus(el.dataset.slice));
  });
}

function nextBillingDate(sub) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (sub.cycleDays === 28 && sub.anchorDate) {
    const p = sub.anchorDate.split('-').map(Number);
    if (p.length === 3) {
      const cur = new Date(p[0], p[1] - 1, p[2]);
      while (cur <= today) cur.setDate(cur.getDate() + 28);
      return cur;
    }
  }
  const day = Math.max(1, Math.min(31, Number(sub.day) || 1));
  let y = today.getFullYear(), m = today.getMonth();
  let d = new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  if (d <= today) {
    m += 1;
    if (m > 11) { m = 0; y += 1; }
    d = new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  }
  return d;
}

function renderCockpitActivity() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const subs = (state.data?.subscriptions || [])
    .filter((s) => s.active)
    .map((s) => {
      const dt = nextBillingDate(s);
      const diff = Math.round((dt - today) / 86400000);
      return { ...s, nextDate: dt, daysLeft: diff };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);

  $('nextBillSummary').textContent = subs.length
    ? `Prochain : ${subs[0].name} (J-${subs[0].daysLeft})`
    : 'Aucun abonnement actif';

  $('upcomingBillsList').innerHTML = subs.length
    ? subs.slice(0, 3).map((s) => {
        const dStr = s.nextDate.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
        return `
          <div class="mini-row">
            <div class="mini-row-left">
              <b>${esc(s.name)}</b>
              <span class="muted">${esc(s.account)} • le ${dStr}${s.cycleDays === 28 ? ' (28j)' : ''}</span>
            </div>
            <div class="mini-row-right">
              <span class="due-chip ${s.daysLeft <= 7 ? 'soon' : ''}">J-${s.daysLeft}</span>
              <b>-${eur(s.monthly)}</b>
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-mini">Aucun prélèvement à venir.</div>';

  const recentPaidSubs = buildPaidSubsRange(state.data?.subscriptions, -1, 0);
  const recent = [
    ...(state.data?.expenses || []).filter((e) => e.confirmed),
    ...recentPaidSubs
  ].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);

  $('recentTxList').innerHTML = recent.length
    ? recent.map((e) => `
      <div class="mini-row" style="${e.isSub ? 'border-color:rgba(167,139,250,0.45);background:rgba(139,92,246,0.1);' : ''}">
        <div class="mini-row-left">
          <b>${e.isSub ? '🔄 ' : ''}${esc(e.label)}</b>
          <span class="muted">${esc(e.date)} • ${esc(e.account)}${e.isSub ? ' • Abo prélevé' : ''}</span>
        </div>
        <div class="mini-row-right">
          <b class="tx-amount ${e.isSub ? 'sub-amt' : 'neg'}" style="font-size:13px;">-${eur(e.amount)}</b>
        </div>
      </div>`).join('')
    : '<div class="empty-mini">Aucune dépense confirmée.</div>';
}

function renderSubscriptions() {
  const subs = state.data?.subscriptions || [];
  const activeCount = subs.filter((s) => s.active).length;
  $('subsSummary').textContent = `${activeCount} actif(s) • ${eur(state.data?.kpis?.abosMois)}/mois`;
  $('subsList').innerHTML = subs.length
    ? subs.map((s) => `
      <div class="sub-card ${s.active ? '' : 'paused'}">
        <div class="sub-head">
          <strong>${esc(s.name)}</strong>
          <div style="display:flex;gap:6px;">
            <button class="btn-sm ${s.active ? 'btn-emerald' : 'btn-secondary'}" data-toggle-sub="${esc(s.id)}" data-active="${s.active ? '1' : '0'}">
              ${s.active ? '🟢 Actif' : '⏸️ Suspendu'}
            </button>
            <button class="btn-danger btn-sm" data-del-sub="${esc(s.id)}" title="Supprimer">🗑️</button>
          </div>
        </div>
        <div class="sub-price">${eur(s.monthly)} <span class="muted">${s.cycleDays === 28 ? '/ 28 jours' : '/ mois'}</span></div>
        <div class="muted">${esc(s.account)} • Le ${esc(s.day || '—')} • ${eur(s.yearly)}/an</div>
      </div>`).join('')
    : '<div class="empty-mini">Aucun abonnement.</div>';
}

function buildSubOccurrencesForMonth(subs, year, month) {
  const items = [];
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);
  const daysInMonth = monthEnd.getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  const todayStr = todayIso();

  (subs || []).filter((s) => s.active).forEach((s) => {
    const pushOcc = (dayNum) => {
      const iso = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
      items.push({
        id: `AUTO-${s.id}-${iso}`,
        subId: s.id,
        date: iso,
        day: dayNum,
        label: s.name,
        category: s.category || 'Abonnement',
        amount: Number(s.monthly || 0),
        account: s.account || 'BoursoBank',
        cycleDays: s.cycleDays || 30,
        isSub: true,
        confirmed: true,
        paid: iso <= todayStr
      });
    };

    if (s.cycleDays === 28 && s.anchorDate) {
      const p = s.anchorDate.split('-').map(Number);
      if (p.length === 3) {
        const cur = new Date(p[0], p[1] - 1, p[2]);
        let guard = 0;
        while (cur < monthStart && guard < 400) { cur.setDate(cur.getDate() + 28); guard++; }
        while (cur > monthEnd && guard < 800) { cur.setDate(cur.getDate() - 28); guard++; }
        while (cur >= monthStart && cur <= monthEnd && guard < 900) {
          pushOcc(cur.getDate());
          cur.setDate(cur.getDate() + 28);
          guard++;
        }
        return;
      }
    }
    const d = Math.min(Math.max(1, Number(s.day) || 1), daysInMonth);
    pushOcc(d);
  });
  return items;
}

function buildPaidSubsRange(subs, startMonthOffset, endMonthOffset) {
  const now = new Date();
  const out = [];
  for (let off = startMonthOffset; off <= endMonthOffset; off++) {
    const d = new Date(now.getFullYear(), now.getMonth() + off, 1);
    buildSubOccurrencesForMonth(subs, d.getFullYear(), d.getMonth())
      .filter((x) => x.paid)
      .forEach((x) => out.push(x));
  }
  return out;
}

function fmtCompactEur(n) {
  const v = Number(n || 0);
  if (v >= 100) return `${Math.round(v)}€`;
  return `${v % 1 === 0 ? v.toFixed(0) : v.toFixed(2).replace('.', ',')}€`;
}

function fmtDayHuman(iso) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length !== 3) return iso;
  const d = new Date(p[0], p[1] - 1, p[2]);
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function renderExpenseCalendar() {
  const y = state.calYear;
  const m = state.calMonth;
  const monthPrefix = `${y}-${String(m + 1).padStart(2, '0')}`;
  const monthDate = new Date(y, m, 1);
  $('calMonthLbl').textContent = monthDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  const mode = $('expFilterStatus').value;
  const exps = (state.data?.expenses || []).filter((e) => {
    if (!String(e.date || '').startsWith(monthPrefix)) return false;
    if (mode === 'SUBS') return false;
    if (mode === 'CONFIRMED' && !e.confirmed) return false;
    if (mode === 'SIM' && e.confirmed) return false;
    return true;
  });

  const subOccs = mode === 'SIM'
    ? []
    : buildSubOccurrencesForMonth(state.data?.subscriptions, y, m);

  // Agréger par jour (achats + abonnements distincts, zéro empilement)
  const byDay = new Map();
  const ensureDay = (d) => {
    if (!byDay.has(d)) byDay.set(d, { purchaseAmt: 0, simAmt: 0, purchaseCount: 0, paidSubAmt: 0, dueSubAmt: 0, subs: [] });
    return byDay.get(d);
  };

  let totalPurchases = 0;
  let totalPaidSubs = 0;
  let paidSubsCount = 0;

  exps.forEach((e) => {
    const day = Number(String(e.date).slice(8, 10));
    if (!day) return;
    const entry = ensureDay(day);
    entry.purchaseCount += 1;
    if (e.confirmed) {
      entry.purchaseAmt += e.amount;
      totalPurchases += e.amount;
    } else {
      entry.simAmt += e.amount;
    }
  });

  subOccs.forEach((sub) => {
    const entry = ensureDay(sub.day);
    entry.subs.push(sub);
    if (sub.paid) {
      entry.paidSubAmt += sub.amount;
      totalPaidSubs += sub.amount;
      paidSubsCount += 1;
    } else {
      entry.dueSubAmt += sub.amount;
    }
  });

  const totalOutflow = totalPurchases + totalPaidSubs;
  let peakDay = null;
  let peakAmt = 0;
  byDay.forEach((v, d) => {
    const dayReal = v.purchaseAmt + v.paidSubAmt;
    if (dayReal > peakAmt) { peakAmt = dayReal; peakDay = d; }
  });

  const daysInMonth = new Date(y, m + 1, 0).getDate();
  $('calSumTotal').textContent = totalOutflow > 0 ? `-${eur(totalOutflow)}` : '0,00 €';
  $('calSumPurchases').textContent = totalPurchases > 0 ? `-${eur(totalPurchases)}` : '0,00 €';
  $('calSumSubs').textContent = totalPaidSubs > 0 ? `-${eur(totalPaidSubs)} (${paidSubsCount})` : '0,00 €';
  $('calSumPeak').textContent = peakDay
    ? `${String(peakDay).padStart(2, '0')}/${String(m + 1).padStart(2, '0')} (${eur(peakAmt)})`
    : '—';

  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const todayStr = todayIso();

  let html = '';
  for (let i = 0; i < firstDow; i++) {
    html += '<div class="cal-cell empty"></div>';
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    const info = byDay.get(d);
    const purchAmt = info ? info.purchaseAmt : 0;
    const paidSubAmt = info ? info.paidSubAmt : 0;
    const dueSubAmt = info ? info.dueSubAmt : 0;
    const totalCount = info ? (info.purchaseCount + info.subs.filter((s) => s.paid).length) : 0;
    const heat = purchAmt >= 25 ? 'heat-3' : purchAmt >= 10 ? 'heat-2' : purchAmt > 0 ? 'heat-1' : '';
    const subCls = paidSubAmt > 0 ? 'has-sub-paid' : (dueSubAmt > 0 ? 'has-sub-due' : '');
    const isToday = iso === todayStr;
    const isSel = iso === state.selectedDay;

    const tip = [];
    if (purchAmt > 0) tip.push(`Achats : -${eur(purchAmt)}`);
    if (info && info.subs.length) {
      info.subs.forEach((s) => tip.push(`${s.paid ? '🔄 Prélevé' : '⏳ À venir'} : ${s.label} (-${eur(s.amount)})`));
    }

    html += `
      <button type="button" class="cal-cell ${heat} ${subCls} ${isToday ? 'today' : ''} ${isSel ? 'selected' : ''}"
        data-cal-day="${iso}" title="${esc(tip.join(' • ') || iso)}">
        <div class="cal-top">
          <span class="cal-day-num">${d}</span>
          <span class="cal-badges">
            ${totalCount > 1 ? `<span class="cal-count">×${totalCount}</span>` : ''}
          </span>
        </div>
        <div>
          ${paidSubAmt > 0 ? `<div class="cal-sub-pill">🔄 -${fmtCompactEur(paidSubAmt)}</div>` : ''}
          ${paidSubAmt === 0 && dueSubAmt > 0 ? `<div class="cal-sub-pill due">⏳ ${fmtCompactEur(dueSubAmt)}</div>` : ''}
          ${purchAmt > 0
            ? `<div class="cal-amt">-${fmtCompactEur(purchAmt)}</div>`
            : (info && info.simAmt > 0 && paidSubAmt === 0 ? `<div class="cal-sim-only">🧪 ${fmtCompactEur(info.simAmt)}</div>` : '')}
        </div>
      </button>`;
  }
  $('calGrid').innerHTML = html;
}

function renderExpenses() {
  renderExpenseCalendar();

  const q = ($('expSearch').value || '').trim().toLowerCase();
  const mode = $('expFilterStatus').value;
  const monthPrefix = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}`;

  $('scopeMonth').classList.toggle('active-scope', state.expScope === 'month' && !state.selectedDay);
  $('scopeAll').classList.toggle('active-scope', state.expScope === 'all' && !state.selectedDay);

  // Construire les abonnements déjà prélevés correspondant à la période affichée (0 doublon en BDD !)
  const paidSubs = state.expScope === 'all' && !state.selectedDay
    ? buildPaidSubsRange(state.data?.subscriptions, -3, 0)
    : buildSubOccurrencesForMonth(state.data?.subscriptions, state.calYear, state.calMonth).filter((s) => s.paid);

  const combined = [
    ...(state.data?.expenses || []),
    ...paidSubs
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.isSub ? 1 : 0) - (a.isSub ? 1 : 0));

  const list = combined.filter((e) => {
    if (state.selectedDay && e.date !== state.selectedDay) return false;
    if (!state.selectedDay && state.expScope === 'month' && !String(e.date || '').startsWith(monthPrefix)) return false;
    if (mode === 'CONFIRMED' && (e.isSub || !e.confirmed)) return false;
    if (mode === 'SUBS' && !e.isSub) return false;
    if (mode === 'SIM' && (e.isSub || e.confirmed)) return false;
    if (!q) return true;
    return `${e.label} ${e.category} ${e.account} ${e.date}`.toLowerCase().includes(q);
  });

  // Bandeau jour sélectionné
  const banner = $('selectedDayBanner');
  if (state.selectedDay) {
    const dayTotal = list.filter((x) => x.confirmed).reduce((s, x) => s + x.amount, 0);
    const dueOnDay = buildSubOccurrencesForMonth(state.data?.subscriptions, state.calYear, state.calMonth)
      .filter((s) => s.date === state.selectedDay && !s.paid);
    const extraDue = dueOnDay.length ? ` • ⏳ À venir : ${dueOnDay.map((s) => `${s.label} (-${eur(s.amount)})`).join(', ')}` : '';
    $('selectedDayText').textContent = `📅 ${fmtDayHuman(state.selectedDay)} — ${list.length} opération(s)${dayTotal > 0 ? ' • -' + eur(dayTotal) : ''}${extraDue}`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  $('journalSubLbl').textContent = state.selectedDay
    ? `Détail du ${fmtDayHuman(state.selectedDay)}`
    : (state.expScope === 'month'
        ? `${list.length} opération(s) (achats + abos prélevés) sur ${$('calMonthLbl').textContent}`
        : `${list.length} opération(s) au total — regroupées par jour`);

  if (!list.length) {
    $('expensesList').innerHTML = '<div class="empty-mini">Aucune dépense ni abonnement prélevé sur cette date / ce filtre.</div>';
    return;
  }

  const sliced = state.selectedDay ? list : list.slice(0, state.expLimit);
  const groups = new Map();
  sliced.forEach((e) => {
    const k = e.date || 'Sans date';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  });

  let html = '';
  groups.forEach((items, dateIso) => {
    const dayConfTotal = items.filter((i) => i.confirmed).reduce((s, i) => s + i.amount, 0);
    const hasSub = items.some((i) => i.isSub);
    const collapsed = !state.selectedDay && state.collapsedDays.has(dateIso);
    html += `
      <div class="day-group ${collapsed ? 'collapsed' : ''}" data-day-group="${esc(dateIso)}">
        <div class="day-group-head" data-toggle-day="${esc(dateIso)}">
          <span>${collapsed ? '▸' : '▾'} 📅 ${esc(fmtDayHuman(dateIso))} <span class="muted">(${items.length} op${items.length > 1 ? 's' : ''})</span> ${hasSub ? '<span class="sub-badge-pill">🔄 Abo</span>' : ''}</span>
          <span class="${dayConfTotal > 0 ? 'tx-amount neg' : 'muted'}" style="font-size:13px;">${dayConfTotal > 0 ? '-' + eur(dayConfTotal) : 'Simulation'}</span>
        </div>
        <div class="day-group-body">
          ${items.map((e) => e.isSub ? `
            <div class="tx-item is-sub">
              <div class="tx-left">
                <span class="tx-title">🔄 ${esc(e.label)}</span>
                <div class="tx-meta">
                  <span class="sub-badge-pill">Abonnement prélevé • Auto</span>
                  <span>🏷️ ${esc(e.category)}</span>
                  <span>💳 ${esc(e.account)}</span>
                  <span>${e.cycleDays === 28 ? 'Cycle 28 jours' : 'Mensuel'}</span>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount sub-amt">-${eur(e.amount)}</span>
              </div>
            </div>` : `
            <div class="tx-item">
              <div class="tx-left">
                <span class="tx-title">${esc(e.label)}</span>
                <div class="tx-meta">
                  <span>🏷️ ${esc(e.category)}</span>
                  <span>💳 ${esc(e.account)}</span>
                  <span>${e.confirmed ? '✅ Confirmé' : '🧪 Simulation'}</span>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount ${e.confirmed ? 'neg' : 'sim'}">-${eur(e.amount)}</span>
                <button class="btn-secondary btn-sm" data-toggle-exp="${esc(e.id)}" data-confirmed="${e.confirmed ? '1' : '0'}" title="Basculer Confirmé / Simulation">
                  ${e.confirmed ? '🧪' : '✅'}
                </button>
                <button class="btn-danger btn-sm" data-del-exp="${esc(e.id)}" title="Supprimer">🗑️</button>
              </div>
            </div>`).join('')}
        </div>
      </div>`;
  });

  if (!state.selectedDay && list.length > state.expLimit) {
    html += `<div class="load-more-wrap"><button class="btn-secondary btn-sm" id="btnLoadMoreExp">Afficher plus (${sliced.length} / ${list.length})</button></div>`;
  }
  $('expensesList').innerHTML = html;
}

function renderIncomes() {
  const list = state.data?.incomes || [];
  $('incomesList').innerHTML = list.length
    ? list.map((inc) => `
      <div class="tx-item">
        <div class="tx-left">
          <span class="tx-title">${esc(inc.label)}</span>
          <div class="tx-meta">
            <span>📅 ${esc(inc.date)}</span>
            <span>🏷️ ${esc(inc.category)}</span>
            <span>💳 ${esc(inc.account)}</span>
            <span>${inc.received ? '🟢 Encaissé' : '⏳ ' + esc(inc.status)}</span>
          </div>
        </div>
        <div class="tx-right">
          <span class="tx-amount ${inc.received ? 'pos' : 'sim'}">+${eur(inc.amount)}</span>
          ${inc.received
            ? `<button class="btn-secondary btn-sm" data-inc-id="${esc(inc.id)}" data-next="En attente" title="Repasser en attente">⏳</button>`
            : `<button class="btn-emerald btn-sm" data-inc-id="${esc(inc.id)}" data-next="Encaissé">🟢 Encaisser</button>`}
          <button class="btn-danger btn-sm" data-del-inc="${esc(inc.id)}" title="Supprimer">🗑️</button>
        </div>
      </div>`).join('')
    : '<div class="empty-mini">Aucun revenu enregistré pour le moment.</div>';
}

function renderPatrimoine() {
  const pat = state.data?.patrimoine;
  if (!pat) return;
  const la = pat.livretA;
  const pct = la.goal > 0 ? Math.min(100, (la.balance / la.goal) * 100) : 0;
  $('livretBal').textContent = eur(la.balance);
  $('livretGoal').textContent = eur(la.goal);
  $('livretPct').textContent = pct.toFixed(1) + ' %';
  $('livretBar').style.width = pct + '%';
  $('livretInterest').textContent = `Intérêts estimés / an (${(la.rate * 100).toFixed(1)} %) : +${eur(la.annualInterest)}`;

  $('peaCashVal').textContent = eur(pat.peaCash);
  $('peaTotalVal').textContent = eur(pat.peaTotal);
  $('peaPnlVal').textContent = (pat.peaPnl >= 0 ? '+' : '') + eur(pat.peaPnl);

  $('etfGrid').innerHTML = (pat.etfs || []).map((etf) => `
    <div class="etf-card">
      <div class="etf-top">
        <strong>${esc(etf.ticker)}${etf.name ? ' — ' + esc(etf.name) : ''}</strong>
        <span class="etf-price">${eur(etf.price)}</span>
      </div>
      <div class="split-row">
        <span>Parts : <b>${etf.shares}</b></span>
        <span>PRU : <b>${eur(etf.pru)}</b></span>
        <span>Valeur : <b>${eur(etf.value)}</b></span>
      </div>
      <button class="btn-secondary btn-sm" data-edit-etf="${esc(etf.ticker)}" data-shares="${etf.shares}" data-pru="${etf.pru}">
        ✏️ Mettre à jour mes parts
      </button>
    </div>`).join('');

  renderSimulator();
}

function renderSimulator() {
  const monthly = Number($('simMonthly').value || 300);
  const years = Number($('simYears').value || 15);
  const strat = $('simStrategy').value;
  $('simMonthlyLbl').textContent = `${monthly} € / mois`;
  $('simYearsLbl').textContent = `${years} ans`;

  const rates = { mix: 0.098, world: 0.08, sp500: 0.10, nasdaq: 0.14, livret: 0.017 };
  const cap = strat === 'livret' ? 22950 : 150000;
  const r = (rates[strat] || 0.098) / 12;
  const startBal = strat === 'livret'
    ? Number(state.data?.patrimoine?.livretA?.balance || 100)
    : Number(state.data?.patrimoine?.peaTotal || 10);

  let bal = startBal;
  let invested = startBal;
  const pts = [{ y: 0, bal, invested }];

  for (let m = 1; m <= years * 12; m++) {
    const contrib = invested < cap ? Math.min(monthly, cap - invested) : 0;
    bal = (bal + contrib) * (1 + r);
    invested += contrib;
    if (m % 12 === 0) pts.push({ y: m / 12, bal, invested });
  }

  $('simInvested').textContent = eur(invested);
  $('simGains').textContent = '+' + eur(Math.max(0, bal - invested));
  $('simFinal').textContent = eur(bal);

  const W = 680, H = 200, pad = 28;
  const maxY = Math.max(1000, bal);
  const xOf = (i) => pad + (i / Math.max(1, pts.length - 1)) * (W - pad * 2);
  const yOf = (v) => H - pad - (v / maxY) * (H - pad * 2);

  const lineVal = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.bal).toFixed(1)}`).join(' ');
  const areaVal = `${lineVal} L${xOf(pts.length - 1).toFixed(1)},${H - pad} L${pad},${H - pad} Z`;
  const lineInv = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.invested).toFixed(1)}`).join(' ');

  $('simChart').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      <defs>
        <linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <path d="${areaVal}" fill="url(#areaG)"/>
      <path d="${lineInv}" fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="5 5"/>
      <path d="${lineVal}" fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round"/>
      <text x="${pad}" y="18" fill="#94a3b8" font-size="11">Vert : Valeur totale (${eur(bal)}) • Pointillés : Capital versé (${eur(invested)})</text>
      <text x="${pad}" y="${H - 8}" fill="#64748b" font-size="11">Aujourd'hui</text>
      <text x="${W - pad}" y="${H - 8}" text-anchor="end" fill="#64748b" font-size="11">Dans ${years} ans</text>
    </svg>`;
}

function renderTransfers() {
  const accounts = state.data?.accounts || [];
  const opts = accounts.map((a) => `<option value="${esc(a.name)}">${esc(a.name)} (${eur(a.balance)})</option>`).join('');
  if (accounts.length) {
    const prevFrom = $('trFrom').value;
    const prevTo = $('trTo').value;
    $('trFrom').innerHTML = opts;
    $('trTo').innerHTML = opts;
    $('trFrom').value = prevFrom || accounts[0]?.name || '';
    $('trTo').value = prevTo || accounts[2]?.name || accounts[1]?.name || '';
  }
  updateTransferPreview();

  const list = state.data?.transfers || [];
  $('transfersList').innerHTML = list.length
    ? list.map((t) => `
      <div class="tx-item">
        <div class="tx-left">
          <span class="tx-title">${esc(t.from)} → ${esc(t.to)}</span>
          <div class="tx-meta"><span>📅 ${esc(t.date)}</span><span>📝 ${esc(t.note)}</span><span>🟢 ${esc(t.status)}</span></div>
        </div>
        <div class="tx-right">
          <span class="tx-amount pos">${eur(t.amount)}</span>
          <button class="btn-danger btn-sm" data-del-tr="${esc(t.id)}" title="Supprimer">🗑️</button>
        </div>
      </div>`).join('')
    : '<div class="empty-mini">Aucun virement enregistré.</div>';
}

function updateTransferPreview() {
  const accounts = state.data?.accounts || [];
  const fromAcc = accounts.find((a) => a.name === $('trFrom').value);
  const toAcc = accounts.find((a) => a.name === $('trTo').value);
  const amt = Number($('trAmount').value || 0);
  const box = $('trPreview');

  if (!fromAcc || !toAcc) return;
  if (fromAcc.name === toAcc.name) {
    box.className = 'sim-preview err';
    box.textContent = '⚠️ Choisis deux comptes différents.';
    return;
  }
  if (amt <= 0) {
    box.className = 'sim-preview';
    box.innerHTML = `Disponible max sur <b>${esc(fromAcc.name)}</b> : <b>${eur(fromAcc.available)}</b> (seuil min. ${eur(fromAcc.minThreshold)}).`;
    return;
  }
  const newFrom = fromAcc.balance - amt;
  const newTo = toAcc.balance + amt;
  const ok = newFrom >= fromAcc.minThreshold;
  box.className = 'sim-preview ' + (ok ? 'ok' : 'err');
  box.innerHTML = `${ok ? '🟢 Virement autorisé (seuils respectés)' : '🔴 Attention : seuil minimum dépassé !'}<br>
    ${esc(fromAcc.name)} : ${eur(fromAcc.balance)} → <b>${eur(newFrom)}</b><br>
    ${esc(toAcc.name)} : ${eur(toAcc.balance)} → <b>${eur(newTo)}</b>`;
}

function openReconcileModal() {
  const accounts = state.data?.accounts || [];
  $('recAccount').innerHTML = accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (actuel : ${eur(a.balance)})</option>`).join('');
  if (accounts.length) $('recBalance').value = accounts[0].balance;
  openModal('reconcileModal');
}

function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

// ===== EVENTS =====
$('navTabs').addEventListener('click', (e) => {
  const b = e.target.closest('.nav-tab');
  if (b) switchView(b.dataset.view);
});

const openExpModal = (presetDate) => {
  $('expDate').value = typeof presetDate === 'string' && presetDate ? presetDate : todayIso();
  $('expAmount').value = '';
  $('expLabel').value = '';
  $('expConfirmed').checked = true;
  openModal('expenseModal');
};
$('btnQuickExpense').addEventListener('click', () => openExpModal());
$('qaExpense').addEventListener('click', () => openExpModal());
$('btnAddExpense2').addEventListener('click', () => openExpModal(state.selectedDay));
$('btnAddForDay').addEventListener('click', () => openExpModal(state.selectedDay));
$('btnClearDay').addEventListener('click', () => { state.selectedDay = null; renderExpenses(); });

$('calPrev').addEventListener('click', () => {
  state.calMonth -= 1;
  if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
  state.selectedDay = null;
  renderExpenses();
});
$('calNext').addEventListener('click', () => {
  state.calMonth += 1;
  if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
  state.selectedDay = null;
  renderExpenses();
});
$('calToday').addEventListener('click', () => {
  const n = new Date();
  state.calYear = n.getFullYear();
  state.calMonth = n.getMonth();
  state.selectedDay = null;
  state.expScope = 'month';
  renderExpenses();
});
$('calGrid').addEventListener('click', (e) => {
  const cell = e.target.closest('[data-cal-day]');
  if (!cell) return;
  const iso = cell.dataset.calDay;
  state.selectedDay = state.selectedDay === iso ? null : iso;
  renderExpenses();
});
$('scopeMonth').addEventListener('click', () => {
  state.expScope = 'month';
  state.selectedDay = null;
  state.expLimit = 30;
  renderExpenses();
});
$('scopeAll').addEventListener('click', () => {
  state.expScope = 'all';
  state.selectedDay = null;
  state.expLimit = 30;
  renderExpenses();
});

const openIncModal = () => {
  $('incDate').value = todayIso();
  $('incAmount').value = '';
  $('incLabel').value = '';
  $('incSource').value = '';
  openModal('incomeModal');
};
$('qaIncome').addEventListener('click', openIncModal);
$('btnAddIncome').addEventListener('click', openIncModal);
$('qaTransfer').addEventListener('click', () => switchView('transfers'));
$('qaReconcile').addEventListener('click', openReconcileModal);
$('btnAddSub').addEventListener('click', () => {
  $('subName').value = '';
  $('subMonthly').value = '';
  $('subDay').value = '1';
  openModal('subModal');
});
$('btnRefresh').addEventListener('click', () => loadAll(false));
$('btnSettings').addEventListener('click', () => {
  $('cfgUrl').value = DEFAULT_API_URL || getApiUrl();
  $('cfgToken').value = getApiToken();
  openModal('settingsModal');
});

$('recAccount').addEventListener('change', () => {
  const acc = (state.data?.accounts || []).find((a) => a.id === $('recAccount').value);
  if (acc) $('recBalance').value = acc.balance;
});

$('expSearch').addEventListener('input', (e) => {
  if (e.target.hasAttribute('readonly')) { e.target.value = ''; return; }
  renderExpenses();
});
$('expFilterStatus').addEventListener('change', renderExpenses);
$('simMonthly').addEventListener('input', renderSimulator);
$('simYears').addEventListener('input', renderSimulator);
$('simStrategy').addEventListener('change', renderSimulator);
$('trFrom').addEventListener('change', updateTransferPreview);
$('trTo').addEventListener('change', updateTransferPreview);
$('trAmount').addEventListener('input', updateTransferPreview);

$('expenseForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveExp');
  btn.disabled = true;
  try {
    await apiPost({
      action: 'add_expense',
      date: $('expDate').value,
      amount: $('expAmount').value,
      label: $('expLabel').value,
      category: $('expCategory').value,
      account: $('expAccount').value,
      confirmed: $('expConfirmed').checked
    });
    closeModal('expenseModal');
    showToast('✅ Dépense enregistrée !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('subForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveSub');
  btn.disabled = true;
  try {
    await apiPost({
      action: 'add_sub',
      name: $('subName').value,
      monthly: $('subMonthly').value,
      cycleDays: Number($('subCycle').value),
      account: $('subAccount').value,
      day: Number($('subDay').value),
      category: $('subCategory').value,
      anchorDate: todayIso()
    });
    closeModal('subModal');
    showToast('✅ Abonnement ajouté !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('reconcileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveRec');
  btn.disabled = true;
  try {
    await apiPost({
      action: 'reconcile_account',
      accountId: $('recAccount').value,
      balance: Number($('recBalance').value)
    });
    closeModal('reconcileModal');
    showToast('⚖️ Solde réel synchronisé !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('incomeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveInc');
  btn.disabled = true;
  try {
    await apiPost({
      action: 'add_income',
      section: $('incSection').value,
      date: $('incDate').value,
      amount: $('incAmount').value,
      label: $('incLabel').value,
      account: $('incAccount').value,
      status: $('incStatus').value,
      source: $('incSource').value
    });
    closeModal('incomeModal');
    showToast('✅ Revenu enregistré !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('transferForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSubmitTransfer');
  btn.disabled = true;
  try {
    await apiPost({
      action: 'add_transfer',
      from: $('trFrom').value,
      to: $('trTo').value,
      amount: $('trAmount').value,
      note: $('trNote').value,
      date: todayIso()
    });
    $('trAmount').value = '';
    showToast('✅ Virement validé et soldes recalculés !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('subsList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-toggle-sub]');
  if (b) {
    b.disabled = true;
    try {
      await apiPost({ action: 'update_sub', id: b.dataset.toggleSub, active: b.dataset.active !== '1' });
      showToast('✅ Abonnement mis à jour', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); b.disabled = false; }
    return;
  }
  const del = e.target.closest('[data-del-sub]');
  if (del && confirm('Supprimer cet abonnement ?')) {
    del.disabled = true;
    try {
      await apiPost({ action: 'delete_sub', id: del.dataset.delSub });
      showToast('🗑️ Abonnement supprimé', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); del.disabled = false; }
  }
});

$('expensesList').addEventListener('click', async (e) => {
  const loadMore = e.target.closest('#btnLoadMoreExp');
  if (loadMore) {
    state.expLimit += 30;
    renderExpenses();
    return;
  }
  const dayToggle = e.target.closest('[data-toggle-day]');
  if (dayToggle) {
    const k = dayToggle.dataset.toggleDay;
    if (state.collapsedDays.has(k)) state.collapsedDays.delete(k);
    else state.collapsedDays.add(k);
    renderExpenses();
    return;
  }
  const tBtn = e.target.closest('[data-toggle-exp]');
  if (tBtn) {
    tBtn.disabled = true;
    try {
      await apiPost({ action: 'update_expense_status', id: tBtn.dataset.toggleExp, confirmed: tBtn.dataset.confirmed !== '1' });
      showToast('✅ Statut modifié', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); tBtn.disabled = false; }
    return;
  }
  const dBtn = e.target.closest('[data-del-exp]');
  if (dBtn && confirm('Supprimer cette dépense ?')) {
    dBtn.disabled = true;
    try {
      await apiPost({ action: 'delete_expense', id: dBtn.dataset.delExp });
      showToast('🗑️ Dépense supprimée', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); dBtn.disabled = false; }
  }
});

$('incomesList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-inc-id]');
  if (b) {
    b.disabled = true;
    try {
      await apiPost({ action: 'update_income_status', id: b.dataset.incId, status: b.dataset.next });
      showToast('✅ Statut du revenu mis à jour', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); b.disabled = false; }
    return;
  }
  const del = e.target.closest('[data-del-inc]');
  if (del && confirm('Supprimer ce revenu ?')) {
    del.disabled = true;
    try {
      await apiPost({ action: 'delete_income', id: del.dataset.delInc });
      showToast('🗑️ Revenu supprimé', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); del.disabled = false; }
  }
});

$('transfersList').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del-tr]');
  if (del && confirm('Supprimer ce virement ?')) {
    del.disabled = true;
    try {
      await apiPost({ action: 'delete_transfer', id: del.dataset.delTr });
      showToast('🗑️ Virement supprimé', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); del.disabled = false; }
  }
});

$('etfGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-edit-etf]');
  if (!b) return;
  $('etfModalTitle').textContent = `Modifier — ${b.dataset.editEtf}`;
  $('etfTicker').value = b.dataset.editEtf;
  $('etfShares').value = b.dataset.shares;
  $('etfPru').value = b.dataset.pru;
  openModal('etfModal');
});

$('etfForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveEtf');
  btn.disabled = true;
  try {
    await apiPost({ action: 'update_etf', ticker: $('etfTicker').value, shares: $('etfShares').value, pru: $('etfPru').value });
    closeModal('etfModal');
    showToast('✅ Portefeuille PEA mis à jour', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('btnAddEtf').addEventListener('click', async () => {
  const ticker = prompt('Ticker Google Finance (ex: EPA:CW8, EPA:ESE, EPA:PUST) :');
  if (!ticker) return;
  const name = prompt('Nom court de l\'ETF :', ticker) || ticker;
  try {
    await apiPost({ action: 'add_etf', ticker: ticker.trim(), name: name.trim(), shares: 0, pru: 0 });
    showToast('✅ ETF ajouté avec cours live !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); }
});

$('btnEditLivretGoal').addEventListener('click', async () => {
  const cur = state.data?.patrimoine?.livretA?.goal || 10000;
  const val = prompt('Nouvel objectif cible Livret A (€) :', cur);
  if (!val || isNaN(Number(val))) return;
  try {
    await apiPost({ action: 'update_livret_goal', goal: Number(val) });
    showToast('✅ Objectif Livret A mis à jour', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); }
});

$('btnEditBudget').addEventListener('click', async () => {
  const cur = state.data?.kpis?.budgetMensuel || 100;
  const val = prompt('Nouveau plafond de budget mensuel (€) :', cur);
  if (!val || isNaN(Number(val)) || Number(val) <= 0) return;
  try {
    await apiPost({ action: 'update_config', config: { BUDGET_MENSUEL: Number(val) } });
    showToast('✅ Plafond mensuel mis à jour', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); }
});

$('btnSaveApi').addEventListener('click', async () => {
  const url = $('cfgUrl').value.trim();
  const token = $('cfgToken').value.trim();
  if (!url || !token) return showToast('Renseigne les deux champs.', 'err');
  localStorage.setItem(STORAGE.URL, url);
  localStorage.setItem(STORAGE.TOKEN, token);
  closeModal('settingsModal');
  await loadAll(false);
});

document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal-backdrop').forEach((bg) => bg.addEventListener('click', (e) => { if (e.target === bg) bg.classList.add('hidden'); }));

// ===== INIT =====
$('expSearch').value = '';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
try {
  const cached = JSON.parse(localStorage.getItem(STORAGE.CACHE) || 'null');
  if (cached) { state.data = cached; renderAll(); }
} catch {}
loadAll(true);
