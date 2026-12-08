(function () {
  'use strict';

  const G = window.Giro;
  const objectionTypes = Object.keys(G.replies);
  const replyCount = Object.values(G.replies).reduce((total, options) => total + options.length, 0);
  const demoInventory = window.GiroComeriInventory;
  const serverLogin = document.documentElement.hasAttribute('data-server-login');
  let inventory = demoInventory;
  const stockPageSize = 24;
  const app = document.querySelector('#app');
  const dialog = document.querySelector('#dialog');
  const proposalPrint = document.querySelector('#proposal-print');
  const storageKey = 'giro-seminovos-laboratorio-v1';
  const profileKey = 'giro-seminovos-perfil-piloto';
  const { matrix, profiles } = window.GiroProfiles;
  const { scenarios: aiScenarios, canTestAi } = window.GiroAiDemo;
  const today = G.dateKey();
  const currentMonth = today.slice(0, 7);
  const routes = {
    inicio: ['Visão geral', '▦'], avaliacao: ['Avaliação da troca', '◇'], propostas: ['Propostas', '▤'],
    whatsapp: ['WhatsApp', '◌'], retornos: ['Retornos', '◷'], estoque: ['Estoque', '▱'],
    resultados: ['Resultados mensais', '▥'], regras: ['Regras da loja', '⚙'], melhorias: ['O que falta', '✧'],
  };
  let storageOK = true;
  let data = serverLogin ? null : load();
  let profile = serverLogin ? null : loadProfile();
  let roadmap = null;
  const profileWork = new Map();
  let draft = G.emptyProposal();
  let assessment = {};
  let tradeResults = [];
  const fipeOptions = new Map();
  const fipeApi = 'https://fipe.parallelum.com.br/api/v2/cars';
  const fipeSource = 'FipeAPI (Parallelum)';
  let proposalFilter = { query: '', status: '' };
  let stockFilter = { query: '', store: '', budget: '', transmission: '', type: '' };
  let stockPage = 1;
  let plateSearch;
  let returnFilter = 'pending';
  let resultMonth = currentMonth;
  let wa = emptyWhatsapp();
  let proposalDelivery;
  let timer;
  let sessionTimer;

  function emptyWhatsapp() {
    return { selected: '', message: '', customer: '', response: '', kind: '', lastKind: '', variant: -1, criterion: 'consumo', store: {}, competitor: {} };
  }

  function loadProfile() {
    try {
      const id = localStorage.getItem(profileKey);
      return profiles.find((item) => item.id === id) ?? profiles[0];
    } catch {
      return profiles[0];
    }
  }

  function changeProfile(id) {
    if (serverLogin) return;
    const next = profiles.find((item) => item.id === id);
    if (!next || next === profile) return;
    profileWork.set(profile.id, { draft, assessment, wa });
    profile = next;
    const saved = profileWork.get(profile.id);
    draft = saved?.draft ?? G.emptyProposal();
    if (draft.id) {
      const current = findProposal(draft.id);
      if (!current) draft = G.emptyProposal();
      else if (current.updated !== draft.updated) draft = { ...current };
    }
    assessment = saved?.assessment ?? {};
    wa = saved?.wa ?? emptyWhatsapp();
    proposalFilter = { query: '', status: '' };
    returnFilter = 'pending';
    if (dialog.open) dialog.close();
    proposalDelivery = null;
    proposalPrint.replaceChildren();
    try {
      localStorage.setItem(profileKey, profile.id);
    } catch {
      storageOK = false;
    }
    render();
    document.querySelector('[name="activeProfile"]').focus();
    notify(`Perfil de teste: ${profile.name}.`);
  }

  function showLogin(message = '') {
    document.title = 'Entrar | Giro Seminovos';
    app.innerHTML = `<main class="login-page" id="workspace">
      <section class="card login-card" aria-labelledby="login-title">
        <div class="card-head"><div><h1 id="login-title">Giro Seminovos</h1><p>Entre com seu usuário da Comeri.</p></div></div>
        <form id="login-form" class="card-body stack">
          ${field('Usuário', 'username', '', { required: true, attrs: 'autocomplete="username" autocapitalize="none" maxlength="50"' })}
          ${field('Senha', 'password', '', { type: 'password', required: true, attrs: 'autocomplete="current-password" maxlength="128"' })}
          <p class="notice error" role="alert"${message ? '' : ' hidden'}>${h(message)}</p>
          <button class="button primary" type="submit">Entrar</button>
        </form>
      </section>
    </main>`;
  }

  function activateSession(session) {
    const next = profiles.find((entry) => entry.id === session?.profileId);
    if (!next) throw new Error('Perfil indisponível. Tente entrar novamente.');
    inventory = session.inventory ?? demoInventory;
    roadmap = session.roadmap ?? null;
    profile = next;
    data = load();
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(() => endSession('Sua sessão expirou. Entre novamente.'), Math.max(0, session.expiresAt - Date.now()));
    render();
  }

  async function startSession() {
    if (!serverLogin) return render();
    app.innerHTML = '<main class="login-page" id="workspace"><p role="status">Carregando sessão…</p></main>';
    try {
      const response = await fetch('/api/session', { cache: 'no-store' });
      if (response.ok) return activateSession(await response.json());
      if (response.status === 401) return showLogin();
    } catch {}
    showLogin('Não foi possível verificar a sessão. Tente entrar novamente.');
  }

  async function login(form) {
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    form.querySelector('[role="alert"]').hidden = true;
    try {
      const { username, password } = form.elements;
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.value, password: password.value }),
      });
      const session = await response.json();
      if (!response.ok) return formError(form, session.error || 'Não foi possível entrar.');
      activateSession(session);
    } catch {
      formError(form, 'Não foi possível entrar. Verifique a conexão e tente novamente.');
    } finally {
      submit.disabled = false;
    }
  }

  async function logout() {
    const submit = app.querySelector('[data-action="logout"]');
    submit.disabled = true;
    try {
      const response = await fetch('/api/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Logout indisponível');
      endSession();
    } catch {
      submit.disabled = false;
      notify('Não foi possível sair. Tente novamente.');
    }
  }

  function endSession(message) {
    clearTimeout(sessionTimer);
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    proposalPrint.replaceChildren();
    proposalDelivery = null;
    clearTimeout(timer);
    document.getElementById('toast').hidden = true;
    profile = data = null;
    inventory = demoInventory;
    roadmap = null;
    draft = G.emptyProposal();
    assessment = {};
    tradeResults = [];
    wa = emptyWhatsapp();
    proposalFilter = { query: '', status: '' };
    stockFilter = { query: '', store: '', budget: '', transmission: '', type: '' };
    stockPage = 1;
    resetPlateSearch();
    returnFilter = 'pending';
    resultMonth = currentMonth;
    showLogin(message);
    app.querySelector('[name="username"]').focus();
  }

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey));
      if (stored && Array.isArray(stored.proposals) && Array.isArray(stored.stock) && Array.isArray(stored.exceptions) && stored.rules) {
        const edits = new Map(stored.stock.map((vehicle) => [vehicle.id, vehicle]));
        const imported = inventory.vehicles.map((vehicle) => {
          const edit = edits.get(vehicle.id);
          const albumUrl = vehicle.retiredAlbumUrls?.includes(edit?.albumUrl) ? vehicle.albumUrl : edit?.albumUrl ?? vehicle.albumUrl;
          return { ...vehicle, photoUrl: edit?.photoUrl ?? vehicle.photoUrl, albumUrl };
        });
        const manual = stored.stock.filter((vehicle) => !/^stock-\d+$|^vw-report-/.test(vehicle.id));
        return { ...stored, stock: [...imported, ...manual.map((vehicle) => ({ ...vehicle, store: vehicle.store || inventory.stores[0] }))] };
      }
    } catch { storageOK = false; }
    return { ...G.seed(), stock: [...inventory.vehicles] };
  }

  function persist(message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
      storageOK = true;
      notify(message);
    } catch {
      storageOK = false;
      notify('Alteração disponível nesta sessão. O navegador bloqueou o salvamento.');
    }
  }

  function notify(message) {
    const toast = document.querySelector('#toast');
    clearTimeout(timer);
    toast.textContent = message;
    toast.hidden = false;
    timer = setTimeout(() => { toast.hidden = true; }, 4300);
  }

  function h(value) {
    return String(value ?? '').replace(/[&<>"']/g, (symbol) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);
  }

  const icon = (value) => `<span class="icon" aria-hidden="true">${h(value)}</span>`;
  const tag = (text, color = 'neutral') => `<span class="tag ${color}">${h(text)}</span>`;
  const statusTag = (status) => tag(G.labels[status], { open: 'violet', won: 'green', lost: 'red' }[status]);
  const empty = (message) => `<p class="empty">${h(message)}</p>`;
  const initials = (name) => G.clean(name).split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();
  const uuid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function button(label, action, options = {}) {
    const { primary = false, small = false, id = '', title = '', disabled = false } = options;
    return `<button type="button" class="button${primary ? ' primary' : ''}${small ? ' small' : ''}" data-action="${h(action)}" data-id="${h(id)}"${title ? ` title="${h(title)}"` : ''}${disabled ? ' disabled' : ''}>${h(label)}</button>`;
  }

  function link(label, url, primary = false, external = false) {
    return `<a class="button${primary ? ' primary' : ''}" href="${h(url)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${h(label)}</a>`;
  }

  function field(label, name, value = '', options = {}) {
    const { type = 'text', required = false, placeholder = '', attrs = '', wide = false } = options;
    const className = `field${wide ? ' wide' : ''}`;
    return `<label class="${className}"><span>${h(label)}</span><input name="${h(name)}" type="${type}" value="${h(value)}"${required ? ' required' : ''}${placeholder ? ` placeholder="${h(placeholder)}"` : ''}${attrs ? ' ' + attrs : ''}></label>`;
  }

  function amount(label, name, value, required = false, attrs = '', min = 0) {
    return field(label, name, value, { type: 'number', required, attrs: `min="${min}" step="0.01" inputmode="decimal" ${attrs}`.trim() });
  }

  function select(label, name, current, options, settings = {}) {
    const { first, required = false, attrs = '' } = settings;
    const choices = first === undefined ? options : [['', first], ...options];
    return `<label class="field"><span>${h(label)}</span><select name="${h(name)}" aria-label="${h(label)}"${required ? ' required' : ''}${attrs ? ' ' + attrs : ''}>
      ${choices.map((choice) => {
        const [value, text] = Array.isArray(choice) ? choice : [choice, choice];
        return `<option value="${h(value)}"${String(value) === String(current ?? '') ? ' selected' : ''}>${h(text)}</option>`;
      }).join('')}</select></label>`;
  }

  function textarea(label, name, value = '', placeholder = '', attrs = '') {
    return `<label class="field"><span>${h(label)}</span><textarea name="${h(name)}" aria-label="${h(label)}" placeholder="${h(placeholder)}" ${attrs}>${h(value)}</textarea></label>`;
  }

  function card(title, body, { description = '', action = '', flush = false, accent = false } = {}) {
    return `<section class="card${accent ? ' accent' : ''}"><div class="card-head"><div><h2>${h(title)}</h2>${description ? `<p>${h(description)}</p>` : ''}</div>${action}</div>${flush ? body : `<div class="card-body">${body}</div>`}</section>`;
  }

  function heading(title, description, actions = '') {
    return `<div class="page-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div>${actions ? `<div class="toolbar">${actions}</div>` : ''}</div>`;
  }

  function stat(symbol, title, value, note) {
    return `<section class="stat"><span class="stat-icon">${icon(symbol)}</span><h2>${h(title)}</h2><strong>${h(value)}</strong><p>${h(note)}</p></section>`;
  }

  function summary(rows) {
    return `<dl class="summary">${rows.map(([label, value, highlight]) => `<div${highlight ? ' class="highlight"' : ''}><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`;
  }

  function table(columns, rows, noRows) {
    if (!rows.length) return empty(noRows);
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="Tabela com rolagem horizontal"><table><thead><tr>${columns.map((item) => `<th scope="col">${h(item)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((item) => `<td>${item}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function monthLabel(month) {
    if (!month) return '';
    return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
  }

  function sortedProposals() {
    return [...visibleProposals()].sort((first, second) => (second.updated ?? '').localeCompare(first.updated ?? ''));
  }

  function visibleProposals() {
    if (profile.role === 'admin') return data.proposals;
    if (profile.role === 'seller') return data.proposals.filter((item) => item.ownerId === profile.id);
    return data.proposals.filter((item) => proposalStore(item) === profile.store);
  }

  function proposalStore(item) {
    return item.store || data.stock.find((vehicle) => vehicle.id === item.vehicleId)?.store;
  }

  function findProposal(id) {
    return visibleProposals().find((item) => item.id === id);
  }

  function proposalOwner(item) {
    const owner = profiles.find((entry) => entry.id === item.ownerId);
    return owner ? `<small>${h(owner.name)}</small>` : '';
  }

  function pendingReturns() {
    return visibleProposals().filter((item) => item.status === 'open' && item.nextDate && !item.done)
      .sort((first, second) => `${first.nextDate} ${first.nextTime}`.localeCompare(`${second.nextDate} ${second.nextTime}`));
  }

  function proposalRows(list) {
    return list.map((item) => [
      `<div class="person"><span class="avatar" aria-hidden="true">${h(initials(item.customer))}</span><div><strong>${h(item.customer)}</strong><small>${h(item.vehicle)}</small>${proposalOwner(item)}</div></div>`,
      `${h(G.brl(item.price))}<small>${h(item.kind)}</small>`,
      statusTag(item.status),
      button('Abrir', 'open-proposal', { id: item.id, small: true }),
    ]);
  }

  function showHome() {
    const active = visibleProposals().filter((item) => item.status === 'open').length;
    const allReturns = pendingReturns();
    const monthly = G.monthly(visibleProposals(), currentMonth);
    return heading('Visão geral', `Acompanhe as negociações de ${monthLabel(currentMonth)}.`, button('+ Nova proposta', 'new-proposal', { primary: true })) +
      `<div class="stat-grid">
        ${stat('▤', 'Propostas abertas', active, 'Em negociação')}
        ${stat('◷', 'Retornos pendentes', allReturns.length, `${allReturns.filter((item) => item.nextDate < today).length} em atraso`)}
        ${stat('✓', 'Vendas no mês', monthly.won.length, `${monthly.rate}% de conversão`)}
        ${stat('$', 'Total vendido no mês', G.brl(monthly.revenue), 'Vendas concluídas')}
      </div><div class="grid"><div class="stack">
        ${card('Negociações recentes', table(['Cliente e veículo', 'Proposta', 'Situação', 'Ação'], proposalRows(sortedProposals().slice(0, 5)), 'Crie uma proposta para começar.'), { action: '<a class="text-button" href="#propostas">Ver propostas</a>', flush: true })}
        ${card('Comece pela avaliação', `<div class="toolbar">${link('Avaliar uma troca', '#avaliacao', true)}${link('Registrar negociação', '#propostas')}</div>`, { description: 'Calcule um teto de compra e leve a avaliação para uma proposta.' })}
      </div><div class="stack">
        ${card('Próximos retornos', allReturns.length ? `<div class="list">${allReturns.slice(0, 3).map(returnItem).join('')}</div>` : '<p class="field-note">Nenhum retorno pendente.</p>', { action: '<a class="text-button" href="#retornos">Ver agenda</a>' })}
        ${roadmap ? card('O que falta para usar na loja', `<p>Entenda o que este piloto já permite testar e o que ainda depende de dados ou integrações.</p><div class="toolbar">${link('Ver melhorias e pendências', '#melhorias')}</div>`, { accent: true }) : ''}
      </div></div>`;
  }

  function catalogFields(prefix, value) {
    const keys = [['brand', 'Marca'], ['model', 'Modelo'], ['version', 'Versão'], ['year', 'Ano-modelo']];
    return keys.map(([key, label], index) => {
      const pendingKeys = keys.slice(0, index);
      const options = [...new Set(G.catalog.filter((car) => pendingKeys.every(([previous]) => !G.clean(value[previous]) || G.norm(car[previous]) === G.norm(value[previous]))).map((car) => car[key]))];
      const name = prefix + key;
      return field(label, name, value[key], { attrs: `list="${name}-options" data-catalog="${prefix}" data-part="${key}" autocomplete="off"`, placeholder: label }) +
        `<datalist id="${name}-options">${options.map((option) => `<option value="${h(option)}"></option>`).join('')}</datalist>`;
    }).join('');
  }

  function evaluationSummary() {
    const prior = assessment.autoAvaliar;
    const history = prior ? `<div class="stack section-line">
      <h3>Avaliação no Auto Avaliar</h3>
      <p class="field-note">${h([G.dateLabel(prior.date), prior.store, prior.status].filter(Boolean).join(' · '))}</p>
      ${summary([['Valor avaliado', prior.appraisal > 0 ? G.brl(prior.appraisal) : 'Indisponível'], ['Gasto previsto', prior.expenses == null ? 'Indisponível' : G.brl(prior.expenses)]])}
      <div class="toolbar">${link('Abrir avaliação original', autoAvaliarUrl(prior.id), false, true)}
        ${prior.appraisal > 0 ? button('Usar valor avaliado na proposta', 'use-evaluation', { id: 'autoavaliar' }) : ''}</div>
    </div>` : '';
    if (!G.number(assessment.fipe)) return '<p class="notice">Informe um valor de referência para calcular a avaliação.</p>' + history;
    const result = G.evaluate(assessment, data.rules, data.exceptions);
    return `<p class="field-note">${h(result.rule.name)}</p>` + summary([
      ['Preço sugerido de anúncio', G.brl(result.listing)], ['Ajuste por quilometragem', G.brl(result.deduction)],
      ['Gastos estimados', G.brl(result.expenses)], ['Margem-alvo', G.brl(result.margin)],
      ['Teto de compra na troca', G.brl(result.ceiling), true],
    ]) + history;
  }

  function showEvaluation() {
    return heading('Avaliação da troca', 'Calcule o teto de compra, o preço de anúncio e a margem estimada.', profile.role === 'admin' ? link('Regras da loja', '#regras') : '') +
      `<div class="grid"><section class="card"><div class="card-head"><div><h2>Veículo recebido</h2><p>Busque o valor FIPE ou preencha os dados manualmente.</p></div></div>
        <form id="evaluation-form" class="card-body stack">
          ${serverLogin ? `<div class="toolbar">${button('Buscar no Auto Avaliar', 'trade-lookup', { primary: true })}</div>` : ''}
          <div class="fields four" id="evaluation-catalog">${catalogFields('ev-', assessment)}</div>
          <div class="fields">
            ${field('Quilometragem', 'km', assessment.km, { type: 'number', attrs: 'min="0" step="1" inputmode="numeric"' })}
            ${amount('Valor de referência (R$)', 'fipe', assessment.fipe, true, 'id="fipe-value"')}
            ${field('Mês de referência', 'fipeMonth', assessment.fipeMonth ?? currentMonth, { type: 'month' })}
            ${field('Fonte do valor', 'fipeSource', assessment.fipeSource, { placeholder: 'Exemplo: consulta FIPE' })}
          </div>
          <div class="toolbar">${button('Buscar valor FIPE', 'lookup-fipe', { primary: true })}${link('Consultar FIPE oficial', 'https://veiculos.fipe.org.br/', false, true)}${button('Usar valor de exemplo', 'sample-fipe')}</div>
          ${assessment.fipeCode ? `<p class="field-note" id="evaluation-fipe-code">Código FIPE ${h(assessment.fipeCode)} · ${h(assessment.fipeReference)}</p>` : ''}
          <h3 class="section-line">Gastos do veículo</h3>
          <div class="fields">${amount('Reparos (R$)', 'repair', assessment.repair)}${amount('Documentação (R$)', 'docs', assessment.docs)}${amount('Gastos adicionais (R$)', 'extra', assessment.extra)}</div>
        </form>
      </section>
      ${card('Resumo da avaliação', `<div class="stack" id="evaluation-summary">${evaluationSummary()}</div><div class="toolbar section-line">${button('Usar teto de compra na proposta', 'use-evaluation', { primary: true })}</div>`, { description: 'Estimativa baseada nas regras configuradas no piloto.' })}</div>`;
  }

  function proposalSummary() {
    const values = G.deal(draft);
    const rows = [['Preço negociado', G.brl(draft.price)]];
    if (G.hasTrade(draft.kind)) rows.push(['Crédito líquido da troca', G.brl(values.trade)]);
    if (G.hasFinance(draft.kind)) rows.push(['Entrada em dinheiro', G.brl(values.cash)]);
    rows.push([G.hasFinance(draft.kind) ? 'Saldo a financiar' : 'Saldo a pagar', G.brl(values.balance), true]);
    if (G.hasFinance(draft.kind) && G.number(draft.payment) && draft.term) rows.push(['Cotação do banco', `${draft.term}x de ${G.brl(draft.payment)}`]);
    return summary(rows);
  }

  function financialFields() {
    const fields = [amount('Preço negociado (R$)', 'price', draft.price, true, '', 0.01)];
    if (G.hasTrade(draft.kind)) {
      if (draft.tradeVehicle) fields.push(`<p class="field-note wide">Veículo recebido na troca · ${h(draft.tradeVehicle)}</p>`);
      fields.push(amount('Avaliação da troca (R$)', 'trade', draft.trade, true), amount('Quitação do veículo (R$)', 'payoff', draft.payoff));
    }
    if (G.hasFinance(draft.kind)) fields.push(amount('Entrada em dinheiro (R$)', 'cash', draft.cash), amount('Parcela informada pelo banco (R$)', 'payment', draft.payment), select('Número de parcelas', 'term', draft.term, G.terms.map((term) => [term, `${term}x`]), { first: 'Selecione' }));
    return fields.join('');
  }

  function proposalList() {
    const query = G.norm(proposalFilter.query);
    const list = sortedProposals().filter((item) => (!proposalFilter.status || item.status === proposalFilter.status) && G.norm(`${item.customer} ${item.vehicle}`).includes(query));
    return table(['Cliente e veículo', 'Proposta', 'Situação', 'Ação'], proposalRows(list), 'Nenhuma proposta para estes filtros.');
  }

  function comeriStock() {
    return data.stock.filter((vehicle) => inventory.stores.includes(vehicle.store));
  }

  function stockLabel(vehicle) {
    return [G.vehicleName(vehicle), vehicle.plateEnd && `placa final ${vehicle.plateEnd}`, vehicle.store].filter(Boolean).join(' · ');
  }

  function stockMileage(vehicle) {
    return Number.isFinite(vehicle?.km) ? `${G.formatNumber.format(vehicle.km)} km` : '';
  }

  const autoAvaliarFields = [
    ['model', 'Versão no Auto Avaliar'],
    ['date', 'Data da avaliação', { type: 'date' }],
    ['status', 'Status da avaliação'],
    ['fuel', 'Combustível'],
    ['transmission', 'Câmbio'],
    ['doors', 'Portas', { type: 'number', attrs: 'min="1" max="8" step="1"' }],
    ['engine', 'Cilindrada (cm³)', { type: 'number', attrs: 'min="1" max="20000" step="1"' }],
    ['interiorColor', 'Cor interna'],
    ['classification', 'Classificação'],
    ['purpose', 'Finalidade'],
  ];

  function autoAvaliarFor(vehicle) {
    return data.autoAvaliarEdits?.[vehicle.id] ?? vehicle.autoAvaliar;
  }

  function autoAvaliarUrl(id) {
    return /^\d{1,15}$/.test(id ?? '') ? `https://apps.autoavaliar.com.br/usbi#/app/avaliacoes/avaliacao/${id}` : '';
  }

  function safePhotoLink(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  function vehicleMedia(vehicle) {
    const realPhoto = safePhotoLink(vehicle.photoUrl);
    const illustration = vehicle.illustration;
    const illustrative = !realPhoto && /^illustrative\/[a-z0-9-]+\.jpg$/.test(illustration?.image ?? '');
    const photo = realPhoto || (illustrative ? illustration.image : '');
    const album = safePhotoLink(vehicle.albumUrl);
    return { photo, illustrative, album };
  }

  function photoCredit(illustration) {
    const source = safePhotoLink(illustration.source);
    const license = safePhotoLink(illustration.licenseUrl);
    return `${source ? `<a href="${h(source)}" target="_blank" rel="noopener noreferrer">${h(illustration.author || 'Fonte da foto')}</a>` : h(illustration.author)}${license ? ` · <a href="${h(license)}" target="_blank" rel="noopener noreferrer">${h(illustration.license)}</a>` : ''}`;
  }

  function vehiclePhoto(photo, description, lazy = false) {
    return `<div class="vehicle-photo">${photo
      ? `<img src="${h(photo)}" alt="${h(description)}"${lazy ? ' loading="lazy"' : ''} decoding="async" referrerpolicy="no-referrer"><span hidden>Foto indisponível</span>`
      : '<span>Foto indisponível</span>'}</div>`;
  }

  function proposalVehiclePreview() {
    const vehicle = comeriStock().find((item) => item.id === draft.vehicleId);
    if (!vehicle) return '<p class="field-note">Selecione uma unidade do estoque para ver o veículo e abrir as fotos.</p>';
    const { photo, illustrative: illustrativePhoto, album } = vehicleMedia(vehicle);
    const name = G.vehicleName(vehicle);
    const description = illustrativePhoto ? `Foto ilustrativa de ${name}` : `Foto de ${name}`;
    return `<div class="stack">${vehiclePhoto(photo, description)}<div><h3>${h(name)}</h3><p class="field-note">${h([vehicle.store, vehicle.yearRange, vehicle.color, vehicle.plateEnd && `Placa final ${vehicle.plateEnd}`, stockMileage(vehicle) || 'Quilometragem a confirmar'].filter(Boolean).join(' · '))}</p></div>
      ${illustrativePhoto ? `<div class="toolbar">${tag('Foto ilustrativa', 'amber')}<span class="field-note">Ano, versão e cor podem variar.</span></div>` : ''}
      ${vehicle.status ? `<p class="notice">Situação no relatório: ${h(vehicle.status)}. Confirme a disponibilidade com a loja.</p>` : ''}
      <div class="toolbar">${album ? link('Mais fotos', album, true, true) : button('Mais fotos', '', { disabled: true })}${profile.role === 'admin' ? button('Editar links das fotos', 'stock-photos', { id: vehicle.id, small: true }) : ''}${button('Ver ficha', 'stock-details', { id: vehicle.id, small: true })}</div>
      ${album ? '' : '<p class="field-note">Álbum ainda não vinculado a esta unidade.</p>'}</div>`;
  }

  function showProposals() {
    const label = draft.id ? 'Editar proposta' : 'Montar proposta';
    const statusActions = draft.id ? `<div class="toolbar section-line">
      ${draft.status === 'open' ? button('Marcar venda realizada', 'sale-dialog', { id: draft.id }) + button('Marcar não realizada', 'loss-dialog', { id: draft.id }) : button('Voltar para em aberto', 'reopen-proposal', { id: draft.id })}
      ${draft.status === 'won' ? button('Editar dados da venda', 'sale-dialog', { id: draft.id }) : ''}
    </div>` : '';
    return heading('Propostas', 'Monte a negociação, salve por cliente e organize o próximo contato.', button('+ Nova proposta', 'new-proposal', { primary: true })) +
      `<div class="stack"><div class="grid"><section class="card">
        <div class="card-head"><div><h2>${label}</h2><p>Registre os valores acordados na negociação.</p></div>${draft.id ? statusTag(draft.status) : ''}</div>
        <form id="proposal-form" class="card-body stack">
          <div class="fields">
            ${field('Cliente', 'customer', draft.customer, { required: true, placeholder: 'Nome do cliente' })}
            ${field('WhatsApp com DDD', 'phone', draft.phone, { type: 'tel', placeholder: 'Opcional' })}
            ${field('Veículo da loja', 'vehicle', draft.vehicle, { required: true, wide: true, attrs: 'list="proposal-stock" autocomplete="off"', placeholder: 'Marca, modelo ou versão' })}
            <datalist id="proposal-stock">${comeriStock().map((item) => `<option value="${h(stockLabel(item))}"></option>`).join('')}</datalist>
            ${select('Tipo de negociação', 'kind', draft.kind, G.kinds)}
          </div>
          <div class="fields" id="financial-fields">${financialFields()}</div>
          ${textarea('Observações para o cliente', 'customerNote', draft.customerNote, 'Exemplo: prazo da condição ou instruções para a visita')}
          ${textarea('Observações internas', 'note', draft.note, 'Informações para retomar a negociação')}
          <h3 class="section-line">Próximo retorno</h3>
          <div class="fields">
            ${field('Data', 'nextDate', draft.nextDate, { type: 'date' })}
            ${field('Horário', 'nextTime', draft.nextTime, { type: 'time' })}
            ${field('Próximo passo', 'nextAction', draft.nextAction, { wide: true, placeholder: 'Exemplo: confirmar visita' })}
          </div>
          <div class="toolbar">
            <button type="submit" class="button primary" name="intent" value="save">Salvar proposta</button>
            <button type="submit" class="button" name="intent" value="document">Gerar proposta para cliente</button>
            ${draft.id ? '<button type="submit" class="button" name="intent" value="copy">Salvar como cópia</button>' : ''}
            <button type="submit" class="button" name="intent" value="whatsapp">Salvar e preparar WhatsApp</button>
          </div>
          <p id="proposal-error" class="notice error" role="alert" hidden></p>
          ${statusActions}
        </form></section>
        <div class="stack">${card('Veículo da proposta', `<div id="proposal-vehicle-preview">${proposalVehiclePreview()}</div>`)}
        ${card('Resumo da negociação', `<div id="proposal-summary">${proposalSummary()}</div><p class="field-note section-line">Informe a parcela e o prazo exatamente como constam na cotação do banco.</p>`)}</div>
      </div>
      <section class="card"><div class="card-head"><div><h2>Propostas salvas</h2><p>Encontre uma negociação pelo cliente ou pelo veículo.</p></div>
        <div class="toolbar" id="proposal-filters">${field('Buscar', 'query', proposalFilter.query, { type: 'search', placeholder: 'Cliente ou veículo' })}${select('Situação', 'status', proposalFilter.status, Object.entries(G.labels), { first: 'Todas' })}</div></div>
        <div id="proposal-list">${proposalList()}</div></section></div>`;
  }

  function compareGroup(title, prefix, store) {
    return `<div class="stack"><h3>${h(title)}</h3><div class="fields" id="${prefix}catalog">${catalogFields(prefix, store)}</div></div>`;
  }

  function showAiTest() {
    if (!serverLogin || !canTestAi(profile.id)) return '';
    const sample = aiScenarios.parcela;
    return card('Teste de IA', `<form id="wa-ai-test" class="stack">
      ${select('Cenário fictício', 'scenario', 'parcela', Object.entries(aiScenarios).map(([id, item]) => [id, item.label]))}
      <div class="notice"><p data-ai-context>${h(sample.context)}</p><p class="section-line" data-ai-message>${h(sample.message)}</p></div>
      <div class="toolbar"><button type="submit" class="button primary">Sugerir com IA</button></div>
      <p class="field-note" role="status" hidden></p>
      <p class="notice error" role="alert" hidden></p>
      ${textarea('Sugestão de teste', 'suggestion', '', 'A resposta do Gemini aparecerá aqui para revisão.', 'maxlength="1500"')}
    </form>`, { description: 'O Gemini recebe apenas o cenário fictício escolhido. Revise e edite a resposta aqui.' });
  }

  function showWhatsapp() {
    const proposals = sortedProposals().map((item) => [item.id, `${item.customer} · ${item.vehicle}`]);
    return heading('WhatsApp', 'Prepare a proposta e revise a resposta antes de falar com o cliente.') +
      `<div class="stack"><div class="grid equal">
        ${card('Mensagem da proposta', `<div class="stack" id="wa-message">
          ${select('Proposta salva', 'selected', wa.selected, proposals, { first: 'Escolha uma proposta' })}
          <div class="toolbar">${button('Gerar mensagem', 'generate-message', { primary: true })}</div>
          ${textarea('Mensagem editável', 'message', wa.message, 'A proposta será preenchida aqui.')}
          <div class="toolbar">${button('Copiar mensagem', 'copy-message')}${button('Abrir no WhatsApp', 'open-whatsapp')}${button('Preparar envio com PDF', 'whatsapp-proposal-pdf', { disabled: !wa.selected })}</div>
        </div>`)}
        ${card('Resposta à objeção', `<div class="stack" id="wa-response">
          ${textarea('Mensagem do cliente', 'customer', wa.customer, 'Exemplo: achei que a parcela ficou alta.')}
          ${select('Tipo de objeção', 'kind', wa.kind, objectionTypes, { first: 'Detectar pelo texto' })}
          <div class="toolbar">${button('Resposta padrão', 'objection-response', { primary: true })}${roadmap ? link('Ver status da IA', '#melhorias') : ''}</div>
          ${textarea('Resposta sugerida à objeção', 'response', wa.response, 'A sugestão será preenchida aqui.')}
          <p class="field-note" id="reply-example"${wa.lastKind ? '' : ' hidden'}>${h(replyExample())}</p>
          <div class="toolbar">${button('Copiar resposta', 'copy-response')}${button('Usar na mensagem de WhatsApp', 'use-response')}</div>
        </div>`, { description: `${replyCount} respostas editáveis em ${objectionTypes.length} categorias. Clique novamente para trocar a sugestão.` })}
      </div>${showAiTest()}
      ${card('Comparar com o concorrente', `<div class="stack" id="wa-compare">
        <div class="grid equal">${compareGroup('Veículo da loja', 'store-', wa.store)}${compareGroup('Veículo concorrente', 'competitor-', wa.competitor)}</div>
        <div class="toolbar section-line">${select('Critério', 'criterion', wa.criterion, [['consumo', 'Consumo'], ['segurança', 'Segurança'], ['espaço', 'Espaço'], ['equipamentos', 'Equipamentos'], ['desempenho', 'Desempenho']])}${button('Buscar comparativo no Google', 'compare', { primary: true })}</div>
        <p class="field-note">Confirme o ano, a versão e a fonte antes de citar qualquer vantagem na negociação.</p>
      </div>`, { description: 'Pesquise os dois veículos com o critério que importa ao cliente.' })}</div>`;
  }

  function returnItem(item) {
    let status = ['Hoje', 'violet'];
    if (item.done) status = ['Concluído', 'green'];
    else if (item.nextDate < today) status = ['Atrasado', 'red'];
    else if (item.nextDate > today) status = ['Agendado', 'neutral'];
    return `<div class="list-item"><div><strong>${h(item.customer)}</strong><p>${h(item.nextAction || item.vehicle)}</p><p>${h(G.dateLabel(item.nextDate))}${item.nextTime ? ' · ' + h(item.nextTime) : ''}</p></div><div class="toolbar">${tag(...status)}${button('Abrir', 'open-proposal', { id: item.id, small: true })}</div></div>`;
  }

  function showReturns() {
    const pending = pendingReturns();
    const all = [...pending, ...visibleProposals().filter((item) => item.status === 'open' && item.nextDate && item.done)];
    const filters = { pending: (item) => !item.done, late: (item) => !item.done && item.nextDate < today, today: (item) => !item.done && item.nextDate === today, future: (item) => !item.done && item.nextDate > today, done: (item) => item.done };
    const rows = all.filter(filters[returnFilter]).map((item) => [
      `<strong>${h(item.customer)}</strong><small>${h(item.vehicle)}</small>`, h(item.nextAction || 'Retomar negociação'),
      `${h(G.dateLabel(item.nextDate))}${item.nextTime ? ` às ${h(item.nextTime)}` : ''}`,
      `<div class="toolbar">${button('Abrir proposta', 'open-proposal', { id: item.id, small: true })}${button(item.done ? 'Reabrir retorno' : 'Concluir retorno', 'toggle-return', { id: item.id, small: true })}</div>`,
    ]);
    return heading('Retornos', 'Veja com quem falar e qual é o próximo passo da negociação.') +
      `<div class="stat-grid">${stat('◷', 'Pendentes', pending.length, 'Propostas abertas')}${stat('!', 'Em atraso', pending.filter(filters.late).length, 'Datas anteriores')}${stat('·', 'Hoje', pending.filter(filters.today).length, G.dateLabel(today))}${stat('□', 'Futuros', pending.filter(filters.future).length, 'Próximos dias')}</div>` +
      card('Agenda de retornos', table(['Cliente', 'Próximo passo', 'Data e hora', 'Ações'], rows, 'Nenhum retorno nesta visão.'), { flush: true, action: select('Período e situação', 'returnFilter', returnFilter, [['pending', 'Todos os pendentes'], ['late', 'Em atraso'], ['today', 'Hoje'], ['future', 'Futuros'], ['done', 'Concluídos']]) });
  }

  function stockCover(vehicle) {
    const { photo, illustrative } = vehicleMedia(vehicle);
    const description = `${illustrative ? 'Foto ilustrativa' : 'Foto de capa'} de ${G.vehicleName(vehicle)}`;
    return `<div class="stock-cover">
      ${vehiclePhoto(photo, description, true)}
      ${illustrative ? `<div class="stock-cover-caption">${tag('Foto ilustrativa', 'amber')}</div>` : ''}
    </div>`;
  }

  function resetPlateSearch() {
    plateSearch?.controller.abort();
    plateSearch = undefined;
  }

  async function searchStockPlate(value) {
    const plate = serverLogin ? G.fullPlate(value) : '';
    if (plate && plate === plateSearch?.plate && !plateSearch.failed) return;
    resetPlateSearch();
    if (!plate) return;
    const search = { plate, controller: new AbortController(), pending: true };
    plateSearch = search;
    const timeout = setTimeout(() => search.controller.abort(), 8000);
    try {
      const response = await fetch('/api/stock-plate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plate }),
        signal: search.controller.signal,
      });
      if (!response.ok) throw new Error('Consulta indisponível');
      search.vehicleId = (await response.json()).vehicleId;
    } catch {
      search.failed = true;
    } finally {
      clearTimeout(timeout);
      search.pending = false;
      if (plateSearch === search) refresh('stock-results', stockResults);
    }
  }

  function stockResults() {
    const budget = G.number(stockFilter.budget);
    const query = G.norm(stockFilter.query);
    const fullPlate = serverLogin && G.fullPlate(stockFilter.query);
    if (fullPlate && plateSearch?.pending) return '<p class="field-note" role="status">Buscando pela placa…</p>';
    if (fullPlate && plateSearch?.failed) return '<p class="notice" role="status">Busca pela placa indisponível. Tente pelo final da placa.</p>';
    const vehicles = comeriStock().filter((item) =>
      (!stockFilter.store || stockFilter.store === item.store) &&
      (fullPlate ? item.id === plateSearch?.vehicleId : !query || G.norm(stockLabel(item)).includes(query)) &&
      (!budget || item.price > 0 && item.price <= budget) &&
      (!stockFilter.transmission || item.transmission === stockFilter.transmission) &&
      (!stockFilter.type || item.type === stockFilter.type));
    const alternatives = !query && Boolean(budget || stockFilter.transmission || stockFilter.type);
    const pageCount = Math.ceil(vehicles.length / stockPageSize);
    const visible = alternatives ? vehicles.sort((first, second) => budget ? second.price - first.price : (first.price || Infinity) - (second.price || Infinity)).slice(0, 3) : vehicles.slice((stockPage - 1) * stockPageSize, stockPage * stockPageSize);
    if (!visible.length) return `<div class="card">${empty('Nenhum veículo encontrado. Ajuste os filtros ou cadastre um veículo.')}</div>`;
    const cards = visible.map((item) => `<section class="card stock-item">${stockCover(item)}<div class="card-head"><div>${item.status ? tag(item.status, 'amber') : ''}<h2>${h(G.shortName(item))}</h2><p>${h([item.version, item.yearRange || item.year].filter(Boolean).join(' · '))}</p></div></div><div class="card-body stack">
      <div><strong class="price">${item.price > 0 ? h(G.brl(item.price)) : 'Sob consulta'}</strong><p class="field-note">${h([item.store, item.color, item.plateEnd && `Placa final ${item.plateEnd}`].filter(Boolean).join(' · '))}</p><p class="field-note">${h([item.transmission, stockMileage(item) || 'Quilometragem a confirmar'].filter(Boolean).join(' · '))}</p>${budget ? `<p class="field-note">${h(G.brl(budget - item.price))} abaixo do orçamento</p>` : ''}</div>
      <div class="toolbar">${button('Ver ficha', 'stock-details', { id: item.id, primary: true })}${profile.role === 'admin' ? button(item.id.startsWith('vw-report-') ? 'Editar fotos' : 'Editar', item.id.startsWith('vw-report-') ? 'stock-photos' : 'stock-dialog', { id: item.id }) : ''}</div></div></section>`);
    const pagination = !alternatives && pageCount > 1 ? `<div class="toolbar">${button('Página anterior', 'stock-page', { id: stockPage - 1, disabled: stockPage <= 1 })}<span class="field-note">Página ${stockPage} de ${pageCount}</span>${button('Próxima página', 'stock-page', { id: stockPage + 1, disabled: stockPage >= pageCount })}</div>` : '';
    return `<p class="field-note">${vehicles.length} veículo(s) encontrado(s).${alternatives ? ' Até três alternativas são exibidas.' : ''}</p><div class="tri-grid">${cards.join('')}</div>${pagination}`;
  }

  function showStock() {
    return heading('Estoque', inventory.date ? `COMERI VW · Relatório de ${G.dateLabel(inventory.date)}` : "Veículos de demonstração para testar propostas e fotos.", profile.role === 'admin' ? button('+ Cadastrar veículo', 'stock-dialog', { primary: true }) : '') +
      `<div class="stack">${card('Buscar no estoque', `<div class="fields four" id="stock-filters">${field(serverLogin ? 'Modelo ou placa' : 'Modelo ou final da placa', 'query', stockFilter.query, { type: 'search', placeholder: serverLogin ? 'Ex.: Polo, ABC1D23 ou 1D23' : 'Ex.: Polo ou 1D23', attrs: 'autocomplete="off"' })}${select('Unidade', 'store', stockFilter.store, inventory.stores, { first: 'Todas' })}${amount('Orçamento máximo (R$)', 'budget', stockFilter.budget)}${select('Câmbio', 'transmission', stockFilter.transmission, ['Manual', 'Automático'], { first: 'Todos' })}${select('Categoria', 'type', stockFilter.type, ['Hatch', 'SUV', 'Sedã', 'Picape', 'Moto', 'Outro'], { first: 'Todas' })}<div class="toolbar">${button('Limpar filtros', 'clear-stock')}</div></div>`)}
      <div class="stack" id="stock-results">${stockResults()}</div>
      ${comeriStock().some((vehicle) => vehicleMedia(vehicle).illustrative) ? '<div><button class="text-button" type="button" data-action="photo-credits">Créditos das imagens</button></div>' : ''}</div>`;
  }

  function showResults() {
    const result = G.monthly(visibleProposals(), resultMonth);
    const rows = [...result.closed].sort((first, second) => second.closedDate.localeCompare(first.closedDate)).map((item) => [
      `<strong>${h(item.customer)}</strong><small>${h(item.vehicle)}</small>${proposalOwner(item)}`, h(G.dateLabel(item.closedDate)), statusTag(item.status),
      item.status === 'won' ? `${h(G.brl(item.finalValue ?? item.price))}<small>${h(item.finalKind || item.kind)}</small>` : h(item.lossReason || '—'),
      item.status === 'won' && G.hasTrade(item.finalKind || item.kind) ? `${h(G.brl(item.finalTrade))}<small>${h(item.plate || '—')}</small>` : '—',
      item.status === 'won' ? button('Editar venda', 'sale-dialog', { id: item.id, small: true }) : button('Abrir', 'open-proposal', { id: item.id, small: true }),
    ]);
    return heading('Resultados mensais', 'Veja as negociações encerradas e o valor final registrado nas vendas.', field('Mês dos resultados', 'resultMonth', resultMonth, { type: 'month' })) +
      `<div class="stat-grid">${stat('✓', 'Vendas realizadas', result.won.length, monthLabel(resultMonth))}${stat('×', 'Vendas não realizadas', result.lost.length, monthLabel(resultMonth))}${stat('$', 'Total vendido', G.brl(result.revenue), 'Soma dos valores finais')}${stat('%', 'Conversão', `${result.rate}%`, 'Entre negociações encerradas')}</div>` +
      card('Negociações encerradas', table(['Cliente e veículo', 'Data', 'Situação', 'Valor ou motivo', 'Troca', 'Ação'], rows, 'Nenhuma negociação encerrada no mês selecionado.'), { flush: true, action: '<a class="text-button" href="#propostas">Ver propostas em aberto</a>' });
  }

  function ruleFields(values) {
    return [
      field('Quilometragem de referência por ano', 'annualKm', values.annualKm, { type: 'number', required: true, attrs: 'min="0" step="1"' }),
      amount('Ajuste por km excedente (R$)', 'extraKmRate', values.extraKmRate, true),
      field('Preço de anúncio (% da referência)', 'listingPercent', values.listingPercent, { type: 'number', required: true, attrs: 'min="0" max="200" step="0.01"' }),
      field('Margem-alvo (% do anúncio)', 'marginPercent', values.marginPercent, { type: 'number', required: true, attrs: 'min="0" max="100" step="0.01"' }),
    ].join('');
  }

  function showRules() {
    const rules = data.exceptions.map((rule) => `<div class="list-item"><div><strong>${h(rule.name)}</strong><p>${h(G.vehicleName(rule) || 'Todos os veículos')} · ${h(rule.minKm || 0)} km a ${h(rule.maxKm || 'sem limite')}</p></div><div class="toolbar">${button('Editar', 'rule-dialog', { id: rule.id })}${button('Remover', 'rule-remove', { id: rule.id })}</div></div>`).join('');
    return heading('Regras da loja', 'Configure e compare hipóteses de avaliação para validar com a Comeri.') +
      `<div class="stack"><p class="notice">Estas são regras de demonstração. Compare os resultados com avaliações reais antes de usar valores comerciais.</p><div class="grid equal">
        ${card('Regra geral', `<form id="rules-form" class="stack"><div class="fields">${ruleFields(data.rules)}</div><div class="toolbar"><button class="button primary" type="submit">Salvar regra geral</button></div></form>`, { description: 'A regra geral se aplica quando nenhuma exceção é encontrada.' })}
        ${card('Exceções por veículo', `<div class="list">${rules || '<p class="field-note">Nenhuma exceção cadastrada.</p>'}</div>`, { description: 'A regra que coincide em mais campos tem prioridade.', action: button('+ Nova exceção', 'rule-dialog') })}
      </div>${card('Arquivo de regras do piloto', `<div class="stack"><p class="field-note">Importe ou exporte as regras em JSON deste app. A compatibilidade com o arquivo do Giro SP depende de validar o formato original.</p><div class="toolbar">${button('Exportar regras', 'export-rules')}<label class="button" for="import-rules">Importar regras</label><input type="file" id="import-rules" accept=".json,application/json" hidden></div></div>`)}</div>`;
  }

  function showRoadmap() {
    return heading('O que falta', 'Pontos para avaliar antes de levar o Giro à operação da Comeri.') +
      `<div class="stack">${card('Roteiro para testar o piloto', `<div class="toolbar">${link('Avaliar a troca', '#avaliacao', true)}${link('Montar proposta', '#propostas')}${link('Preparar WhatsApp', '#whatsapp')}${link('Acompanhar resultados', '#resultados')}</div>`, { description: 'Teste uma negociação com troca e financiamento, registre o retorno e marque o resultado da venda.' })}
      <div class="roadmap">${roadmap.map(([title, label, color, text, next], index) => `<details${index < 2 ? ' open' : ''}><summary>${h(title)} ${tag(label, color)}</summary><section><p>${h(text)}</p><p>${h(next)}</p></section></details>`).join('')}</div></div>`;
  }

  const views = { inicio: showHome, avaliacao: showEvaluation, propostas: showProposals, whatsapp: showWhatsapp, retornos: showReturns, estoque: showStock, resultados: showResults, regras: showRules, melhorias: showRoadmap };

  function canView(key) {
    if (key === 'regras') return profile?.role === 'admin';
    if (key === 'melhorias') return Boolean(roadmap);
    return Object.hasOwn(views, key);
  }

  function route() {
    const key = window.location.hash.slice(1);
    return canView(key) ? key : 'inicio';
  }

  function render() {
    if (!profile) return;
    const page = route();
    const navigation = Object.entries(routes).filter(([key]) => canView(key))
      .map(([key, [label, glyph]]) => `<a class="nav-link${key === 'melhorias' ? ' menu-end' : ''}" href="#${key}"${key === page ? ' aria-current="page"' : ''}>${icon(glyph)}${h(label)}</a>`).join('');
    document.title = `${routes[page][0]} | Giro Seminovos`;
    app.innerHTML = `<div class="shell"><aside class="sidebar">
      <div class="brand"><div class="brand-mark" aria-hidden="true">G</div><div><strong>Giro Seminovos</strong><small>Comeri</small></div></div>
      <nav class="menu" aria-label="Módulos do Giro">${navigation}</nav>
    </aside><main class="main" id="workspace" tabindex="-1">
      <header class="topbar"><div class="topbar-path">Comeri <span class="crumb" aria-hidden="true">/</span> <strong>${h(routes[page][0])}</strong></div>
        <div class="topbar-profile">${serverLogin
          ? `<div class="topbar-account"><div><strong>${h(profile.name)}</strong><p class="field-note">${h(profile.role === 'seller' ? 'Vendedor · Matriz' : profile.label)}</p></div>${button('Sair', 'logout', { small: true })}</div>`
          : select('Perfil de teste', 'activeProfile', profile.id, profiles.map((item) => [item.id, `${item.name} · ${item.label}`]))}
          <p class="field-note">${storageOK ? 'Dados deste navegador' : 'Salvamento indisponível'}</p>
        </div></header>
      <div class="content">${views[page]()}</div></main></div>`;
  }

  function go(page) {
    if (route() === page) render();
    else window.location.hash = page;
  }

  window.addEventListener('hashchange', () => {
    render();
    if (window.location.hash !== '#workspace') {
      window.scrollTo(0, 0);
      document.querySelector('#workspace')?.focus({ preventScroll: true });
    }
  });

  function refresh(id, output) {
    const element = document.getElementById(id);
    if (element) element.innerHTML = output();
  }

  function openProposal(id) {
    const proposal = findProposal(id);
    if (!proposal) return;
    draft = { ...proposal };
    go('propostas');
    document.getElementById('workspace')?.scrollIntoView();
  }

  function newProposal() {
    draft = G.emptyProposal();
    Object.assign(wa, { selected: '', message: '', customer: '', response: '', kind: '', lastKind: '', variant: -1 });
    go('propostas');
    document.getElementById('workspace')?.scrollIntoView();
  }

  function showDialog(title, form, submitLabel, body, id = '') {
    dialog.innerHTML = `<h2 id="dialog-title">${h(title)}</h2><form data-form="${h(form)}" data-id="${h(id)}" class="stack">${body}<p class="notice error" role="alert" hidden></p><div class="dialog-actions">${button('Cancelar', 'cancel-dialog')}<button type="submit" class="button primary">${h(submitLabel)}</button></div></form>`;
    dialog.showModal();
  }

  function proposalDocumentPhotos(vehicle, name) {
    if (!vehicle) return '';
    const { photo, illustrative, album } = vehicleMedia(vehicle);
    const original = inventory.vehicles.find((item) => item.id === vehicle.id);
    const gallery = original && !illustrative && photo && album &&
      photo === safePhotoLink(original.photoUrl) && album === safePhotoLink(original.albumUrl)
      ? original.gallery ?? [] : [];
    const photos = [...new Set([photo, ...gallery.map(safePhotoLink)].filter(Boolean))].slice(0, 3);
    if (!photos.length && !album) return '';
    return `<section class="proposal-document-photos">
      ${photos.length ? `<div class="proposal-photo-grid" data-count="${photos.length}">${photos.map((src, index) => `<div class="vehicle-photo">
        <img src="${h(src)}" alt="${h(illustrative ? `Foto ilustrativa de ${name}` : `Foto ${index + 1} de ${name}`)}" referrerpolicy="no-referrer">
        <span hidden>Foto indisponível</span></div>`).join('')}</div>` : ''}
      ${illustrative ? '<p class="proposal-photo-caption"><strong>Foto ilustrativa</strong> · Ano, versão e cor podem variar.</p>' : ''}
      ${album ? `<a class="proposal-album" href="${h(album)}" target="_blank" rel="noopener noreferrer">Mais fotos do veículo</a>` : ''}
    </section>`;
  }

  function showProposalDocument(item, message) {
    const issued = G.dateKey();
    const vehicle = comeriStock().find((entry) => entry.id === item.vehicleId);
    const details = [
      ['Marca / modelo', item.vehicle],
      ['Ano / modelo', vehicle?.yearRange || vehicle?.year],
      ['Cor', vehicle?.color],
      ['Quilometragem', stockMileage(vehicle)],
      ['Câmbio', vehicle?.transmission],
      ['Final da placa', vehicle?.plateEnd],
      ['Loja', vehicle?.store],
    ].filter(([, value]) => G.clean(value));
    const finance = G.hasFinance(item.kind);
    const trade = G.hasTrade(item.kind);
    const values = G.deal(item);
    const rows = [['Preço negociado', G.brl(item.price)]];
    if (trade) rows.push(['Crédito líquido da troca', G.brl(values.trade)]);
    if (finance) rows.push(['Entrada em dinheiro', G.brl(values.cash)]);
    const total = [finance ? 'Saldo a financiar' : trade ? 'Saldo a pagar' : 'Valor à vista', G.brl(values.balance), true];
    const priceRows = finance || trade ? [...rows, total] : [total];
    const financeRows = [['Entrada em dinheiro', G.brl(values.cash)]];
    if (item.term && G.number(item.payment)) financeRows.push(['Cotação do banco', `${item.term} parcelas de ${G.brl(item.payment)}`]);
    const tradeRows = [['Avaliação do veículo', G.brl(item.trade)]];
    if (G.number(item.payoff)) tradeRows.push(['Quitação', G.brl(item.payoff)]);
    tradeRows.push(['Crédito líquido', G.brl(values.trade)]);
    const photos = proposalDocumentPhotos(vehicle, item.vehicle);
    const illustration = vehicle && vehicleMedia(vehicle).illustrative ? vehicle.illustration : null;

    const firstName = item.customer.split(/\s+/)[0];
    const defaultMessage = `Olá, ${firstName}! Segue em anexo a proposta do ${item.vehicle}, com as condições da negociação. Se tiver alguma dúvida, estou à disposição.`;
    dialog.innerHTML = `<div class="proposal-document-actions">
      <div class="toolbar">
        ${button('Voltar', 'cancel-dialog')}
        ${button('Baixar PDF', 'download-proposal', { disabled: true })}
        ${button('Baixar PDF e abrir WhatsApp', 'whatsapp-proposal', { primary: true, disabled: true })}
        <button type="button" class="button primary" data-action="share-proposal" hidden>Compartilhar PDF e mensagem</button>
      </div>
      <p class="field-note" id="proposal-delivery-status" role="status">Preparando o PDF…</p>
    </div>
    <details class="proposal-message">
      <summary>Mensagem para o WhatsApp</summary>
      ${textarea('Mensagem editável', 'deliveryMessage', message || defaultMessage)}
      <div class="toolbar">
        ${button('Copiar mensagem', 'copy-delivery-message', { small: true })}
        ${button('Imprimir ou salvar em PDF', 'print-proposal', { small: true })}
      </div>
    </details>
    <article class="proposal-document" aria-labelledby="dialog-title">
      <header class="proposal-document-header">
        <div class="proposal-document-masthead">
          <img class="proposal-document-logo" src="logo-grupo-comeri.png" alt="Grupo Comeri" width="148" height="56">
        </div>
        <div class="proposal-document-title">
          <h2 id="dialog-title">Proposta comercial</h2>
          <p class="proposal-document-brand">COMERI VW · SEMINOVOS</p>
          <p>Emitida em <time datetime="${issued}">${G.dateLabel(issued)}</time></p>
        </div>
      </header>
      <section class="proposal-document-client">
        <h3>Dados do cliente</h3>
        ${summary([['Cliente', item.customer], ...(item.phone ? [['Telefone', item.phone]] : [])])}
      </section>
      <section class="proposal-document-vehicle">
        <h3>Detalhes do veículo</h3>
        <div class="proposal-vehicle-layout${photos ? ' with-photos' : ''}">
          ${photos}
          <div class="proposal-vehicle-specs">${summary(details)}</div>
        </div>
      </section>
      <section class="proposal-document-terms">
        <h3>Valores da proposta</h3>
        <p>${h(item.kind)}</p>
        ${summary(priceRows)}
      </section>
      ${finance || trade ? `<section class="proposal-document-payment">
        <h3>Condições de pagamento</h3>
        <div class="proposal-payment-grid">
          ${finance ? `<section><h4>Financiamento</h4>${summary(financeRows)}
            <p>Financiamento sujeito à análise e aprovação do banco.</p></section>` : ''}
          ${trade ? `<section><h4>Veículo na troca</h4>${summary(tradeRows)}</section>` : ''}
        </div>
      </section>` : ''}
      ${item.customerNote ? `<section class="proposal-document-note"><h3>Observações</h3><p>${h(item.customerNote)}</p></section>` : ''}
      ${illustration ? `<p class="proposal-document-small proposal-image-credit">Créditos da foto: ${photoCredit(illustration)}</p>` : ''}
    </article>`;
    const printDocument = dialog.querySelector('.proposal-document').cloneNode(true);
    printDocument.removeAttribute('aria-labelledby');
    printDocument.querySelector('#dialog-title').removeAttribute('id');
    proposalPrint.replaceChildren(printDocument);
    dialog.showModal();
    const delivery = { phone: item.phone, status: dialog.querySelector('#proposal-delivery-status') };
    proposalDelivery = delivery;
    prepareProposalFile(delivery, item.vehicle);
  }

  async function prepareProposalFile(delivery, name) {
    try {
      const article = dialog.querySelector('.proposal-document');
      const { file, missing } = await window.GiroProposalPdf.create(article, name);
      if (!dialog.open || !dialog.contains(delivery.status)) return;
      delivery.file = file;
      dialog.querySelector('[data-action="download-proposal"]').disabled = false;
      dialog.querySelector('[data-action="whatsapp-proposal"]').disabled = false;
      const canShare = navigator.share && navigator.canShare?.({ files: [file] });
      dialog.querySelector('[data-action="share-proposal"]').hidden = !canShare;
      const howToSend = canShare
        ? 'Compartilhe o arquivo ou baixe para anexá-lo à conversa.'
        : 'Ao abrir o WhatsApp, anexe o PDF baixado à conversa.';
      delivery.status.textContent = (missing ? 'Algumas fotos não puderam ser incluídas no arquivo. ' : '') + howToSend;
    } catch {
      if (dialog.contains(delivery.status)) {
        dialog.querySelector('.proposal-message').open = true;
        delivery.status.textContent = 'O PDF não pôde ser preparado. Use “Imprimir ou salvar em PDF”.';
      }
    }
  }

  function downloadProposalFile() {
    const file = proposalDelivery?.file;
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function deliveryMessage() {
    return G.clean(dialog.querySelector('[name="deliveryMessage"]').value);
  }

  async function shareProposalFile() {
    const delivery = proposalDelivery;
    if (!delivery?.file) return;
    try {
      await navigator.share({ files: [delivery.file], text: deliveryMessage() });
    } catch (error) {
      if (error.name !== 'AbortError' && dialog.contains(delivery.status)) {
        delivery.status.textContent = 'O compartilhamento não abriu. Use “Baixar PDF e abrir WhatsApp”.';
      }
    }
  }

  async function printProposalDocument() {
    const printButton = dialog.querySelector('[data-action="print-proposal"]');
    const pending = [...proposalPrint.querySelectorAll('img')].filter((photo) => !photo.complete);
    if (pending.length) {
      printButton.disabled = true;
      let timeout;
      await Promise.race([
        Promise.allSettled(pending.map((photo) => photo.decode())),
        new Promise((resolve) => { timeout = setTimeout(resolve, 5000); }),
      ]);
      clearTimeout(timeout);
      printButton.disabled = false;
    }
    if (!dialog.open || !dialog.contains(printButton)) return;
    const title = document.title;
    document.title = 'Proposta comercial - Comeri Seminovos';
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  }

  function saleDialog(id) {
    const proposal = findProposal(id);
    if (!proposal) return;
    const closed = proposal.status === 'won';
    const kind = closed ? proposal.finalKind || proposal.kind : proposal.kind;
    const value = closed ? proposal.finalValue ?? proposal.price : proposal.price;
    const appraisal = closed ? proposal.finalTrade ?? proposal.trade : proposal.trade;
    showDialog(closed ? 'Editar dados da venda' : 'Registrar venda realizada', 'sale', 'Salvar venda', `
      <p>${h(proposal.customer)} · ${h(proposal.vehicle)}</p>
      <div class="fields">
        ${amount('Valor final da venda (R$)', 'finalValue', value, true, '', 0.01)}
        ${field('Data da venda', 'closedDate', proposal.closedDate || today, { type: 'date', required: true, attrs: `max="${today}"` })}
        ${select('Tipo de negociação', 'finalKind', kind, G.kinds)}
      </div><div id="sale-trade" class="fields"${G.hasTrade(kind) ? '' : ' hidden'}>
        ${amount('Avaliação bruta da troca (R$)', 'finalTrade', appraisal, G.hasTrade(kind))}
        ${field('Placa do veículo recebido', 'plate', proposal.plate, { required: G.hasTrade(kind), attrs: 'maxlength="8" pattern="[A-Za-z]{3}-?[0-9][A-Za-z0-9][0-9]{2}"', placeholder: 'ABC1D23' })}
      </div>`, id);
  }

  function lossDialog(id) {
    const proposal = findProposal(id);
    if (!proposal) return;
    showDialog('Registrar venda não realizada', 'loss', 'Encerrar negociação', `
      <p>${h(proposal.customer)} · ${h(proposal.vehicle)}</p><div class="fields">
      ${field('Data de encerramento', 'closedDate', today, { type: 'date', required: true, attrs: `max="${today}"` })}
      ${select('Motivo da perda', 'lossReason', '', ['Preço', 'Avaliação da troca', 'Financiamento', 'Estoque', 'Cliente desistiu', 'Outro'], { first: 'Selecione, se souber' })}</div>`, id);
  }

  function stockDialog(id) {
    const vehicle = data.stock.find((item) => item.id === id) ?? {};
    showDialog(id ? 'Editar veículo' : 'Cadastrar veículo', 'stock', 'Salvar veículo', `<div class="fields">
      ${field('Marca', 'brand', vehicle.brand, { required: true })}${field('Modelo', 'model', vehicle.model, { required: true })}
      ${field('Versão', 'version', vehicle.version, { required: true })}${field('Ano-modelo', 'year', vehicle.year, { type: 'number', required: true, attrs: 'min="1900" step="1"' })}
      ${select('Câmbio', 'transmission', vehicle.transmission || 'Manual', ['Manual', 'Automático'])}
      ${select('Categoria', 'type', vehicle.type || 'Hatch', ['Hatch', 'SUV', 'Sedã', 'Picape', 'Moto', 'Outro'])}
      ${select('Unidade', 'store', vehicle.store || inventory.stores[0], inventory.stores)}
      ${field('Quilometragem', 'km', vehicle.km, { type: 'number', required: true, attrs: 'min="0" step="1"' })}
      ${amount('Preço de anúncio (R$)', 'price', vehicle.price, true, '', 0.01)}
      ${field('URL da foto de capa', 'photoUrl', vehicle.photoUrl, { type: 'url', wide: true, placeholder: 'https://…' })}
      ${field('Link do álbum completo', 'albumUrl', vehicle.albumUrl, { type: 'url', wide: true, placeholder: 'https://…' })}</div>`, id);
  }

  function stockPhotosDialog(id) {
    const vehicle = comeriStock().find((item) => item.id === id);
    if (!vehicle) return;
    showDialog('Fotos do veículo', 'stock-photos', 'Salvar links', `<p>${h(stockLabel(vehicle))}</p>
      ${field('URL da foto de capa', 'photoUrl', vehicle.photoUrl, { type: 'url', placeholder: 'https://…' })}
      ${field('Link do álbum completo', 'albumUrl', vehicle.albumUrl, { type: 'url', placeholder: 'https://…' })}`, id);
  }

  async function showStockDetails(id) {
    const vehicle = comeriStock().find((item) => item.id === id);
    if (!vehicle) return;
    const { photo, illustrative, album } = vehicleMedia(vehicle);
    const name = G.vehicleName(vehicle);
    const record = autoAvaliarFor(vehicle);
    const hasVinLookup = serverLogin && /^vw-report-[a-f0-9]{16}$/.test(id);
    const stats = [
      ['Ano/modelo', vehicle.yearRange || vehicle.year],
      ['Quilometragem', stockMileage(vehicle) || 'A confirmar'],
      ['Cor', vehicle.color],
      ['Câmbio', vehicle.transmission || record?.transmission],
      ['Final da placa', vehicle.plateEnd],
    ].filter(([, value]) => G.clean(value));
    dialog.innerHTML = `<article class="stock-details">
      <header class="stock-details-header">
        <div>
          <div class="stock-details-location">${vehicle.store ? h(vehicle.store) : ''}${vehicle.status ? tag(vehicle.status, vehicle.status === 'Bloqueado' ? 'amber' : 'neutral') : ''}</div>
          <h2 id="dialog-title">${h([vehicle.brand, vehicle.model].filter(Boolean).join(' ') || name)}</h2>
          ${vehicle.version ? `<p>${h(vehicle.version)}</p>` : ''}
        </div>
        <div class="stock-details-price"><span>Preço de anúncio</span><strong>${vehicle.price > 0 ? h(G.brl(vehicle.price)) : 'Sob consulta'}</strong></div>
      </header>
      <div class="stock-details-content">
        ${photo || album ? `<figure class="stock-details-media">
          ${vehiclePhoto(photo, `${illustrative ? 'Foto ilustrativa' : 'Foto de capa'} de ${name}`)}
          ${illustrative || album ? `<figcaption class="toolbar">${illustrative ? tag('Foto ilustrativa', 'amber') : ''}${album ? link('Mais fotos', album, false, true) : ''}</figcaption>` : ''}
        </figure>` : ''}
        <dl class="stock-details-specs">
          ${stats.map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}
          <div class="stock-vin"><dt>Chassi</dt><dd id="stock-vin-value" aria-live="polite">${hasVinLookup ? 'Consultando…' : 'Indisponível'}</dd></div>
        </dl>
        ${stockEvaluationDetails(vehicle, record)}
      </div>
      <div class="dialog-actions stock-details-actions">${button('Fechar', 'cancel-dialog')}${button('Usar na proposta', 'stock-proposal', { id, primary: true, disabled: vehicle.status === 'Bloqueado' })}</div>
    </article>`;
    if (!dialog.open) dialog.showModal();
    if (!hasVinLookup) return;
    const output = dialog.querySelector('#stock-vin-value');
    let text = 'Chassi indisponível. Abra a ficha novamente para tentar.';
    try {
      const response = await fetch(`/api/stock-vehicle?id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000) });
      if (response.ok) text = (await response.json()).vin ?? 'Indisponível';
    } catch {}
    if (dialog.open && output.isConnected) output.textContent = text;
  }

  function showPhotoCredits() {
    const illustrations = new Map(comeriStock().filter((vehicle) => vehicleMedia(vehicle).illustrative)
      .map((vehicle) => [vehicle.illustration.image, vehicle.illustration]));
    dialog.innerHTML = `<h2 id="dialog-title">Créditos das imagens</h2><div class="list">${[...illustrations.values()].map((illustration) =>
      `<div class="list-item"><div><strong>${h(illustration.title)}</strong><p>${photoCredit(illustration)}</p></div></div>`).join('')}</div>
      <div class="dialog-actions">${button('Fechar', 'cancel-dialog')}</div>`;
    dialog.showModal();
  }

  function stockEvaluationDetails(vehicle, record) {
    const url = autoAvaliarUrl(record?.evaluationId);
    if (!url) return profile.role === 'admin'
      ? `<div class="toolbar">${button('Vincular Auto Avaliar', 'stock-autoavaliar-edit', { id: vehicle.id, small: true })}</div>` : '';
    const rows = [['ID da avaliação', record.evaluationId], ...autoAvaliarFields.map(([key, label]) => [
      label, key === 'date' && record.date ? G.dateLabel(record.date) : record[key],
    ])].filter(([, value]) => G.clean(value));
    return `<details class="stock-evaluation">
      <summary>Avaliação vinculada no Auto Avaliar</summary>
      <div class="stock-evaluation-content stack">
        ${summary(rows)}
        <div class="toolbar">
          ${link('Abrir avaliação no Auto Avaliar', url, false, true)}
          ${profile.role === 'admin' ? button('Editar vínculo', 'stock-autoavaliar-edit', { id: vehicle.id }) : ''}
        </div>
      </div>
    </details>`;
  }

  function stockAutoAvaliarEdit(id) {
    const vehicle = comeriStock().find((item) => item.id === id);
    if (!vehicle) return;
    const record = autoAvaliarFor(vehicle) ?? {};
    showDialog('Vincular avaliação do Auto Avaliar', 'stock-autoavaliar-edit', 'Salvar vínculo', `<p>${h(stockLabel(vehicle))}</p>
      <div class="fields">
        ${field('ID da avaliação', 'evaluationId', record.evaluationId, { required: true, attrs: 'inputmode="numeric" maxlength="15" pattern="[0-9]{1,15}"' })}
        ${autoAvaliarFields.map(([key, label, options]) => field(label, key, record[key], options)).join('')}
      </div><p class="field-note">Use o número no fim do link da ficha. As edições manuais ficam neste navegador.</p>`, id);
  }

  function ruleDialog(id) {
    const rule = data.exceptions.find((item) => item.id === id) ?? data.rules;
    showDialog(id ? 'Editar exceção' : 'Criar exceção', 'exception', 'Salvar exceção', `<div class="fields">
      ${field('Nome da regra', 'name', rule.name, { required: true, wide: true })}
      ${field('Marca', 'brand', rule.brand)}${field('Modelo', 'model', rule.model)}
      ${field('Versão', 'version', rule.version)}${field('Ano-modelo', 'year', rule.year, { type: 'number', attrs: 'min="1900" step="1"' })}
      ${field('Quilometragem mínima', 'minKm', rule.minKm, { type: 'number', attrs: 'min="0" step="1"' })}
      ${field('Quilometragem máxima', 'maxKm', rule.maxKm, { type: 'number', attrs: 'min="0" step="1"' })}
      ${ruleFields(rule)}</div><p>Deixe os filtros em branco para aplicar a exceção a todos os veículos.</p>`, id);
  }

  function uniqueCatalogItem(fields) {
    const matches = G.catalog.filter((item) => ['brand', 'model', 'version', 'year'].every((part) => !G.clean(fields[part]) || G.norm(fields[part]) === G.norm(item[part])));
    return G.clean(fields.model) && matches.length === 1 ? matches[0] : null;
  }

  function sampleFipe() {
    const sample = uniqueCatalogItem(assessment);
    if (!sample) return notify('Escolha um veículo do catálogo com marca e modelo ou informe o valor consultado na FIPE.');
    const { brand, model, version, year, fipe } = sample;
    assessment = { ...assessment, brand, model, version, year, fipe, fipeMonth: currentMonth, fipeSource: 'Catálogo de demonstração', fipeCode: '', fipeReference: '' };
    render();
    notify('Valor de demonstração preenchido.');
  }

  function showFipeLookup() {
    showDialog('Buscar valor FIPE', 'fipe-lookup', 'Usar valor na avaliação', `
      <p>Selecione a marca, a versão e o ano-modelo com o combustível.</p>
      ${select('Marca FIPE', 'fipeBrand', '', [], { first: 'Selecione', required: true })}
      ${select('Modelo ou versão FIPE', 'fipeModel', '', [], { first: 'Selecione', required: true })}
      ${select('Ano-modelo e combustível', 'fipeYear', '', [], { first: 'Selecione', required: true })}
      <p class="field-note" role="status"></p>
      <div class="toolbar" id="fipe-retry" hidden>${button('Tentar novamente', 'retry-fipe')}</div>`);
    loadFipeOptions(dialog.querySelector('form'), 'fipeBrand');
  }

  function showTradeLookup() {
    tradeResults = [];
    showDialog('Buscar avaliação no Auto Avaliar', 'trade-lookup', 'Buscar pela placa', `
      ${field('Placa completa ou final da placa', 'plate', '', { required: true, placeholder: 'Ex.: ABC1D23 ou 1D23', attrs: 'maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false"' })}
      <div id="trade-lookup-results" class="stack" aria-live="polite"></div>`);
  }

  async function lookupTrade(form) {
    const output = form.querySelector('#trade-lookup-results');
    const control = form.querySelector('[type="submit"]');
    const input = form.elements.plate.value;
    const plate = G.fullPlate(input) || G.plateSuffix(input);
    form.querySelector('[role="alert"]').hidden = true;
    tradeResults = [];
    if (!plate) {
      output.replaceChildren();
      return formError(form, 'Digite a placa completa ou os quatro caracteres finais.');
    }
    control.disabled = true;
    form.elements.plate.readOnly = true;
    output.innerHTML = '<p class="field-note">Buscando avaliações…</p>';
    try {
      const response = await fetch('/api/trade-lookup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plate }), signal: AbortSignal.timeout(12000),
      });
      const data = await response.json();
      if (!dialog.open || !dialog.contains(form)) return;
      if (!response.ok) return formError(form, data.error || 'Não foi possível consultar o Auto Avaliar.');
      tradeResults = data.results;
      const count = data.vehicleCount;
      output.innerHTML = `<p class="field-note">Relatórios até ${h(G.dateLabel(data.lastDate))}.</p>
        ${count > 1 ? `<p class="field-note">${h(count)} veículos com esse final. Confira o modelo, a data e a loja antes de selecionar.</p>` : ''}
        ${count > tradeResults.length ? `<p class="field-note">Exibindo ${tradeResults.length} resultados. Digite a placa completa para refinar a busca.</p>` : ''}
        ${tradeResults.length ? tradeResults.map((result, index) => `<section class="list-item">
          <div><strong>${h(G.vehicleName(result))}</strong><p>${h([G.dateLabel(result.date), result.store, result.status].filter(Boolean).join(' · '))}</p>
          ${result.appraisal > 0 ? `<p>Valor avaliado: ${h(G.brl(result.appraisal))}</p>` : ''}</div>
          ${button('Usar dados da avaliação', 'trade-apply', { id: index, primary: index === 0 })}
        </section>`).join('') : '<p>Nenhuma avaliação encontrada nos relatórios importados.</p>'}`;
    } catch {
      if (dialog.open && dialog.contains(form)) formError(form, 'Não foi possível consultar o Auto Avaliar. Tente novamente.');
    } finally {
      if (output.textContent === 'Buscando avaliações…') output.replaceChildren();
      control.disabled = false;
      form.elements.plate.readOnly = false;
    }
  }

  function applyTradeLookup(index) {
    const result = tradeResults[index];
    if (!result || !dialog.querySelector('[data-form="trade-lookup"]')) return;
    assessment = {
      brand: result.brand, model: result.model, version: result.version, year: result.year,
      km: result.km ?? '', fipe: result.fipe > 0 ? result.fipe : '', fipeMonth: '',
      fipeSource: result.fipe > 0 ? 'Auto Avaliar · referência histórica' : '',
      fipeCode: result.fipeCode, fipeReference: result.fipeCode ? 'Auto Avaliar' : '',
      extra: result.expenses ?? '', autoAvaliar: result,
    };
    tradeResults = [];
    dialog.close();
    render();
    notify('Dados do Auto Avaliar preenchidos. Revise os valores antes da proposta.');
  }

  async function getFipe(path) {
    const response = await fetch(`${fipeApi}/${path}`, { signal: AbortSignal.timeout(10000) });
    if (response.status === 429) throw new Error('A FipeAPI atingiu o limite de consultas. Tente mais tarde ou preencha o valor manualmente.');
    if (response.status === 404) throw new Error('A FipeAPI não encontrou uma referência para esse veículo.');
    if (!response.ok) throw new Error('A consulta à FipeAPI falhou. Tente novamente ou preencha o valor manualmente.');
    try {
      return await response.json();
    } catch {
      throw new Error('A FipeAPI retornou uma resposta inválida. Tente novamente.');
    }
  }

  function setFipeBusy(form, busy) {
    form.querySelectorAll('select').forEach((input) => { input.disabled = busy || input.options.length === 1; });
    form.querySelector('[type="submit"]').disabled = busy || !form.elements.fipeYear.value;
    form.querySelector('[role="status"]').textContent = busy ? 'Consultando FipeAPI…' : '';
    if (busy) form.querySelector('[role="alert"]').hidden = true;
  }

  async function loadFipeOptions(form, step) {
    const { fipeBrand, fipeModel, fipeYear } = form.elements;
    const paths = {
      fipeBrand: 'brands',
      fipeModel: `brands/${fipeBrand.value}/models`,
      fipeYear: `brands/${fipeBrand.value}/models/${fipeModel.value}/years`,
    };
    const retry = form.querySelector('#fipe-retry');
    retry.hidden = true;
    form.dataset.fipeStep = step;
    setFipeBusy(form, true);
    try {
      const path = paths[step];
      let options = fipeOptions.get(path);
      if (!options) {
        const response = await getFipe(path);
        options = Array.isArray(response) ? response : response?.models;
        if (!Array.isArray(options)) throw new Error('A FipeAPI retornou uma lista inválida.');
        fipeOptions.set(path, options);
      }
      if (dialog.open && dialog.contains(form)) {
        const input = form.elements[step];
        input.options.length = 1;
        options.filter((option) => option.code && option.name && (step !== 'fipeYear' || !String(option.code).startsWith('32000-')))
          .forEach((option) => input.add(new Option(option.name, option.code)));
        if (input.options.length === 1) formError(form, 'A FipeAPI não encontrou opções de seminovos para essa seleção.');
      }
    } catch (error) {
      if (dialog.open && dialog.contains(form)) {
        formError(form, fipeErrorMessage(error));
        retry.hidden = false;
      }
    } finally {
      setFipeBusy(form, false);
    }
  }

  async function applyFipeQuote(form) {
    const { fipeBrand, fipeModel, fipeYear } = form.elements;
    if (!fipeBrand.value || !fipeModel.value || !fipeYear.value) return;
    setFipeBusy(form, true);
    try {
      const quote = await getFipe(`brands/${fipeBrand.value}/models/${fipeModel.value}/years/${fipeYear.value}`);
      const value = G.clean(quote?.price);
      const price = /^R\$\s*[\d.]+,\d{2}$/.test(value) ? Number(value.replace(/[R$.\s]/g, '').replace(',', '.')) : 0;
      const [month, year] = G.norm(quote?.referenceMonth).split(/\s+de\s+/);
      const months = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
      const monthNumber = months.indexOf(month) + 1;
      const modelYear = String(quote?.modelYear);
      if (!Number.isFinite(price) || !(price > 0) || !monthNumber || !/^\d{4}$/.test(year) || modelYear !== fipeYear.value.split('-')[0] ||
          !G.clean(quote.brand) || !G.clean(quote.model) || !/^\d{6}-\d$/.test(quote.codeFipe)) {
        throw new Error('A FipeAPI retornou uma cotação incompleta. Tente novamente ou preencha o valor manualmente.');
      }
      if (!dialog.open || !dialog.contains(form)) return;
      if (assessment.autoAvaliar && assessment.autoAvaliar.fipeCode !== quote.codeFipe) {
        delete assessment.autoAvaliar;
        assessment.extra = '';
      }
      assessment = {
        ...assessment,
        brand: quote.brand.replace(/^VW\s*-\s*Volkswagen$/i, 'Volkswagen').replace(/^GM\s*-\s*Chevrolet$/i, 'Chevrolet'),
        model: quote.model,
        version: '',
        year: modelYear,
        fipe: price,
        fipeMonth: `${year}-${String(monthNumber).padStart(2, '0')}`,
        fipeSource,
        fipeCode: quote.codeFipe,
        fipeReference: quote.referenceMonth,
      };
      dialog.close();
      render();
      notify('Valor FIPE aplicado à avaliação.');
    } catch (error) {
      if (dialog.open && dialog.contains(form)) {
        formError(form, fipeErrorMessage(error));
      }
    } finally {
      setFipeBusy(form, false);
    }
  }

  function fipeErrorMessage(error) {
    return error instanceof TypeError || error.name === 'TimeoutError'
      ? 'Não foi possível conectar à FipeAPI. Tente novamente ou preencha o valor manualmente.'
      : error.message;
  }

  function clearFipeMetadata() {
    assessment.fipeSource = '';
    assessment.fipeCode = '';
    assessment.fipeReference = '';
    document.querySelector('#evaluation-form [name="fipeSource"]').value = '';
    document.getElementById('evaluation-fipe-code')?.remove();
  }

  function useEvaluation(source) {
    const historical = source === 'autoavaliar';
    if (historical ? !(assessment.autoAvaliar?.appraisal > 0) : !G.number(assessment.fipe)) {
      return notify('Informe o valor de referência para usar a avaliação.');
    }
    const value = historical ? assessment.autoAvaliar.appraisal : G.evaluate(assessment, data.rules, data.exceptions).ceiling;
    draft = { ...draft, kind: G.hasFinance(draft.kind) ? 'Troca + financiamento' : 'Troca + à vista', trade: value, tradeVehicle: G.vehicleName(assessment) };
    go('propostas');
    notify(historical ? 'Valor do Auto Avaliar preenchido na troca.' : 'Teto de compra preenchido no campo de avaliação da troca.');
  }

  function saveProposal(form, intent) {
    const fields = formValues(form);
    const previous = findProposal(draft.id);
    const copy = intent === 'copy';
    const item = { ...draft, ...fields, updated: new Date().toISOString() };
    if (!G.hasTrade(item.kind)) Object.assign(item, { trade: '', payoff: '', tradeVehicle: '' });
    if (!G.hasFinance(item.kind)) Object.assign(item, { cash: '', payment: '', term: '' });
    if (!item.customer || !item.vehicle) return formError(form, 'Preencha o cliente e o veículo.');
    if (G.hasFinance(item.kind) && Boolean(G.number(item.payment)) !== Boolean(item.term)) return formError(form, 'Preencha a parcela e a quantidade conforme a cotação, ou deixe ambos em branco.');
    if (intent === 'document') {
      form.querySelector('#proposal-error').hidden = true;
      return showProposalDocument(item);
    }
    if (!previous || copy) {
      Object.assign(item, {
        id: uuid(), ownerId: profile.id, store: profile.store || proposalStore(item) || matrix,
        created: today, status: 'open', done: false, closedDate: '', finalValue: '', finalKind: '', finalTrade: '', plate: '', lossReason: '',
      });
      data.proposals.unshift(item);
    } else {
      if (['nextDate', 'nextTime', 'nextAction'].some((fieldName) => G.clean(item[fieldName]) !== G.clean(previous[fieldName]))) item.done = false;
      Object.assign(previous, item);
    }
    draft = { ...item };
    persist(copy ? 'Cópia da proposta salva.' : 'Proposta salva.');
    if (intent === 'whatsapp') {
      wa.selected = item.id;
      wa.message = G.proposalMessage(item);
      go('whatsapp');
    } else render();
  }

  function formValues(form) {
    return Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, G.clean(value)]));
  }

  function formError(form, message) {
    const output = form.querySelector('[role="alert"]');
    if (output) {
      output.textContent = message;
      output.hidden = false;
    } else notify(message);
  }

  function storeRules(fields) {
    return Object.fromEntries(['annualKm', 'extraKmRate', 'listingPercent', 'marginPercent'].map((key) => [key, Number(fields[key])]));
  }

  function saveDialog(form) {
    const fields = formValues(form);
    const { form: action, id } = form.dataset;
    if (profile.role !== 'admin' && ['stock', 'stock-photos', 'stock-autoavaliar-edit', 'exception', 'remove-rule', 'replace-rules'].includes(action)) return;
    if ((action === 'stock' || action === 'stock-photos') && ['photoUrl', 'albumUrl'].some((key) => fields[key] && !safePhotoLink(fields[key]))) {
      return formError(form, 'Use links válidos que comecem com https://.');
    }
    let message = '';
    if (action === 'sale' || action === 'loss' || action === 'reopen') {
      const proposal = findProposal(id);
      if (!proposal) return;
      if (action === 'sale') {
        const trade = G.hasTrade(fields.finalKind);
        Object.assign(proposal, { ...fields, status: 'won', finalTrade: trade ? Number(fields.finalTrade) : '', plate: trade ? fields.plate.replace('-', '').toUpperCase() : '', lossReason: '' });
        message = 'Venda realizada registrada.';
      } else if (action === 'loss') {
        Object.assign(proposal, { ...fields, status: 'lost', finalValue: '', finalKind: '', finalTrade: '', plate: '' });
        message = 'Encerramento registrado.';
      } else {
        Object.assign(proposal, { status: 'open', closedDate: '', finalValue: '', finalKind: '', finalTrade: '', plate: '', lossReason: '' });
        message = 'Negociação reaberta.';
      }
      proposal.updated = new Date().toISOString();
      if (draft.id === id) draft = { ...proposal };
    } else if (action === 'stock-photos') {
      const vehicle = comeriStock().find((item) => item.id === id);
      if (!vehicle) return;
      Object.assign(vehicle, { photoUrl: fields.photoUrl, albumUrl: fields.albumUrl });
      message = 'Links das fotos salvos neste navegador.';
    } else if (action === 'stock-autoavaliar-edit') {
      if (!comeriStock().some((item) => item.id === id)) return;
      if (!autoAvaliarUrl(fields.evaluationId)) return formError(form, 'Informe o número da avaliação do Auto Avaliar.');
      data.autoAvaliarEdits ??= {};
      data.autoAvaliarEdits[id] = fields;
      message = 'Vínculo com o Auto Avaliar salvo neste navegador.';
    } else if (action === 'stock') {
      if (!fields.brand || !fields.model || !fields.version) return formError(form, 'Preencha marca, modelo e versão.');
      const existing = data.stock.find((item) => item.id === id);
      const item = { ...fields, id: id || uuid(), price: Number(fields.price), km: Number(fields.km), year: Number(fields.year) };
      if (existing) Object.assign(existing, item);
      else data.stock.push(item);
      message = 'Veículo salvo no estoque.';
    } else if (action === 'exception') {
      if (!fields.name) return formError(form, 'Informe o nome da regra.');
      if (fields.maxKm !== '' && Number(fields.maxKm) < Number(fields.minKm)) return formError(form, 'A quilometragem máxima precisa ser maior ou igual à mínima.');
      const item = { ...fields, ...storeRules(fields), id: id || uuid() };
      const existing = data.exceptions.find((rule) => rule.id === id);
      if (existing) Object.assign(existing, item);
      else data.exceptions.push(item);
      message = 'Exceção salva.';
    } else if (action === 'remove-rule') {
      data.exceptions = data.exceptions.filter((rule) => rule.id !== id);
      message = 'Exceção removida.';
    } else if (action === 'replace-rules' && pendingRules) {
      data.rules = pendingRules.rules;
      data.exceptions = pendingRules.exceptions;
      message = 'Regras importadas.';
    }
    if (!message) return;
    dialog.close();
    persist(message);
    render();
  }

  function downloadRules() {
    const text = JSON.stringify({ format: 'giro-piloto-v1', rules: data.rules, exceptions: data.exceptions }, null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'regras-giro-piloto.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let pendingRules;

  async function importRules(file) {
    if (!file) return;
    try {
      const input = JSON.parse(await file.text());
      const limits = { annualKm: Infinity, extraKmRate: Infinity, listingPercent: 200, marginPercent: 100 };
      const valid = (rule) => rule && Object.entries(limits).every(([fieldName, max]) => Number.isFinite(rule[fieldName]) && rule[fieldName] >= 0 && rule[fieldName] <= max);
      const optionalKm = (value) => value === '' || Number.isFinite(Number(value)) && Number(value) >= 0;
      if (input?.format !== 'giro-piloto-v1' || !valid(input.rules) || !Array.isArray(input.exceptions) ||
          !input.exceptions.every((rule) => valid(rule) && typeof rule.name === 'string' && G.clean(rule.name) && optionalKm(rule.minKm) && optionalKm(rule.maxKm) && (rule.maxKm === '' || Number(rule.maxKm) >= Number(rule.minKm)))) {
        return notify('Arquivo inválido. Use um JSON exportado pelo Giro Piloto.');
      }
      pendingRules = { rules: storeRules(input.rules), exceptions: input.exceptions.map((rule) => ({ ...storeRules(rule), id: uuid(), name: G.clean(rule.name), brand: G.clean(rule.brand), model: G.clean(rule.model), version: G.clean(rule.version), year: G.clean(rule.year), minKm: G.clean(rule.minKm), maxKm: G.clean(rule.maxKm) })) };
      showDialog('Importar regras do piloto', 'replace-rules', 'Substituir regras', `<p>O arquivo substituirá a regra geral e as exceções atuais por ${pendingRules.exceptions.length} exceção(ões) do arquivo.</p>`);
    } catch { notify('Não foi possível ler este arquivo JSON.'); }
  }

  function compare() {
    if (!G.clean(wa.store.model) || !G.clean(wa.competitor.model)) return notify('Preencha o modelo do carro da loja e do concorrente.');
    const compact = (car) => [car.brand, car.model, G.clean(car.version).split(/\s+/)[0], car.year].filter(Boolean).join(' ');
    const query = `${compact(wa.store)} vs ${compact(wa.competitor)} ${wa.criterion || 'comparativo'}`;
    window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank', 'noopener,noreferrer');
  }

  function generateMessage() {
    const proposal = findProposal(wa.selected);
    if (!proposal) return notify('Selecione uma proposta salva.');
    wa.message = G.proposalMessage(proposal);
    document.querySelector('#wa-message [name="message"]').value = wa.message;
    notify('Mensagem pronta para revisar.');
  }

  function generateResponse() {
    if (!G.clean(wa.customer)) return notify('Cole a mensagem do cliente primeiro.');
    const kind = wa.kind || G.detectObjection(wa.customer);
    const templates = G.replies[kind];
    wa.variant = wa.lastKind === kind ? (wa.variant + 1) % templates.length : 0;
    wa.lastKind = kind;
    wa.response = templates[wa.variant];
    document.querySelector('#wa-response [name="response"]').value = wa.response;
    const example = document.getElementById('reply-example');
    example.textContent = replyExample();
    example.hidden = false;
    notify(replyExample());
  }

  async function generateAiTest(form) {
    const { scenario, suggestion } = form.elements;
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('[role="status"]');
    const error = form.querySelector('[role="alert"]');
    scenario.disabled = submit.disabled = suggestion.readOnly = true;
    status.textContent = 'Gerando sugestão…';
    status.hidden = false;
    error.hidden = true;
    try {
      const response = await fetch('/api/ai-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: scenario.value }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok) {
        status.hidden = true;
        return formError(form, result.error || 'Não foi possível gerar a sugestão.');
      }
      suggestion.value = result.suggestion;
      status.textContent = 'Sugestão do Gemini pronta para revisão.';
    } catch {
      status.hidden = true;
      formError(form, 'Não foi possível gerar a sugestão. Tente novamente.');
    } finally {
      scenario.disabled = submit.disabled = suggestion.readOnly = false;
    }
  }

  function replyExample() {
    return wa.lastKind ? `${wa.lastKind} · Variação ${wa.variant + 1} de ${G.replies[wa.lastKind].length}` : '';
  }

  async function copyValue(value, selector) {
    if (!G.clean(value)) return notify('Gere ou escreva um texto antes de copiar.');
    try {
      await navigator.clipboard.writeText(value);
      notify('Texto copiado.');
    } catch {
      const element = document.querySelector(selector);
      element?.focus();
      element?.select();
      if (document.execCommand?.('copy')) notify('Texto copiado.');
      else notify('Texto selecionado para copiar.');
    }
  }

  function openWhatsapp() {
    if (!G.clean(wa.message)) return notify('Escreva ou gere a mensagem antes de abrir o WhatsApp.');
    const proposal = findProposal(wa.selected);
    openWhatsappConversation(proposal?.phone, wa.message);
  }

  function openWhatsappConversation(number, message) {
    let phone = G.clean(number).replace(/\D/g, '');
    if (phone.length === 10 || phone.length === 11) phone = '55' + phone;
    window.open(`https://wa.me/${phone.length >= 12 ? phone : ''}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  }

  function updateCatalogInput(input) {
    const { catalog: prefix, part } = input.dataset;
    const value = prefix === 'ev-' ? assessment : prefix === 'store-' ? wa.store : wa.competitor;
    const changed = G.norm(value[part]) !== G.norm(input.value);
    value[part] = input.value;
    const fields = ['brand', 'model', 'version', 'year'];
    const optionsRoot = document.getElementById(prefix === 'ev-' ? 'evaluation-catalog' : `${prefix}catalog`);
    for (const subsequent of fields.slice(fields.indexOf(part) + 1)) {
      const prior = fields.slice(0, fields.indexOf(subsequent));
      const options = [...new Set(G.catalog.filter((item) => prior.every((fieldName) => !G.clean(value[fieldName]) || G.norm(item[fieldName]) === G.norm(value[fieldName]))).map((item) => item[subsequent]))];
      optionsRoot.querySelector(`#${prefix}${subsequent}-options`).innerHTML = options.map((option) => `<option value="${h(option)}"></option>`).join('');
    }
    if (prefix === 'ev-' && changed && (assessment.fipeCode || assessment.autoAvaliar)) {
      if (assessment.autoAvaliar) {
        delete assessment.autoAvaliar;
        assessment.extra = '';
        document.querySelector('#evaluation-form [name="extra"]').value = '';
      }
      clearFipeMetadata();
      assessment.fipe = '';
      assessment.fipeMonth = '';
      document.getElementById('fipe-value').value = '';
      document.querySelector('#evaluation-form [name="fipeMonth"]').value = '';
    } else if (prefix === 'ev-' && assessment.fipeSource === 'Catálogo de demonstração') {
      const item = uniqueCatalogItem(assessment);
      if (!item || Number(assessment.fipe) !== item.fipe) {
        assessment.fipe = '';
        assessment.fipeSource = '';
        document.getElementById('fipe-value').value = '';
        document.querySelector('[name="fipeSource"]').value = '';
      }
    }
    if (prefix === 'ev-') refresh('evaluation-summary', evaluationSummary);
  }

  function applyStockVehicle(vehicle) {
    Object.assign(draft, { vehicle: G.vehicleName(vehicle), vehicleId: vehicle.id, price: vehicle.price ?? '' });
  }

  function updateProposalVehicle(input) {
    const vehicle = comeriStock().find((item) => stockLabel(item) === input.value);
    if (vehicle?.status === 'Bloqueado') {
      input.value = draft.vehicle;
      notify('Esta unidade consta como bloqueada no relatório.');
      return;
    }
    if (vehicle) {
      applyStockVehicle(vehicle);
      input.value = draft.vehicle;
      document.querySelector('#proposal-form [name="price"]').value = draft.price;
    } else if (input.value !== draft.vehicle) {
      const previous = comeriStock().find((item) => item.id === draft.vehicleId);
      if (previous && Number(draft.price) === previous.price) {
        draft.price = '';
        document.querySelector('#proposal-form [name="price"]').value = '';
      }
      Object.assign(draft, { vehicle: input.value, vehicleId: '' });
    }
    refresh('proposal-vehicle-preview', proposalVehiclePreview);
    refresh('proposal-summary', proposalSummary);
  }

  app.addEventListener('input', (event) => {
    const input = event.target;
    if (!input.name || input.name === 'intent') return;
    if (input.dataset.catalog) return updateCatalogInput(input);
    const { name, value } = input;
    if (input.closest('#evaluation-form')) {
      if (assessment.fipeCode && ['fipe', 'fipeMonth', 'fipeSource'].includes(name) && G.clean(assessment[name]) !== G.clean(value)) {
        clearFipeMetadata();
        input.value = value;
      }
      assessment[name] = value;
      if (name === 'fipe' && assessment.fipeSource === 'Catálogo de demonstração') {
        assessment.fipeSource = '';
        document.querySelector('[name="fipeSource"]').value = '';
      }
      refresh('evaluation-summary', evaluationSummary);
    } else if (input.closest('#proposal-form')) {
      if (name === 'vehicle') return updateProposalVehicle(input);
      draft[name] = value;
      refresh('proposal-summary', proposalSummary);
    } else if (input.closest('#proposal-filters')) {
      proposalFilter[name] = value;
      refresh('proposal-list', proposalList);
    } else if (input.closest('#stock-filters')) {
      stockFilter[name] = value;
      stockPage = 1;
      if (name === 'query') void searchStockPlate(value);
      refresh('stock-results', stockResults);
    } else if (input.closest('#wa-message, #wa-response, #wa-compare')) {
      if (name === 'selected' && wa.selected !== value) {
        wa.message = '';
        document.querySelector('#wa-message [name="message"]').value = '';
        document.querySelector('[data-action="whatsapp-proposal-pdf"]').disabled = !value;
      }
      if ((name === 'customer' || name === 'kind') && wa[name] !== value) {
        wa.lastKind = '';
        wa.variant = -1;
        document.getElementById('reply-example').hidden = true;
      }
      wa[name] = value;
    }
  });

  app.addEventListener('change', (event) => {
    const input = event.target;
    const aiTest = input.closest('#wa-ai-test');
    if (aiTest && input.name === 'scenario') {
      const sample = aiScenarios[input.value];
      if (!sample) return;
      aiTest.querySelector('[data-ai-context]').textContent = sample.context;
      aiTest.querySelector('[data-ai-message]').textContent = sample.message;
      aiTest.querySelector('[role="status"]').hidden = true;
      aiTest.querySelector('[role="alert"]').hidden = true;
      aiTest.elements.suggestion.value = '';
      return;
    }
    if (input.name === 'activeProfile') {
      changeProfile(input.value);
    } else if (input.name === 'kind' && input.closest('#proposal-form')) {
      refresh('financial-fields', financialFields);
    } else if (input.name === 'returnFilter') {
      returnFilter = input.value;
      render();
      document.querySelector('[name="returnFilter"]')?.focus();
    } else if (input.name === 'resultMonth' && input.value) {
      resultMonth = input.value;
      render();
      document.querySelector('[name="resultMonth"]')?.focus();
    } else if (input.id === 'import-rules' && profile.role === 'admin') {
      importRules(input.files[0]);
      input.value = '';
    }
  });

  dialog.addEventListener('change', (event) => {
    const fipeForm = event.target.closest('[data-form="fipe-lookup"]');
    if (fipeForm) {
      const { fipeBrand, fipeModel, fipeYear } = fipeForm.elements;
      if (event.target === fipeBrand) fipeModel.options.length = 1;
      if (event.target !== fipeYear) fipeYear.options.length = 1;
      if (event.target === fipeBrand && fipeBrand.value) loadFipeOptions(fipeForm, 'fipeModel');
      else if (event.target === fipeModel && fipeModel.value) loadFipeOptions(fipeForm, 'fipeYear');
      else {
        fipeForm.querySelector('[role="alert"]').hidden = true;
        fipeForm.querySelector('#fipe-retry').hidden = true;
        setFipeBusy(fipeForm, false);
      }
      return;
    }
    if (event.target.name !== 'finalKind') return;
    const fields = dialog.querySelector('#sale-trade');
    const trade = G.hasTrade(event.target.value);
    fields.hidden = !trade;
    fields.querySelectorAll('input').forEach((input) => { input.required = trade; });
  });

  dialog.addEventListener('input', (event) => {
    const form = event.target.closest('form[data-form="trade-lookup"]');
    if (!form || event.target.name !== 'plate') return;
    tradeResults = [];
    form.querySelector('#trade-lookup-results').replaceChildren();
    form.querySelector('[role="alert"]').hidden = true;
  });

  const actions = {
    logout,
    'new-proposal': newProposal, 'open-proposal': openProposal, 'sample-fipe': sampleFipe, 'use-evaluation': useEvaluation,
    'trade-lookup': showTradeLookup, 'trade-apply': applyTradeLookup,
    'lookup-fipe': showFipeLookup,
    'retry-fipe': () => {
      const form = dialog.querySelector('[data-form="fipe-lookup"]');
      if (form) loadFipeOptions(form, form.dataset.fipeStep);
    },
    'sale-dialog': saleDialog, 'loss-dialog': lossDialog, 'stock-dialog': stockDialog, 'rule-dialog': ruleDialog,
    'stock-photos': stockPhotosDialog, 'stock-details': showStockDetails, 'photo-credits': showPhotoCredits,
    'stock-autoavaliar-edit': stockAutoAvaliarEdit,
    'cancel-dialog': () => dialog.close(), 'export-rules': downloadRules, compare,
    'print-proposal': printProposalDocument,
    'download-proposal': downloadProposalFile,
    'share-proposal': shareProposalFile,
    'whatsapp-proposal': () => {
      if (!proposalDelivery?.file) return;
      downloadProposalFile();
      openWhatsappConversation(proposalDelivery.phone, deliveryMessage());
    },
    'copy-delivery-message': () => copyValue(deliveryMessage(), '#dialog [name="deliveryMessage"]'),
    'whatsapp-proposal-pdf': () => {
      const item = findProposal(wa.selected);
      if (item) showProposalDocument(item, wa.message);
    },
    'generate-message': generateMessage, 'objection-response': generateResponse, 'open-whatsapp': openWhatsapp,
    'copy-message': () => copyValue(wa.message, '#wa-message [name="message"]'),
    'copy-response': () => copyValue(wa.response, '#wa-response [name="response"]'),
    'rule-remove': (id) => showDialog('Remover exceção', 'remove-rule', 'Remover', '<p>A avaliação passará a usar a regra geral ou outra exceção aplicável.</p>', id),
    'reopen-proposal': (id) => {
      if (findProposal(id)) showDialog('Reabrir negociação', 'reopen', 'Reabrir', '<p>A negociação voltará a aparecer como aberta nos relatórios.</p>', id);
    },
    'toggle-return': (id) => {
      const proposal = findProposal(id);
      if (!proposal) return;
      proposal.done = !proposal.done;
      proposal.updated = new Date().toISOString();
      if (draft.id === id) Object.assign(draft, { done: proposal.done, updated: proposal.updated });
      persist(proposal.done ? 'Retorno concluído.' : 'Retorno reaberto.');
      render();
    },
    'stock-proposal': (id) => {
      const vehicle = comeriStock().find((item) => item.id === id);
      if (!vehicle || vehicle.status === 'Bloqueado') return;
      if (dialog.open) dialog.close();
      applyStockVehicle(vehicle);
      go('propostas');
      notify(vehicle.price > 0 ? 'Veículo e preço preenchidos na proposta.' : 'Veículo vinculado. Confirme e informe o preço da venda.');
    },
    'stock-page': (page) => { stockPage = Number(page); refresh('stock-results', stockResults); document.getElementById('stock-filters')?.scrollIntoView(); },
    'clear-stock': () => { stockFilter = { query: '', store: '', budget: '', transmission: '', type: '' }; stockPage = 1; resetPlateSearch(); render(); },
    'use-response': () => {
      if (!G.clean(wa.response)) return notify('Gere ou escreva a resposta primeiro.');
      wa.message = wa.response;
      document.querySelector('#wa-message [name="message"]').value = wa.message;
      notify('Resposta inserida na mensagem de WhatsApp.');
    },
  };

  const adminActions = new Set(['stock-dialog', 'stock-photos', 'stock-autoavaliar-edit', 'rule-dialog', 'rule-remove', 'export-rules']);

  document.addEventListener('click', (event) => {
    if (event.target.closest('.skip')) {
      event.preventDefault();
      document.getElementById('workspace')?.focus();
      return;
    }
    const target = event.target.closest('[data-action]');
    if (!target || !profile) return;
    const { action, id } = target.dataset;
    if (adminActions.has(action) && profile.role !== 'admin') return;
    actions[action]?.(id);
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    event.preventDefault();
    if (form.id === 'login-form' && serverLogin) return login(form);
    if (!profile) return;
    if (form.id === 'wa-ai-test' && serverLogin && canTestAi(profile.id)) return generateAiTest(form);
    if (form.id === 'proposal-form') saveProposal(form, event.submitter?.value);
    else if (form.id === 'rules-form') {
      if (profile.role !== 'admin') return;
      data.rules = storeRules(formValues(form));
      persist('Regra geral salva.');
      render();
    } else if (form.dataset.form === 'fipe-lookup') applyFipeQuote(form);
    else if (form.dataset.form === 'trade-lookup') lookupTrade(form);
    else if (dialog.contains(form)) saveDialog(form);
  });

  document.addEventListener('error', (event) => {
    const photo = event.target.closest?.('.vehicle-photo img');
    if (!photo) return;
    photo.hidden = true;
    photo.nextElementSibling.hidden = false;
  }, true);

  startSession();
})();
