const STORAGE = {
  URL: 'fintracker_api_url',
  TOKEN: 'fintracker_api_token',
  CACHE: 'fintracker_cache_v4'
};

const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxAmRvMv_qBlPLRp6fNHw8qEaJmJW7dPIueBL2q44b7wYBLDIMcLcDlZ7jGFAVp0cQljg/exec';

const CAT_META = {
  'Alimentation & Resto': { icon: '🍔', color: '#f59e0b' },
  'Courses & Quotidien':  { icon: '🛒', color: '#3b82f6' },
  'Sport & Santé':        { icon: '🏋️', color: '#10b981' },
  'Mobilité':             { icon: '🚇', color: '#06b6d4' },
  'Tech & Outils':        { icon: '💻', color: '#6366f1' },
  'Loisirs & Sorties':    { icon: '🎮', color: '#ec4899' },
  'Autre':                { icon: '📦', color: '#94a3b8' }
};

function catInfo(name) {
  return CAT_META[name] || { icon: '📦', color: '#94a3b8' };
}

const nowInit = new Date();
const state = {
  view: 'cockpit',
  expSub: 'calendar', // 'calendar' | 'journal' | 'subs'
  donutMode: 'funds', // 'funds' | 'spending'
  data: null,
  calYear: nowInit.getFullYear(),
  calMonth: nowInit.getMonth(),
  selectedDay: null,
  journalPeriod: 'month', // 'month' | 'year' | 'all'
  journalLimit: 40
};

const $ = (id) => document.getElementById(id);
const eur = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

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

function fmtAccLabel(name) {
  const s = String(name || '');
  if (s === 'SG **** 3234' || s.toUpperCase() === 'SG') return 'Société Générale';
  if (s === 'BoursoBank' || s.toUpperCase() === 'BOURSO') return 'Boursorama';
  if (s === 'PEA BoursoBank') return 'PEA · Boursorama';
  if (s === 'Livret A') return 'Livret A · Société Générale';
  return s;
}

function setSyncStatus(text) {
  if ($('syncBadge')) $('syncBadge').textContent = text;
  if ($('syncBadgeMobile')) $('syncBadgeMobile').textContent = text;
}

async function apiPost(body) {
  const url = getApiUrl();
  const token = getApiToken();
  if (!url || !token) {
    openModal('settingsModal');
    throw new Error("Configure d'abord l'URL et le code secret (🔑).");
  }
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ ...body, token }) });
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(json.message || 'Erreur API');
  return json;
}

async function loadAll(silent = false) {
  if (!getApiUrl() || !getApiToken()) {
    setSyncStatus('Non connecté — clique sur 🔑');
    openModal('settingsModal');
    return;
  }
  try {
    const data = await apiPost({ action: 'bootstrap' });
    state.data = data;
    try { localStorage.setItem(STORAGE.CACHE, JSON.stringify(data)); } catch {}
    renderAll();
    if (!silent) showToast('✅ Finances synchronisées', 'ok');
  } catch (err) {
    showToast('❌ ' + err.message, 'err');
  }
}

