/**
 * ENGINE DO ESCRITÓRIO VIRTUAL & GAMIFICAÇÃO DA TI (CPD OFFICE)
 * =============================================================
 * Módulo 100% isolado. Injeta sua própria interface e gerencia:
 * - Mapa 2D Top-Down em HTML5 Canvas (Central CPD, Sala de Reunião, Refeitório, 6 Lojas)
 * - Movimentação por Teclado (WASD/Setas) ou Clique no Mapa (Pathfinding direto)
 * - Comunicação em Tempo Real (Balões de fala, Chat, Chamar p/ Reunião, Café e SOS Loja)
 * - Visão das 6 Unidades (Matriz, Norte, Sul, Leste, Oeste, Centro)
 * - Gamificação da Jornada de Trabalho de TI (XP, Níveis e Missões Diárias)
 */
(function () {
  "use strict";

  const CFG = window.CPD_OFFICE_CONFIG;
  if (!CFG) return;

  const STORAGE_KEY_USER = "cpd_office_selected_ti_v2";
  const STORAGE_KEY_LAST_ALERT = "cpd_office_last_alert_v1";

  // Mapa rápido por ID
  const EQUIPE_MAP = {};
  CFG.equipe.forEach((m) => { EQUIPE_MAP[m.id] = m; });
  const LOJAS_MAP = {};
  CFG.lojas.forEach((l) => { LOJAS_MAP[l.id] = l; });

  function getSavedUserId() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USER);
      if (saved && EQUIPE_MAP[saved]) return saved;
    } catch (_) {}
    return null;
  }

  const state = {
    isOpen: false,
    pickingProfile: false,
    myId: getSavedUserId(),
    x: 200,
    y: 200,
    targetX: null,
    targetY: null,
    dir: "down",
    zona: "cpd",
    status: "trabalhando",
    lojaAtual: (window.CPD_OFFICE_CONFIG?.lojas?.[0]?.id || "matriz"),
    statusMsg: "Ativo no CPD Core",
    speedBoostUntil: 0,
    keys: {},
    serverData: {
      jogadores: {},
      pauta_reuniao: "",
      notas_lojas: {},
      chat: [],
      alertas: []
    },
    renderPos: {},
    lastSyncAt: 0,
    initializedPos: false
  };

  function hasSelectedProfile() {
    return Boolean(state.myId && EQUIPE_MAP[state.myId]);
  }

  function getMyMemberConfig() {
    return (state.myId && EQUIPE_MAP[state.myId]) || CFG.equipe[0];
  }

  function getPosStorageKey(tid) {
    return `cpd_office_pos_v1_${tid}`;
  }

  function saveLocalPos() {
    if (!hasSelectedProfile()) return;
    try {
      localStorage.setItem(
        getPosStorageKey(state.myId),
        JSON.stringify({
          x: Math.round(state.x),
          y: Math.round(state.y),
          dir: state.dir,
          zona: state.zona,
          status: state.status,
          lojaAtual: state.lojaAtual,
          statusMsg: state.statusMsg,
          ts: Date.now()
        })
      );
    } catch (_) {}
  }

  function initMyDefaults() {
    if (!hasSelectedProfile()) return;
    const me = getMyMemberConfig();
    state.x = me.spawn.x;
    state.y = me.spawn.y;
    state.lojaAtual = me.lojaPadrao;
    state.zona = detectCurrentZone(state.x, state.y);
    try {
      const raw = localStorage.getItem(getPosStorageKey(state.myId));
      if (raw) {
        const saved = JSON.parse(raw);
        if (typeof saved.x === "number" && typeof saved.y === "number") {
          state.x = saved.x;
          state.y = saved.y;
        }
        if (saved.dir) state.dir = saved.dir;
        if (saved.zona) state.zona = saved.zona;
        if (saved.status) state.status = saved.status;
        if (saved.lojaAtual) state.lojaAtual = saved.lojaAtual;
        if (saved.statusMsg) state.statusMsg = saved.statusMsg;
      }
    } catch (_) {}
  }
  initMyDefaults();

  // =========================================================================
  // 1. CONSTRUÇÃO DO DOM ISOLADO
  // =========================================================================
  function buildDOM() {
    // Botão flutuante discreto no canto inferior direito
    const fab = document.createElement("button");
    fab.type = "button";
    fab.className = "cpdo-fab-trigger";
    fab.id = "cpdo-fab-btn";
    fab.title = "Abrir Escritório Virtual da TI (Atalho: 5 cliques no logo ou Alt+G)";
    fab.innerHTML = `
      <span class="cpdo-fab-dot" aria-hidden="true"></span>
      <span>🕹️ Escritório TI</span>
      <span id="cpdo-fab-count" style="color:#a78bfa;">• 8 T.Is</span>
    `;
    fab.addEventListener("click", () => toggleOffice(true));
    document.body.appendChild(fab);

    // Injeta também um botão direto no cabeçalho (ao lado do BuscaCEP) e na barra de abas para fácil acesso
    const headerMeta = document.querySelector(".header-meta");
    if (headerMeta) {
      const topBtn = document.createElement("button");
      topBtn.type = "button";
      topBtn.className = "btn btn-primary btn-sm cpdo-desktop-only";
      topBtn.style.background = "linear-gradient(135deg, #7c3aed, #6d28d9)";
      topBtn.title = "Abrir Escritório Virtual 2D da TI";
      topBtn.innerHTML = "🕹️ Escritório TI";
      topBtn.addEventListener("click", () => toggleOffice(true));
      headerMeta.insertBefore(topBtn, headerMeta.firstChild);
    }

    const mainNav = document.querySelector(".main-nav");
    if (mainNav) {
      const navBtn = document.createElement("button");
      navBtn.type = "button";
      navBtn.className = "nav-tab cpdo-desktop-only";
      navBtn.style.color = "#c4b5fd";
      navBtn.innerHTML = "🕹️ Escritório TI 2D";
      navBtn.addEventListener("click", (e) => {
        e.preventDefault();
        toggleOffice(true);
      });
      mainNav.appendChild(navBtn);
    }

    // Container de banner de alerta em tempo real (Reunião / Café / SOS Loja)
    const banner = document.createElement("div");
    banner.id = "cpdo-live-banner";
    banner.className = "cpdo-live-banner";
    banner.hidden = true;
    document.body.appendChild(banner);

    // Modal Fullscreen do Escritório Virtual
    const overlay = document.createElement("div");
    overlay.id = "cpdo-overlay";
    overlay.className = "cpdo-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Escritório Virtual e Ponto de Encontro da TI");
    overlay.hidden = true;

    const opcoesEquipeHTML =
      `<option value="" disabled>👤 Quem é você na TI?</option>` +
      CFG.equipe
        .map((m) => `<option value="${m.id}">${m.nome} — ${m.cargo}</option>`)
        .join("");

    const opcoesLojasHTML = CFG.lojas
      .map((l) => `<option value="${l.id}">${l.icone} ${l.nome}</option>`)
      .join("");

    const opcoesStatusHTML = CFG.statusOpcoes
      .map((s) => `<option value="${s.id}">${s.label}</option>`)
      .join("");

    overlay.innerHTML = `
      <div class="cpdo-window">
        <!-- HEADER -->
        <header class="cpdo-header">
          <div class="cpdo-header-left">
            <div class="cpdo-title-badge">
              <span>🏢 CPD OFFICE 2D</span>
              <span class="cpdo-pill" id="cpdo-current-zone-pill">🖥️ Central CPD</span>
              <span class="cpdo-pill cpdo-pill-xp" id="cpdo-my-xp-pill">Nv. 1 • 100 XP</span>
            </div>
          </div>

          <div class="cpdo-header-controls">
            <label for="cpdo-select-user" class="sr-only">Quem é você na TI</label>
            <select id="cpdo-select-user" class="cpdo-select" title="Selecione quem é você na equipe de TI">
              ${opcoesEquipeHTML}
            </select>

            <label for="cpdo-select-store" class="sr-only">Em qual loja você está hoje</label>
            <select id="cpdo-select-store" class="cpdo-select" title="Unidade / Loja física onde você está hoje">
              ${opcoesLojasHTML}
            </select>

            <label for="cpdo-select-status" class="sr-only">Seu status atual</label>
            <select id="cpdo-select-status" class="cpdo-select" title="Seu status atual de trabalho">
              ${opcoesStatusHTML}
            </select>

            <button type="button" id="cpdo-btn-close" class="cpdo-btn cpdo-btn-danger" title="Fechar rapidamente (Atalho: Tecla ESC)">
              ✕ Sair (ESC)
            </button>
          </div>
        </header>

        <!-- CORPO: MAPA 2D + PAINEL LATERAL -->
        <div class="cpdo-body">
          <!-- PALCO DO MAPA -->
          <div class="cpdo-map-stage">
            <div class="cpdo-quickbar">
              <div class="cpdo-quickbar-group">
                <span class="cpdo-quickbar-label">Ir para:</span>
                <button type="button" class="cpdo-btn" data-tp="cpd">🖥️ Central CPD</button>
                <button type="button" class="cpdo-btn" data-tp="reuniao">🤝 Sala de Reunião</button>
                <button type="button" class="cpdo-btn" data-tp="refeitorio">☕ Refeitório</button>
                <button type="button" class="cpdo-btn" data-tp="minha_loja">🏬 Meu Posto da Loja</button>
              </div>

              <div class="cpdo-quickbar-group">
                <span class="cpdo-quickbar-label">Comunicação Rápida:</span>
                <button type="button" id="cpdo-act-reuniao" class="cpdo-btn cpdo-btn-violet" title="Vai para a Sala de Reunião e chama a equipe">
                  📢 Chamar Reunião
                </button>
                <button type="button" id="cpdo-act-cafe" class="cpdo-btn cpdo-btn-amber" title="Vai para o Refeitório tomar café e avisa a turma">
                  ☕ Bora Café (+XP)
                </button>
                <button type="button" id="cpdo-act-sos" class="cpdo-btn cpdo-btn-danger" title="Pede ajuda remota urgente na loja em que você está">
                  🆘 Pedir Apoio na Loja
                </button>
              </div>
            </div>

            <div class="cpdo-canvas-wrap">
              <canvas id="cpdo-canvas" width="960" height="560" aria-label="Mapa interativo 2D do Escritório da TI"></canvas>
            </div>

            <div class="cpdo-map-footer">
              <form id="cpdo-bubble-form" class="cpdo-bubble-form">
                <input
                  type="text"
                  id="cpdo-bubble-input"
                  class="cpdo-input"
                  maxlength="160"
                  placeholder="💬 Digite para falar no balão acima do seu personagem e no chat da TI..."
                >
                <button type="submit" class="cpdo-btn cpdo-btn-violet">Enviar Fala</button>
              </form>
              <div class="cpdo-controls-hint">
                Andar: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, <kbd>Setas</kbd> ou <strong>Clique no Chão</strong> • Fechar rápido: <kbd>ESC</kbd>
              </div>
            </div>
          </div>

          <!-- PAINEL LATERAL DIREITO -->
          <aside class="cpdo-sidebar">
            <div class="cpdo-side-tabs" role="tablist">
              <button type="button" class="cpdo-side-tab is-active" data-tab="equipe">
                👥 TI &amp; Lojas (8)
              </button>
              <button type="button" class="cpdo-side-tab" data-tab="comunicacao">
                💬 Chat &amp; Reunião
              </button>
              <button type="button" class="cpdo-side-tab" data-tab="jornada">
                🏆 Jornada &amp; XP
              </button>
            </div>

            <!-- ABA 1: EQUIPE & 6 LOJAS -->
            <div class="cpdo-side-pane" id="cpdo-pane-equipe">
              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>🎯 Seu Recado / Tarefa Atual</span>
                </h3>
                <form id="cpdo-status-msg-form" style="display:flex;gap:6px;">
                  <input
                    type="text"
                    id="cpdo-status-msg-input"
                    class="cpdo-input"
                    style="flex:1;"
                    maxlength="70"
                    placeholder="Ex: Configurando impressora na unidade..."
                  >
                  <button type="submit" class="cpdo-btn">Salvar</button>
                </form>
              </div>

              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>👥 Equipe de TI (Clique p/ ir até o colega)</span>
                </h3>
                <div id="cpdo-roster-list" class="cpdo-roster-list"></div>
              </div>

              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>🏬 Unidades / Lojas do Grupo</span>
                </h3>
                <div id="cpdo-stores-grid" class="cpdo-stores-grid"></div>
              </div>
            </div>

            <!-- ABA 2: CHAT & PAUTA DE REUNIÃO -->
            <div class="cpdo-side-pane" id="cpdo-pane-comunicacao" hidden>
              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>📋 Pauta da Sala de Reunião (Compartilhada)</span>
                  <button type="button" id="cpdo-save-pauta-btn" class="cpdo-btn cpdo-btn-violet" style="padding:3px 8px;font-size:0.7rem;">
                    Salvar Pauta
                  </button>
                </h3>
                <textarea id="cpdo-pauta-textarea" class="cpdo-textarea" placeholder="Anotações de alinhamento da equipe de TI..."></textarea>
              </div>

              <div class="cpdo-card" style="flex:1;display:flex;flex-direction:column;">
                <h3 class="cpdo-card-title">
                  <span>💬 Rádio / Chat Geral da TI</span>
                </h3>
                <div id="cpdo-chat-log" class="cpdo-chat-log"></div>
              </div>
            </div>

            <!-- ABA 3: GAMIFICAÇÃO DA JORNADA -->
            <div class="cpdo-side-pane" id="cpdo-pane-jornada" hidden>
              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>✅ Missões Diárias da Jornada de TI</span>
                </h3>
                <div id="cpdo-quest-list" class="cpdo-quest-list"></div>
              </div>

              <div class="cpdo-card">
                <h3 class="cpdo-card-title">
                  <span>🏅 Ranking de Engajamento &amp; Apoio TI</span>
                </h3>
                <div id="cpdo-ranking-list" class="cpdo-roster-list"></div>
              </div>
            </div>
          </aside>
        </div>

        <!-- TELA DE ESCOLHA DE PERFIL (PRIMEIRO ACESSO OU TROCA) -->
        <div id="cpdo-picker-backdrop" class="cpdo-picker-backdrop" hidden>
          <div class="cpdo-picker-modal" role="dialog" aria-modal="true" aria-labelledby="cpdo-picker-title">
            <div class="cpdo-picker-header">
              <div>
                <span class="cpdo-picker-badge">👋 Bem-vindo ao CPD Office 2D</span>
                <h2 id="cpdo-picker-title" class="cpdo-picker-title">Quem é você na equipe de TI?</h2>
                <p class="cpdo-picker-subtitle">Escolha seu personagem antes de entrar no escritório. Sua escolha ficará salva automaticamente neste navegador.</p>
              </div>
              <button type="button" id="cpdo-picker-close" class="cpdo-btn cpdo-btn-danger" title="Fechar (ESC)">✕ Fechar</button>
            </div>
            <div id="cpdo-picker-grid" class="cpdo-picker-grid"></div>
            <div class="cpdo-picker-footer">
              <span>💾 Fica salvo localmente neste navegador (você pode trocar depois no topo).</span>
              <span>Atalho rápido: <kbd>ESC</kbd> para sair</span>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    bindDOMEvents();
  }

  // =========================================================================
  // 2. EVENTOS DE INTERFACE E GATILHOS SECRETOS
  // =========================================================================
  function applySelectedUser(tid) {
    if (!tid || !EQUIPE_MAP[tid]) return;
    state.myId = tid;
    try {
      localStorage.setItem(STORAGE_KEY_USER, tid);
    } catch (_) {}

    const cfg = getMyMemberConfig();
    const srvPlayer = state.serverData.jogadores[state.myId];
    const hasLocalSaved = Boolean(localStorage.getItem(getPosStorageKey(state.myId)));

    if (hasLocalSaved) {
      initMyDefaults();
    } else if (srvPlayer && typeof srvPlayer.x === "number" && typeof srvPlayer.y === "number") {
      state.x = srvPlayer.x;
      state.y = srvPlayer.y;
      state.zona = srvPlayer.zona || detectCurrentZone(state.x, state.y);
      state.status = srvPlayer.status && srvPlayer.status !== "offline" ? srvPlayer.status : "trabalhando";
      state.lojaAtual = srvPlayer.loja_atual || cfg.lojaPadrao;
      state.statusMsg = srvPlayer.status_msg || "Ativo";
    } else {
      initMyDefaults();
    }

    state.targetX = null;
    state.targetY = null;
    state.initializedPos = true;

    const selectUser = document.getElementById("cpdo-select-user");
    const selectStore = document.getElementById("cpdo-select-store");
    const selectStatus = document.getElementById("cpdo-select-status");
    const statusMsgInput = document.getElementById("cpdo-status-msg-input");

    if (selectUser) selectUser.value = state.myId;
    if (selectStore) selectStore.value = state.lojaAtual;
    if (selectStatus) selectStatus.value = state.status;
    if (statusMsgInput) statusMsgInput.value = state.statusMsg;

    saveLocalPos();
    closeProfilePicker();
    updateHUDAndSidebars();
    syncWithServer(true);
  }

  function renderProfilePicker() {
    const grid = document.getElementById("cpdo-picker-grid");
    if (!grid) return;
    const jogadores = state.serverData.jogadores || {};

    grid.innerHTML = CFG.equipe
      .map((m) => {
        const srv = jogadores[m.id] || {};
        const lojaObj = LOJAS_MAP[srv.loja_atual || m.lojaPadrao] || CFG.lojas[0];
        const isOn = Boolean(srv.online);
        const isSelected = state.myId === m.id;
        return `
          <button type="button" class="cpdo-picker-card ${isSelected ? "is-selected" : ""}" data-pick-user="${m.id}">
            <div class="cpdo-picker-card-top">
              <div class="cpdo-picker-avatar" style="background:${m.cor};">
                ${m.nome.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div class="cpdo-picker-name">${escapeHTML(m.nome)}</div>
                <div class="cpdo-picker-role">${escapeHTML(m.cargo)}</div>
              </div>
            </div>
            <div class="cpdo-picker-meta">
              <span>${lojaObj.icone} ${escapeHTML(lojaObj.curto)}</span>
              <span class="cpdo-picker-enter-hint">${isOn ? "🟢 Online" : "Entrar →"}</span>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-pick-user]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.getAttribute("data-pick-user");
        applySelectedUser(tid);
      });
    });
  }

  function openProfilePicker() {
    state.pickingProfile = true;
    renderProfilePicker();
    const backdrop = document.getElementById("cpdo-picker-backdrop");
    if (backdrop) backdrop.hidden = false;
  }

  function closeProfilePicker() {
    state.pickingProfile = false;
    const backdrop = document.getElementById("cpdo-picker-backdrop");
    if (backdrop) backdrop.hidden = true;
  }

  function bindDOMEvents() {
    const selectUser = document.getElementById("cpdo-select-user");
    const selectStore = document.getElementById("cpdo-select-store");
    const selectStatus = document.getElementById("cpdo-select-status");

    selectUser.value = hasSelectedProfile() ? state.myId : "";
    selectStore.value = state.lojaAtual;
    selectStatus.value = state.status;
    document.getElementById("cpdo-status-msg-input").value = state.statusMsg;

    document.getElementById("cpdo-picker-close").addEventListener("click", () => {
      if (hasSelectedProfile()) {
        closeProfilePicker();
      } else {
        toggleOffice(false);
      }
    });

    selectUser.addEventListener("change", () => {
      applySelectedUser(selectUser.value);
    });

    selectStore.addEventListener("change", () => {
      state.lojaAtual = selectStore.value;
      teleportToStorePost(state.lojaAtual);
      completeQuest("checkin_loja");
      syncWithServer(true);
    });

    selectStatus.addEventListener("change", () => {
      state.status = selectStatus.value;
      if (state.status === "reuniao") teleportToZone("reuniao");
      if (state.status === "refeitorio") teleportToZone("refeitorio");
      syncWithServer(true);
    });

    document.getElementById("cpdo-btn-close").addEventListener("click", () => toggleOffice(false));

    // Teleportes rápidos de salas
    document.querySelectorAll("[data-tp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tp = btn.getAttribute("data-tp");
        if (tp === "minha_loja") {
          teleportToStorePost(state.lojaAtual);
        } else {
          teleportToZone(tp);
        }
      });
    });

    // Ações de Comunicação Rápida
    document.getElementById("cpdo-act-reuniao").addEventListener("click", () => {
      teleportToZone("reuniao");
      state.status = "reuniao";
      selectStatus.value = "reuniao";
      sendAction({
        acao: "alerta",
        tipo_alerta: "reuniao",
        detalhe: "Pessoal, vamos reunir rapidinho aqui na Sala de Reunião do mapa!"
      });
      completeQuest("alinhamento_ti");
    });

    document.getElementById("cpdo-act-cafe").addEventListener("click", () => {
      teleportToZone("refeitorio");
      state.status = "refeitorio";
      selectStatus.value = "refeitorio";
      state.speedBoostUntil = Date.now() + 180000;
      sendAction({
        acao: "alerta",
        tipo_alerta: "cafe",
        detalhe: "Passei no Refeitório pra pegar um café! Quem tiver 5 min chega aí ☕"
      });
      completeQuest("pausa_cafe");
    });

    document.getElementById("cpdo-act-sos").addEventListener("click", () => {
      const lojaObj = LOJAS_MAP[state.lojaAtual];
      const pedido = window.prompt(
        `Pedir apoio remoto na unidade ${lojaObj ? lojaObj.nome : state.lojaAtual}.\nQual o problema ou chamado?`,
        "Preciso de uma mão com chamado / acesso remoto aqui na loja!"
      );
      if (pedido !== null) {
        sendAction({
          acao: "alerta",
          tipo_alerta: "sos_loja",
          detalhe: pedido.trim() || "Apoio técnico solicitado na loja!"
        });
      }
    });

    // Form de fala no balão / chat
    document.getElementById("cpdo-bubble-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("cpdo-bubble-input");
      const texto = input.value.trim();
      if (!texto) return;
      input.value = "";
      sendAction({ acao: "chat", texto });
    });

    // Form de recado / tarefa atual
    document.getElementById("cpdo-status-msg-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("cpdo-status-msg-input");
      state.statusMsg = input.value.trim() || "Disponível";
      syncWithServer(true);
    });

    // Salvar Pauta da Sala de Reunião
    document.getElementById("cpdo-save-pauta-btn").addEventListener("click", () => {
      const pauta = document.getElementById("cpdo-pauta-textarea").value;
      sendAction({ acao: "atualizar_quadro", pauta_reuniao: pauta });
      completeQuest("alinhamento_ti");
    });

    // Abas laterais
    document.querySelectorAll(".cpdo-side-tab").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        const target = tabBtn.getAttribute("data-tab");
        document.querySelectorAll(".cpdo-side-tab").forEach((b) => b.classList.toggle("is-active", b === tabBtn));
        document.getElementById("cpdo-pane-equipe").hidden = target !== "equipe";
        document.getElementById("cpdo-pane-comunicacao").hidden = target !== "comunicacao";
        document.getElementById("cpdo-pane-jornada").hidden = target !== "jornada";
      });
    });

    // Clique no Canvas para andar até o local ou interagir
    const canvas = document.getElementById("cpdo-canvas");
    canvas.addEventListener("click", (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const clickX = (e.clientX - rect.left) * scaleX;
      const clickY = (e.clientY - rect.top) * scaleY;

      state.targetX = Math.max(35, Math.min(925, clickX));
      state.targetY = Math.max(55, Math.min(525, clickY));
    });

    // Teclado: Movimentação WASD / Setas + ESC (Boss Key) + Alt+G
    window.addEventListener("keydown", (e) => {
      if (e.altKey && (e.key === "g" || e.key === "G")) {
        e.preventDefault();
        toggleOffice(!state.isOpen);
        return;
      }

      if (!state.isOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        toggleOffice(false);
        return;
      }

      const tag = ( document.activeElement && document.activeElement.tagName ) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        state.keys[k] = true;
        state.targetX = null;
        state.targetY = null;
        e.preventDefault();
      }
    });

    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      delete state.keys[k];
    });

    // Gatilho Easter Egg: 5 cliques rápidos no título/logo do CPD CORE
    const brandArea = document.querySelector(".brand");
    if (brandArea) {
      let clicks = 0;
      let timer = null;
      brandArea.style.cursor = "pointer";
      brandArea.addEventListener("click", () => {
        clicks += 1;
        clearTimeout(timer);
        if (clicks >= 5) {
          clicks = 0;
          toggleOffice(true);
        } else {
          timer = setTimeout(() => { clicks = 0; }, 1400);
        }
      });
    }
  }

  function toggleOffice(open) {
    state.isOpen = Boolean(open);
    const overlay = document.getElementById("cpdo-overlay");
    if (overlay) overlay.hidden = !state.isOpen;
    if (state.isOpen) {
      if (!hasSelectedProfile()) {
        openProfilePicker();
        loadInitialStateFromServer();
      } else {
        closeProfilePicker();
        updateHUDAndSidebars();
        syncWithServer(true);
      }
    }
  }

  function teleportToZone(zonaId) {
    const z = CFG.zonas.find((item) => item.id === zonaId);
    if (!z) return;
    // Pequeno offset aleatório para não empilhar bonecos exatamente no mesmo pixel
    const offsetX = Math.floor((Math.random() - 0.5) * 50);
    const offsetY = Math.floor((Math.random() - 0.5) * 35);
    state.x = z.spawn.x + offsetX;
    state.y = z.spawn.y + offsetY;
    state.targetX = null;
    state.targetY = null;
    state.zona = zonaId;
    if (zonaId === "reuniao") {
      state.status = "reuniao";
      document.getElementById("cpdo-select-status").value = "reuniao";
      completeQuest("alinhamento_ti");
    } else if (zonaId === "refeitorio") {
      state.status = "refeitorio";
      document.getElementById("cpdo-select-status").value = "refeitorio";
      completeQuest("pausa_cafe");
    } else if (zonaId === "cpd") {
      state.status = "trabalhando";
      document.getElementById("cpdo-select-status").value = "trabalhando";
      completeQuest("check_crm_rede");
    }
    syncWithServer(true);
  }

  function teleportToStorePost(lojaId) {
    const loja = LOJAS_MAP[lojaId];
    if (!loja || !loja.postoMapa) return;
    state.x = loja.postoMapa.x + loja.postoMapa.w / 2;
    state.y = loja.postoMapa.y + loja.postoMapa.h / 2 + 12;
    state.targetX = null;
    state.targetY = null;
    state.zona = "lojas";
    state.status = "atendendo_loja";
    const selStatus = document.getElementById("cpdo-select-status");
    if (selStatus) selStatus.value = "atendendo_loja";
    syncWithServer(true);
  }

  function detectCurrentZone(x, y) {
    for (const z of CFG.zonas) {
      const r = z.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return z.id;
      }
    }
    return "cpd";
  }

  // =========================================================================
  // 3. COMUNICAÇÃO COM O BACKEND ISOLADO (/api/cpd-office/*)
  // =========================================================================
  async function loadInitialStateFromServer() {
    try {
      const res = await fetch("/api/cpd-office/state", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          applyServerData(data);
        }
      }
    } catch (_) {}
    if (hasSelectedProfile()) {
      state.initializedPos = true;
      syncWithServer(true);
    }
  }

  async function syncWithServer(force = false) {
    if (!state.initializedPos || !hasSelectedProfile()) return;
    const now = Date.now();
    if (!force && now - state.lastSyncAt < 900) return;
    state.lastSyncAt = now;
    saveLocalPos();

    try {
      const payload = {
        id: state.myId,
        x: Math.round(state.x),
        y: Math.round(state.y),
        dir: state.dir,
        zona: state.zona,
        status: state.status,
        loja_atual: state.lojaAtual,
        status_msg: state.statusMsg
      };

      const res = await fetch("/api/cpd-office/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        applyServerData(data);
      }
    } catch (_) {
      // Silencioso para não poluir console se estiver reconectando
    }
  }

  async function sendAction(bodyObj) {
    if (!hasSelectedProfile()) return;
    try {
      const res = await fetch("/api/cpd-office/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: state.myId, ...bodyObj })
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        applyServerData(data);
      }
    } catch (_) {}
  }

  function completeQuest(missaoId) {
    const meServer = state.serverData.jogadores[state.myId];
    if (meServer && meServer.missoes_dia && meServer.missoes_dia[missaoId]) {
      return; // Já concluída hoje
    }
    const questCfg = CFG.missoesDiarias.find((q) => q.id === missaoId);
    if (!questCfg) return;
    sendAction({
      acao: "missao",
      missao_id: questCfg.id,
      xp: questCfg.xp,
      titulo: questCfg.titulo
    });
  }

  function applyServerData(data) {
    state.serverData = data;

    if (!state.initializedPos && hasSelectedProfile() && data.jogadores && data.jogadores[state.myId]) {
      const me = data.jogadores[state.myId];
      const hasLocalSaved = Boolean(localStorage.getItem(getPosStorageKey(state.myId)));
      if (!hasLocalSaved) {
        if (typeof me.x === "number" && typeof me.y === "number") {
          state.x = me.x;
          state.y = me.y;
        }
        if (me.zona) state.zona = me.zona;
        if (me.status && me.status !== "offline") state.status = me.status;
        state.lojaAtual = me.loja_atual || state.lojaAtual;
        state.statusMsg = me.status_msg || state.statusMsg;
      }
      const selStore = document.getElementById("cpdo-select-store");
      if (selStore) selStore.value = state.lojaAtual;
      const selStatus = document.getElementById("cpdo-select-status");
      if (selStatus) selStatus.value = state.status;
      const inputMsg = document.getElementById("cpdo-status-msg-input");
      if (inputMsg && document.activeElement !== inputMsg) inputMsg.value = state.statusMsg;
      state.initializedPos = true;
      saveLocalPos();
    }

    if (state.pickingProfile) {
      renderProfilePicker();
    }
    updateHUDAndSidebars();
    checkLiveAlertBanner();
  }

  // =========================================================================
  // 4. ATUALIZAÇÃO DOS PAINÉIS LATERAIS (EQUIPE, 6 LOJAS, CHAT, MISSÕES)
  // =========================================================================
  function updateHUDAndSidebars() {
    const jogadores = state.serverData.jogadores || {};
    const me = jogadores[state.myId];

    // Contador no botão flutuante
    const onlineCount = Object.values(jogadores).filter((p) => p.online).length;
    const fabCount = document.getElementById("cpdo-fab-count");
    if (fabCount) {
      fabCount.textContent = onlineCount > 0 ? `• ${onlineCount} Online / 8 TI` : `• 8 T.Is`;
    }

    if (!state.isOpen) return;

    // Pill de XP e Zona no Header
    const xpPill = document.getElementById("cpdo-my-xp-pill");
    if (xpPill && me) {
      xpPill.textContent = `⭐ Nv. ${me.nivel || 1} • ${me.xp || 100} XP`;
    }

    const zonePill = document.getElementById("cpdo-current-zone-pill");
    if (zonePill) {
      const zObj = CFG.zonas.find((z) => z.id === state.zona);
      zonePill.textContent = zObj ? zObj.nome : "🖥️ Central CPD";
    }

    // 1. Lista da Equipe de TI (8 integrantes)
    const rosterEl = document.getElementById("cpdo-roster-list");
    if (rosterEl) {
      rosterEl.innerHTML = CFG.equipe
        .map((m) => {
          const p = jogadores[m.id] || {};
          const lojaObj = LOJAS_MAP[p.loja_atual || m.lojaPadrao] || CFG.lojas[0];
          const isMe = m.id === state.myId;
          const isOn = Boolean(p.online);
          return `
            <div class="cpdo-member-row ${isMe ? "is-me" : ""}" data-goto-member="${m.id}" title="Clique para andar até ${m.nome} no mapa">
              <div class="cpdo-member-info">
                <div class="cpdo-avatar-dot" style="background:${m.cor};">
                  ${m.nome.slice(0, 2).toUpperCase()}
                  <span class="cpdo-online-ind ${isOn ? "is-on" : "is-off"}"></span>
                </div>
                <div class="cpdo-member-text">
                  <div class="cpdo-member-name">
                    <span>${m.nome}</span>
                    <span style="font-size:0.68rem;color:#a1a1aa;font-weight:500;">(${m.badge})</span>
                  </div>
                  <div class="cpdo-member-sub">${escapeHTML(p.status_msg || "Operacional")}</div>
                </div>
              </div>
              <span class="cpdo-store-tag" style="border-left:3px solid ${lojaObj.cor};">
                ${lojaObj.icone} ${lojaObj.curto}
              </span>
            </div>
          `;
        })
        .join("");

      rosterEl.querySelectorAll("[data-goto-member]").forEach((row) => {
        row.addEventListener("click", () => {
          const tid = row.getAttribute("data-goto-member");
          const targetP = jogadores[tid];
          if (targetP && tid !== state.myId) {
            state.targetX = targetP.x + 28;
            state.targetY = targetP.y + 10;
            completeQuest("apoio_colega");
          }
        });
      });
    }

    // 2. Grid das 6 Lojas (mostrando quem está em cada loja e notas)
    const storesGrid = document.getElementById("cpdo-stores-grid");
    if (storesGrid) {
      const notas = state.serverData.notas_lojas || {};
      storesGrid.innerHTML = CFG.lojas
        .map((loja) => {
          const presentes = CFG.equipe
            .filter((m) => {
              const p = jogadores[m.id];
              const lAtual = (p && p.loja_atual) || m.lojaPadrao;
              return lAtual === loja.id;
            })
            .map((m) => m.nome);

          const notaTexto = notas[loja.id] || "Operação normal.";
          return `
            <div class="cpdo-store-box" style="border-top:2px solid ${loja.cor};">
              <div class="cpdo-store-box-head">
                <span>${loja.icone} ${loja.curto}</span>
                <button type="button" class="cpdo-btn" style="padding:2px 6px;font-size:0.66rem;" data-edit-store="${loja.id}" title="Editar observação/pendência da loja">
                  ✎ Nota
                </button>
              </div>
              <div class="cpdo-store-occupants">
                👤 ${presentes.length > 0 ? presentes.join(", ") : "Suporte Remoto"}
              </div>
              <div class="cpdo-store-note">${escapeHTML(notaTexto)}</div>
            </div>
          `;
        })
        .join("");

      storesGrid.querySelectorAll("[data-edit-store]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const lid = btn.getAttribute("data-edit-store");
          const loja = LOJAS_MAP[lid];
          const atual = (state.serverData.notas_lojas && state.serverData.notas_lojas[lid]) || "";
          const nova = window.prompt(`Atualizar status/pendência da loja ${loja.nome}:`, atual);
          if (nova !== null) {
            sendAction({ acao: "atualizar_quadro", loja_id: lid, nota_loja: nova.trim() });
          }
        });
      });
    }

    // 3. Pauta da Sala de Reunião e Chat
    const pautaEl = document.getElementById("cpdo-pauta-textarea");
    if (pautaEl && document.activeElement !== pautaEl) {
      pautaEl.value = state.serverData.pauta_reuniao || "";
    }

    const chatEl = document.getElementById("cpdo-chat-log");
    if (chatEl) {
      const msgs = (state.serverData.chat || []).slice().reverse();
      chatEl.innerHTML = msgs
        .map((m) => {
          const cls = m.tipo === "alerta" ? "is-alerta" : m.tipo === "conquista" ? "is-conquista" : "";
          return `
            <div class="cpdo-chat-item ${cls}">
              <div class="cpdo-chat-meta">
                <strong>${escapeHTML(m.autor_nome)} <span style="font-weight:400;color:#a1a1aa;">[${escapeHTML(m.loja || "CPD")}]</span></strong>
                <span>${escapeHTML(m.hora || "")}</span>
              </div>
              <div>${escapeHTML(m.texto)}</div>
            </div>
          `;
        })
        .join("");
    }

    // 4. Missões Diárias de Gamificação e Ranking
    const questEl = document.getElementById("cpdo-quest-list");
    if (questEl) {
      const concluidas = (me && me.missoes_dia) || {};
      questEl.innerHTML = CFG.missoesDiarias
        .map((q) => {
          const horaFeita = concluidas[q.id];
          return `
            <div class="cpdo-quest-item ${horaFeita ? "is-done" : ""}">
              <div>
                <div class="cpdo-quest-title">${q.titulo} <span style="color:#fbbf24;">(+${q.xp} XP)</span></div>
                <div class="cpdo-quest-desc">${q.descricao}</div>
              </div>
              ${
                horaFeita
                  ? `<span class="cpdo-store-tag" style="background:rgba(16,185,129,0.2);color:#6ee7b7;">✓ ${horaFeita}</span>`
                  : `<button type="button" class="cpdo-btn cpdo-btn-violet" data-complete-quest="${q.id}">Concluir</button>`
              }
            </div>
          `;
        })
        .join("");

      questEl.querySelectorAll("[data-complete-quest]").forEach((btn) => {
        btn.addEventListener("click", () => {
          completeQuest(btn.getAttribute("data-complete-quest"));
        });
      });
    }

    const rankingEl = document.getElementById("cpdo-ranking-list");
    if (rankingEl) {
      const ordenados = CFG.equipe
        .map((m) => {
          const p = jogadores[m.id] || {};
          return { ...m, xp: p.xp || 100, nivel: p.nivel || 1, cafes: p.cafes_hoje || 0 };
        })
        .sort((a, b) => b.xp - a.xp);

      rankingEl.innerHTML = ordenados
        .map((item, idx) => `
          <div class="cpdo-member-row">
            <div class="cpdo-member-info">
              <div class="cpdo-avatar-dot" style="background:${item.cor};">${idx + 1}º</div>
              <div class="cpdo-member-text">
                <div class="cpdo-member-name">${item.nome} <span style="color:#fbbf24;">Nv. ${item.nivel}</span></div>
                <div class="cpdo-member-sub">${item.cargo} • ☕ ${item.cafes} cafés hoje</div>
              </div>
            </div>
            <span class="cpdo-store-tag" style="color:#fbbf24;">${item.xp} XP</span>
          </div>
        `)
        .join("");
    }
  }

  // Mostra um banner discreto caso algum colega chame para reunião/café/SOS mesmo com o mapa fechado
  function checkLiveAlertBanner() {
    const alertas = state.serverData.alertas || [];
    if (!alertas.length) return;
    const ultimo = alertas[alertas.length - 1];
    const vistoId = localStorage.getItem(STORAGE_KEY_LAST_ALERT);
    if (ultimo.id === vistoId) return;

    localStorage.setItem(STORAGE_KEY_LAST_ALERT, ultimo.id);
    if (ultimo.autor_id === state.myId && state.isOpen) return;

    const banner = document.getElementById("cpdo-live-banner");
    if (!banner) return;
    banner.hidden = false;
    banner.innerHTML = `
      <div class="cpdo-live-banner-title">
        <span>${escapeHTML(ultimo.titulo)}</span>
        <button type="button" id="cpdo-banner-dismiss" class="cpdo-btn" style="padding:1px 6px;">✕</button>
      </div>
      <div style="color:#d4d4d8;">${escapeHTML(ultimo.texto)}</div>
      <div class="cpdo-live-banner-actions">
        <button type="button" id="cpdo-banner-join" class="cpdo-btn cpdo-btn-violet">Abrir Mapa &amp; Ir Até Lá</button>
      </div>
    `;

    document.getElementById("cpdo-banner-dismiss").addEventListener("click", () => {
      banner.hidden = true;
    });
    document.getElementById("cpdo-banner-join").addEventListener("click", () => {
      banner.hidden = true;
      toggleOffice(true);
      if (hasSelectedProfile()) {
        if (ultimo.tipo === "reuniao") teleportToZone("reuniao");
        if (ultimo.tipo === "cafe") teleportToZone("refeitorio");
      }
    });
  }

  // =========================================================================
  // 5. LOOP DE FÍSICA E RENDERIZAÇÃO 2D NO CANVAS (60 FPS)
  // =========================================================================
  function updateMovement() {
    if (!state.isOpen || state.pickingProfile || !hasSelectedProfile()) return;

    const hasBoost = Date.now() < state.speedBoostUntil;
    const speed = hasBoost ? 4.2 : 3.1;
    let dx = 0;
    let dy = 0;

    if (state.keys["w"] || state.keys["arrowup"]) dy -= 1;
    if (state.keys["s"] || state.keys["arrowdown"]) dy += 1;
    if (state.keys["a"] || state.keys["arrowleft"]) dx -= 1;
    if (state.keys["d"] || state.keys["arrowright"]) dx += 1;

    const prevX = state.x;
    const prevY = state.y;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      state.x += (dx / len) * speed;
      state.y += (dy / len) * speed;
      if (Math.abs(dx) > Math.abs(dy)) {
        state.dir = dx > 0 ? "right" : "left";
      } else {
        state.dir = dy > 0 ? "down" : "up";
      }
    } else if (state.targetX !== null && state.targetY !== null) {
      const tdx = state.targetX - state.x;
      const tdy = state.targetY - state.y;
      const dist = Math.hypot(tdx, tdy);
      if (dist <= speed + 1) {
        state.x = state.targetX;
        state.y = state.targetY;
        state.targetX = null;
        state.targetY = null;
        saveLocalPos();
        syncWithServer(true);
      } else {
        state.x += (tdx / dist) * speed;
        state.y += (tdy / dist) * speed;
      }
    }

    state.x = Math.max(35, Math.min(925, state.x));
    state.y = Math.max(55, Math.min(525, state.y));

    if (Math.abs(state.x - prevX) > 0.1 || Math.abs(state.y - prevY) > 0.1) {
      saveLocalPos();
    }

    const novaZona = detectCurrentZone(state.x, state.y);
    if (novaZona !== state.zona) {
      state.zona = novaZona;
      if (novaZona === "reuniao") completeQuest("alinhamento_ti");
      if (novaZona === "refeitorio") completeQuest("pausa_cafe");
      syncWithServer(true);
    }
  }

  function renderMap() {
    if (!state.isOpen) return;
    const canvas = document.getElementById("cpdo-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;

    // Fundo da planta do escritório
    ctx.fillStyle = "#09090d";
    ctx.fillRect(0, 0, W, H);

    // Piso quadriculado sutil (estilo Gather.town Dark)
    ctx.strokeStyle = "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = 1;
    for (let gx = 0; gx < W; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }

    // Faixa superior de título da Planta Virtual
    ctx.fillStyle = "#121218";
    ctx.fillRect(0, 0, W, 34);
    ctx.fillStyle = "#a1a1aa";
    ctx.font = "600 12px Inter, sans-serif";
    ctx.fillText("🗺️ PLANTA VIRTUAL DA TI — Se encontrem na Sala de Reunião ou no Refeitório mesmo estando em lojas diferentes!", 18, 21);

    // Desenha as 4 grandes zonas (CPD Central, Sala de Reunião, Refeitório, Hub das Lojas)
    CFG.zonas.forEach((z) => {
      const r = z.rect;
      ctx.fillStyle = z.corFundo;
      ctx.strokeStyle = z.corBorda;
      ctx.lineWidth = 2;
      roundRect(ctx, r.x, r.y, r.w, r.h, 12, true, true);

      // Etiqueta da Sala
      ctx.fillStyle = "#18181b";
      roundRect(ctx, r.x + 12, r.y + 10, 235, 24, 6, true, false);
      ctx.fillStyle = "#f4f4f5";
      ctx.font = "700 12px Inter, sans-serif";
      ctx.fillText(z.nome, r.x + 20, r.y + 26);
    });

    // Mobília 1: Central CPD (Bancadas de TI + Racks de Servidores)
    drawDesk(ctx, 50, 125, 110, 40, "Bancada TI #1");
    drawDesk(ctx, 185, 125, 110, 40, "Bancada TI #2");
    drawDesk(ctx, 50, 215, 110, 40, "Bancada TI #3");
    drawDesk(ctx, 185, 215, 110, 40, "Gestão TI");
    drawServerRack(ctx, 335, 95, 95, 180);

    // Mobília 2: Sala de Reunião & Alinhamento (Mesa Oval de War Room)
    drawMeetingTable(ctx, 705, 155, 130, 52);

    // Mobília 3: Refeitório & Copa da TI (Máquina de Café Expresso + Mesas de Almoço)
    drawCoffeeCounter(ctx, 45, 365, 115, 42);
    drawCafeteriaTable(ctx, 210, 395, 105, 75, "Mesa do Café");
    drawCafeteriaTable(ctx, 335, 395, 95, 75, "Almoço TI");

    // Mobília 4: Os 6 Postos das Unidades
    CFG.lojas.forEach((loja) => {
      const pm = loja.postoMapa;
      ctx.fillStyle = "rgba(24, 24, 27, 0.88)";
      ctx.strokeStyle = loja.cor;
      ctx.lineWidth = 1.8;
      roundRect(ctx, pm.x, pm.y, pm.w, pm.h, 8, true, true);

      ctx.fillStyle = loja.cor;
      ctx.font = "700 11px Inter, sans-serif";
      ctx.fillText(`${loja.icone} ${loja.curto}`, pm.x + 8, pm.y + 18);

      ctx.fillStyle = "#a1a1aa";
      ctx.font = "500 9.5px Inter, sans-serif";
      const labelFixo = (loja.fixo && !loja.fixo.toLowerCase().includes("rotativo"))
        ? `Fixo: ${loja.fixo.split(" ")[0]}`
        : "Posto Unidade";
      ctx.fillText(labelFixo, pm.x + 8, pm.y + 32);
    });

    // Indicador de Destino quando o usuário clica no chão
    if (state.targetX !== null && state.targetY !== null) {
      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(state.targetX, state.targetY, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Desenha todos os 8 integrantes da TI (ordenados por Y para profundidade correta)
    const jogadores = state.serverData.jogadores || {};
    const listaRender = CFG.equipe.map((m) => {
      const srv = jogadores[m.id] || {};
      const isMe = hasSelectedProfile() && m.id === state.myId;
      const targetX = isMe ? state.x : (srv.x || m.spawn.x);
      const targetY = isMe ? state.y : (srv.y || m.spawn.y);

      if (!state.renderPos[m.id]) {
        state.renderPos[m.id] = { x: targetX, y: targetY };
      } else if (isMe) {
        state.renderPos[m.id].x = targetX;
        state.renderPos[m.id].y = targetY;
      } else {
        // Interpolação suave para os outros colegas
        state.renderPos[m.id].x += (targetX - state.renderPos[m.id].x) * 0.22;
        state.renderPos[m.id].y += (targetY - state.renderPos[m.id].y) * 0.22;
      }

      return {
        cfg: m,
        srv,
        isMe,
        rx: state.renderPos[m.id].x,
        ry: state.renderPos[m.id].y
      };
    });

    listaRender.sort((a, b) => a.ry - b.ry);
    listaRender.forEach((item) => drawCharacter(ctx, item));
  }

  function drawDesk(ctx, x, y, w, h, label) {
    ctx.fillStyle = "#1e1b2e";
    ctx.strokeStyle = "#4c1d95";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 6, true, true);
    // Monitores duplos
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(x + 16, y + 6, 26, 5);
    ctx.fillRect(x + 56, y + 6, 26, 5);
    ctx.fillStyle = "#d4d4d8";
    ctx.font = "600 9.5px Inter, sans-serif";
    ctx.fillText(label, x + 12, y + 27);
  }

  function drawServerRack(ctx, x, y, w, h) {
    ctx.fillStyle = "#111827";
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 8, true, true);
    ctx.fillStyle = "#10b981";
    ctx.font = "700 10px JetBrains Mono, monospace";
    ctx.fillText("RACKS CRM", x + 14, y + 20);

    const racks = ["CRM Gold", "CRM Serv", "CRM Parts", "Srv 147", "Srv 152"];
    const blink = Math.floor(Date.now() / 500) % 2 === 0;
    racks.forEach((nome, i) => {
      const ry = y + 32 + i * 28;
      ctx.fillStyle = "#1f2937";
      roundRect(ctx, x + 8, ry, w - 16, 22, 4, true, false);
      ctx.fillStyle = blink || i % 2 === 0 ? "#10b981" : "#34d399";
      ctx.beginPath();
      ctx.arc(x + 17, ry + 11, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e5e7eb";
      ctx.font = "500 9px JetBrains Mono, monospace";
      ctx.fillText(nome, x + 25, ry + 14);
    });
  }

  function drawMeetingTable(ctx, cx, cy, rx, ry) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#172554";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#38bdf8";
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#bae6fd";
    ctx.font = "700 11px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("MESA DE REUNIÃO & ALINHAMENTO TI", cx, cy - 3);
    ctx.font = "500 9.5px Inter, sans-serif";
    ctx.fillStyle = "#7dd3fc";
    ctx.fillText("(Traga seu avatar aqui para reunir a equipe)", cx, cy + 12);
    ctx.textAlign = "left";
  }

  function drawCoffeeCounter(ctx, x, y, w, h) {
    ctx.fillStyle = "#451a03";
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 6, true, true);
    ctx.fillStyle = "#fde68a";
    ctx.font = "700 10px Inter, sans-serif";
    ctx.fillText("☕ Máquina de Café", x + 10, y + 25);
  }

  function drawCafeteriaTable(ctx, x, y, w, h, label) {
    ctx.fillStyle = "#271c19";
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 10, true, true);
    ctx.fillStyle = "#fed7aa";
    ctx.font = "600 10px Inter, sans-serif";
    ctx.fillText(label, x + 14, y + h / 2 + 4);
  }

  function drawCharacter(ctx, item) {
    const { cfg, srv, isMe, rx, ry } = item;
    const isOnline = isMe || Boolean(srv.online);
    const lojaId = isMe ? state.lojaAtual : (srv.loja_atual || cfg.lojaPadrao);
    const lojaObj = LOJAS_MAP[lojaId] || CFG.lojas[0];

    ctx.save();
    if (!isOnline) {
      ctx.globalAlpha = 0.72;
    }

    // Sombra no chão
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(rx, ry + 14, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Halo para o próprio jogador
    if (isMe) {
      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rx, ry + 14, 17, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Corpo do Avatar (Estilo Pixel/Chibi Moderno)
    ctx.fillStyle = cfg.cor;
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = 2;
    roundRect(ctx, rx - 11, ry - 12, 22, 24, 7, true, true);

    // Visor / Óculos / Rosto
    ctx.fillStyle = "#09090b";
    roundRect(ctx, rx - 7, ry - 7, 14, 7, 3, true, false);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(rx - 5, ry - 5, 3, 3);
    ctx.fillRect(rx + 2, ry - 5, 3, 3);

    // Indicador Online verde no canto do avatar
    ctx.fillStyle = isOnline ? "#10b981" : "#71717a";
    ctx.beginPath();
    ctx.arc(rx + 10, ry - 10, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Etiqueta com Nome + Loja abaixo do avatar
    const labelText = `${cfg.nome} [${lojaObj.curto}]`;
    ctx.font = "700 10.5px Inter, sans-serif";
    const textW = ctx.measureText(labelText).width;
    ctx.fillStyle = "rgba(9, 9, 11, 0.85)";
    roundRect(ctx, rx - textW / 2 - 6, ry + 19, textW + 12, 17, 5, true, false);

    ctx.fillStyle = isMe ? "#c4b5fd" : "#f4f4f5";
    ctx.textAlign = "center";
    ctx.fillText(labelText, rx, ry + 31);

    // Balão de fala em tempo real acima da cabeça (se houver)
    const balao = srv.balao_texto;
    if (balao) {
      ctx.font = "600 11px Inter, sans-serif";
      const textoCurto = balao.length > 48 ? balao.slice(0, 48) + "…" : balao;
      const bw = Math.min(280, ctx.measureText(textoCurto).width + 18);
      const bx = Math.max(10, Math.min(950 - bw, rx - bw / 2));
      const by = ry - 44;

      ctx.fillStyle = "#fef3c7";
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.5;
      roundRect(ctx, bx, by, bw, 24, 8, true, true);

      ctx.fillStyle = "#09090b";
      ctx.fillText(textoCurto, bx + bw / 2, by + 16);
    }

    ctx.textAlign = "left";
  }

  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // =========================================================================
  // 6. INICIALIZAÇÃO
  // =========================================================================
  function start() {
    buildDOM();
    loadInitialStateFromServer();

    // Salva a posição imediatamente ao fechar a aba ou navegador
    window.addEventListener("beforeunload", () => {
      saveLocalPos();
      if (!state.initializedPos || !hasSelectedProfile()) return;
      const payload = JSON.stringify({
        id: state.myId,
        x: Math.round(state.x),
        y: Math.round(state.y),
        dir: state.dir,
        zona: state.zona,
        status: state.status,
        loja_atual: state.lojaAtual,
        status_msg: state.statusMsg
      });
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/cpd-office/sync", blob);
      }
    });

    // Loop de física e desenho a 60fps
    function frame() {
      updateMovement();
      renderMap();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // Polling leve (1.5s quando aberto, 5s quando fechado para receber alertas de reunião/SOS)
    setInterval(() => {
      syncWithServer(false);
    }, 1500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
