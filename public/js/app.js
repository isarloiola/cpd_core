/**
 * Lógica Principal do Portal Corporativo (Hub & Suíte de Escritório)
 * 100% aderente aos padrões W3C / WCAG 2.1 AA
 */
(() => {
  'use strict';

  const STORAGE_THEME_KEY = 'cpd_core_tema_v2';

  let estadoPortal = { links: [], avisos: [], ramais: [], clipboard: [] };
  let statusLinksMap = {};
  let cotacoes = { USD: 5.75, EUR: 6.15 };
  let listaBancosCache = [];
  let cidadesDddAtual = [];
  let qrModeAtual = 'whatsapp';
  let ultimoTextoQr = 'https://wa.me/55';
  let ultimoCnpjDados = null;
  let ultimoCepDados = null;
  let ultimoDiagnosticoRede = null;
  let toastTimer = null;

  /* ========================================================================
     Utilitários Gerais e Acessibilidade
     ======================================================================== */
  const $ = (id) => document.getElementById(id);

  function somenteDigitos(str) {
    return (str || '').replace(/\D/g, '');
  }

  function mostrarToast(msg) {
    const el = $('toast');
    if (toastTimer) clearTimeout(toastTimer);
    el.textContent = msg;
    el.hidden = false;
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2800);
  }

  async function copiarTexto(texto, label = 'Conteúdo') {
    if (!texto || texto === '—') return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        mostrarToast(`${label} copiado!`);
        return;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      mostrarToast(`${label} copiado!`);
    } catch {
      mostrarToast('Não foi possível copiar automaticamente.');
    }
  }

  /* ========================================================================
     Navegação por Abas Principais (WAI-ARIA Tabs)
     ======================================================================== */
  const mainTabs = Array.from(document.querySelectorAll('.nav-tab'));

  function ativarAbaPrincipal(tabBtn) {
    mainTabs.forEach((btn) => {
      const ativo = btn === tabBtn;
      btn.setAttribute('aria-selected', String(ativo));
      btn.tabIndex = ativo ? 0 : -1;
      const secId = btn.getAttribute('aria-controls');
      const sec = $(secId);
      if (sec) sec.hidden = !ativo;
    });
    if (tabBtn.id === 'nav-qrcode') atualizarQrCode();
    if (tabBtn.id === 'nav-rede' && !ultimoDiagnosticoRede) carregarDiagnosticoRede();
    if (tabBtn.id === 'nav-cep' && listaBancosCache.length === 0) carregarBancos();
    if (tabBtn.id === 'nav-backups' && window.CPDCoreBackups) {
      window.CPDCoreBackups.aoAbrirAba();
    }
  }

  mainTabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => ativarAbaPrincipal(btn));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const next = mainTabs[(idx + dir + mainTabs.length) % mainTabs.length];
        ativarAbaPrincipal(next);
        next.focus();
      }
    });
  });

  /* ========================================================================
     Tema Claro / Escuro
     ======================================================================== */
  function aplicarTema(tema) {
    document.documentElement.setAttribute('data-theme', tema);
    const map = { auto: 'Tema: Auto', light: 'Tema: Claro', dark: 'Tema: Escuro' };
    $('theme-label').textContent = map[tema] || 'Tema';
    try {
      localStorage.setItem(STORAGE_THEME_KEY, tema);
    } catch {}
  }

  $('theme-toggle').addEventListener('click', () => {
    const atual = document.documentElement.getAttribute('data-theme') || 'auto';
    const prox = atual === 'auto' ? 'dark' : atual === 'dark' ? 'light' : 'auto';
    aplicarTema(prox);
  });

  /* ========================================================================
     Estado do Hub (Links CRM, Mural de Avisos, Ramais, Cola Rápida)
     ======================================================================== */
  async function carregarEstadoServidor() {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) return;
      estadoPortal = await resp.json();
      renderizarTudoHub();
      verificarStatusLinks();
    } catch {}
  }

  async function alterarEstadoServidor(payload) {
    try {
      const resp = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await resp.json();
      if (data.ok && data.estado) {
        estadoPortal = data.estado;
        renderizarTudoHub();
      }
    } catch {
      mostrarToast('Erro ao salvar no servidor.');
    }
  }

  function renderizarTudoHub() {
    renderizarAvisos();
    renderizarLinksEmpresa();
    renderizarRamais($('filtro-ramais').value);
    renderizarClipboard();
    if ($('tabela-repositorio-body')) {
      renderizarRepositorio($('filtro-repositorio') ? $('filtro-repositorio').value : '');
    }
  }

  // 1. Mural de Avisos
  function renderizarAvisos() {
    const container = $('lista-avisos');
    container.innerHTML = '';
    const avisos = estadoPortal.avisos || [];
    if (avisos.length === 0) {
      container.innerHTML = '<p class="help-text">Nenhum aviso fixado no momento.</p>';
      return;
    }
    avisos.forEach((av) => {
      const div = document.createElement('div');
      div.className = 'notice-item';
      const textoDiv = document.createElement('div');
      textoDiv.innerHTML = `<strong>${escapeHtml(av.titulo)}:</strong> ${escapeHtml(av.mensagem)} <span class="notice-meta">• ${escapeHtml(av.autor || 'Equipe')} (${escapeHtml(av.data || '')})</span>`;

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-copy-inline';
      btnDel.textContent = '✕';
      btnDel.title = 'Remover aviso';
      btnDel.addEventListener('click', () => {
        alterarEstadoServidor({ acao: 'remover', secao: 'avisos', id: av.id });
      });

      div.append(textoDiv, btnDel);
      container.appendChild(div);
    });
  }

  $('btn-toggle-form-aviso').addEventListener('click', () => {
    const f = $('form-aviso');
    f.hidden = !f.hidden;
    if (!f.hidden) $('aviso-titulo').focus();
  });

  $('form-aviso').addEventListener('submit', (e) => {
    e.preventDefault();
    const hoje = new Date().toLocaleDateString('pt-BR');
    alterarEstadoServidor({
      acao: 'adicionar',
      secao: 'avisos',
      item: {
        titulo: $('aviso-titulo').value.trim(),
        mensagem: $('aviso-msg').value.trim(),
        autor: $('aviso-autor').value.trim() || 'Equipe',
        data: hoje
      }
    });
    $('form-aviso').reset();
    $('form-aviso').hidden = true;
    mostrarToast('Aviso publicado no mural!');
  });

  // 2. Sistemas e Links da Empresa (CRM Gold, CRM Service, CRM Parts, Portais 147 e 152)
  function renderizarLinksEmpresa() {
    const grid = $('grid-links-empresa');
    grid.innerHTML = '';
    (estadoPortal.links || [])
      .filter((item) => item.tipo_registro !== 'arquivo_repo')
      .forEach((item) => {
      const st = statusLinksMap[item.id];
      let badgeHtml = `<span class="status-pill"><span class="status-dot"></span>Verificando...</span>`;
      if (st) {
        badgeHtml = st.online
          ? `<span class="status-pill online"><span class="status-dot"></span>Online • ${st.latency_ms}ms</span>`
          : `<span class="status-pill offline"><span class="status-dot"></span>Offline / Inacessível</span>`;
      }

      const card = document.createElement('article');
      card.className = 'system-card';
      card.innerHTML = `
        <div>
          <div class="sys-top">
            <span class="sys-cat">${escapeHtml(item.categoria || 'Sistema')}</span>
            ${badgeHtml}
          </div>
          <h3 class="sys-title">${escapeHtml(item.titulo)}</h3>
          <p class="sys-desc">${escapeHtml(item.descricao || '')}</p>
          <div class="sys-url">${escapeHtml(item.url)}</div>
        </div>
        <div class="sys-actions">
          <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
            Acessar Sistema ↗
          </a>
          <button type="button" class="btn btn-outline btn-xs btn-copy-url" title="Copiar link">
            Copiar Link
          </button>
          <button type="button" class="btn btn-outline btn-xs btn-qr-url" title="Gerar QR Code deste sistema">
            QR Code
          </button>
          <button type="button" class="btn-copy-inline btn-del-url" title="Remover atalho">✕</button>
        </div>
      `;

      card.querySelector('.btn-copy-url').addEventListener('click', () => {
        copiarTexto(item.url, `Link ${item.titulo}`);
      });

      card.querySelector('.btn-qr-url').addEventListener('click', () => {
        ativarAbaPrincipal($('nav-qrcode'));
        selecionarModoQr('url');
        $('qr-url-input').value = item.url;
        atualizarQrCode();
      });

      card.querySelector('.btn-del-url').addEventListener('click', () => {
        alterarEstadoServidor({ acao: 'remover', secao: 'links', id: item.id });
      });

      grid.appendChild(card);
    });
  }

  async function verificarStatusLinks() {
    const btn = $('btn-verificar-links');
    btn.textContent = '↻ Testando...';
    try {
      const resp = await fetch('/api/status-links');
      const data = await resp.json();
      if (data.status) {
        statusLinksMap = data.status;
        renderizarLinksEmpresa();
      }
    } catch {}
    btn.textContent = '↻ Verificar Status';
  }

  $('btn-verificar-links').addEventListener('click', verificarStatusLinks);

  $('btn-toggle-form-link').addEventListener('click', () => {
    const f = $('form-novo-link');
    f.hidden = !f.hidden;
    if (!f.hidden) $('link-titulo').focus();
  });

  $('form-novo-link').addEventListener('submit', (e) => {
    e.preventDefault();
    alterarEstadoServidor({
      acao: 'adicionar',
      secao: 'links',
      item: {
        titulo: $('link-titulo').value.trim(),
        categoria: $('link-categoria').value.trim() || 'Corporativo',
        url: $('link-url').value.trim(),
        descricao: $('link-desc').value.trim()
      }
    });
    $('form-novo-link').reset();
    $('form-novo-link').hidden = true;
    setTimeout(verificarStatusLinks, 300);
    mostrarToast('Atalho adicionado com sucesso!');
  });

  // 3. Contatos e Ramais Internos
  function renderizarRamais(filtro = '') {
    const tbody = $('tabela-ramais-body');
    tbody.innerHTML = '';
    const termo = (filtro || '').toLowerCase().trim();

    const filtrados = (estadoPortal.ramais || []).filter((r) => {
      if (!termo) return true;
      return (
        (r.nome || '').toLowerCase().includes(termo) ||
        (r.setor || '').toLowerCase().includes(termo) ||
        (r.ramal || '').toLowerCase().includes(termo) ||
        (r.email || '').toLowerCase().includes(termo)
      );
    });

    filtrados.forEach((r) => {
      const tr = document.createElement('tr');
      const numWhats = somenteDigitos(r.telefone || '');
      const btnWhatsHtml = numWhats
        ? `<a href="https://wa.me/55${numWhats}" target="_blank" rel="noopener noreferrer" class="btn-copy-inline">WhatsApp ↗</a>`
        : '';

      tr.innerHTML = `
        <td class="mono"><strong>${escapeHtml(r.ramal || '—')}</strong></td>
        <td><strong>${escapeHtml(r.nome)}</strong></td>
        <td><span class="badge">${escapeHtml(r.setor || 'Geral')}</span></td>
        <td>${escapeHtml(r.email || r.telefone || '—')}</td>
        <td>
          ${btnWhatsHtml}
          <button type="button" class="btn-copy-inline btn-del-ramal" title="Remover contato">✕</button>
        </td>
      `;
      tr.querySelector('.btn-del-ramal').addEventListener('click', () => {
        alterarEstadoServidor({ acao: 'remover', secao: 'ramais', id: r.id });
      });
      tbody.appendChild(tr);
    });
  }

  $('filtro-ramais').addEventListener('input', (e) => renderizarRamais(e.target.value));

  $('btn-toggle-form-ramal').addEventListener('click', () => {
    const f = $('form-novo-ramal');
    f.hidden = !f.hidden;
    if (!f.hidden) $('ramal-nome').focus();
  });

  $('form-novo-ramal').addEventListener('submit', (e) => {
    e.preventDefault();
    alterarEstadoServidor({
      acao: 'adicionar',
      secao: 'ramais',
      item: {
        nome: $('ramal-nome').value.trim(),
        setor: $('ramal-setor').value.trim(),
        ramal: $('ramal-numero').value.trim(),
        telefone: $('ramal-whats').value.trim(),
        email: $('ramal-email').value.trim()
      }
    });
    $('form-novo-ramal').reset();
    $('form-novo-ramal').hidden = true;
    mostrarToast('Contato salvo na lista de ramais!');
  });

  // 4. Cola Rápida na Rede Local (Clipboard Compartilhado: Texto + Imagens)
  let imagemClipPendente = null; // { dataUrl, nome }

  function processarArquivoImagemClip(file) {
    if (!file || !file.type.startsWith('image/')) {
      mostrarToast('Selecione um arquivo de imagem válido (PNG, JPG, WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const MAX_DIM = 1600;
        let w = img.width;
        let h = img.height;
        if (w > MAX_DIM || h > MAX_DIM) {
          const ratio = Math.min(MAX_DIM / w, MAX_DIM / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        // Usa PNG para prints pequenos ou JPEG 0.88 para fotos grandes
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > 750000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        }
        const nomeLimpo = file.name && file.name !== 'image.png'
          ? file.name
          : `captura-${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/:/g, '')}.png`;

        imagemClipPendente = { dataUrl, nome: nomeLimpo };
        $('clip-img-preview').src = dataUrl;
        $('clip-img-nome').textContent = `${nomeLimpo} (${w}×${h}px)`;
        $('clip-dropzone-prompt').hidden = true;
        $('clip-img-preview-wrap').hidden = false;
        mostrarToast('Imagem anexada! Clique em "Compartilhar na Rede".');
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function limparImagemClipPendente() {
    imagemClipPendente = null;
    $('clip-imagem-input').value = '';
    $('clip-img-preview').src = '';
    $('clip-img-preview-wrap').hidden = true;
    $('clip-dropzone-prompt').hidden = false;
  }

  $('clip-dropzone').addEventListener('click', (e) => {
    if (e.target.closest('#btn-remover-clip-img')) return;
    $('clip-imagem-input').click();
  });

  $('clip-dropzone').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      $('clip-imagem-input').click();
    }
  });

  $('clip-imagem-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) processarArquivoImagemClip(file);
  });

  $('btn-remover-clip-img').addEventListener('click', (e) => {
    e.stopPropagation();
    limparImagemClipPendente();
  });

  // Drag & Drop de imagem no card da Cola Rápida
  const cardClip = $('card-clipboard-rede');
  ['dragenter', 'dragover'].forEach((evtName) => {
    cardClip.addEventListener(evtName, (e) => {
      e.preventDefault();
      $('clip-dropzone').classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evtName) => {
    cardClip.addEventListener(evtName, (e) => {
      e.preventDefault();
      $('clip-dropzone').classList.remove('dragover');
    });
  });
  cardClip.addEventListener('drop', (e) => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) {
      processarArquivoImagemClip(files[0]);
    }
  });

  // Colar imagem com Ctrl + V em qualquer parte da aba Hub
  document.addEventListener('paste', (e) => {
    if ($('sec-hub').hidden) return;
    const items = (e.clipboardData || window.clipboardData)?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          processarArquivoImagemClip(file);
          return;
        }
      }
    }
  });

  async function copiarImagemParaClipboard(dataUrl) {
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext('2d').drawImage(img, 0, 0);
        const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        mostrarToast('Imagem copiada para a área de transferência!');
        return;
      }
    } catch {}
    // Fallback para conexões HTTP na LAN (seleciona elemento <img> temporário)
    try {
      const div = document.createElement('div');
      div.contentEditable = 'true';
      div.style.position = 'fixed';
      div.style.left = '-9999px';
      const img = document.createElement('img');
      img.src = dataUrl;
      div.appendChild(img);
      document.body.appendChild(div);
      const range = document.createRange();
      range.selectNode(img);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const ok = document.execCommand('copy');
      sel.removeAllRanges();
      document.body.removeChild(div);
      if (ok) {
        mostrarToast('Imagem copiada para a área de transferência!');
        return;
      }
    } catch {}
    mostrarToast('Use o botão "Baixar" ou clique com o botão direito na imagem -> Copiar imagem.');
  }

  function abrirModalImagemClip(dataUrl, titulo, nomeArquivo) {
    $('modal-clip-title').textContent = titulo || 'Imagem Compartilhada';
    $('modal-clip-full-img').src = dataUrl;
    $('modal-clip-download').href = dataUrl;
    $('modal-clip-download').setAttribute('download', nomeArquivo || 'imagem-rede.png');
    $('modal-clip-img').hidden = false;
  }

  $('btn-fechar-modal-img').addEventListener('click', () => {
    $('modal-clip-img').hidden = true;
    $('modal-clip-full-img').src = '';
  });

  $('modal-clip-img').addEventListener('click', (e) => {
    if (e.target === $('modal-clip-img')) {
      $('modal-clip-img').hidden = true;
      $('modal-clip-full-img').src = '';
    }
  });

  function renderizarClipboard() {
    const ul = $('lista-clipboard');
    ul.innerHTML = '';
    const itens = estadoPortal.clipboard || [];
    if (itens.length === 0) {
      ul.innerHTML = '<li class="help-text">Nenhum texto ou imagem compartilhado no momento.</li>';
      return;
    }
    itens.slice(0, 10).forEach((item) => {
      const li = document.createElement('li');
      li.className = 'clip-item';
      const temImg = Boolean(item.imagem);
      const temTexto = Boolean(item.conteudo);
      const nomeDownload = item.imagem_nome || 'imagem-rede.png';

      li.innerHTML = `
        <div class="clip-head">
          <span>${temImg ? '🖼️ ' : ''}${escapeHtml(item.titulo || (temImg ? 'Imagem Compartilhada' : 'Texto rápido'))}</span>
          <span>${escapeHtml(item.hora || '')}</span>
        </div>
        ${temImg ? `
          <div class="clip-item-img-wrap" title="Clique para ampliar a imagem">
            <img src="${item.imagem}" alt="${escapeHtml(item.titulo || 'Imagem compartilhada')}" class="clip-item-img">
          </div>
        ` : ''}
        ${temTexto ? `<div class="clip-body">${escapeHtml(item.conteudo)}</div>` : ''}
        <div class="sys-actions">
          ${temTexto ? '<button type="button" class="btn btn-secondary btn-xs btn-copy-clip">Copiar Texto</button>' : ''}
          ${temImg ? '<button type="button" class="btn btn-primary btn-xs btn-copy-img">📋 Copiar Imagem</button>' : ''}
          ${temImg ? `<a href="${item.imagem}" download="${escapeHtml(nomeDownload)}" class="btn btn-outline btn-xs">⬇ Baixar</a>` : ''}
          ${temImg ? '<button type="button" class="btn-copy-inline btn-zoom-img">🔍 Ampliar</button>' : ''}
          <button type="button" class="btn-copy-inline btn-del-clip">Remover</button>
        </div>
      `;

      if (temTexto) {
        li.querySelector('.btn-copy-clip').addEventListener('click', () => {
          copiarTexto(item.conteudo, item.titulo || 'Texto');
        });
      }
      if (temImg) {
        li.querySelector('.clip-item-img-wrap').addEventListener('click', () => {
          abrirModalImagemClip(item.imagem, item.titulo, nomeDownload);
        });
        li.querySelector('.btn-zoom-img').addEventListener('click', () => {
          abrirModalImagemClip(item.imagem, item.titulo, nomeDownload);
        });
        li.querySelector('.btn-copy-img').addEventListener('click', () => {
          copiarImagemParaClipboard(item.imagem);
        });
      }
      li.querySelector('.btn-del-clip').addEventListener('click', () => {
        alterarEstadoServidor({ acao: 'remover', secao: 'clipboard', id: item.id });
      });
      ul.appendChild(li);
    });
  }

  $('form-clipboard').addEventListener('submit', (e) => {
    e.preventDefault();
    const texto = $('clip-conteudo').value.trim();
    if (!texto && !imagemClipPendente) {
      mostrarToast('Digite um texto ou cole/selecione uma imagem para compartilhar.');
      return;
    }
    const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const novoItem = {
      titulo: $('clip-titulo').value.trim() || (imagemClipPendente ? imagemClipPendente.nome : 'Recorte Rápido'),
      conteudo: texto,
      hora
    };
    if (imagemClipPendente) {
      novoItem.imagem = imagemClipPendente.dataUrl;
      novoItem.imagem_nome = imagemClipPendente.nome;
    }
    alterarEstadoServidor({
      acao: 'adicionar',
      secao: 'clipboard',
      item: novoItem
    });
    $('form-clipboard').reset();
    limparImagemClipPendente();
    mostrarToast('Compartilhado na rede local!');
  });

  $('btn-limpar-clips').addEventListener('click', () => {
    alterarEstadoServidor({ acao: 'limpar_clipboard', secao: 'clipboard' });
  });

  /* ========================================================================
     Cotações de Moedas (AwesomeAPI) e Conversor
     ======================================================================== */
  async function carregarCotacoes() {
    try {
      const resp = await fetch('https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL');
      if (resp.ok) {
        const data = await resp.json();
        if (data.USDBRL) cotacoes.USD = parseFloat(data.USDBRL.bid);
        if (data.EURBRL) cotacoes.EUR = parseFloat(data.EURBRL.bid);
      }
    } catch {}
    $('top-usd').textContent = `R$ ${cotacoes.USD.toFixed(2).replace('.', ',')}`;
    $('top-eur').textContent = `R$ ${cotacoes.EUR.toFixed(2).replace('.', ',')}`;
    calcularConversaoMoeda();
  }

  function calcularConversaoMoeda() {
    const val = parseFloat($('moeda-valor').value) || 0;
    const tipo = $('moeda-tipo').value;
    const taxa = cotacoes[tipo] || 1;
    const total = val * taxa;
    $('moeda-resultado').textContent = total.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  $('moeda-valor').addEventListener('input', calcularConversaoMoeda);
  $('moeda-tipo').addEventListener('change', calcularConversaoMoeda);

  /* ========================================================================
     SEÇÃO 2: GERADOR DE QR CODE (DOWNLOAD PNG/SVG) & LINK WHATSAPP
     ======================================================================== */
  const qrTabs = Array.from(document.querySelectorAll('[data-qr-mode]'));

  function selecionarModoQr(modo) {
    qrModeAtual = modo;
    qrTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-qr-mode') === modo);
    });
    ['whatsapp', 'url', 'wifi', 'vcard'].forEach((m) => {
      $(`qr-pane-${m}`).hidden = m !== modo;
    });
    atualizarQrCode();
  }

  qrTabs.forEach((btn) => {
    btn.addEventListener('click', () => selecionarModoQr(btn.getAttribute('data-qr-mode')));
  });

  function montarPayloadQr() {
    if (qrModeAtual === 'whatsapp') {
      const fone = somenteDigitos($('wa-telefone').value);
      const msg = $('wa-mensagem').value.trim();
      const ddiFone = fone.startsWith('55') && fone.length >= 12 ? fone : `55${fone}`;
      const query = msg ? `?text=${encodeURIComponent(msg)}` : '';
      const url = `https://wa.me/${ddiFone}${query}`;
      $('wa-link-output').value = url;
      $('btn-abrir-wa-link').href = url;
      return url;
    }

    if (qrModeAtual === 'url') {
      return $('qr-url-input').value.trim() || 'https://';
    }

    if (qrModeAtual === 'wifi') {
      const ssid = $('wifi-ssid').value.trim() || 'RedeCorporativa';
      const pass = $('wifi-senha').value;
      const tipo = $('wifi-tipo').value;
      return `WIFI:T:${tipo};S:${ssid};P:${pass};;`;
    }

    if (qrModeAtual === 'vcard') {
      const nome = $('vc-nome').value.trim() || 'Contato';
      const cargo = $('vc-cargo').value.trim();
      const tel = $('vc-tel').value.trim();
      const email = $('vc-email').value.trim();
      const emp = $('vc-empresa').value.trim();
      return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${nome}`,
        emp ? `ORG:${emp}` : '',
        cargo ? `TITLE:${cargo}` : '',
        tel ? `TEL;TYPE=CELL:${tel}` : '',
        email ? `EMAIL:${email}` : '',
        'END:VCARD'
      ]
        .filter(Boolean)
        .join('\n');
    }

    return 'https://';
  }

  function atualizarQrCode() {
    try {
      const texto = montarPayloadQr();
      ultimoTextoQr = texto;
      const cor = $('qr-cor').value || '#0f172a';
      window.QRCodeGenerator.renderToCanvas($('qr-canvas'), texto, {
        size: 600,
        margin: 4,
        darkColor: cor,
        lightColor: '#ffffff'
      });
      $('qr-resumo-texto').textContent =
        texto.length > 48 ? `${texto.slice(0, 48)}...` : texto;
    } catch (e) {
      mostrarToast(e.message || 'Texto longo demais para o QR Code.');
    }
  }

  [
    'wa-telefone',
    'wa-mensagem',
    'qr-url-input',
    'wifi-ssid',
    'wifi-senha',
    'wifi-tipo',
    'vc-nome',
    'vc-cargo',
    'vc-tel',
    'vc-email',
    'vc-empresa',
    'qr-cor'
  ].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('input', atualizarQrCode);
  });

  document.querySelectorAll('.qr-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('qr-url-input').value = btn.getAttribute('data-val');
      atualizarQrCode();
    });
  });

  $('btn-copiar-wa-link').addEventListener('click', () => {
    copiarTexto($('wa-link-output').value, 'Link do WhatsApp');
  });

  // Download PNG em alta resolução
  $('btn-baixar-png').addEventListener('click', () => {
    const canvas = $('qr-canvas');
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `qrcode-${qrModeAtual}-${Date.now()}.png`;
    a.click();
    mostrarToast('Download do QR Code em PNG iniciado!');
  });

  // Download SVG Vetorial
  $('btn-baixar-svg').addEventListener('click', () => {
    const cor = $('qr-cor').value || '#0f172a';
    const svgStr = window.QRCodeGenerator.toSVGString(ultimoTextoQr, {
      margin: 4,
      darkColor: cor,
      lightColor: '#ffffff'
    });
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qrcode-${qrModeAtual}-${Date.now()}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    mostrarToast('Download do QR Code em SVG iniciado!');
  });

  /* ========================================================================
     SEÇÃO 3: CONSULTA DE CNPJ, VALIDADOR CPF/CNPJ E LIMPADOR DE NÚMEROS
     ======================================================================== */
  function formatarCpf(d) {
    const s = somenteDigitos(d).slice(0, 11);
    if (s.length !== 11) return s;
    return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
  }

  function formatarCnpj(d) {
    const s = somenteDigitos(d).slice(0, 14);
    if (s.length <= 2) return s;
    if (s.length <= 5) return `${s.slice(0, 2)}.${s.slice(2)}`;
    if (s.length <= 8) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5)}`;
    if (s.length <= 12) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8)}`;
    return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12, 14)}`;
  }

  function validarCpfMatematico(cpf) {
    const s = somenteDigitos(cpf);
    if (s.length !== 11 || /^(\d)\1{10}$/.test(s)) return false;
    let soma = 0;
    for (let i = 0; i < 9; i++) soma += parseInt(s[i], 10) * (10 - i);
    let resto = (soma * 10) % 11;
    if (resto === 10) resto = 0;
    if (resto !== parseInt(s[9], 10)) return false;

    soma = 0;
    for (let i = 0; i < 10; i++) soma += parseInt(s[i], 10) * (11 - i);
    resto = (soma * 10) % 11;
    if (resto === 10) resto = 0;
    return resto === parseInt(s[10], 10);
  }

  function validarCnpjMatematico(cnpj) {
    const s = somenteDigitos(cnpj);
    if (s.length !== 14 || /^(\d)\1{13}$/.test(s)) return false;
    const calc = (base, pesos) => {
      let soma = 0;
      for (let i = 0; i < pesos.length; i++) soma += parseInt(base[i], 10) * pesos[i];
      const r = soma % 11;
      return r < 2 ? 0 : 11 - r;
    };
    const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const d1 = calc(s, p1);
    const d2 = calc(s, p2);
    return d1 === parseInt(s[12], 10) && d2 === parseInt(s[13], 10);
  }

  // Consulta de CNPJ
  $('cnpj-input').addEventListener('input', (e) => {
    e.target.value = formatarCnpj(e.target.value);
    if (somenteDigitos(e.target.value).length === 14) {
      consultarCnpj(e.target.value);
    }
  });

  document.querySelectorAll('.cnpj-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.getAttribute('data-cnpj');
      $('cnpj-input').value = formatarCnpj(c);
      consultarCnpj(c);
    });
  });

  $('form-cnpj').addEventListener('submit', (e) => {
    e.preventDefault();
    consultarCnpj($('cnpj-input').value);
  });

  let ultimoCnpjLimpo = '';
  let ultimaInscricaoDados = null;

  function resetarPainelInscricoes() {
    ultimaInscricaoDados = null;
    $('cnpj-inscricoes-box').hidden = true;
    $('cnpj-ie-loading').hidden = true;
    $('cnpj-ie-erro').hidden = true;
    $('cnpj-ie-grid').hidden = true;
    $('btn-copiar-ie').hidden = true;
    $('cnpj-ie-lista').hidden = true;
    $('cnpj-ie-lista').innerHTML = '';
    $('cnpj-ie-principal').textContent = '—';
    $('btn-investigar-ie-im').disabled = false;
  }

  async function consultarCnpj(bruto) {
    const limpo = somenteDigitos(bruto);
    const erroEl = $('cnpj-erro');
    erroEl.hidden = true;

    if (!validarCnpjMatematico(limpo)) {
      erroEl.textContent = 'CNPJ inválido! Verifique os 14 dígitos informados.';
      erroEl.hidden = false;
      return;
    }

    ultimoCnpjLimpo = limpo;
    resetarPainelInscricoes();
    $('cnpj-loading').hidden = false;
    $('cnpj-resultado').hidden = true;

    try {
      const resp = await fetch(`/api/cnpj/${limpo}`);
      const res = await resp.json();
      if (!res.ok || !res.dados) {
        throw new Error(res.erro || 'CNPJ não encontrado.');
      }
      const d = res.dados;
      ultimoCnpjDados = d;

      const sit = (d.descricao_situacao_cadastral || 'ATIVA').toUpperCase();
      const badge = $('cnpj-situacao-badge');
      badge.textContent = `SITUAÇÃO: ${sit} (${res.fonte})`;
      badge.className = sit.includes('ATIVA') ? 'badge badge-success' : 'badge badge-danger';

      $('cnpj-razao').textContent = d.razao_social || '—';
      $('cnpj-fantasia').textContent = d.nome_fantasia || 'Não possui / Mesmo da Razão Social';
      $('cnpj-num-abertura').textContent = `${formatarCnpj(limpo)} • Abertura: ${d.data_inicio_atividade || '—'}`;
      $('cnpj-cnae').textContent = `${d.cnae_fiscal || ''} - ${d.cnae_fiscal_descricao || '—'}`;

      const end = [
        d.logradouro,
        d.numero ? `nº ${d.numero}` : '',
        d.complemento,
        d.bairro,
        `${d.municipio || ''}/${d.uf || ''}`,
        d.cep ? `CEP ${d.cep}` : ''
      ]
        .filter(Boolean)
        .join(', ');
      $('cnpj-endereco').textContent = end || '—';
      $('cnpj-telefone').textContent = d.ddd_telefone_1 || 'Não informado';
      $('cnpj-email').textContent = (d.email || 'Não informado').toLowerCase();

      const socios = (d.qsa || []).map((s) => `${s.nome_socio} (${s.qualificacao_socio || 'Sócio'})`);
      $('cnpj-socios').textContent = socios.length ? socios.join(' • ') : 'Não informado na base pública';

      $('cnpj-resultado').hidden = false;
    } catch (err) {
      erroEl.textContent = err.message || 'Erro ao consultar CNPJ.';
      erroEl.hidden = false;
    } finally {
      $('cnpj-loading').hidden = true;
    }
  }

  document.querySelectorAll('.btn-copy-inline[data-copy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = $(btn.getAttribute('data-copy'));
      if (target) copiarTexto(target.textContent, 'Campo');
    });
  });

  $('btn-investigar-ie-im').addEventListener('click', async () => {
    if (!ultimoCnpjLimpo) return;
    const btn = $('btn-investigar-ie-im');
    const box = $('cnpj-inscricoes-box');
    const loading = $('cnpj-ie-loading');
    const erroEl = $('cnpj-ie-erro');
    const grid = $('cnpj-ie-grid');

    box.hidden = false;
    loading.hidden = false;
    erroEl.hidden = true;
    grid.hidden = true;
    btn.disabled = true;

    try {
      const resp = await fetch(`/api/cnpj/${ultimoCnpjLimpo}/inscricoes`);
      const res = await resp.json();
      if (!resp.ok || !res.ok) {
        throw new Error(res.erro || 'Não foi possível investigar IE/IM.');
      }

      ultimaInscricaoDados = res;
      const ies = res.inscricoes_estaduais || [];
      const iePrincipal = res.ie_principal;
      const ieBadge = $('cnpj-ie-badge');
      const ieLista = $('cnpj-ie-lista');
      const btnCopiarIe = $('btn-copiar-ie');

      if (res.possui_ie_ativa && iePrincipal) {
        ieBadge.textContent = `POSSUI IE ATIVA (${iePrincipal.uf})`;
        ieBadge.className = 'badge badge-success';
        $('cnpj-ie-principal').textContent = iePrincipal.numero;
        btnCopiarIe.hidden = false;
      } else if (res.possui_ie && iePrincipal) {
        ieBadge.textContent = `IE INATIVA / BAIXADA (${iePrincipal.uf})`;
        ieBadge.className = 'badge badge-warning';
        $('cnpj-ie-principal').textContent = iePrincipal.numero;
        btnCopiarIe.hidden = false;
      } else {
        ieBadge.textContent = 'NÃO POSSUI / ISENTO';
        ieBadge.className = 'badge badge-neutral';
        $('cnpj-ie-principal').textContent = 'Nenhuma Inscrição Estadual registrada na base pública';
        btnCopiarIe.hidden = true;
      }

      ieLista.innerHTML = '';
      if (ies.length > 0) {
        ies.forEach((item) => {
          const li = document.createElement('li');
          const statusTxt = item.ativo ? 'Ativa' : 'Inativa/Baixada';
          li.textContent = `${item.uf || 'UF'}: ${item.numero} — ${statusTxt}`;
          ieLista.appendChild(li);
        });
        ieLista.hidden = false;
      } else {
        ieLista.hidden = true;
      }

      const mun = res.municipio_sede || (ultimoCnpjDados && ultimoCnpjDados.municipio) || '';
      const uf = res.uf_sede || (ultimoCnpjDados && ultimoCnpjDados.uf) || '';
      const localTxt = [mun, uf].filter(Boolean).join('/');
      $('cnpj-im-info').textContent = localTxt
        ? `Sem base nacional unificada — consultar diretamente na Prefeitura de ${localTxt}.`
        : 'Sem base nacional unificada — consultar diretamente na Prefeitura do município sede.';

      if (localTxt) {
        const q = encodeURIComponent(`consulta inscricao municipal cnpj prefeitura ${mun} ${uf}`);
        $('cnpj-im-link-prefeitura').href = `https://www.google.com/search?q=${q}`;
      }

      grid.hidden = false;
    } catch (err) {
      erroEl.textContent = err.message || 'Erro ao investigar Inscrição Estadual/Municipal.';
      erroEl.hidden = false;
    } finally {
      loading.hidden = true;
      btn.disabled = false;
    }
  });

  $('btn-copiar-resumo-cnpj').addEventListener('click', () => {
    if (!ultimoCnpjDados) return;
    const linhas = [
      `Razão Social: ${$('cnpj-razao').textContent}`,
      `Nome Fantasia: ${$('cnpj-fantasia').textContent}`,
      `CNPJ: ${$('cnpj-num-abertura').textContent}`,
      `CNAE: ${$('cnpj-cnae').textContent}`,
      `Endereço: ${$('cnpj-endereco').textContent}`,
      `Telefone: ${$('cnpj-telefone').textContent} | E-mail: ${$('cnpj-email').textContent}`
    ];
    if (ultimaInscricaoDados) {
      const ies = (ultimaInscricaoDados.inscricoes_estaduais || [])
        .map((x) => `${x.uf}:${x.numero}(${x.ativo ? 'Ativa' : 'Inativa'})`)
        .join(', ');
      linhas.push(`Inscrição Estadual (IE): ${ies || 'Não possui / Isento'}`);
      linhas.push(`Inscrição Municipal (IM): ${$('cnpj-im-info').textContent}`);
    }
    copiarTexto(linhas.join('\n'), 'Ficha Cadastral do CNPJ');
  });

  // Limpador e Validador Instantâneo (CPF, CNPJ, Chave NFe 44 dígitos, Boletos)
  $('limpador-input').addEventListener('input', (e) => {
    const bruto = e.target.value;
    const numeros = somenteDigitos(bruto);
    const maiusculo = bruto.trim().replace(/\s+/g, ' ').toUpperCase();

    $('limpador-so-numeros').textContent = numeros || '—';
    $('limpador-maiusculo').textContent = maiusculo || '—';

    const banner = $('limpador-status-badge');
    if (!numeros) {
      $('limpador-formatado').textContent = '—';
      banner.textContent = 'Digite ou cole um número acima para analisar automaticamente.';
      banner.style.backgroundColor = '';
      banner.style.color = '';
      return;
    }

    if (numeros.length === 11) {
      const ok = validarCpfMatematico(numeros);
      $('limpador-formatado').textContent = formatarCpf(numeros);
      banner.textContent = ok
        ? '✅ CPF VÁLIDO (11 dígitos verificados com sucesso)'
        : '❌ CPF INVÁLIDO (Dígito verificador incorreto)';
      banner.style.backgroundColor = ok ? 'var(--success-bg)' : 'var(--danger-bg)';
      banner.style.color = ok ? 'var(--success-color)' : 'var(--danger-color)';
    } else if (numeros.length === 14) {
      const ok = validarCnpjMatematico(numeros);
      $('limpador-formatado').textContent = formatarCnpj(numeros);
      banner.textContent = ok
        ? '✅ CNPJ VÁLIDO (14 dígitos verificados com sucesso)'
        : '❌ CNPJ INVÁLIDO (Dígito verificador incorreto)';
      banner.style.backgroundColor = ok ? 'var(--success-bg)' : 'var(--danger-bg)';
      banner.style.color = ok ? 'var(--success-color)' : 'var(--danger-color)';
    } else if (numeros.length === 8) {
      $('limpador-formatado').textContent = `${numeros.slice(0, 5)}-${numeros.slice(5)}`;
      banner.textContent = '📍 Identificado como CEP (8 dígitos)';
      banner.style.backgroundColor = 'var(--bg-subtle)';
      banner.style.color = 'var(--text-primary)';
    } else if (numeros.length === 44) {
      $('limpador-formatado').textContent = numeros.replace(/(\d{4})(?=\d)/g, '$1 ');
      banner.textContent = '🧾 Chave de Acesso de Nota Fiscal Eletrônica (44 dígitos)';
      banner.style.backgroundColor = 'var(--success-bg)';
      banner.style.color = 'var(--success-color)';
    } else {
      $('limpador-formatado').textContent = numeros;
      banner.textContent = `🔢 Sequência numérica com ${numeros.length} dígito(s) limpa.`;
      banner.style.backgroundColor = 'var(--bg-subtle)';
      banner.style.color = 'var(--text-primary)';
    }
  });

  $('btn-copiar-limpo').addEventListener('click', () =>
    copiarTexto($('limpador-so-numeros').textContent, 'Somente números')
  );
  $('btn-copiar-formatado').addEventListener('click', () =>
    copiarTexto($('limpador-formatado').textContent, 'Número formatado')
  );
  $('btn-copiar-maiusculo').addEventListener('click', () =>
    copiarTexto($('limpador-maiusculo').textContent, 'Texto em maiúsculas')
  );

  /* ========================================================================
     SEÇÃO 4: BUSCADOR DE CEP, CONSULTA DE DDD & BANCOS
     ======================================================================== */
  $('portal-cep-input').addEventListener('input', (e) => {
    const s = somenteDigitos(e.target.value).slice(0, 8);
    e.target.value = s.length > 5 ? `${s.slice(0, 5)}-${s.slice(5)}` : s;
    if (s.length === 8) buscarCepPortal(s);
  });

  $('portal-form-cep').addEventListener('submit', (e) => {
    e.preventDefault();
    buscarCepPortal($('portal-cep-input').value);
  });

  async function buscarCepPortal(cepBruto) {
    const cep = somenteDigitos(cepBruto);
    const errEl = $('portal-cep-erro');
    errEl.hidden = true;
    if (cep.length !== 8) {
      errEl.textContent = 'Informe um CEP válido com 8 dígitos.';
      errEl.hidden = false;
      return;
    }
    try {
      const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await resp.json();
      if (d.erro) throw new Error('CEP não encontrado.');
      ultimoCepDados = d;
      $('portal-cep-fonte').textContent = 'ViaCEP Oficial';
      $('p-res-cep').textContent = d.cep;
      $('p-res-cidade').textContent = `${d.localidade} / ${d.uf}`;
      $('p-res-logradouro').textContent = d.logradouro || 'CEP Único da Localidade';
      $('p-res-bairro').textContent = d.bairro || 'Centro / Geral';
      $('p-res-ibge').textContent = `IBGE: ${d.ibge || '—'} • DDD: (${d.ddd || '—'})`;
      $('btn-portal-mapa-cep').href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${d.logradouro || ''}, ${d.localidade} - ${d.uf}, ${d.cep}`
      )}`;
      $('portal-cep-resultado').hidden = false;
    } catch {
      errEl.textContent = 'CEP não encontrado ou erro na conexão.';
      errEl.hidden = false;
    }
  }

  $('btn-portal-copiar-cep').addEventListener('click', () => {
    if (!ultimoCepDados) return;
    copiarTexto(
      `${ultimoCepDados.logradouro || ''}, ${ultimoCepDados.bairro || ''} - ${ultimoCepDados.localidade}/${ultimoCepDados.uf} - CEP ${ultimoCepDados.cep}`,
      'Endereço'
    );
  });

  // Consulta de DDD
  $('form-ddd').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ddd = somenteDigitos($('ddd-input').value);
    if (ddd.length !== 2) {
      mostrarToast('Informe os 2 números do DDD (ex.: 41, 11).');
      return;
    }
    try {
      const resp = await fetch(`https://brasilapi.com.br/api/ddd/v1/${ddd}`);
      if (!resp.ok) throw new Error('DDD não encontrado.');
      const data = await resp.json();
      $('ddd-uf').textContent = data.state || '—';
      cidadesDddAtual = data.cities || [];
      $('ddd-total').textContent = String(cidadesDddAtual.length);
      renderizarCidadesDdd('');
      $('ddd-resultado').hidden = false;
    } catch {
      mostrarToast('DDD não encontrado na base nacional.');
    }
  });

  function renderizarCidadesDdd(filtro) {
    const box = $('ddd-cidades-chips');
    box.innerHTML = '';
    const termo = (filtro || '').toLowerCase().trim();
    cidadesDddAtual
      .filter((c) => !termo || c.toLowerCase().includes(termo))
      .forEach((cidade) => {
        const span = document.createElement('span');
        span.className = 'city-pill';
        span.textContent = cidade;
        box.appendChild(span);
      });
  }

  $('ddd-filtro-cidade').addEventListener('input', (e) => renderizarCidadesDdd(e.target.value));

  // Consulta de Bancos (COMPE / PIX)
  async function carregarBancos() {
    try {
      const resp = await fetch('https://brasilapi.com.br/api/banks/v1');
      if (resp.ok) {
        listaBancosCache = (await resp.json()).filter((b) => b.code !== null);
        renderizarBancos('');
      }
    } catch {}
  }

  function renderizarBancos(filtro) {
    const container = $('lista-bancos-res');
    container.innerHTML = '';
    const termo = (filtro || '').toLowerCase().trim();
    const filtrados = listaBancosCache
      .filter((b) => {
        const cod = String(b.code).padStart(3, '0');
        return (
          !termo ||
          cod.includes(termo) ||
          (b.name || '').toLowerCase().includes(termo) ||
          (b.fullName || '').toLowerCase().includes(termo)
        );
      })
      .slice(0, 25);

    filtrados.forEach((b) => {
      const cod = String(b.code).padStart(3, '0');
      const div = document.createElement('div');
      div.className = 'bank-item';
      div.innerHTML = `
        <div><strong class="mono">${cod}</strong> — ${escapeHtml(b.fullName || b.name)}</div>
        <button type="button" class="btn-copy-inline">Copiar</button>
      `;
      div.querySelector('button').addEventListener('click', () => {
        copiarTexto(`${cod} - ${b.fullName || b.name}`, 'Código Bancário');
      });
      container.appendChild(div);
    });
  }

  $('busca-banco-input').addEventListener('input', (e) => renderizarBancos(e.target.value));

  /* ========================================================================
     SEÇÃO 5: MEU IP, DIAGNÓSTICO DE REDE & TELEMETRIA DO SERVIDOR DEBIAN
     ======================================================================== */
  let ultimoStatsServidor = null;

  function atualizarLinksServicosAtivos(serverLanIp) {
    const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
    const host = window.location.hostname || serverLanIp || 'localhost';
    const linkCep = $('srv-link-buscacep');
    if (linkCep) {
      const urlCep = `${proto}//${host}:8081`;
      linkCep.href = urlCep;
      linkCep.title = `Abrir Buscador de CEP Dedicado (${urlCep})`;
    }
    const linkAutoDocs = $('srv-link-autodocs');
    if (linkAutoDocs) {
      const urlAutoDocs = `${proto}//${host}:8082`;
      linkAutoDocs.href = urlAutoDocs;
      linkAutoDocs.title = `Abrir AutoDocs — Gestão e Agendamento de Entregas (${urlAutoDocs})`;
    }
    const linkCentralTi = $('srv-link-centralti');
    if (linkCentralTi) {
      const urlCentralTi = `https://${host}:9090`;
      linkCentralTi.href = urlCentralTi;
      linkCentralTi.title = `Abrir Central TI — Chamados e Inventário (${urlCentralTi})`;
    }
  }

  async function carregarDiagnosticoRede() {
    try {
      const resp = await fetch('/api/network-info');
      const d = await resp.json();
      ultimoDiagnosticoRede = d;
      $('net-client-ip').textContent = d.client_ip || '—';
      $('net-server-ip').textContent = `${d.server_lan_ip} (${d.hostname})`;
      $('net-public-ip').textContent = d.public_ip || '—';
      $('net-isp').textContent = d.internet_ok
        ? `Online • ${d.isp || ''} ${d.localizacao || ''}`
        : 'Offline / Sem internet externa';
      atualizarLinksServicosAtivos(d.server_lan_ip);
    } catch {}

    try {
      const respStats = await fetch(`./server_stats.json?t=${Date.now()}`);
      if (respStats.ok) {
        const s = await respStats.json();
        ultimoStatsServidor = s;
        $('srv-updated-at').textContent = `Atualizado: ${s.atualizado_em || 'Agora'}`;
        $('srv-ram-pct').textContent = `${s.ram_pct}% em uso`;
        $('srv-ram-bar').style.width = `${Math.max(3, s.ram_pct)}%`;
        $('srv-ram-free').textContent = `${s.ram_free_gb} GB (${s.ram_free_mb} MB)`;
        $('srv-ram-used').textContent = `${s.ram_used_mb} MB / ${s.ram_total_gb} GB`;

        $('srv-disk-pct').textContent = `${s.disk_pct}% em uso`;
        $('srv-disk-bar').style.width = `${Math.max(2, s.disk_pct)}%`;
        $('srv-disk-free').textContent = `${s.disk_free_gb} GB livres`;
        $('srv-disk-used').textContent = `${s.disk_used_gb} GB / ${s.disk_total_gb} GB`;

        $('srv-cpu-pct').textContent = `${s.cpu_load_pct}%`;
        $('srv-cpu-bar').style.width = `${Math.max(3, s.cpu_load_pct)}%`;
        $('srv-load-avg').textContent = s.load_avg || '0.00';
        $('srv-swap-info').textContent = `${(s.swap_total_gb - s.swap_used_gb).toFixed(1)} GB livres de ${s.swap_total_gb} GB`;

        $('srv-cpu-model').textContent = `${s.cpu_model} (${s.cpu_cores} Cores)`;
        $('srv-os-name').textContent = s.os;
        $('srv-uptime').textContent = s.uptime;
      }
    } catch {}
  }

  $('btn-atualizar-rede').addEventListener('click', () => {
    carregarDiagnosticoRede();
    mostrarToast('Diagnóstico de rede e servidor atualizado!');
  });

  $('btn-copiar-rede').addEventListener('click', () => {
    if (!ultimoDiagnosticoRede) return;
    const d = ultimoDiagnosticoRede;
    const s = ultimoStatsServidor;
    const linhas = [
      `=== DIAGNÓSTICO DE REDE (CPD CORE) ===`,
      `IP da Máquina (Cliente): ${d.client_ip}`,
      `IP do Servidor Debian: ${d.server_lan_ip} (${d.hostname})`,
      `IP Público Externo: ${d.public_ip}`,
      `Provedor / Internet: ${d.isp} (${d.localizacao})`,
      `Hora do Servidor: ${d.hora_servidor}`,
      `Serviços Ativos: CPD Core (:8080) • Buscador CEP (:8081) • AutoDocs (:8082) • Central TI (HTTPS :9090)`
    ];
    if (s) {
      linhas.push(
        `=== HARDWARE DO SERVIDOR DEBIAN ===`,
        `Sistema: ${s.os} (Uptime: ${s.uptime})`,
        `CPU: ${s.cpu_model} (${s.cpu_cores} Cores) - Load: ${s.load_avg}`,
        `Memória RAM Livre: ${s.ram_free_gb} GB (${s.ram_free_mb} MB) de ${s.ram_total_gb} GB (${s.ram_pct}% usado)`,
        `Disco Livre: ${s.disk_free_gb} GB de ${s.disk_total_gb} GB (${s.disk_pct}% usado)`
      );
    }
    copiarTexto(linhas.join('\n'), 'Relatório Completo de Rede e Servidor');
  });

  // Botões de cópia rápida de comandos CMD na aba .BATs & Utilitários
  document.querySelectorAll('.btn-copy-cmd').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.getAttribute('data-cmd');
      if (cmd) copiarTexto(cmd, 'Comando CMD');
    });
  });

  /* ========================================================================
     SEÇÃO 6: REPOSITÓRIO DE INSTALADORES & ARQUIVOS NA REDE (UPLOAD/DOWNLOAD)
     ======================================================================== */
  const ARQUIVOS_NATIVOS_REPO = [
    {
      id: 'nativo-bat-desligar',
      titulo: 'Rotina Diária: Desligar PC às 19:30',
      nome_arquivo: 'desligar-19h30-diario.bat',
      categoria: 'Scripts .BAT',
      tamanho_fmt: '1.6 KB',
      descricao: 'Cria tarefa diária no Agendador do Windows com aviso de 60s às 19:30.',
      url_download: './downloads/desligar-19h30-diario.bat',
      fixo: true
    },
    {
      id: 'nativo-bat-hora',
      titulo: 'Sincronizador de Hora 30 em 30 min (NTP.br)',
      nome_arquivo: 'sincronizar-hora-30min.bat',
      categoria: 'Scripts .BAT',
      tamanho_fmt: '3.1 KB',
      descricao: 'Corrige relógio atrasado no Windows 7/10/11 e agenda ajuste a cada 30 min.',
      url_download: './downloads/sincronizar-hora-30min.bat',
      fixo: true
    },
    {
      id: 'nativo-bat-spooler',
      titulo: 'Destravar Fila de Impressão (Spooler)',
      nome_arquivo: 'limpar-spooler-impressora.bat',
      categoria: 'Drivers & Impressoras',
      tamanho_fmt: '1.1 KB',
      descricao: 'Para o Spooler, limpa documentos travados e reinicia a impressora.',
      url_download: './downloads/limpar-spooler-impressora.bat',
      fixo: true
    },
    {
      id: 'nativo-bat-rede',
      titulo: 'Reset Completo de Rede, DNS e Winsock',
      nome_arquivo: 'reset-rede-dns.bat',
      categoria: 'Scripts .BAT',
      tamanho_fmt: '1.1 KB',
      descricao: 'Limpa cache DNS, renova IP e reseta Winsock para restaurar conexão ao CRM.',
      url_download: './downloads/reset-rede-dns.bat',
      fixo: true
    },
    {
      id: 'nativo-bat-rem-desl',
      titulo: 'Remover Rotina de Desligamento 19:30',
      nome_arquivo: 'remover-desligamento-19h30.bat',
      categoria: 'Scripts .BAT',
      tamanho_fmt: '0.8 KB',
      descricao: 'Cancela e remove o agendamento de desligamento automático às 19:30.',
      url_download: './downloads/remover-desligamento-19h30.bat',
      fixo: true
    }
  ];

  let arquivoRepoPendente = null;

  function formatarBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  }

  function obterListaCompletaRepositorio() {
    const extrasLinks = (estadoPortal.links || []).filter((x) => x.tipo_registro === 'arquivo_repo');
    const extrasArquivos = estadoPortal.arquivos || [];
    return [...extrasArquivos, ...extrasLinks, ...ARQUIVOS_NATIVOS_REPO];
  }

  function renderizarRepositorio(filtro = '') {
    const tbody = $('tabela-repositorio-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const termo = (filtro || '').toLowerCase().trim();

    const todos = obterListaCompletaRepositorio().filter((arq) => {
      if (!termo) return true;
      return (
        (arq.titulo || '').toLowerCase().includes(termo) ||
        (arq.nome_arquivo || '').toLowerCase().includes(termo) ||
        (arq.categoria || '').toLowerCase().includes(termo) ||
        (arq.descricao || '').toLowerCase().includes(termo)
      );
    });

    if (todos.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="help-text">Nenhum arquivo encontrado para este filtro.</td></tr>';
      return;
    }

    todos.forEach((arq) => {
      const tr = document.createElement('tr');
      const hrefDownload = arq.url_download || arq.arquivo_data_url || '#';
      const nomeDownload = arq.nome_arquivo || 'arquivo-rede';

      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(arq.titulo || nomeDownload)}</strong>
          <div class="mono" style="font-size:0.75rem;color:var(--text-muted)">${escapeHtml(nomeDownload)}</div>
        </td>
        <td><span class="badge">${escapeHtml(arq.categoria || 'Utilitário')}</span></td>
        <td class="mono">${escapeHtml(arq.tamanho_fmt || '—')}</td>
        <td>${escapeHtml(arq.descricao || '—')}</td>
        <td>
          <div class="sys-actions">
            <a href="${hrefDownload}" download="${escapeHtml(nomeDownload)}" class="btn btn-primary btn-xs">⬇ Baixar</a>
            ${!arq.fixo ? '<button type="button" class="btn-copy-inline btn-del-repo-file" title="Remover do repositório">🗑 Remover</button>' : ''}
          </div>
        </td>
      `;

      if (!arq.fixo) {
        const btnDel = tr.querySelector('.btn-del-repo-file');
        if (btnDel) {
          btnDel.addEventListener('click', () => {
            alterarEstadoServidor({ acao: 'remover', secao: 'links', id: arq.id });
            mostrarToast('Arquivo removido do repositório.');
          });
        }
      }
      tbody.appendChild(tr);
    });
  }

  function selecionarArquivoParaRepo(file) {
    if (!file) return;
    arquivoRepoPendente = file;
    $('repo-file-name').textContent = file.name;
    $('repo-file-size').textContent = formatarBytes(file.size);
    $('repo-dropzone-prompt').hidden = true;
    $('repo-file-selected').hidden = false;
    if (!$('repo-titulo').value.trim()) {
      $('repo-titulo').value = file.name.replace(/\.[^/.]+$/, '');
    }
  }

  function limparArquivoRepoPendente() {
    arquivoRepoPendente = null;
    $('repo-file-input').value = '';
    $('repo-file-selected').hidden = true;
    $('repo-dropzone-prompt').hidden = false;
  }

  $('btn-toggle-upload-repo').addEventListener('click', () => {
    const f = $('form-upload-repo');
    f.hidden = !f.hidden;
  });

  $('btn-cancelar-upload-repo').addEventListener('click', () => {
    $('form-upload-repo').reset();
    limparArquivoRepoPendente();
    $('form-upload-repo').hidden = true;
  });

  $('repo-dropzone').addEventListener('click', (e) => {
    if (e.target.closest('#btn-repo-clear-file')) return;
    $('repo-file-input').click();
  });

  $('repo-dropzone').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      $('repo-file-input').click();
    }
  });

  $('repo-file-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) selecionarArquivoParaRepo(f);
  });

  $('btn-repo-clear-file').addEventListener('click', (e) => {
    e.stopPropagation();
    limparArquivoRepoPendente();
  });

  const repoDropEl = $('repo-dropzone');
  ['dragenter', 'dragover'].forEach((evName) => {
    repoDropEl.addEventListener(evName, (e) => {
      e.preventDefault();
      repoDropEl.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evName) => {
    repoDropEl.addEventListener(evName, (e) => {
      e.preventDefault();
      repoDropEl.classList.remove('dragover');
    });
  });
  repoDropEl.addEventListener('drop', (e) => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) selecionarArquivoParaRepo(files[0]);
  });

  $('form-upload-repo').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!arquivoRepoPendente) {
      mostrarToast('Selecione um arquivo no computador primeiro.');
      return;
    }
    const btnSub = $('btn-submit-upload-repo');
    btnSub.disabled = true;
    btnSub.textContent = 'Enviando...';

    const file = arquivoRepoPendente;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target.result;
      const novoArq = {
        id: `repo-${Date.now()}`,
        tipo_registro: 'arquivo_repo',
        titulo: $('repo-titulo').value.trim() || file.name,
        nome_arquivo: file.name,
        categoria: $('repo-categoria').value,
        tamanho_fmt: formatarBytes(file.size),
        descricao: $('repo-desc').value.trim() || `Enviado em ${new Date().toLocaleDateString('pt-BR')}`,
        url: `#download-${file.name}`,
        arquivo_data_url: dataUrl
      };

      // Tenta endpoint dedicado /api/upload-file (se ativo) ou salva via /api/state
      let salvoViaUpload = false;
      try {
        const resp = await fetch('/api/upload-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(novoArq)
        });
        if (resp.ok) {
          const d = await resp.json();
          if (d.ok && d.estado) {
            estadoPortal = d.estado;
            renderizarTudoHub();
            salvoViaUpload = true;
          }
        }
      } catch {}

      if (!salvoViaUpload) {
        await alterarEstadoServidor({
          acao: 'adicionar',
          secao: 'links',
          item: novoArq
        });
      }

      btnSub.disabled = false;
      btnSub.textContent = '⬆ Salvar no Repositório';
      $('form-upload-repo').reset();
      limparArquivoRepoPendente();
      $('form-upload-repo').hidden = true;
      mostrarToast(`Arquivo "${file.name}" disponibilizado na rede!`);
    };
    reader.readAsDataURL(file);
  });

  $('filtro-repositorio').addEventListener('input', (e) => renderizarRepositorio(e.target.value));
  renderizarRepositorio();

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.CPDCoreUI = {
    mostrarToast,
    copiarTexto,
    formatarBytes,
    escapeHtml
  };

  /* ========================================================================
     Inicialização Geral
     ======================================================================== */
  const temaInicial = (() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) || 'dark';
    } catch {
      return 'dark';
    }
  })();
  aplicarTema(temaInicial);
  atualizarLinksServicosAtivos();
  carregarEstadoServidor();
  carregarCotacoes();
  atualizarQrCode();
})();