function switchView(v) {
  state.view = v;
  document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
  if (v === 'patrimoine') renderSimulator();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchExpSub(sub) {
  state.expSub = sub;
  document.querySelectorAll('[data-exp-sub]').forEach((b) => b.classList.toggle('active', b.dataset.expSub === sub));
  document.querySelectorAll('.exp-subview').forEach((s) => s.classList.toggle('active', s.id === 'exp-sub-' + sub));
}

function renderAll() {
  const d = state.data;
  if (!d) return;
  const k = d.kpis || {};
  const budgetCap = Number(k.budgetMensuel || d.config?.budgetMensuel || 100);
  setSyncStatus(`● En ligne • ${d.updatedAt || ''}`);

  // ===== COCKPIT ÉTAGE 1 : 3 HERO KPIs =====
  const totalNet = Math.max(0, Number(k.patrimoineNet || 0));
  const cashVal = Math.max(0, Number(k.tresorerie || 0));
  const saveVal = Math.max(0, Number(k.epargnePea || 0));
  const savePct = totalNet > 0 ? Math.round((saveVal / totalNet) * 100) : 0;
  const cashPct = totalNet > 0 ? 100 - savePct : 0;

  $('heroNet').textContent = eur(totalNet);
  $('heroRatioPill').textContent = `100 % • ${(d.accounts || []).length || 4} comptes`;
  $('heroLiquidBar').style.width = `${cashPct}%`;
  $('heroSaveBar').style.width = `${savePct}%`;
  $('heroCashPct').textContent = `${cashPct} %`;
  $('heroSavePct').textContent = `${savePct} %`;

  $('heroCash').textContent = eur(cashVal);
  $('heroCashShare').textContent = `${cashPct} % du total`;
  $('valSg').textContent = eur(k.sgSolde);
  $('valBourso').textContent = eur(k.boursoSolde);

  $('heroSave').textContent = eur(saveVal);
  $('heroSaveShare').textContent = `${savePct} % du total`;
  $('valLivret').textContent = eur(k.livretASolde);
  $('valPea').textContent = eur(k.peaSolde);

  // ===== COCKPIT ÉTAGE 3 (Gauche) : BUDGET BICOLORE =====
  const fixedMois = Math.max(0, Number(k.abosMois || 0));
  const varMois = Math.max(0, Number(k.achatsMois || 0));
  const usedMonth = Math.round((fixedMois + varMois) * 100) / 100;
  const marge = Math.round((budgetCap - usedMonth) * 100) / 100;

  $('budgetCapLbl').textContent = eur(budgetCap);
  $('budgetUsedSub').textContent = `${eur(usedMonth)} engagés sur ${eur(budgetCap)} ce mois-ci`;

  const fixedPct = budgetCap > 0 ? Math.min(100, (fixedMois / budgetCap) * 100) : 0;
  const varPct = budgetCap > 0 ? Math.min(100 - fixedPct, (varMois / budgetCap) * 100) : 0;
  $('budgetSegFixed').style.width = `${fixedPct.toFixed(1)}%`;
  const varSeg = $('budgetSegVar');
  varSeg.style.width = `${varPct.toFixed(1)}%`;
  varSeg.className = 'bicolor-seg ' + (marge < 0 ? 'over' : 'var');

  const rb = $('budgetResteBadge');
  rb.textContent = marge >= 0 ? `Marge : ${eur(marge)}` : `Dépassé : ${eur(marge)}`;
  rb.className = 'pill-badge ' + (marge < 0 ? 'err' : marge < 20 ? 'warn' : 'ok');

  $('statAbosMois').textContent = eur(fixedMois);
  $('statAchats').textContent = eur(varMois);
  $('statMarge').textContent = eur(marge);

  const nowCur = new Date();
  const curMonthPrefix = `${nowCur.getFullYear()}-${String(nowCur.getMonth() + 1).padStart(2, '0')}`;
  const monthIn = (d.incomes || [])
    .filter((i) => i.received && String(i.date || '').startsWith(curMonthPrefix))
    .reduce((s, i) => s + Number(i.amount || 0), 0);
  const monthNet = Math.round((monthIn - usedMonth) * 100) / 100;
  $('cockpitMonthIn').textContent = monthIn > 0 ? `+${eur(monthIn)}` : '0,00 €';
  const netEl = $('cockpitMonthNet');
  netEl.textContent = `${monthNet > 0 ? '+' : ''}${eur(monthNet)}`;
  netEl.style.color = monthNet > 0 ? '#34d399' : (monthNet < 0 ? '#f87171' : 'var(--text)');

  renderGrandDonut();
  renderCockpitBottom();
  renderExpensesSection();
  renderPatrimoine();
  renderTransfers();
}

// ===== GRAND DONUT HUB (MES FONDS <-> DÉPENSES DU MOIS) =====
let donutFocusCtrl = null;

function renderGrandDonut() {
  const d = state.data;
  if (!d) return;
  const k = d.kpis || {};
  const pat = d.patrimoine || {};
  const mode = state.donutMode;

  document.querySelectorAll('[data-donut-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.donutMode === mode);
  });

  let slices = [];
  let centerTitle = 'Patrimoine Net';

  if (mode === 'funds') {
    $('donutHubTitle').textContent = '🍩 Répartition de tous mes fonds';
    $('donutHubSub').textContent = 'Survole les KPIs du haut pour fusionner les arcs ou clique sur ⚖️ pour recaler un solde';
    centerTitle = 'Patrimoine Net';

    const peaCash = Number(pat.peaCash || 0);
    const peaTitles = Math.max(0, Number(pat.peaTotal || 0) - peaCash);
    slices = [
      { id: 'SG', group: 'liquid', name: 'Société Générale', sub: 'Compte Courant • **** 3234', value: Math.max(0, Number(k.sgSolde || 0)), color: '#06b6d4', accId: 'SG' },
      { id: 'BOURSO', group: 'liquid', name: 'Boursorama', sub: 'Compte Courant • Principal', value: Math.max(0, Number(k.boursoSolde || 0)), color: '#3b82f6', accId: 'BOURSO' },
      { id: 'LIVRET_A', group: 'invest', name: 'Livret A', sub: 'Société Générale • 1,7 % net', value: Math.max(0, Number(k.livretASolde || 0)), color: '#10b981', accId: 'LIVRET_A' },
      peaTitles > 0
        ? { id: 'PEA', group: 'invest', name: 'PEA — Espèces', sub: 'Boursorama • Cash disponible', value: Math.max(0, peaCash), color: '#8b5cf6', accId: 'PEA' }
        : { id: 'PEA', group: 'invest', name: 'PEA', sub: 'Boursorama • Bourse & ETF', value: Math.max(0, Number(k.peaSolde || 0)), color: '#8b5cf6', accId: 'PEA' }
    ];
    if (peaTitles > 0) {
      slices.push({ id: 'PEA_ETF', group: 'invest', name: 'PEA — Titres ETF', sub: 'Boursorama • Cours live', value: peaTitles, color: '#a855f7', accId: null });
    }
  } else {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const monthName = now.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const budgetCap = Number(k.budgetMensuel || 100);
    $('donutHubTitle').textContent = `📊 Dépenses de ${monthName}`;
    $('donutHubSub').textContent = `Aligné sur ton budget (${eur(budgetCap)}) — clique une catégorie pour ouvrir le journal filtré`;
    centerTitle = 'Total du mois';

    const catMap = new Map();
    const catCount = new Map();
    (d.expenses || []).filter((e) => e.confirmed && String(e.date || '').startsWith(curMonth)).forEach((e) => {
      const c = e.category || 'Autre';
      catMap.set(c, (catMap.get(c) || 0) + e.amount);
      catCount.set(c, (catCount.get(c) || 0) + 1);
    });
    const activeSubs = (d.subscriptions || []).filter((s) => s.active);
    const subsTotal = activeSubs.reduce((s, x) => s + Number(x.monthly || 0), 0);
    if (subsTotal > 0) {
      catMap.set('__SUBS__', subsTotal);
      catCount.set('__SUBS__', activeSubs.length);
    }

    slices = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([key, val], i) => {
        const isSub = key === '__SUBS__';
        const cnt = catCount.get(key) || 1;
        const meta = isSub ? { icon: '🔄', color: '#8b5cf6' } : catInfo(key);
        return {
          id: 'CAT_' + i,
          group: 'spend',
          name: isSub ? '🔄 Charges fixes (Abos)' : `${meta.icon} ${key}`,
          sub: isSub ? `${cnt} abonnement(s) actif(s)` : `${cnt} achat${cnt > 1 ? 's' : ''} ce mois-ci`,
          value: Math.round(val * 100) / 100,
          color: meta.color,
          accId: null,
          filterCat: key
        };
      });
  }

  const total = slices.reduce((s, x) => s + x.value, 0);
  const wrap = $('fundsDonutWrap');
  const legend = $('fundsDonutLegend');

  if (total <= 0) {
    wrap.innerHTML = '<div class="empty-mini">Aucune donnée sur cette vue.</div>';
    legend.innerHTML = '';
    donutFocusCtrl = null;
    return;
  }

  const r = 96;
  const C = 2 * Math.PI * r;
  const nonZero = slices.filter((s) => s.value > 0);
  const gap = nonZero.length > 1 ? 4.5 : 0;
  let offset = 0;

  const paths = nonZero.map((s) => {
    const rawLen = (s.value / total) * C;
    const drawLen = Math.max(3, rawLen - gap);
    const seg = `<circle class="donut-seg" data-slice="${s.id}" data-group="${s.group}" cx="134" cy="134" r="${r}" fill="none"
      stroke="${s.color}" stroke-width="30" stroke-linecap="butt"
      stroke-dasharray="${drawLen.toFixed(2)} ${(C - drawLen).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 134 134)"/>`;
    offset += rawLen;
    return seg;
  }).join('');

  let fuseHtml = '';
  if (mode === 'funds') {
    const liqVal = slices.filter((x) => x.group === 'liquid').reduce((a, b) => a + b.value, 0);
    const invVal = slices.filter((x) => x.group === 'invest').reduce((a, b) => a + b.value, 0);
    const liqLen = (liqVal / total) * C;
    const invLen = (invVal / total) * C;
    const liqDraw = invVal > 0 ? Math.max(3, liqLen - gap) : C;
    const invDraw = liqVal > 0 ? Math.max(3, invLen - gap) : C;

    fuseHtml = `
      <circle class="donut-fuse" data-fuse="all" cx="134" cy="134" r="${r}" fill="none"
        stroke="url(#gradGlobal)" stroke-width="35" stroke-dasharray="${C.toFixed(2)} 0" transform="rotate(-90 134 134)"/>
      ${liqVal > 0 ? `<circle class="donut-fuse" data-fuse="liquid" cx="134" cy="134" r="${r}" fill="none"
        stroke="url(#gradLiquid)" stroke-width="35" stroke-dasharray="${liqDraw.toFixed(2)} ${(C - liqDraw).toFixed(2)}"
        stroke-dashoffset="0" transform="rotate(-90 134 134)"/>` : ''}
      ${invVal > 0 ? `<circle class="donut-fuse" data-fuse="invest" cx="134" cy="134" r="${r}" fill="none"
        stroke="url(#gradInvest)" stroke-width="35" stroke-dasharray="${invDraw.toFixed(2)} ${(C - invDraw).toFixed(2)}"
        stroke-dashoffset="${(-liqLen).toFixed(2)}" transform="rotate(-90 134 134)"/>` : ''}`;
  }

  wrap.innerHTML = `
    <svg class="donut-svg" viewBox="0 0 268 268" aria-label="${esc(centerTitle)}">
      <defs>
        <linearGradient id="gradLiquid" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#06b6d4"/>
          <stop offset="100%" stop-color="#3b82f6"/>
        </linearGradient>
        <linearGradient id="gradInvest" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#10b981"/>
          <stop offset="100%" stop-color="#8b5cf6"/>
        </linearGradient>
        <linearGradient id="gradGlobal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#06b6d4"/>
          <stop offset="35%" stop-color="#3b82f6"/>
          <stop offset="70%" stop-color="#10b981"/>
          <stop offset="100%" stop-color="#8b5cf6"/>
        </linearGradient>
      </defs>
      <circle cx="134" cy="134" r="${r}" fill="none" stroke="rgba(148,163,184,0.1)" stroke-width="30"/>
      ${paths}
      ${fuseHtml}
    </svg>
    <div class="donut-center">
      <span class="donut-center-lbl" id="donutCenterLbl">${esc(centerTitle)}</span>
      <span class="donut-center-val" id="donutCenterVal">${eur(total)}</span>
      <span class="donut-center-pct" id="donutCenterPct">100 %</span>
    </div>`;

  legend.innerHTML = slices.map((s) => {
    const pct = total > 0 ? ((s.value / total) * 100) : 0;
    return `
      <div class="fund-card" data-slice="${s.id}" data-group="${s.group}">
        <div class="fund-card-top">
          <div class="fund-id">
            <span class="legend-dot" style="background:${s.color}"></span>
            <div style="min-width:0;">
              <div class="fund-name">${esc(s.name)}</div>
              <div class="fund-type">${esc(s.sub)}</div>
            </div>
          </div>
          ${s.accId ? `<button type="button" class="fund-rec-btn" data-quick-rec="${s.accId}" title="Recaler ce compte">⚖️</button>` : ''}
        </div>
        <div class="fund-card-mid">
          <span class="fund-amt">${eur(s.value)}</span>
          <span class="fund-pct" style="color:${s.color}">${pct.toFixed(1)} %</span>
        </div>
        <div class="fund-bar-track">
          <div class="fund-bar-fill" style="width:${Math.max(2, pct).toFixed(1)}%;background:${s.color}"></div>
        </div>
      </div>`;
  }).join('');

  const setFocus = (id, groupFilter = null) => {
    const valEl = $('donutCenterVal');
    const pctEl = $('donutCenterPct');
    valEl.className = 'donut-center-val';
    pctEl.style.color = '#34d399';

    wrap.querySelectorAll('.donut-fuse').forEach((el) => {
      el.classList.toggle('active', Boolean(groupFilter) && el.dataset.fuse === groupFilter);
    });

    wrap.querySelectorAll('.donut-seg').forEach((el) => {
      if (groupFilter === 'all') {
        el.classList.add('hidden-seg');
        el.classList.remove('dim');
        el.setAttribute('stroke-width', '30');
      } else if (groupFilter) {
        const match = el.dataset.group === groupFilter;
        el.classList.toggle('hidden-seg', match);
        el.classList.toggle('dim', !match);
        el.setAttribute('stroke-width', '30');
      } else {
        el.classList.remove('hidden-seg');
        const match = el.dataset.slice === id;
        el.classList.toggle('dim', Boolean(id) && !match);
        el.setAttribute('stroke-width', match ? '36' : '30');
      }
    });

    legend.querySelectorAll('.fund-card').forEach((el) => {
      const match = groupFilter === 'all' ? true : (groupFilter ? el.dataset.group === groupFilter : el.dataset.slice === id);
      el.classList.toggle('active', Boolean(id || groupFilter) && match);
    });

    if (groupFilter === 'all') {
      $('donutCenterLbl').textContent = 'Patrimoine Net Total';
      valEl.textContent = eur(total);
      valEl.classList.add('grad-all');
      pctEl.textContent = '100 % réunis';
      pctEl.style.color = '#7dd3fc';
    } else if (groupFilter) {
      const matched = slices.filter((x) => x.group === groupFilter);
      const sum = matched.reduce((a, b) => a + b.value, 0);
      $('donutCenterLbl').textContent = groupFilter === 'liquid' ? 'Trésorerie Liquide' : 'Capital qui travaille';
      valEl.textContent = eur(sum);
      valEl.classList.add(groupFilter === 'liquid' ? 'grad-liquid' : 'grad-invest');
      pctEl.textContent = `${((sum / total) * 100).toFixed(1)} %`;
      pctEl.style.color = groupFilter === 'liquid' ? '#38bdf8' : '#a78bfa';
    } else if (id) {
      const s = slices.find((x) => x.id === id);
      if (s) {
        $('donutCenterLbl').textContent = s.name;
        valEl.textContent = eur(s.value);
        pctEl.textContent = `${((s.value / total) * 100).toFixed(1)} %`;
        pctEl.style.color = s.color;
      }
    } else {
      $('donutCenterLbl').textContent = centerTitle;
      valEl.textContent = eur(total);
      pctEl.textContent = '100 %';
    }
  };

  donutFocusCtrl = { setFocus };

  wrap.querySelectorAll('.donut-seg').forEach((el) => {
    el.addEventListener('mouseenter', () => setFocus(el.dataset.slice));
    el.addEventListener('mouseleave', () => setFocus(null));
    el.addEventListener('click', () => setFocus(el.dataset.slice));
  });
  legend.querySelectorAll('.fund-card').forEach((el) => {
    el.addEventListener('mouseenter', () => setFocus(el.dataset.slice));
    el.addEventListener('mouseleave', () => setFocus(null));
    el.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-quick-rec]')) return;
      const s = slices.find((x) => x.id === el.dataset.slice);
      if (mode === 'spending' && s && s.filterCat) {
        $('expFilterCategory').value = s.filterCat;
        $('expSearch').value = '';
        state.journalPeriod = 'month';
        switchView('expenses');
        switchExpSub('journal');
        renderJournal();
        return;
      }
      setFocus(el.dataset.slice);
    });
  });
  legend.querySelectorAll('[data-quick-rec]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openReconcileModal(btn.dataset.quickRec);
    });
  });
}

