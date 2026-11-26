/**
 * Buscador de CEP Corporativo — Lógica Principal (ES6+)
 * 100% aderente aos padrões W3C, WAI-ARIA e resiliência multi-API (BrasilAPI + ViaCEP)
 */
(() => {
  'use strict';

  const STORAGE_KEY_HISTORY = 'empresa_buscador_cep_historico_v1';
  const STORAGE_KEY_THEME = 'cpd_core_cep_tema_v2';
  const MAX_HISTORY = 8;

  // Elementos do DOM
  const htmlEl = document.documentElement;
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeLabel = document.getElementById('theme-label');

  // Abas
  const tabPorCep = document.getElementById('tab-por-cep');
  const tabPorEndereco = document.getElementById('tab-por-endereco');
  const painelPorCep = document.getElementById('painel-por-cep');
  const painelPorEndereco = document.getElementById('painel-por-endereco');

  // Formulário CEP
  const formCep = document.getElementById('form-cep');
  const cepInput = document.getElementById('cep-input');
  const btnLimparCep = document.getElementById('btn-limpar-cep');
  const cepError = document.getElementById('cep-error');

  // Formulário Endereço
  const formEndereco = document.getElementById('form-endereco');
  const ufSelect = document.getElementById('uf-select');
  const cidadeInput = document.getElementById('cidade-input');
  const logradouroInput = document.getElementById('logradouro-input');
  const enderecoError = document.getElementById('endereco-error');

  // Resultados e Feedback
  const statusLive = document.getElementById('status-live');
  const loadingIndicator = document.getElementById('loading-indicator');
  const resultadoCepCard = document.getElementById('resultado-cep');
  const resultadoFonte = document.getElementById('resultado-fonte');
  const resCep = document.getElementById('res-cep');
  const resLogradouro = document.getElementById('res-logradouro');
  const resBairro = document.getElementById('res-bairro');
  const resCidade = document.getElementById('res-cidade');
  const resUf = document.getElementById('res-uf');
  const resComplemento = document.getElementById('res-complemento');
  const resIbgeDdd = document.getElementById('res-ibge-ddd');
  const btnCopiarTudo = document.getElementById('btn-copiar-tudo');
  const linkMapa = document.getElementById('link-mapa');

  // Lista de Endereços
  const resultadoListaCard = document.getElementById('resultado-lista-enderecos');
  const listaContador = document.getElementById('lista-contador');
  const tabelaEnderecosBody = document.getElementById('tabela-enderecos-body');

  // Histórico e Toast
  const historicoLista = document.getElementById('historico-lista');
  const historicoVazio = document.getElementById('historico-vazio');
  const btnLimparHistorico = document.getElementById('btn-limpar-historico');
  const toastEl = document.getElementById('toast');

  let ultimoResultado = null;
  let toastTimeout = null;

  /* ========================================================================
     Utilitários de Formatação e Acessibilidade
     ======================================================================== */
  function somenteDigitos(valor) {
    return (valor || '').replace(/\D/g, '').slice(0, 8);
  }

  function formatarMascaraCep(digitos) {
    const limpo = somenteDigitos(digitos);
    if (limpo.length > 5) {
      return `${limpo.slice(0, 5)}-${limpo.slice(5)}`;
    }
    return limpo;
  }

  function anunciarStatus(mensagem) {
    statusLive.textContent = '';
    window.setTimeout(() => {
      statusLive.textContent = mensagem;
    }, 50);
  }

  function mostrarToast(mensagem) {
    if (toastTimeout) window.clearTimeout(toastTimeout);
    toastEl.textContent = mensagem;
    toastEl.hidden = false;
    toastTimeout = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 2800);
  }

  function definirCarregamento(ativo, texto = 'Consultando bases oficiais de CEP...') {
    loadingIndicator.hidden = !ativo;
    loadingIndicator.setAttribute('aria-hidden', String(!ativo));
    document.getElementById('loading-text').textContent = texto;
    formCep.setAttribute('aria-busy', String(ativo));
    formEndereco.setAttribute('aria-busy', String(ativo));
  }

  function exibirErroCep(mensagem) {
    if (!mensagem) {
      cepError.hidden = true;
      cepError.textContent = '';
      cepInput.setAttribute('aria-invalid', 'false');
      return;
    }
    cepError.textContent = mensagem;
    cepError.hidden = false;
    cepInput.setAttribute('aria-invalid', 'true');
    anunciarStatus(`Erro: ${mensagem}`);
  }

  function exibirErroEndereco(mensagem) {
    if (!mensagem) {
      enderecoError.hidden = true;
      enderecoError.textContent = '';
      return;
    }
    enderecoError.textContent = mensagem;
    enderecoError.hidden = false;
    anunciarStatus(`Erro: ${mensagem}`);
  }

  /* ========================================================================
     Consulta de APIs (BrasilAPI + ViaCEP com Fallback Automático)
     ======================================================================== */
  async function fetchComTimeout(url, timeoutMs = 6000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      return resp;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function buscarCepViaCep(cepLimpo) {
    const resp = await fetchComTimeout(`https://viacep.com.br/ws/${cepLimpo}/json/`);
    if (!resp.ok) throw new Error('Falha na comunicação com ViaCEP.');
    const data = await resp.json();
    if (data.erro) {
      const err = new Error('CEP não encontrado na base dos Correios.');
      err.notFound = true;
      throw err;
    }
    return {
      cep: formatarMascaraCep(data.cep || cepLimpo),
      logradouro: data.logradouro || 'Não informado (CEP único da localidade)',
      bairro: data.bairro || 'Centro / Geral',
      cidade: data.localidade || '—',
      uf: data.uf || '—',
      complemento: data.complemento || 'Nenhum',
      ibge: data.ibge || '—',
      ddd: data.ddd || '—',
      fonte: 'ViaCEP'
    };
  }

  async function buscarCepBrasilApi(cepLimpo) {
    const resp = await fetchComTimeout(`https://brasilapi.com.br/api/cep/v2/${cepLimpo}`);
    if (resp.status === 404) {
      const err = new Error('CEP não encontrado na base nacional.');
      err.notFound = true;
      throw err;
    }
    if (!resp.ok) throw new Error('Falha na comunicação com BrasilAPI.');
    const data = await resp.json();
    return {
      cep: formatarMascaraCep(data.cep || cepLimpo),
      logradouro: data.street || 'Não informado (CEP único da localidade)',
      bairro: data.neighborhood || 'Centro / Geral',
      cidade: data.city || '—',
      uf: data.state || '—',
      complemento: 'Nenhum',
      ibge: data.city_ibge || '—',
      ddd: '—',
      fonte: 'BrasilAPI v2'
    };
  }

  async function consultarCep(cepBruto) {
    const cepLimpo = somenteDigitos(cepBruto);
    if (cepLimpo.length !== 8) {
      exibirErroCep('Informe um CEP válido contendo exatamente 8 números.');
      cepInput.focus();
      return;
    }

    if (/^(\d)\1{7}$/.test(cepLimpo)) {
      exibirErroCep('CEP inválido (sequência repetida). Digite um CEP real.');
      cepInput.focus();
      return;
    }

    exibirErroCep('');
    resultadoListaCard.hidden = true;
    definirCarregamento(true, `Consultando o CEP ${formatarMascaraCep(cepLimpo)}...`);

    try {
      let dados;
      try {
        dados = await buscarCepViaCep(cepLimpo);
      } catch (erroViaCep) {
        if (erroViaCep.notFound) throw erroViaCep;
        dados = await buscarCepBrasilApi(cepLimpo);
      }

      renderizarResultadoCep(dados);
      salvarNoHistorico(dados);
      anunciarStatus(
        `CEP ${dados.cep} encontrado: ${dados.logradouro}, ${dados.bairro}, ${dados.cidade} - ${dados.uf}.`
      );
    } catch (erro) {
      resultadoCepCard.hidden = true;
      exibirErroCep(
        erro.notFound
          ? `O CEP ${formatarMascaraCep(cepLimpo)} não foi encontrado. Verifique os números digitados.`
          : 'Não foi possível consultar o CEP no momento. Verifique sua conexão com a internet.'
      );
    } finally {
      definirCarregamento(false);
    }
  }

  function renderizarResultadoCep(dados) {
    ultimoResultado = dados;
    resultadoFonte.textContent = `Fonte: ${dados.fonte}`;
    resCep.textContent = dados.cep;
    resLogradouro.textContent = dados.logradouro;
    resBairro.textContent = dados.bairro;
    resCidade.textContent = dados.cidade;
    resUf.textContent = dados.uf;
    resComplemento.textContent = dados.complemento;

    const partesIbgeDdd = [];
    if (dados.ibge && dados.ibge !== '—') partesIbgeDdd.push(`IBGE: ${dados.ibge}`);
    if (dados.ddd && dados.ddd !== '—') partesIbgeDdd.push(`DDD: (${dados.ddd})`);
    resIbgeDdd.textContent = partesIbgeDdd.length ? partesIbgeDdd.join(' • ') : '—';

    const queryMapa = encodeURIComponent(
      `${dados.logradouro}, ${dados.bairro}, ${dados.cidade} - ${dados.uf}, ${dados.cep}, Brasil`
    );
    linkMapa.href = `https://www.google.com/maps/search/?api=1&query=${queryMapa}`;

    resultadoCepCard.hidden = false;
  }

  /* ========================================================================
     Consulta de Endereço -> Lista de CEPs
     ======================================================================== */
  async function consultarPorEndereco(uf, cidade, logradouro) {
    if (!uf) {
      exibirErroEndereco('Selecione o Estado (UF).');
      ufSelect.focus();
      return;
    }
    if (cidade.trim().length < 3) {
      exibirErroEndereco('Digite pelo menos 3 letras para a Cidade.');
      cidadeInput.focus();
      return;
    }
    if (logradouro.trim().length < 3) {
      exibirErroEndereco('Digite pelo menos 3 letras para a Rua ou Logradouro.');
      logradouroInput.focus();
      return;
    }

    exibirErroEndereco('');
    resultadoCepCard.hidden = true;
    definirCarregamento(true, 'Pesquisando CEPs correspondentes ao endereço...');

    try {
      const url = `https://viacep.com.br/ws/${encodeURIComponent(uf)}/${encodeURIComponent(
        cidade.trim()
      )}/${encodeURIComponent(logradouro.trim())}/json/`;

      const resp = await fetchComTimeout(url, 8000);
      if (!resp.ok) throw new Error('Erro ao consultar a base de logradouros.');
      const lista = await resp.json();

      if (!Array.isArray(lista) || lista.length === 0) {
        resultadoListaCard.hidden = true;
        exibirErroEndereco('Nenhum CEP encontrado para este endereço. Tente termos mais simples.');
        return;
      }

      renderizarListaEnderecos(lista);
      anunciarStatus(`Foram encontrados ${lista.length} CEPs para a pesquisa.`);
    } catch (e) {
      resultadoListaCard.hidden = true;
      exibirErroEndereco('Erro ao pesquisar endereço. Verifique os dados ou sua conexão.');
    } finally {
      definirCarregamento(false);
    }
  }

  function renderizarListaEnderecos(lista) {
    tabelaEnderecosBody.innerHTML = '';
    listaContador.textContent = `${lista.length} resultado(s)`;

    lista.slice(0, 25).forEach((item) => {
      const tr = document.createElement('tr');

      const tdCep = document.createElement('td');
      tdCep.className = 'mono-value';
      tdCep.textContent = item.cep || '—';

      const tdLog = document.createElement('td');
      tdLog.textContent = item.logradouro || '—';

      const tdBairro = document.createElement('td');
      tdBairro.textContent = item.bairro || '—';

      const tdCidade = document.createElement('td');
      tdCidade.textContent = `${item.localidade || ''}/${item.uf || ''}`;

      const tdAcao = document.createElement('td');
      const btnVer = document.createElement('button');
      btnVer.type = 'button';
      btnVer.className = 'btn-copy-field';
      btnVer.textContent = 'Detalhar';
      btnVer.addEventListener('click', () => {
        alternarAba(tabPorCep);
        cepInput.value = formatarMascaraCep(item.cep);
        btnLimparCep.hidden = false;
        consultarCep(item.cep);
      });
      tdAcao.appendChild(btnVer);

      tr.append(tdCep, tdLog, tdBairro, tdCidade, tdAcao);
      tabelaEnderecosBody.appendChild(tr);
    });

    resultadoListaCard.hidden = false;
  }

  /* ========================================================================
     Histórico Local (localStorage)
     ======================================================================== */
  function obterHistorico() {
    try {
      const bruto = window.localStorage.getItem(STORAGE_KEY_HISTORY);
      return bruto ? JSON.parse(bruto) : [];
    } catch {
      return [];
    }
  }

  function salvarNoHistorico(dados) {
    const atual = obterHistorico().filter((item) => item.cep !== dados.cep);
    atual.unshift({
      cep: dados.cep,
      resumo: `${dados.logradouro} — ${dados.cidade}/${dados.uf}`
    });
    const truncado = atual.slice(0, MAX_HISTORY);
    try {
      window.localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(truncado));
    } catch {
      // Ignora erro de quota
    }
    renderizarHistorico();
  }

  function renderizarHistorico() {
    const lista = obterHistorico();
    historicoLista.innerHTML = '';

    if (lista.length === 0) {
      historicoVazio.hidden = false;
      btnLimparHistorico.hidden = true;
      return;
    }

    historicoVazio.hidden = true;
    btnLimparHistorico.hidden = false;

    lista.forEach((item) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item-btn';
      btn.setAttribute('aria-label', `Consultar novamente o CEP ${item.cep}`);

      const spanCep = document.createElement('span');
      spanCep.className = 'history-cep';
      spanCep.textContent = item.cep;

      const spanDesc = document.createElement('span');
      spanDesc.className = 'history-desc';
      spanDesc.textContent = item.resumo;

      btn.append(spanCep, spanDesc);
      btn.addEventListener('click', () => {
        alternarAba(tabPorCep);
        cepInput.value = item.cep;
        btnLimparCep.hidden = false;
        consultarCep(item.cep);
      });

      li.appendChild(btn);
      historicoLista.appendChild(li);
    });
  }

  /* ========================================================================
     Abas (WAI-ARIA Tabs Pattern com suporte a setas do teclado)
     ======================================================================== */
  function alternarAba(abaAtiva) {
    const isCep = abaAtiva === tabPorCep;

    tabPorCep.setAttribute('aria-selected', String(isCep));
    tabPorCep.tabIndex = isCep ? 0 : -1;
    painelPorCep.hidden = !isCep;

    tabPorEndereco.setAttribute('aria-selected', String(!isCep));
    tabPorEndereco.tabIndex = !isCep ? 0 : -1;
    painelPorEndereco.hidden = isCep;
  }

  [tabPorCep, tabPorEndereco].forEach((tab) => {
    tab.addEventListener('click', () => alternarAba(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const outra = tab === tabPorCep ? tabPorEndereco : tabPorCep;
        alternarAba(outra);
        outra.focus();
      }
    });
  });

  /* ========================================================================
     Tema Claro / Escuro
     ======================================================================== */
  function aplicarTema(tema) {
    htmlEl.setAttribute('data-theme', tema);
    const rotulos = { auto: 'Tema: Auto', light: 'Tema: Claro', dark: 'Tema: Escuro' };
    themeLabel.textContent = rotulos[tema] || 'Tema';
    try {
      window.localStorage.setItem(STORAGE_KEY_THEME, tema);
    } catch {
      // Ignora
    }
  }

  function alternarTema() {
    const atual = htmlEl.getAttribute('data-theme') || 'auto';
    const proximo = atual === 'auto' ? 'dark' : atual === 'dark' ? 'light' : 'auto';
    aplicarTema(proximo);
    mostrarToast(`Modo visual alterado para: ${proximo === 'auto' ? 'Automático' : proximo === 'dark' ? 'Escuro' : 'Claro'}`);
  }

  themeToggleBtn.addEventListener('click', alternarTema);

  /* ========================================================================
     Eventos de Formulário, Cópia e Atalhos de Teclado
     ======================================================================== */
  cepInput.addEventListener('input', (e) => {
    const formatado = formatarMascaraCep(e.target.value);
    e.target.value = formatado;
    btnLimparCep.hidden = formatado.length === 0;
    if (cepInput.getAttribute('aria-invalid') === 'true') {
      exibirErroCep('');
    }
    // Busca automática ao completar os 8 dígitos
    if (somenteDigitos(formatado).length === 8) {
      consultarCep(formatado);
    }
  });

  btnLimparCep.addEventListener('click', () => {
    cepInput.value = '';
    btnLimparCep.hidden = true;
    exibirErroCep('');
    cepInput.focus();
  });

  formCep.addEventListener('submit', (e) => {
    e.preventDefault();
    consultarCep(cepInput.value);
  });

  formEndereco.addEventListener('submit', (e) => {
    e.preventDefault();
    consultarPorEndereco(ufSelect.value, cidadeInput.value, logradouroInput.value);
  });

  // Exemplos rápidos (Chips)
  document.querySelectorAll('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      const cep = chip.getAttribute('data-cep');
      cepInput.value = formatarMascaraCep(cep);
      btnLimparCep.hidden = false;
      consultarCep(cep);
    });
  });

  // Botões de copiar campo individual
  document.querySelectorAll('.btn-copy-field').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      try {
        await navigator.clipboard.writeText(targetEl.textContent.trim());
        mostrarToast(`Copiado: ${targetEl.textContent.trim()}`);
      } catch {
        mostrarToast('Não foi possível copiar automaticamente.');
      }
    });
  });

  // Copiar endereço completo
  btnCopiarTudo.addEventListener('click', async () => {
    if (!ultimoResultado) return;
    const textoCompleto = `${ultimoResultado.logradouro}, ${ultimoResultado.bairro} — ${ultimoResultado.cidade}/${ultimoResultado.uf} — CEP: ${ultimoResultado.cep}`;
    try {
      await navigator.clipboard.writeText(textoCompleto);
      mostrarToast('Endereço completo copiado para a área de transferência!');
    } catch {
      mostrarToast('Não foi possível copiar automaticamente.');
    }
  });

  // Limpar histórico
  btnLimparHistorico.addEventListener('click', () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY_HISTORY);
    } catch {
      // Ignora
    }
    renderizarHistorico();
    mostrarToast('Histórico de consultas removido.');
  });

  // Atalhos globais de teclado
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== cepInput && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      alternarAba(tabPorCep);
      cepInput.focus();
    } else if (e.key === 'Escape' && document.activeElement === cepInput) {
      cepInput.value = '';
      btnLimparCep.hidden = true;
      exibirErroCep('');
    } else if (e.altKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      alternarTema();
    }
  });

  // Inicialização
  const linkHub = document.getElementById('link-voltar-hub');
  if (linkHub) {
    if (window.location.port === '8081' && window.location.hostname) {
      linkHub.href = `${window.location.protocol}//${window.location.hostname}:8080/`;
    } else {
      linkHub.href = '../';
    }
  }

  const temaSalvo = (() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY_THEME) || 'dark';
    } catch {
      return 'dark';
    }
  })();
  aplicarTema(temaSalvo);
  renderizarHistorico();
})();
