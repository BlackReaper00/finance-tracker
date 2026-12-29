const STORAGE = {
  URL: 'fintracker_api_url',
  TOKEN: 'fintracker_api_token',
  CACHE: 'fintracker_cache_v3'
};

const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxAmRvMv_qBlPLRp6fNHw8qEaJmJW7dPIueBL2q44b7wYBLDIMcLcDlZ7jGFAVp0cQljg/exec';

const nowInit = new Date();
const state = {
  view: 'cockpit',
  donutMode: 'funds', // 'funds' | 'spending'
  data: null,
  calYear: nowInit.getFullYear(),
  calMonth: nowInit.getMonth(),
  selectedDay: null,
  expScope: 'month',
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

function renderAll() {
  const d = state.data;
  if (!d) return;
  const k = d.kpis || {};
  const la = d.patrimoine?.livretA || {};
  const budgetCap = Number(k.budgetMensuel || d.config?.budgetMensuel || 100);
  setSyncStatus(`● En ligne • ${d.updatedAt || ''}`);

  // ÉTAGE 1 : 3 HERO KPIs ÉPURÉES & SYNCHRONISÉES AVEC LE DONUT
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

  // ÉTAGE 3 (Gauche) : Budget mensuel épuré (cohérent avec le Donut Dépenses)
  const usedMonth = Math.round(((Number(k.achatsMois || 0)) + (Number(k.abosMois || 0))) * 100) / 100;
  $('budgetCapLbl').textContent = eur(budgetCap);
  $('budgetUsedSub').textContent = `${eur(usedMonth)} engagés sur ${eur(budgetCap)} ce mois-ci`;
  const pct = budgetCap > 0 ? Math.min(100, Math.max(0, Math.round((usedMonth / budgetCap) * 100))) : 0;
  const bar = $('budgetBar');
  bar.style.width = pct + '%';
  bar.className = 'progress-fill' + (pct >= 80 ? ' warn' : '');
  const rb = $('budgetResteBadge');
  rb.textContent = `Reste : ${eur(k.resteBudget)}`;
  rb.className = 'pill-badge ' + (k.resteBudget < 15 ? 'err' : k.resteBudget < 35 ? 'warn' : 'ok');

  $('statAchats').textContent = eur(k.achatsMois);
  $('statAbosMois').textContent = eur(k.abosMois);
  $('statRunway').textContent = `${Number(k.runwayMois || 0).toFixed(1)} mois`;

  renderGrandDonut();
  renderCockpitBottom();
  renderSubscriptions();
  renderExpenses();
  renderIncomes();
  renderPatrimoine();
  renderTransfers();
}

// ===== ÉTAGE 2 : GRAND DONUT HUB (MES FONDS <-> DÉPENSES DU MOIS) =====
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
  let centerTitle = 'Total fonds';

  if (mode === 'funds') {
    $('donutHubTitle').textContent = '🍩 Répartition de tous mes fonds';
    $('donutHubSub').textContent = 'Clique sur un compte ou sur ⚖️ pour recaler ton solde bancaire réel en 2 secondes';
    centerTitle = 'Patrimoine Net';

    const peaCash = Number(pat.peaCash || 0);
    const peaTitles = Math.max(0, Number(pat.peaTotal || 0) - peaCash);
    // Matrice 2×2 harmonique :
    // Ligne 1 (Liquide : Cyan Glacier #06b6d4 + Bleu Électrique #3b82f6) -> Gradient Cyan→Bleu
    // Ligne 2 (Capital : Émeraude #10b981 + Violet Indigo #8b5cf6)       -> Gradient Émeraude→Violet
    // Global (4 fonds réunis)                                            -> Prisme 4 couleurs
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
      catMap.set('🔄 Abonnements actifs', subsTotal);
      catCount.set('🔄 Abonnements actifs', activeSubs.length);
    }

    const palette = ['#ef4444', '#f59e0b', '#3b82f6', '#10b981', '#06b6d4', '#ec4899'];
    let colorIdx = 0;
    slices = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, val], i) => {
        const isSub = name.startsWith('🔄');
        const cnt = catCount.get(name) || 1;
        return {
          id: 'CAT_' + i,
          group: 'spend',
          name: name,
          sub: isSub ? `${cnt} abonnement(s) • mensuel` : `${cnt} achat${cnt > 1 ? 's' : ''} ce mois-ci`,
          value: Math.round(val * 100) / 100,
          color: isSub ? '#8b5cf6' : palette[(colorIdx++) % palette.length],
          accId: null,
          filterCat: isSub ? '__SUBS__' : name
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

  // Arcs de fusion continus (affichés uniquement au survol d'un des 3 KPIs du haut)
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
          ${s.accId ? `<button type="button" class="fund-rec-btn" data-quick-rec="${s.accId}" title="Recaler ce compte sur ton solde bancaire réel">⚖️</button>` : ''}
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

    // Réinitialiser les arcs fusionnés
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
        if (s.filterCat === '__SUBS__') {
          $('expFilterStatus').value = 'SUBS';
          $('expSearch').value = '';
        } else {
          $('expFilterStatus').value = 'CONFIRMED';
          $('expSearch').value = s.filterCat;
        }
        state.selectedDay = null;
        state.expScope = 'month';
        switchView('expenses');
        renderExpenses();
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

function renderCockpitBottom() {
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

  // Fil unifié des 6 dernières opérations (Dépenses + Abos prélevés + Revenus + Virements)
  const feed = [];
  (state.data?.expenses || []).filter((e) => e.confirmed).forEach((e) => {
    feed.push({ date: e.date, kind: 'exp', title: e.label, meta: `${e.date} • ${fmtAccLabel(e.account)}`, amount: -e.amount });
  });
  buildPaidSubsRange(state.data?.subscriptions, -1, 0).forEach((s) => {
    feed.push({ date: s.date, kind: 'sub', title: `🔄 ${s.label}`, meta: `${s.date} • ${fmtAccLabel(s.account)} • Abo prélevé`, amount: -s.amount });
  });
  (state.data?.incomes || []).filter((i) => i.received).forEach((i) => {
    feed.push({ date: i.date, kind: 'inc', title: `💰 ${i.label}`, meta: `${i.date} • ${fmtAccLabel(i.account)} • Revenu`, amount: i.amount });
  });
  (state.data?.transfers || []).forEach((t) => {
    feed.push({ date: t.date, kind: 'tr', title: `🔄 ${fmtAccLabel(t.from)} → ${fmtAccLabel(t.to)}`, meta: `${t.date} • Virement interne`, amount: t.amount });
  });

  feed.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const top = feed.slice(0, 5);

  $('recentTxList').innerHTML = top.length
    ? top.map((item) => {
        const rowCls = item.kind === 'sub' ? 'is-sub' : item.kind === 'inc' ? 'is-inc' : item.kind === 'tr' ? 'is-tr' : '';
        const amtCls = item.kind === 'sub' ? 'sub-amt' : item.kind === 'inc' ? 'pos' : item.kind === 'tr' ? 'tr-amt' : 'neg';
        const sign = item.kind === 'inc' ? '+' : item.kind === 'tr' ? '' : '-';
        return `
          <div class="mini-row ${rowCls}">
            <div class="mini-row-left">
              <b>${esc(item.title)}</b>
              <span class="muted">${esc(item.meta)}</span>
            </div>
            <div class="mini-row-right">
              <b class="tx-amount ${amtCls}" style="font-size:13.5px;">${sign}${eur(Math.abs(item.amount))}</b>
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-mini">Aucune opération enregistrée.</div>';
}

// ===== ABONNEMENTS, CALENDRIER & JOURNAL =====
function renderSubscriptions() {
  const subs = state.data?.subscriptions || [];
  const activeCount = subs.filter((s) => s.active).length;
  $('subsSummary').textContent = `${activeCount} actif(s) • ${eur(state.data?.kpis?.abosMois)}/mois`;
  $('subsList').innerHTML = subs.length
    ? subs.map((s) => `
      <div class="sub-card ${s.active ? '' : 'paused'}">
        <div class="sub-head">
          <strong>${esc(s.name)}</strong>
          <div style="display:flex;gap:5px;">
            <button class="btn-sm ${s.active ? 'btn-emerald' : 'btn-secondary'}" data-toggle-sub="${esc(s.id)}" data-active="${s.active ? '1' : '0'}">
              ${s.active ? '🟢 Actif' : '⏸️ Pause'}
            </button>
            <button class="btn-secondary btn-sm" data-edit-sub="${esc(s.id)}" title="Modifier">✏️</button>
            <button class="btn-danger btn-sm" data-del-sub="${esc(s.id)}" title="Supprimer">🗑️</button>
          </div>
        </div>
        <div class="sub-price">${eur(s.monthly)} <span class="muted">${s.cycleDays === 28 ? '/ 28 jours' : '/ mois'}</span></div>
        <div class="muted">${esc(fmtAccLabel(s.account))} • Le ${esc(s.day || '—')} • ${eur(s.yearly)}/an</div>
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
  const accFilter = $('expFilterAccount').value;
  const exps = (state.data?.expenses || []).filter((e) => {
    if (!String(e.date || '').startsWith(monthPrefix)) return false;
    if (accFilter !== 'ALL' && e.account !== accFilter) return false;
    if (mode === 'SUBS') return false;
    if (mode === 'CONFIRMED' && !e.confirmed) return false;
    if (mode === 'SIM' && e.confirmed) return false;
    return true;
  });

  const subOccs = mode === 'SIM'
    ? []
    : buildSubOccurrencesForMonth(state.data?.subscriptions, y, m)
        .filter((s) => accFilter === 'ALL' || s.account === accFilter);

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
    if (e.confirmed) { entry.purchaseAmt += e.amount; totalPurchases += e.amount; }
    else { entry.simAmt += e.amount; }
  });

  subOccs.forEach((sub) => {
    const entry = ensureDay(sub.day);
    entry.subs.push(sub);
    if (sub.paid) { entry.paidSubAmt += sub.amount; totalPaidSubs += sub.amount; paidSubsCount += 1; }
    else { entry.dueSubAmt += sub.amount; }
  });

  const totalOutflow = totalPurchases + totalPaidSubs;
  let peakDay = null, peakAmt = 0;
  byDay.forEach((v, d) => {
    const dayReal = v.purchaseAmt + v.paidSubAmt;
    if (dayReal > peakAmt) { peakAmt = dayReal; peakDay = d; }
  });

  const daysInMonth = new Date(y, m + 1, 0).getDate();
  $('calSumTotal').textContent = totalOutflow > 0 ? `-${eur(totalOutflow)}` : '0,00 €';
  $('calSumPurchases').textContent = totalPurchases > 0 ? `-${eur(totalPurchases)}` : '0,00 €';
  $('calSumSubs').textContent = totalPaidSubs > 0 ? `-${eur(totalPaidSubs)} (${paidSubsCount})` : '0,00 €';
  $('calSumPeak').textContent = peakDay ? `${String(peakDay).padStart(2, '0')}/${String(m + 1).padStart(2, '0')} (${eur(peakAmt)})` : '—';

  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const todayStr = todayIso();

  let html = '';
  for (let i = 0; i < firstDow; i++) html += '<div class="cal-cell empty"></div>';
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
  const accFilter = $('expFilterAccount').value;
  const monthPrefix = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}`;

  $('scopeMonth').classList.toggle('active-scope', state.expScope === 'month' && !state.selectedDay);
  $('scopeAll').classList.toggle('active-scope', state.expScope === 'all' && !state.selectedDay);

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
    if (accFilter !== 'ALL' && e.account !== accFilter) return false;
    if (mode === 'CONFIRMED' && (e.isSub || !e.confirmed)) return false;
    if (mode === 'SUBS' && !e.isSub) return false;
    if (mode === 'SIM' && (e.isSub || e.confirmed)) return false;
    if (!q) return true;
    return `${e.label} ${e.category} ${e.account} ${e.date}`.toLowerCase().includes(q);
  });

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
                  <span>💳 ${esc(fmtAccLabel(e.account))}</span>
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
                  <span>💳 ${esc(fmtAccLabel(e.account))}</span>
                  <span>${e.confirmed ? '✅ Confirmé' : '🧪 Simulation'}</span>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount ${e.confirmed ? 'neg' : 'sim'}">-${eur(e.amount)}</span>
                <button class="btn-secondary btn-sm" data-edit-exp="${esc(e.id)}" title="Modifier">✏️</button>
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
            <span>💳 ${esc(fmtAccLabel(inc.account))}</span>
            <span>${inc.received ? '🟢 Encaissé' : '⏳ ' + esc(inc.status)}</span>
          </div>
        </div>
        <div class="tx-right">
          <span class="tx-amount ${inc.received ? 'pos' : 'sim'}">+${eur(inc.amount)}</span>
          <button class="btn-secondary btn-sm" data-edit-inc="${esc(inc.id)}" title="Modifier">✏️</button>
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

function fmtAccLabel(name) {
  const s = String(name || '');
  if (s === 'SG **** 3234' || s.toUpperCase() === 'SG') return 'Société Générale';
  if (s === 'BoursoBank' || s.toUpperCase() === 'BOURSO') return 'Boursorama';
  if (s === 'PEA BoursoBank') return 'PEA · Boursorama';
  if (s === 'Livret A') return 'Livret A · Société Générale';
  return s;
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

// ===== MODALS HELPERS (AJOUT & ÉDITION) =====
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
    $('expCategory').value = e.category;
    $('expAccount').value = e.account;
    $('expConfirmed').checked = e.confirmed;
  } else {
    $('expModalTitle').textContent = '💸 Nouvelle dépense';
    $('expEditId').value = '';
    $('expDate').value = typeof presetDateOrItem === 'string' && presetDateOrItem ? presetDateOrItem : todayIso();
    $('expAmount').value = '';
    $('expLabel').value = '';
    $('expConfirmed').checked = true;
  }
  openModal('expenseModal');
}

function openIncModal(item = null) {
  if (item) {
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
    $('incDate').value = todayIso();
    $('incAmount').value = '';
    $('incLabel').value = '';
    $('incSource').value = '';
  }
  openModal('incomeModal');
}

function openSubModal(sub = null) {
  if (sub) {
    $('subModalTitle').textContent = '✏️ Modifier l\'abonnement';
    $('subEditId').value = sub.id;
    $('subName').value = sub.name;
    $('subMonthly').value = sub.monthly;
    $('subCycle').value = String(sub.cycleDays === 28 ? 28 : 30);
    $('subAccount').value = sub.account || 'BoursoBank';
    $('subDay').value = sub.day || 1;
    $('subCategory').value = sub.category || 'Services & Abonnements';
  } else {
    $('subModalTitle').textContent = '🔄 Nouvel abonnement';
    $('subEditId').value = '';
    $('subName').value = '';
    $('subMonthly').value = '';
    $('subCycle').value = '30';
    $('subDay').value = '1';
    $('subCategory').value = 'Services & Abonnements';
  }
  openModal('subModal');
}

function exportCsv() {
  const d = state.data;
  if (!d) return showToast('Aucune donnée à exporter.', 'err');
  const rows = [['Type', 'Date', 'Libelle', 'Categorie', 'Compte', 'Montant_EUR', 'Statut']];
  (d.expenses || []).forEach((e) => rows.push(['Depense', e.date, e.label, e.category, e.account, (-e.amount).toFixed(2), e.status]));
  (d.incomes || []).forEach((i) => rows.push(['Revenu', i.date, i.label, i.category, i.account, i.amount.toFixed(2), i.status]));
  (d.transfers || []).forEach((t) => rows.push(['Virement', t.date, `${t.from} -> ${t.to}`, t.note, t.from, t.amount.toFixed(2), t.status]));
  const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `finance-pascal-${todayIso()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('📥 Export CSV téléchargé', 'ok');
}

// ===== EVENTS =====
$('navTabs').addEventListener('click', (e) => { const b = e.target.closest('.nav-tab'); if (b) switchView(b.dataset.view); });
$('mobileNavTabs').addEventListener('click', (e) => { const b = e.target.closest('.nav-tab'); if (b) switchView(b.dataset.view); });

$('btnQuickExpense').addEventListener('click', () => openExpModal());
$('btnQuickExpenseMob').addEventListener('click', () => openExpModal());
$('btnAddExpense2').addEventListener('click', () => openExpModal(state.selectedDay));
$('btnAddForDay').addEventListener('click', () => openExpModal(state.selectedDay));
$('btnClearDay').addEventListener('click', () => { state.selectedDay = null; renderExpenses(); });

$('btnCockpitIncome').addEventListener('click', () => openIncModal());
$('btnAddIncome').addEventListener('click', () => openIncModal());
$('btnCockpitReconcile').addEventListener('click', () => openReconcileModal());
$('btnAddSub').addEventListener('click', () => openSubModal());
$('btnGoExpenses').addEventListener('click', () => switchView('expenses'));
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

// Synchronisation survol des 3 KPIs du haut avec fusion des arcs du Grand Donut
document.querySelectorAll('.hero-card[data-kpi-group]').forEach((card) => {
  card.addEventListener('mouseenter', () => {
    if (state.donutMode !== 'funds' || !donutFocusCtrl) return;
    donutFocusCtrl.setFocus(null, card.dataset.kpiGroup);
  });
  card.addEventListener('mouseleave', () => {
    if (donutFocusCtrl) donutFocusCtrl.setFocus(null, null);
  });
});

// Switch Grand Donut (Mes Fonds <-> Dépenses du mois)
$('donutModeSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('[data-donut-mode]');
  if (!b) return;
  state.donutMode = b.dataset.donutMode;
  renderGrandDonut();
});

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
$('scopeMonth').addEventListener('click', () => { state.expScope = 'month'; state.selectedDay = null; state.expLimit = 30; renderExpenses(); });
$('scopeAll').addEventListener('click', () => { state.expScope = 'all'; state.selectedDay = null; state.expLimit = 30; renderExpenses(); });

$('recAccount').addEventListener('change', () => {
  const acc = (state.data?.accounts || []).find((a) => a.id === $('recAccount').value);
  if (acc) $('recBalance').value = acc.balance;
});

$('expSearch').addEventListener('input', (e) => {
  if (e.target.hasAttribute('readonly')) { e.target.value = ''; return; }
  renderExpenses();
});
$('expFilterAccount').addEventListener('change', renderExpenses);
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
      confirmed: $('expConfirmed').checked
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
      day: Number($('subDay').value),
      category: $('subCategory').value,
      anchorDate: todayIso()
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

$('expensesList').addEventListener('click', async (e) => {
  if (e.target.closest('#btnLoadMoreExp')) { state.expLimit += 30; renderExpenses(); return; }
  const dayToggle = e.target.closest('[data-toggle-day]');
  if (dayToggle) {
    const k = dayToggle.dataset.toggleDay;
    if (state.collapsedDays.has(k)) state.collapsedDays.delete(k); else state.collapsedDays.add(k);
    renderExpenses();
    return;
  }
  const ed = e.target.closest('[data-edit-exp]');
  if (ed) {
    const item = (state.data?.expenses || []).find((x) => x.id === ed.dataset.editExp);
    if (item) openExpModal(item);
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
  const ed = e.target.closest('[data-edit-inc]');
  if (ed) {
    const item = (state.data?.incomes || []).find((x) => x.id === ed.dataset.editInc);
    if (item) openIncModal(item);
    return;
  }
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
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
try {
  const cached = JSON.parse(localStorage.getItem(STORAGE.CACHE) || 'null');
  if (cached) { state.data = cached; renderAll(); }
} catch {}
loadAll(true);