// ===== CALCUL ÉCHÉANCES ABONNEMENTS (MENSUEL / 28J / ANNUEL) =====
function nextBillingDate(sub) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const p = String(sub.anchorDate || '').split('-').map(Number);

  if (sub.cycleDays === 28 && p.length === 3) {
    const cur = new Date(p[0], p[1] - 1, p[2]);
    let g = 0;
    while (cur <= today && g < 500) { cur.setDate(cur.getDate() + 28); g++; }
    return cur;
  }
  if (sub.cycleDays === 365 && p.length === 3) {
    const cur = new Date(p[0], p[1] - 1, p[2]);
    let g = 0;
    while (cur <= today && g < 50) { cur.setFullYear(cur.getFullYear() + 1); g++; }
    return cur;
  }
  const day = p.length === 3 ? p[2] : Math.max(1, Math.min(31, Number(sub.day) || 1));
  let y = today.getFullYear(), m = today.getMonth();
  let d = new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  if (d <= today) {
    m += 1;
    if (m > 11) { m = 0; y += 1; }
    d = new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  }
  return d;
}

function getUpcomingSubs() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return (state.data?.subscriptions || [])
    .filter((s) => s.active)
    .map((s) => {
      const dt = nextBillingDate(s);
      const diff = Math.round((dt - today) / 86400000);
      return { ...s, nextDate: dt, daysLeft: diff, debitAmount: Number(s.amount || s.monthly || 0) };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

function cycleLabel(days) {
  if (days === 28) return 'Tous les 28 jours';
  if (days === 365) return 'Annuel';
  return 'Mensuel';
}

function renderCockpitBottom() {
  const upcoming = getUpcomingSubs().slice(0, 2);
  const pendingIncs = (state.data?.incomes || []).filter((i) => !i.received).slice(0, 2);
  const futureRows = [
    ...pendingIncs.map((inc) => `
      <div class="mini-row is-inc is-future">
        <div class="mini-row-left">
          <b>💰 ${esc(inc.label)}</b>
          <span class="muted">⏳ ${esc(inc.status)} • ${esc(fmtAccLabel(inc.account))}</span>
        </div>
        <div class="mini-row-right">
          <b class="tx-amount pos">+${eur(inc.amount)}</b>
        </div>
      </div>`),
    ...upcoming.map((s) => {
      const dStr = s.nextDate.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      return `
        <div class="mini-row is-sub is-future">
          <div class="mini-row-left">
            <b>🔄 ${esc(s.name)}</b>
            <span class="muted">${esc(fmtAccLabel(s.account))} • le ${dStr} (${cycleLabel(s.cycleDays)})</span>
          </div>
          <div class="mini-row-right">
            <span class="due-chip ${s.daysLeft <= 7 ? 'soon' : ''}">J-${s.daysLeft}</span>
            <b class="tx-amount sub-amt">-${eur(s.debitAmount)}</b>
          </div>
        </div>`;
    })
  ];
  $('nextBillHighlight').innerHTML = futureRows.length
    ? futureRows.join('')
    : '<div class="empty-mini" style="padding:10px;">Aucune opération à venir.</div>';

  // 4 dernières opérations réelles (sans simulations)
  const feed = [];
  (state.data?.expenses || []).filter((e) => e.confirmed).forEach((e) => {
    feed.push({ date: e.date, kind: 'exp', title: `${catInfo(e.category).icon} ${e.label}`, meta: `${e.date} • ${fmtAccLabel(e.account)}`, amount: -e.amount });
  });
  buildPaidSubsRange(state.data?.subscriptions, -1, 0).forEach((s) => {
    feed.push({ date: s.date, kind: 'sub', title: `🔄 ${s.label}`, meta: `${s.date} • ${fmtAccLabel(s.account)} • Charge fixe`, amount: -s.amount });
  });
  (state.data?.incomes || []).filter((i) => i.received).forEach((i) => {
    feed.push({ date: i.date, kind: 'inc', title: `💰 ${i.label}`, meta: `${i.date} • ${fmtAccLabel(i.account)} • Revenu`, amount: i.amount });
  });
  (state.data?.transfers || []).forEach((t) => {
    feed.push({ date: t.date, kind: 'tr', title: `🔄 ${fmtAccLabel(t.from)} → ${fmtAccLabel(t.to)}`, meta: `${t.date} • Virement`, amount: t.amount });
  });

  feed.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const top = feed.slice(0, 4);
  $('recentTxList').innerHTML = top.length
    ? top.map((item) => {
        const rowCls = item.kind === 'sub' ? 'is-sub' : item.kind === 'inc' ? 'is-inc' : item.kind === 'tr' ? 'is-tr' : 'is-exp';
        const amtCls = item.kind === 'sub' ? 'sub-amt' : item.kind === 'inc' ? 'pos' : item.kind === 'tr' ? 'tr-amt' : 'neg';
        const sign = item.kind === 'inc' ? '+' : item.kind === 'tr' ? '' : '-';
        return `
          <div class="mini-row ${rowCls}">
            <div class="mini-row-left">
              <b>${esc(item.title)}</b>
              <span class="muted">${esc(item.meta)}</span>
            </div>
            <div class="mini-row-right">
              <b class="tx-amount ${amtCls}">${sign}${eur(Math.abs(item.amount))}</b>
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-mini">Aucune opération enregistrée.</div>';
}

// ===== VUE 2 : DÉPENSES & ABONNEMENTS (3 SOUS-VUES) =====
function buildSubOccurrencesForMonth(subs, year, month) {
  const items = [];
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);
  const daysInMonth = monthEnd.getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  const todayStr = todayIso();

  (subs || []).filter((s) => s.active).forEach((s) => {
    const debitAmt = Number(s.amount || s.monthly || 0);
    const pushOcc = (dayNum) => {
      const iso = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
      items.push({
        id: `AUTO-${s.id}-${iso}`,
        subId: s.id,
        date: iso,
        day: dayNum,
        label: s.name,
        category: s.category || 'Autre',
        amount: debitAmt,
        account: s.account || 'BoursoBank',
        cycleDays: s.cycleDays || 30,
        isSub: true,
        confirmed: true,
        paid: iso <= todayStr
      });
    };

    const p = String(s.anchorDate || '').split('-').map(Number);
    if (s.cycleDays === 28 && p.length === 3) {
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
    if (s.cycleDays === 365 && p.length === 3) {
      if (p[1] - 1 === month) pushOcc(Math.min(p[2], daysInMonth));
      return;
    }
    const day = p.length === 3 ? p[2] : Math.max(1, Math.min(31, Number(s.day) || 1));
    pushOcc(Math.min(day, daysInMonth));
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

function renderExpensesSection() {
  const activeCount = (state.data?.subscriptions || []).filter((s) => s.active).length;
  $('subTabCount').textContent = String(activeCount);
  renderCalendarAndAnalysis();
  renderJournal();
  renderSubscriptionsTab();
}

// SOUS-VUE 2A : CALENDRIER + PANNEAU D'ANALYSE CONTEXTUEL
function renderCalendarAndAnalysis() {
  const y = state.calYear;
  const m = state.calMonth;
  const monthPrefix = `${y}-${String(m + 1).padStart(2, '0')}`;
  const monthDate = new Date(y, m, 1);
  const monthLbl = monthDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  $('calMonthLbl').textContent = monthLbl;

  const exps = (state.data?.expenses || []).filter((e) => e.confirmed && String(e.date || '').startsWith(monthPrefix));
  const incs = (state.data?.incomes || []).filter((i) => String(i.date || '').startsWith(monthPrefix));
  const subOccs = buildSubOccurrencesForMonth(state.data?.subscriptions, y, m);

  const byDay = new Map();
  const ensureDay = (d) => {
    if (!byDay.has(d)) byDay.set(d, { purchaseAmt: 0, purchases: [], paidSubAmt: 0, dueSubAmt: 0, subs: [], incAmt: 0, pendingIncAmt: 0, incomes: [] });
    return byDay.get(d);
  };

  let totalIncomes = 0;
  let totalPurchases = 0;
  let totalPaidSubs = 0;
  incs.forEach((inc) => {
    const day = Number(String(inc.date).slice(8, 10));
    if (!day) return;
    const entry = ensureDay(day);
    entry.incomes.push(inc);
    if (inc.received) { entry.incAmt += inc.amount; totalIncomes += inc.amount; }
    else { entry.pendingIncAmt += inc.amount; }
  });
  exps.forEach((e) => {
    const day = Number(String(e.date).slice(8, 10));
    if (!day) return;
    const entry = ensureDay(day);
    entry.purchaseAmt += e.amount;
    entry.purchases.push(e);
    totalPurchases += e.amount;
  });
  subOccs.forEach((sub) => {
    const entry = ensureDay(sub.day);
    entry.subs.push(sub);
    if (sub.paid) { entry.paidSubAmt += sub.amount; totalPaidSubs += sub.amount; }
    else { entry.dueSubAmt += sub.amount; }
  });

  const totalOutflow = totalPurchases + totalPaidSubs;
  const netMonth = Math.round((totalIncomes - totalOutflow) * 100) / 100;
  $('calSumIncomes').textContent = totalIncomes > 0 ? `+${eur(totalIncomes)}` : '0,00 €';
  $('calSumPurchases').textContent = totalPurchases > 0 ? `-${eur(totalPurchases)}` : '0,00 €';
  $('calSumSubs').textContent = totalPaidSubs > 0 ? `-${eur(totalPaidSubs)}` : '0,00 €';
  const netEl = $('calSumNet');
  netEl.textContent = `${netMonth > 0 ? '+' : ''}${eur(netMonth)}`;
  netEl.style.color = netMonth > 0 ? '#34d399' : (netMonth < 0 ? '#f87171' : 'var(--text)');

  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const todayStr = todayIso();

  let html = '';
  for (let i = 0; i < firstDow; i++) html += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    const info = byDay.get(d);
    const incAmt = info ? info.incAmt : 0;
    const pendIncAmt = info ? info.pendingIncAmt : 0;
    const purchAmt = info ? info.purchaseAmt : 0;
    const paidSubAmt = info ? info.paidSubAmt : 0;
    const dueSubAmt = info ? info.dueSubAmt : 0;
    const totalCount = info ? (info.purchases.length + info.incomes.length + info.subs.filter((s) => s.paid).length) : 0;
    const dayOut = Math.round((purchAmt + paidSubAmt) * 100) / 100;
    const heat = dayOut >= 25 ? 'heat-3' : dayOut >= 10 ? 'heat-2' : dayOut > 0 ? 'heat-1' : '';
    const hasOut = dayOut > 0;
    let toneCls = '';
    if (incAmt > 0 && hasOut) toneCls = 'mix-inc-out';
    else if (paidSubAmt > 0 && purchAmt > 0) toneCls = 'mix-sub-exp';
    else if (incAmt > 0) toneCls = 'has-inc-paid';
    else if (paidSubAmt > 0) toneCls = 'has-sub-paid';
    else if (heat) toneCls = heat;
    else if (pendIncAmt > 0) toneCls = 'has-inc-pending';
    else if (dueSubAmt > 0) toneCls = 'has-sub-due';

    const outPillCls = paidSubAmt > 0 && purchAmt > 0
      ? `is-mix ${heat}`
      : (paidSubAmt > 0 ? 'is-sub' : `is-exp ${heat}`);

    html += `
      <button type="button" class="cal-cell ${toneCls} ${iso === todayStr ? 'today' : ''} ${iso === state.selectedDay ? 'selected' : ''}"
        data-cal-day="${iso}">
        <div class="cal-top">
          <span class="cal-day-num">${d}</span>
          <span class="cal-badges">${totalCount > 1 ? `<span class="cal-count">×${totalCount}</span>` : ''}</span>
        </div>
        <div class="cal-pills">
          ${incAmt > 0 ? `<div class="cal-pill is-inc">+${fmtCompactEur(incAmt)}</div>` : ''}
          ${incAmt === 0 && pendIncAmt > 0 ? `<div class="cal-pill is-inc pending">⏳ +${fmtCompactEur(pendIncAmt)}</div>` : ''}
          ${dayOut > 0 ? `<div class="cal-pill ${outPillCls}">${paidSubAmt > 0 ? '🔄 ' : ''}-${fmtCompactEur(dayOut)}</div>` : ''}
          ${dayOut === 0 && dueSubAmt > 0 ? `<div class="cal-pill is-sub pending">⏳ -${fmtCompactEur(dueSubAmt)}</div>` : ''}
        </div>
      </button>`;
  }
  $('calGrid').innerHTML = html;

  // Panneau contextuel de droite (Détail du jour OU Analyse du mois)
  const sideTitle = $('calSideTitle');
  const sideSub = $('calSideSub');
  const sideActs = $('calSideActions');
  const sideBody = $('calSideBody');

  if (state.selectedDay && state.selectedDay.startsWith(monthPrefix)) {
    const dayNum = Number(state.selectedDay.slice(8, 10));
    const info = byDay.get(dayNum);
    const dayIncs = info ? info.incomes : [];
    const daySubs = info ? info.subs : [];
    const dayPurch = info ? info.purchases : [];
    const dayIn = info ? info.incAmt : 0;
    const dayPurchAmt = info ? info.purchaseAmt : 0;
    const daySubAmt = info ? info.paidSubAmt : 0;
    const dayOut = Math.round((dayPurchAmt + daySubAmt) * 100) / 100;

    sideTitle.textContent = `📅 ${fmtDayHuman(state.selectedDay)}`;
    const parts = [];
    if (dayIn > 0) parts.push(`Entrées : +${eur(dayIn)}`);
    if (dayOut > 0) {
      const detail = dayPurchAmt > 0 && daySubAmt > 0 ? ` (Achats -${eur(dayPurchAmt)} • Fixes -${eur(daySubAmt)})` : '';
      parts.push(`Sorties : -${eur(dayOut)}${detail}`);
    }
    sideSub.textContent = parts.length ? parts.join(' • ') : 'Aucune opération enregistrée ce jour';
    sideActs.innerHTML = `
      <button type="button" class="btn-emerald btn-sm" id="btnSideAddInc">+ Revenu</button>
      <button type="button" class="btn-primary btn-sm" id="btnSideAddDay">+ Dépense</button>
      <button type="button" class="btn-secondary btn-sm" id="btnSideReset">✕</button>`;

    const rowsHtml = [
      ...dayIncs.map((inc) => `
        <div class="mini-row is-inc">
          <div class="mini-row-left">
            <b>💰 ${esc(inc.label)}</b>
            <span class="muted">${inc.received ? '🟢 Encaissé' : '⏳ ' + esc(inc.status)} • ${esc(fmtAccLabel(inc.account))}</span>
          </div>
          <div class="mini-row-right">
            <b class="tx-amount ${inc.received ? 'pos' : 'sim'}">+${eur(inc.amount)}</b>
            ${inc.received ? '' : `<button type="button" class="btn-emerald btn-sm" data-inc-id="${esc(inc.id)}" data-next="Encaissé" title="Encaisser">🟢</button>`}
            <button type="button" class="btn-secondary btn-sm" data-edit-inc="${esc(inc.id)}">✏️</button>
            <button type="button" class="btn-danger btn-sm" data-del-inc="${esc(inc.id)}">🗑️</button>
          </div>
        </div>`),
      ...daySubs.map((item) => `
        <div class="mini-row is-sub">
          <div class="mini-row-left">
            <b>🔄 ${esc(item.label)}</b>
            <span class="muted">${item.paid ? 'Abonnement prélevé • Auto' : '⏳ Prélèvement à venir'} • ${esc(fmtAccLabel(item.account))}</span>
          </div>
          <div class="mini-row-right">
            <b class="tx-amount sub-amt">-${eur(item.amount)}</b>
          </div>
        </div>`),
      ...dayPurch.map((item) => `
        <div class="mini-row is-exp">
          <div class="mini-row-left">
            <b>${catInfo(item.category).icon} ${esc(item.label)}</b>
            <span class="muted">${esc(item.category)} • ${esc(fmtAccLabel(item.account))}</span>
          </div>
          <div class="mini-row-right">
            <b class="tx-amount neg">-${eur(item.amount)}</b>
            <button type="button" class="btn-secondary btn-sm" data-edit-exp="${esc(item.id)}">✏️</button>
            <button type="button" class="btn-danger btn-sm" data-del-exp="${esc(item.id)}">🗑️</button>
          </div>
        </div>`)
    ].join('');

    sideBody.innerHTML = rowsHtml
      ? `<div class="mini-list">${rowsHtml}</div>`
      : '<div class="empty-mini">Rien ce jour-là — utilise « + Revenu » ou « + Dépense » pour noter une opération à cette date.</div>';
  } else {
    sideTitle.textContent = `📊 Analyse — ${monthLbl}`;
    sideSub.textContent = 'Clique sur une date à gauche pour inspecter ou ajouter sur un jour précis';
    sideActs.innerHTML = '';

    // Pipeline revenus en attente (tous mois confondus, pour ne jamais oublier d'encaisser!)
    const pendingIncs = (state.data?.incomes || []).filter((i) => !i.received);
    const pendingHtml = pendingIncs.length
      ? `<div class="mini-section-title">⏳ Revenus en attente d'encaissement</div>
         <div class="mini-list" style="margin-bottom:14px;">${pendingIncs.map((inc) => `
          <div class="mini-row is-inc">
            <div class="mini-row-left">
              <b>💰 ${esc(inc.label)}</b>
              <span class="muted">${esc(inc.date)} • ${esc(fmtAccLabel(inc.account))} • ${esc(inc.status)}</span>
            </div>
            <div class="mini-row-right">
              <b class="tx-amount sim">+${eur(inc.amount)}</b>
              <button type="button" class="btn-emerald btn-sm" data-inc-id="${esc(inc.id)}" data-next="Encaissé">🟢 Encaisser</button>
            </div>
          </div>`).join('')}</div>`
      : '';

    const cats = new Map();
    exps.forEach((e) => cats.set(e.category || 'Autre', (cats.get(e.category || 'Autre') || 0) + e.amount));
    if (totalPaidSubs > 0) cats.set('__SUBS__', totalPaidSubs);
    const sortedCats = Array.from(cats.entries()).sort((a, b) => b[1] - a[1]);

    const catHtml = sortedCats.length
      ? `<div class="mini-section-title">Répartition des sorties du mois</div>
         <div class="cat-bar-list">${sortedCats.map(([key, val]) => {
          const isSub = key === '__SUBS__';
          const meta = isSub ? { icon: '🔄', color: '#8b5cf6' } : catInfo(key);
          const pct = totalOutflow > 0 ? Math.round((val / totalOutflow) * 100) : 0;
          return `
            <div class="cat-bar-item" data-jump-cat="${esc(key)}">
              <div class="cat-bar-top">
                <span>${meta.icon} <b>${esc(isSub ? 'Charges fixes (Abos)' : key)}</b></span>
                <span><b>-${eur(val)}</b> <span class="muted">(${pct}%)</span></span>
              </div>
              <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%;background:${meta.color}"></div></div>
            </div>`;
        }).join('')}</div>`
      : '<div class="empty-mini">Aucune sortie enregistrée ce mois-ci.</div>';

    const top3 = [...exps].sort((a, b) => b.amount - a.amount).slice(0, 3);
    const topHtml = top3.length
      ? `<div class="mini-section-title" style="margin-top:16px;">Top achats du mois</div>
         <div class="mini-list">${top3.map((e) => `
          <div class="mini-row is-exp">
            <div class="mini-row-left">
              <b>${catInfo(e.category).icon} ${esc(e.label)}</b>
              <span class="muted">${esc(e.date)} • ${esc(fmtAccLabel(e.account))}</span>
            </div>
            <div class="mini-row-right"><b class="tx-amount neg">-${eur(e.amount)}</b></div>
          </div>`).join('')}</div>`
      : '';

    sideBody.innerHTML = pendingHtml + catHtml + topHtml;
  }
}

// SOUS-VUE 2B : JOURNAL COMPLET UNIFIÉ (REVENUS + DÉPENSES + ABOS)
function renderJournal() {
  document.querySelectorAll('[data-j-period]').forEach((b) => {
    b.classList.toggle('active', b.dataset.jPeriod === state.journalPeriod);
  });

  const q = ($('expSearch').value || '').trim().toLowerCase();
  const catFilter = $('expFilterCategory').value;
  const accFilter = $('expFilterAccount').value;
  const now = new Date();
  const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const curYear = String(now.getFullYear());

  const paidSubs = state.journalPeriod === 'month'
    ? buildSubOccurrencesForMonth(state.data?.subscriptions, now.getFullYear(), now.getMonth()).filter((s) => s.paid)
    : buildPaidSubsRange(state.data?.subscriptions, -5, 0);

  const incomeRows = (state.data?.incomes || []).map((inc) => ({
    ...inc,
    isIncome: true
  }));

  const combined = [
    ...incomeRows,
    ...(state.data?.expenses || []).filter((e) => e.confirmed),
    ...paidSubs
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const list = combined.filter((e) => {
    if (state.journalPeriod === 'month' && !String(e.date || '').startsWith(curMonth)) return false;
    if (state.journalPeriod === 'year' && !String(e.date || '').startsWith(curYear)) return false;
    if (accFilter !== 'ALL' && e.account !== accFilter) return false;
    if (catFilter === '__INCOMES__' && !e.isIncome) return false;
    if (catFilter === '__EXPENSES__' && (e.isIncome || e.isSub)) return false;
    if (catFilter === '__SUBS__' && !e.isSub) return false;
    if (catFilter !== 'ALL' && !catFilter.startsWith('__') && (e.isIncome || e.isSub || e.category !== catFilter)) return false;
    if (!q) return true;
    return `${e.label} ${e.category} ${e.source || ''} ${fmtAccLabel(e.account)} ${e.date}`.toLowerCase().includes(q);
  });

  const sumIn = list.filter((x) => x.isIncome && x.received).reduce((s, x) => s + x.amount, 0);
  const sumOut = list.filter((x) => !x.isIncome).reduce((s, x) => s + x.amount, 0);
  const net = Math.round((sumIn - sumOut) * 100) / 100;
  $('journalSubLbl').textContent = `${list.length} opération(s) • Entrées : +${eur(sumIn)} • Sorties : -${eur(sumOut)} • Net : ${net > 0 ? '+' : ''}${eur(net)}`;

  const sliced = list.slice(0, state.journalLimit);
  $('journalTableBody').innerHTML = sliced.length
    ? sliced.map((e) => {
        if (e.isIncome) {
          return `
            <tr class="row-inc">
              <td class="col-date">${esc(e.date)}</td>
              <td><b>${esc(e.label)}</b>${e.source ? `<div class="muted" style="font-size:11.5px;">${esc(e.source)}</div>` : ''}</td>
              <td><span class="cat-pill" style="border-color:#10b98166;color:#34d399;">${e.received ? '💰 Revenu encaissé' : '⏳ ' + esc(e.status)}</span></td>
              <td class="muted">${esc(fmtAccLabel(e.account))}</td>
              <td style="text-align:right;"><b class="tx-amount ${e.received ? 'pos' : 'sim'}">+${eur(e.amount)}</b></td>
              <td style="text-align:right;">
                <div class="table-actions">
                  ${e.received
                    ? `<button type="button" class="btn-secondary btn-sm" data-inc-id="${esc(e.id)}" data-next="En attente" title="Repasser en attente">⏳</button>`
                    : `<button type="button" class="btn-emerald btn-sm" data-inc-id="${esc(e.id)}" data-next="Encaissé" title="Encaisser sur compte">🟢</button>`}
                  <button type="button" class="btn-secondary btn-sm" data-edit-inc="${esc(e.id)}" title="Modifier">✏️</button>
                  <button type="button" class="btn-danger btn-sm" data-del-inc="${esc(e.id)}" title="Supprimer">🗑️</button>
                </div>
              </td>
            </tr>`;
        }
        const meta = e.isSub ? { icon: '🔄', color: '#8b5cf6' } : catInfo(e.category);
        return `
          <tr class="${e.isSub ? 'row-sub' : 'row-exp'}">
            <td class="col-date">${esc(e.date)}</td>
            <td><b>${esc(e.label)}</b></td>
            <td><span class="cat-pill" style="border-color:${meta.color}55;color:${meta.color};">${meta.icon} ${esc(e.isSub ? 'Charge fixe' : e.category)}</span></td>
            <td class="muted">${esc(fmtAccLabel(e.account))}</td>
            <td style="text-align:right;"><b class="tx-amount ${e.isSub ? 'sub-amt' : 'neg'}">-${eur(e.amount)}</b></td>
            <td style="text-align:right;">
              ${e.isSub
                ? '<span class="muted" style="font-size:11px;">Auto</span>'
                : `<div class="table-actions">
                    <button type="button" class="btn-secondary btn-sm" data-edit-exp="${esc(e.id)}" title="Modifier">✏️</button>
                    <button type="button" class="btn-danger btn-sm" data-del-exp="${esc(e.id)}" title="Supprimer">🗑️</button>
                   </div>`}
            </td>
          </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="empty-mini">Aucune opération sur ces filtres.</td></tr>';

  $('journalLoadMore').innerHTML = list.length > state.journalLimit
    ? `<button type="button" class="btn-secondary btn-sm" id="btnLoadMoreJournal">Afficher plus (${sliced.length} / ${list.length})</button>`
    : '';
}

// SOUS-VUE 2C : ABONNEMENTS UNIFIÉS (TRIÉS PAR ÉCHÉANCE)
function renderSubscriptionsTab() {
  const subs = state.data?.subscriptions || [];
  const upcoming = getUpcomingSubs();
  const k = state.data?.kpis || {};
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  $('subsKpiMonth').textContent = eur(k.abosMois);
  $('subsKpiActiveCount').textContent = `${upcoming.length} actif(s) • ${subs.length - upcoming.length} en pause`;
  $('subsKpiYear').textContent = eur(k.abosAn);

  if (upcoming.length) {
    const first = upcoming[0];
    const dStr = first.nextDate.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
    $('subsKpiNext').textContent = `${first.name} (${eur(first.debitAmount)})`;
    $('subsKpiNextSub').textContent = `${dStr} • J-${first.daysLeft} • ${fmtAccLabel(first.account)}`;
  } else {
    $('subsKpiNext').textContent = '—';
    $('subsKpiNextSub').textContent = 'Aucun prélèvement prévu';
  }

  // Tri unifié : actifs du plus proche au plus lointain, puis suspendus en bas
  const enriched = subs.map((s) => {
    const dt = s.active ? nextBillingDate(s) : null;
    const daysLeft = dt ? Math.round((dt - today) / 86400000) : 9999;
    return { ...s, nextDate: dt, daysLeft, debitAmt: Number(s.amount || s.monthly || 0) };
  }).sort((a, b) => (a.active === b.active ? a.daysLeft - b.daysLeft : (a.active ? -1 : 1)));

  $('subsList').innerHTML = enriched.length
    ? enriched.map((s) => {
        const nextStr = s.nextDate
          ? s.nextDate.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
          : 'En pause';
        const soon = s.active && s.daysLeft <= 7;
        return `
          <div class="sub-card ${s.active ? (soon ? 'is-soon' : '') : 'paused'}">
            <div class="sub-head">
              <div>
                <strong style="font-size:15px;">${catInfo(s.category).icon} ${esc(s.name)}</strong>
                <div class="muted">${esc(fmtAccLabel(s.account))} • ${cycleLabel(s.cycleDays)}</div>
              </div>
              <div style="display:flex;gap:5px;align-items:center;">
                ${s.active ? `<span class="due-chip ${soon ? 'soon' : ''}">J-${s.daysLeft}</span>` : ''}
                <button class="btn-sm ${s.active ? 'btn-emerald' : 'btn-secondary'}" data-toggle-sub="${esc(s.id)}" data-active="${s.active ? '1' : '0'}">
                  ${s.active ? '🟢 Actif' : '⏸️ Pause'}
                </button>
                <button class="btn-secondary btn-sm" data-edit-sub="${esc(s.id)}" title="Modifier">✏️</button>
                <button class="btn-danger btn-sm" data-del-sub="${esc(s.id)}" title="Supprimer">🗑️</button>
              </div>
            </div>
            <div class="sub-card-foot">
              <div class="sub-price">${eur(s.debitAmt)} <span class="muted">${s.cycleDays === 28 ? '/ 28j' : (s.cycleDays === 365 ? '/ an' : '/ mois')}</span></div>
              <div style="text-align:right;">
                <div style="font-size:12.5px;font-weight:700;">${s.active ? '📅 ' + nextStr : '⏸️ Suspendu'}</div>
                <div class="muted">${eur(s.yearly)} / an</div>
              </div>
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-mini">Aucun abonnement.</div>';
}

// ===== PATRIMOINE & VIREMENTS =====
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

  let bal = startBal, invested = startBal;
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
  const opts = accounts.map((a) => `<option value="${esc(a.name)}">${esc(fmtAccLabel(a.name))} (${eur(a.balance)})</option>`).join('');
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
          <span class="tx-title">${esc(fmtAccLabel(t.from))} → ${esc(fmtAccLabel(t.to))}</span>
          <div class="tx-meta"><span>📅 ${esc(t.date)}</span><span>📝 ${esc(t.note)}</span><span>🟢 ${esc(t.status)}</span></div>
        </div>
        <div class="tx-right">
          <span class="tx-amount tr-amt">${eur(t.amount)}</span>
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
    box.innerHTML = `Disponible max sur <b>${esc(fmtAccLabel(fromAcc.name))}</b> : <b>${eur(fromAcc.available)}</b> (seuil min. ${eur(fromAcc.minThreshold)}).`;
    return;
  }
  const newFrom = fromAcc.balance - amt;
  const newTo = toAcc.balance + amt;
  const ok = newFrom >= fromAcc.minThreshold;
  box.className = 'sim-preview ' + (ok ? 'ok' : 'err');
  box.innerHTML = `${ok ? '🟢 Virement autorisé (seuils respectés)' : '🔴 Attention : seuil minimum dépassé !'}<br>
    ${esc(fmtAccLabel(fromAcc.name))} : ${eur(fromAcc.balance)} → <b>${eur(newFrom)}</b><br>
    ${esc(fmtAccLabel(toAcc.name))} : ${eur(toAcc.balance)} → <b>${eur(newTo)}</b>`;
}

// ===== MODALS HELPERS =====
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

function openReconcileModal(presetAccId = null) {
  const accounts = state.data?.accounts || [];
  $('recAccount').innerHTML = accounts.map((a) => `<option value="${esc(a.id)}">${esc(fmtAccLabel(a.name))} (actuel : ${eur(a.balance)})</option>`).join('');
  const chosen = accounts.find((a) => a.id === presetAccId) || accounts[0];
  if (chosen) {
    $('recAccount').value = chosen.id;
    $('recBalance').value = chosen.balance;
  }
  openModal('reconcileModal');
}

function openExpModal(presetDateOrItem) {
  if (presetDateOrItem && typeof presetDateOrItem === 'object') {
    const e = presetDateOrItem;
    $('expModalTitle').textContent = '✏️ Modifier la dépense';
    $('expEditId').value = e.id;
    $('expDate').value = e.date || todayIso();
    $('expAmount').value = e.amount;
    $('expLabel').value = e.label;
    $('expCategory').value = CAT_META[e.category] ? e.category : 'Autre';
    $('expAccount').value = e.account;
  } else {
    $('expModalTitle').textContent = '💸 Nouvelle dépense';
    $('expEditId').value = '';
    $('expDate').value = typeof presetDateOrItem === 'string' && presetDateOrItem ? presetDateOrItem : todayIso();
    $('expAmount').value = '';
    $('expLabel').value = '';
  }
  openModal('expenseModal');
}

function openIncModal(presetDateOrItem = null) {
  if (presetDateOrItem && typeof presetDateOrItem === 'object') {
    const item = presetDateOrItem;
    $('incModalTitle').textContent = '✏️ Modifier le revenu';
    $('incEditId').value = item.id;
    $('incSection').value = item.section || 'annexe';
    $('incDate').value = item.date || todayIso();
    $('incAmount').value = item.amount;
    $('incLabel').value = item.label;
    $('incAccount').value = item.account || 'BoursoBank';
    $('incStatus').value = item.received ? 'Encaissé' : (item.status || 'En attente');
    $('incSource').value = item.source || '';
  } else {
    $('incModalTitle').textContent = '💰 Nouveau revenu / aide';
    $('incEditId').value = '';
    $('incDate').value = typeof presetDateOrItem === 'string' && presetDateOrItem ? presetDateOrItem : todayIso();
    $('incAmount').value = '';
    $('incLabel').value = '';
    $('incSource').value = '';
  }
  openModal('incomeModal');
}

function openSubModal(sub = null) {
  if (sub) {
    $('subModalTitle').textContent = "✏️ Modifier l'abonnement";
    $('subEditId').value = sub.id;
    $('subName').value = sub.name;
    $('subMonthly').value = Number(sub.amount || sub.monthly || 0);
    $('subCycle').value = String(sub.cycleDays === 28 ? 28 : (sub.cycleDays === 365 ? 365 : 30));
    $('subAccount').value = sub.account || 'BoursoBank';
    $('subAnchorDate').value = sub.anchorDate || todayIso();
    $('subCategory').value = CAT_META[sub.category] ? sub.category : 'Tech & Outils';
  } else {
    $('subModalTitle').textContent = '🔄 Nouvel abonnement';
    $('subEditId').value = '';
    $('subName').value = '';
    $('subMonthly').value = '';
    $('subCycle').value = '30';
    $('subAnchorDate').value = todayIso();
    $('subCategory').value = 'Sport & Santé';
  }
  openModal('subModal');
}

function exportCsv() {
  const d = state.data;
  if (!d) return showToast('Aucune donnée à exporter.', 'err');
  const rows = [['Type', 'Date', 'Libelle', 'Categorie', 'Compte', 'Montant_EUR', 'Statut']];
  (d.expenses || []).filter((e) => e.confirmed).forEach((e) => rows.push(['Depense', e.date, e.label, e.category, fmtAccLabel(e.account), (-e.amount).toFixed(2), e.status]));
  (d.incomes || []).forEach((i) => rows.push(['Revenu', i.date, i.label, i.category, fmtAccLabel(i.account), i.amount.toFixed(2), i.status]));
  (d.transfers || []).forEach((t) => rows.push(['Virement', t.date, `${fmtAccLabel(t.from)} -> ${fmtAccLabel(t.to)}`, t.note, fmtAccLabel(t.from), t.amount.toFixed(2), t.status]));
  const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `finance-pascal-${todayIso()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('📥 Export CSV téléchargé', 'ok');
}

async function deleteExpenseById(id) {
  if (!confirm('Supprimer cette dépense ?')) return;
  try {
    await apiPost({ action: 'delete_expense', id });
    showToast('🗑️ Dépense supprimée', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); }
}

// ===== EVENTS =====
$('navTabs').addEventListener('click', (e) => { const b = e.target.closest('.nav-tab'); if (b) switchView(b.dataset.view); });
$('mobileNavTabs').addEventListener('click', (e) => { const b = e.target.closest('.nav-tab'); if (b) switchView(b.dataset.view); });
$('expSubTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-exp-sub]'); if (b) switchExpSub(b.dataset.expSub); });

$('btnQuickOp').addEventListener('click', () => openModal('quickOpModal'));
$('btnQuickOpMob').addEventListener('click', () => openModal('quickOpModal'));
$('chooseExp').addEventListener('click', () => { closeModal('quickOpModal'); openExpModal(state.selectedDay); });
$('chooseInc').addEventListener('click', () => { closeModal('quickOpModal'); openIncModal(state.selectedDay); });
$('chooseSub').addEventListener('click', () => { closeModal('quickOpModal'); openSubModal(); });

$('btnCockpitReconcile').addEventListener('click', () => openReconcileModal());
$('btnAddSub2').addEventListener('click', () => openSubModal());
$('btnGoExpenses').addEventListener('click', () => { switchView('expenses'); switchExpSub('journal'); });
$('btnGoSubs').addEventListener('click', () => { switchView('expenses'); switchExpSub('subs'); });
$('btnExportCsv').addEventListener('click', exportCsv);

const openSettings = () => {
  $('cfgUrl').value = DEFAULT_API_URL || getApiUrl();
  $('cfgToken').value = getApiToken();
  openModal('settingsModal');
};
$('btnRefresh').addEventListener('click', () => loadAll(false));
$('btnRefreshMob').addEventListener('click', () => loadAll(false));
$('btnSettings').addEventListener('click', openSettings);
$('btnSettingsMob').addEventListener('click', openSettings);

// KPI Hover -> Fusion des arcs du Grand Donut
document.querySelectorAll('.hero-card[data-kpi-group]').forEach((card) => {
  card.addEventListener('mouseenter', () => {
    if (state.donutMode !== 'funds' || !donutFocusCtrl) return;
    donutFocusCtrl.setFocus(null, card.dataset.kpiGroup);
  });
  card.addEventListener('mouseleave', () => {
    if (donutFocusCtrl) donutFocusCtrl.setFocus(null, null);
  });
});

$('donutModeSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('[data-donut-mode]');
  if (!b) return;
  state.donutMode = b.dataset.donutMode;
  renderGrandDonut();
});

// Calendrier + panneau contextuel
$('calPrev').addEventListener('click', () => {
  state.calMonth -= 1;
  if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
  state.selectedDay = null;
  renderCalendarAndAnalysis();
});
$('calNext').addEventListener('click', () => {
  state.calMonth += 1;
  if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
  state.selectedDay = null;
  renderCalendarAndAnalysis();
});
$('calToday').addEventListener('click', () => {
  const n = new Date();
  state.calYear = n.getFullYear();
  state.calMonth = n.getMonth();
  state.selectedDay = null;
  renderCalendarAndAnalysis();
});
$('calGrid').addEventListener('click', (e) => {
  const cell = e.target.closest('[data-cal-day]');
  if (!cell) return;
  const iso = cell.dataset.calDay;
  state.selectedDay = state.selectedDay === iso ? null : iso;
  renderCalendarAndAnalysis();
});

async function handleUnifiedOpsClick(e) {
  const edExp = e.target.closest('[data-edit-exp]');
  if (edExp) {
    const item = (state.data?.expenses || []).find((x) => x.id === edExp.dataset.editExp);
    if (item) openExpModal(item);
    return true;
  }
  const delExp = e.target.closest('[data-del-exp]');
  if (delExp) { await deleteExpenseById(delExp.dataset.delExp); return true; }

  const edInc = e.target.closest('[data-edit-inc]');
  if (edInc) {
    const item = (state.data?.incomes || []).find((x) => x.id === edInc.dataset.editInc);
    if (item) openIncModal(item);
    return true;
  }
  const incBtn = e.target.closest('[data-inc-id]');
  if (incBtn) {
    incBtn.disabled = true;
    try {
      await apiPost({ action: 'update_income_status', id: incBtn.dataset.incId, status: incBtn.dataset.next });
      showToast('✅ Statut du revenu mis à jour', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); incBtn.disabled = false; }
    return true;
  }
  const delInc = e.target.closest('[data-del-inc]');
  if (delInc && confirm('Supprimer ce revenu ?')) {
    delInc.disabled = true;
    try {
      await apiPost({ action: 'delete_income', id: delInc.dataset.delInc });
      showToast('🗑️ Revenu supprimé', 'ok');
      await loadAll(true);
    } catch (err) { showToast('❌ ' + err.message, 'err'); delInc.disabled = false; }
    return true;
  }
  return false;
}

$('calSidePanel').addEventListener('click', async (e) => {
  if (e.target.closest('#btnSideAddDay')) { openExpModal(state.selectedDay); return; }
  if (e.target.closest('#btnSideAddInc')) { openIncModal(state.selectedDay); return; }
  if (e.target.closest('#btnSideReset')) { state.selectedDay = null; renderCalendarAndAnalysis(); return; }
  const jumpCat = e.target.closest('[data-jump-cat]');
  if (jumpCat) {
    $('expFilterCategory').value = jumpCat.dataset.jumpCat;
    $('expSearch').value = '';
    state.journalPeriod = 'month';
    switchExpSub('journal');
    renderJournal();
    return;
  }
  await handleUnifiedOpsClick(e);
});

// Journal complet
$('journalPeriodSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('[data-j-period]');
  if (!b) return;
  state.journalPeriod = b.dataset.jPeriod;
  state.journalLimit = 40;
  renderJournal();
});
$('expSearch').addEventListener('input', (e) => {
  if (e.target.hasAttribute('readonly')) { e.target.value = ''; return; }
  renderJournal();
});
$('expFilterCategory').addEventListener('change', renderJournal);
$('expFilterAccount').addEventListener('change', renderJournal);
$('journalTableBody').addEventListener('click', async (e) => {
  await handleUnifiedOpsClick(e);
});
$('journalLoadMore').addEventListener('click', (e) => {
  if (e.target.closest('#btnLoadMoreJournal')) { state.journalLimit += 40; renderJournal(); }
});

// Formulaires
$('recAccount').addEventListener('change', () => {
  const acc = (state.data?.accounts || []).find((a) => a.id === $('recAccount').value);
  if (acc) $('recBalance').value = acc.balance;
});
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
  const editId = $('expEditId').value;
  try {
    await apiPost({
      action: editId ? 'edit_expense' : 'add_expense',
      id: editId || undefined,
      date: $('expDate').value,
      amount: $('expAmount').value,
      label: $('expLabel').value,
      category: $('expCategory').value,
      account: $('expAccount').value,
      confirmed: true
    });
    closeModal('expenseModal');
    showToast(editId ? '✅ Dépense modifiée !' : '✅ Dépense enregistrée !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('subForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveSub');
  btn.disabled = true;
  const editId = $('subEditId').value;
  try {
    await apiPost({
      action: editId ? 'edit_sub' : 'add_sub',
      id: editId || undefined,
      name: $('subName').value,
      monthly: $('subMonthly').value,
      cycleDays: Number($('subCycle').value),
      account: $('subAccount').value,
      anchorDate: $('subAnchorDate').value || todayIso(),
      category: $('subCategory').value
    });
    closeModal('subModal');
    showToast(editId ? '✅ Abonnement modifié !' : '✅ Abonnement ajouté !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('reconcileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveRec');
  btn.disabled = true;
  try {
    await apiPost({ action: 'reconcile_account', accountId: $('recAccount').value, balance: Number($('recBalance').value) });
    closeModal('reconcileModal');
    showToast('⚖️ Solde réel synchronisé !', 'ok');
    await loadAll(true);
  } catch (err) { showToast('❌ ' + err.message, 'err'); } finally { btn.disabled = false; }
});

$('incomeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('btnSaveInc');
  btn.disabled = true;
  const editId = $('incEditId').value;
  try {
    await apiPost({
      action: editId ? 'edit_income' : 'add_income',
      id: editId || undefined,
      section: $('incSection').value,
      date: $('incDate').value,
      amount: $('incAmount').value,
      label: $('incLabel').value,
      account: $('incAccount').value,
      status: $('incStatus').value,
      source: $('incSource').value
    });
    closeModal('incomeModal');
    showToast(editId ? '✅ Revenu modifié !' : '✅ Revenu enregistré !', 'ok');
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
  const ed = e.target.closest('[data-edit-sub]');
  if (ed) {
    const sub = (state.data?.subscriptions || []).find((s) => s.id === ed.dataset.editSub);
    if (sub) openSubModal(sub);
    return;
  }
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
  const name = prompt("Nom court de l'ETF :", ticker) || ticker;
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
if ('serviceWorker' in navigator) {
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloaded) return;
    swReloaded = true;
    window.location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}
try {
  const cached = JSON.parse(localStorage.getItem(STORAGE.CACHE) || 'null');
  if (cached) { state.data = cached; renderAll(); }
} catch {}
loadAll(true);
