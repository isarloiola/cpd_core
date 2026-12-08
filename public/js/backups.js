/**
 * Módulo de Interface da Central de Backups (CPD Core)
 * Padrões W3C / WCAG 2.1 AA — Zero dependências externas.
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const ui = () => window.CPDCoreUI || {};
  const toast = (msg) => (ui().mostrarToast ? ui().mostrarToast(msg) : undefined);
  const copiar = (txt, label) => (ui().copiarTexto ? ui().copiarTexto(txt, label) : undefined);

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KiB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MiB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
  }

  function fmtDataHora(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function fmtIdade(horas) {
    if (horas === null || horas === undefined) return '';
    const h = Number(horas);
    if (Number.isNaN(h)) return '';
    if (h < 1) {
      const min = Math.max(0, Math.round(h * 60));
      return `há ${min} min`;
    }
    return `há ${h.toFixed(1)} h`;
  }

  const TIER_LABELS = {
    diario: 'Diário',
    semanal: 'Semanal',
    mensal: 'Mensal',
    intradia: 'Intradia',
    manual: 'Manual',
  };

  const ACAO_LABELS = {
    completo: 'Backup Completo',
    bancos: 'Backup Rápido (Bancos)',
    manual: 'Snapshot Manual',
    verificar: 'Auditoria de Integridade',
    simular_restauracao: 'Simulação de Restauração',
  };

  let overviewAtual = null;
  let carregadoUmaVez = false;
  let tierFiltroAtual = 'todos';
  let pollTimer = null;
  let elapsedTimer = null;
  let jobInicioMs = null;
  let ultimoElementoFoco = null;

  function definirBotoesAcaoDesabilitados(desabilitado, hdMontado = true) {
    document.querySelectorAll('[data-bkp-acao]').forEach((btn) => {
      btn.disabled = Boolean(desabilitado || !hdMontado);
    });
    const notaInput = $('bkp-manual-nota');
    if (notaInput) notaInput.disabled = Boolean(desabilitado || !hdMontado);
  }

  function renderizarDiscoEResumo(data) {
    const disco = data.disco || {};
    const resumo = data.resumo || {};
    const pill = $('bkp-hd-status-pill');

    if (pill) {
      pill.className = 'status-pill';
      if (!disco.montado) {
        pill.classList.add('offline');
        pill.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>HD Desmontado</span>';
      } else if (disco.nivel_alerta === 'critico') {
        pill.classList.add('offline');
        pill.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>HD Montado • Espaço Crítico</span>';
      } else {
        pill.classList.add('online');
        pill.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>HD Montado e Operacional</span>';
      }
    }

    if ($('bkp-mount-path')) $('bkp-mount-path').textContent = disco.mount_point || '/mnt/backup';

    if (disco.montado) {
      $('bkp-disk-pct').textContent = `${Number(disco.used_pct || 0).toFixed(2)}% usado`;
      $('bkp-disk-bar').style.width = `${Math.min(100, Math.max(1, Number(disco.used_pct || 0)))}%`;
      $('bkp-disk-free').textContent = `${Number(disco.free_gb || 0).toFixed(2)} GiB`;
      $('bkp-disk-used').textContent = `${Number(disco.used_gb || 0).toFixed(2)} GiB / ${Number(disco.total_gb || 0).toFixed(2)} GiB`;
    } else {
      $('bkp-disk-pct').textContent = 'Offline';
      $('bkp-disk-bar').style.width = '0%';
      $('bkp-disk-free').textContent = 'Desmontado';
      $('bkp-disk-used').textContent = '—';
    }

    const uc = resumo.ultimo_completo;
    const statusBadge = $('bkp-last-full-status');
    if (uc) {
      if (statusBadge) {
        statusBadge.textContent = uc.status || 'OK';
        statusBadge.className = `badge ${uc.status === 'OK' ? 'badge-success' : 'badge-danger'}`;
      }
      $('bkp-last-full-time').textContent = fmtDataHora(uc.timestamp);
      const idade = fmtIdade(uc.idade_horas);
      $('bkp-last-full-meta').textContent =
        `${uc.nome}${idade ? ` (${idade})` : ''} • ${fmtBytes(uc.tamanho_bytes)} • ${uc.bancos_count} banco(s)`;
    } else {
      if (statusBadge) {
        statusBadge.textContent = 'Sem dados';
        statusBadge.className = 'badge badge-neutral';
      }
      $('bkp-last-full-time').textContent = '—';
      $('bkp-last-full-meta').textContent = 'Nenhum snapshot completo disponível';
    }

    const ub = resumo.ultimo_bancos;
    if (ub) {
      $('bkp-last-db-time').textContent = fmtDataHora(ub.timestamp);
      const idadeDb = fmtIdade(ub.idade_horas);
      $('bkp-last-db-meta').textContent =
        `${ub.nome}${idadeDb ? ` (${idadeDb})` : ''} • ${fmtBytes(ub.tamanho_bytes)} • ${ub.bancos_count} banco(s)`;
    } else {
      $('bkp-last-db-time').textContent = '—';
      $('bkp-last-db-meta').textContent = 'Nenhum backup intradia registrado';
    }

    const leg = resumo.legado || {};
    $('bkp-legado-meta').textContent = leg.existe
      ? `Espelho legado: ${leg.arquivos_count} arquivo(s) (${fmtBytes(leg.tamanho_bytes)})`
      : 'Espelho legado: nenhum arquivo sincronizado';

    const strip = $('bkp-tier-summary');
    if (strip) {
      const cont = resumo.contagens || {};
      const ret = resumo.retencao || {};
      strip.innerHTML = '';
      Object.keys(TIER_LABELS).forEach((tier) => {
        const qtd = Number(cont[tier] || 0);
        const max = ret[tier];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `bkp-tier-pill ${tierFiltroAtual === tier ? 'active' : ''}`;
        btn.innerHTML = `<span>${esc(TIER_LABELS[tier])}</span> <strong class="mono">${qtd}${max ? `/${max}` : ''}</strong>`;
        btn.addEventListener('click', () => {
          definirFiltroTier(tierFiltroAtual === tier ? 'todos' : tier);
        });
        strip.appendChild(btn);
      });
    }
  }

  function definirFiltroTier(tier) {
    tierFiltroAtual = tier;
    document.querySelectorAll('[data-bkp-tier]').forEach((btn) => {
      const ativo = btn.getAttribute('data-bkp-tier') === tier;
      btn.classList.toggle('active', ativo);
      btn.setAttribute('aria-selected', String(ativo));
    });
    if (overviewAtual) {
      renderizarDiscoEResumo(overviewAtual);
      renderizarTabelaSnapshots();
    }
  }

  function renderizarAgendamento(ag) {
    if (!ag) return;
    const d = ag.diario || {};
    const i = ag.intradia || {};
    const v = ag.verificacao || {};

    $('cron-diario-ativo').checked = Boolean(d.ativo);
    $('cron-diario-hora').value = d.hora ?? 2;
    $('cron-diario-minuto').value = d.minuto ?? 30;

    $('cron-intradia-ativo').checked = Boolean(i.ativo);
    $('cron-intradia-horas').value = Array.isArray(i.horas) ? i.horas.join(',') : '12,18';
    $('cron-intradia-minuto').value = i.minuto ?? 30;
    $('cron-intradia-dias').value = i.dias || '1-6';

    $('cron-verif-ativo').checked = Boolean(v.ativo);
    $('cron-verif-dia').value = String(v.dia_semana ?? 0);
    $('cron-verif-hora').value = v.hora ?? 4;
    $('cron-verif-minuto').value = v.minuto ?? 30;
  }

  function renderizarTabelaSnapshots() {
    const tbody = $('tabela-backups-body');
    if (!tbody || !overviewAtual) return;

    const termo = ($('filtro-backups')?.value || '').trim().toLowerCase();
    const lista = (overviewAtual.snapshots || []).filter((s) => {
      if (tierFiltroAtual !== 'todos' && s.tier !== tierFiltroAtual) return false;
      if (!termo) return true;
      return (
        (s.nome || '').toLowerCase().includes(termo) ||
        (s.tier || '').toLowerCase().includes(termo) ||
        (s.nota || '').toLowerCase().includes(termo) ||
        (TIER_LABELS[s.tier] || '').toLowerCase().includes(termo)
      );
    });

    if (lista.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="6" class="help-text">Nenhum snapshot encontrado para o filtro selecionado.</td></tr>';
      return;
    }

    tbody.innerHTML = '';
    lista.forEach((snap) => {
      const tr = document.createElement('tr');
      const badgesExtras = [];
      if (snap.eh_ultimo_completo) badgesExtras.push('<span class="badge badge-success">Atual Completo</span>');
      if (snap.eh_ultimo_bancos) badgesExtras.push('<span class="badge badge-warning">Atual Bancos</span>');
      if (snap.nota) badgesExtras.push(`<span class="badge badge-neutral">${esc(snap.nota)}</span>`);

      const statusClass = snap.status === 'OK' ? 'badge-success' : 'badge-danger';
      const durTxt = snap.duracao_segundos != null ? ` (${snap.duracao_segundos}s)` : '';

      tr.innerHTML = `
        <td>
          <strong class="mono">${esc(snap.nome)}</strong>
          <div class="bkp-cell-sub">${esc(fmtDataHora(snap.timestamp))}${esc(durTxt)}</div>
          ${badgesExtras.length ? `<div class="bkp-cell-badges">${badgesExtras.join(' ')}</div>` : ''}
        </td>
        <td><span class="badge bkp-tier-badge bkp-tier-${esc(snap.tier)}">${esc(TIER_LABELS[snap.tier] || snap.tier)}</span></td>
        <td class="mono">${esc(fmtBytes(snap.tamanho_bytes))}</td>
        <td class="mono">${Number(snap.bancos_count || 0)} SQLite</td>
        <td><span class="badge ${statusClass}">${esc(snap.status || 'OK')}</span></td>
        <td>
          <div class="sys-actions">
            <button type="button" class="btn btn-outline btn-xs btn-bkp-detalhes">🔍 Detalhes</button>
            ${snap.pode_remover ? '<button type="button" class="btn-copy-inline btn-bkp-remover" title="Remover snapshot manual">🗑 Remover</button>' : ''}
          </div>
        </td>
      `;

      const btnDet = tr.querySelector('.btn-bkp-detalhes');
      if (btnDet) {
        btnDet.addEventListener('click', () => abrirModalSnapshot(snap.tier, snap.nome, btnDet));
      }

      const btnRem = tr.querySelector('.btn-bkp-remover');
      if (btnRem) {
        btnRem.addEventListener('click', () => removerSnapshotManual(snap.nome));
      }

      tbody.appendChild(tr);
    });
  }

  function renderizarLogs(linhas) {
    const pre = $('bkp-logs-pre');
    if (!pre) return;
    if (!Array.isArray(linhas) || linhas.length === 0) {
      pre.textContent = 'Nenhum registro de log encontrado.';
      return;
    }
    pre.textContent = linhas.join('\n');
  }

  function atualizarBannerJob(job) {
    const banner = $('bkp-job-banner');
    if (!banner || !job || job.status === 'ocioso') {
      if (banner) banner.hidden = true;
      return;
    }

    banner.hidden = false;
    banner.classList.remove('is-running', 'is-ok', 'is-error');

    const icon = $('bkp-job-icon');
    const titulo = $('bkp-job-titulo');
    const duracao = $('bkp-job-duracao');
    const out = $('bkp-job-output');
    const details = $('bkp-job-details');
    const acaoNome = ACAO_LABELS[job.acao] || job.acao || 'Rotina de Backup';

    if (job.executando) {
      banner.classList.add('is-running');
      icon.className = 'bkp-job-spinner';
      icon.textContent = '';
      titulo.textContent = `Executando: ${acaoNome}${job.nota ? ` (${job.nota})` : ''}...`;
      if (job.iniciado_em && !jobInicioMs) {
        const parsed = Date.parse(job.iniciado_em);
        jobInicioMs = Number.isNaN(parsed) ? Date.now() : parsed;
      }
      if (!elapsedTimer) {
        elapsedTimer = setInterval(() => {
          if (jobInicioMs && $('bkp-job-duracao')) {
            const seg = Math.max(0, (Date.now() - jobInicioMs) / 1000);
            $('bkp-job-duracao').textContent = `${seg.toFixed(1)}s`;
          }
        }, 250);
      }
    } else {
      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
      jobInicioMs = null;
      if (job.status === 'ok') {
        banner.classList.add('is-ok');
        icon.className = 'bkp-job-icon-done';
        icon.textContent = '✔';
        titulo.textContent = `${acaoNome} concluído com sucesso`;
      } else {
        banner.classList.add('is-error');
        icon.className = 'bkp-job-icon-done';
        icon.textContent = '✖';
        titulo.textContent = `${acaoNome} falhou (código ${job.returncode ?? '?'})`;
        if (details) details.open = true;
      }
      duracao.textContent = job.duracao_segundos != null ? `${Number(job.duracao_segundos).toFixed(2)}s` : '—';
    }

    out.textContent = Array.isArray(job.saida_linhas) && job.saida_linhas.length
      ? job.saida_linhas.join('\n')
      : 'Aguardando saída...';
  }

  function iniciarPollingJob() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      try {
        const resp = await fetch('/api/backups/job');
        const data = await resp.json();
        if (!resp.ok || !data.ok) return;
        const job = data.job;
        atualizarBannerJob(job);
        if (!job.executando) {
          clearInterval(pollTimer);
          pollTimer = null;
          const montado = overviewAtual ? Boolean(overviewAtual.disco?.montado) : true;
          definirBotoesAcaoDesabilitados(false, montado);
          toast(
            job.status === 'ok'
              ? `${ACAO_LABELS[job.acao] || job.acao} concluído!`
              : `Falha ao executar ${ACAO_LABELS[job.acao] || job.acao}.`
          );
          await carregar();
        }
      } catch {}
    }, 1200);
  }

  async function carregar(exibirToast = false) {
    try {
      const resp = await fetch('/api/backups/overview');
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        toast(data.erro || 'Não foi possível carregar os backups.');
        return;
      }
      overviewAtual = data;
      carregadoUmaVez = true;

      renderizarDiscoEResumo(data);
      renderizarAgendamento(data.agendamento);
      renderizarTabelaSnapshots();
      renderizarLogs(data.logs_recentes);

      const job = data.tarefa_atual || {};
      atualizarBannerJob(job);
      definirBotoesAcaoDesabilitados(Boolean(job.executando), Boolean(data.disco?.montado));
      if (job.executando && !pollTimer) {
        iniciarPollingJob();
      }
      if (exibirToast) toast('Central de backups atualizada!');
    } catch {
      toast('Erro de comunicação ao carregar backups.');
    }
  }

  async function dispararAcao(acao, nota = '') {
    try {
      definirBotoesAcaoDesabilitados(true, true);
      const resp = await fetch('/api/backups/executar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao, nota }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        toast(data.erro || 'Não foi possível iniciar a tarefa.');
        const montado = overviewAtual ? Boolean(overviewAtual.disco?.montado) : true;
        definirBotoesAcaoDesabilitados(false, montado);
        if (resp.status === 409 && data.job) {
          atualizarBannerJob(data.job);
          definirBotoesAcaoDesabilitados(true, montado);
          iniciarPollingJob();
        }
        return;
      }
      jobInicioMs = Date.now();
      atualizarBannerJob(data.job);
      iniciarPollingJob();
      toast(`${ACAO_LABELS[acao] || acao} iniciado em segundo plano...`);
    } catch {
      const montado = overviewAtual ? Boolean(overviewAtual.disco?.montado) : true;
      definirBotoesAcaoDesabilitados(false, montado);
      toast('Erro ao enviar solicitação para o servidor.');
    }
  }

  async function salvarAgendamento(e) {
    e.preventDefault();
    const horasStr = ($('cron-intradia-horas').value || '').trim();
    const horasArr = horasStr
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '')
      .map((s) => Number(s));

    if (
      horasArr.length < 1 ||
      horasArr.length > 4 ||
      horasArr.some((h) => !Number.isInteger(h) || h < 0 || h > 23)
    ) {
      toast('Informe de 1 a 4 horas válidas (0-23) separadas por vírgula no campo Intradia.');
      $('cron-intradia-horas').focus();
      return;
    }

    const payload = {
      diario: {
        ativo: $('cron-diario-ativo').checked,
        hora: Number($('cron-diario-hora').value),
        minuto: Number($('cron-diario-minuto').value),
      },
      intradia: {
        ativo: $('cron-intradia-ativo').checked,
        horas: horasArr,
        minuto: Number($('cron-intradia-minuto').value),
        dias: $('cron-intradia-dias').value,
      },
      verificacao: {
        ativo: $('cron-verif-ativo').checked,
        dia_semana: Number($('cron-verif-dia').value),
        hora: Number($('cron-verif-hora').value),
        minuto: Number($('cron-verif-minuto').value),
      },
    };

    const btn = $('btn-bkp-salvar-cron');
    btn.disabled = true;
    try {
      const resp = await fetch('/api/backups/agendamento', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        toast(data.erro || 'Falha ao salvar agendamento.');
        return;
      }
      renderizarAgendamento(data.agendamento);
      toast('Agendamento cron atualizado com sucesso!');
      await carregar();
    } catch {
      toast('Erro ao salvar agendamento cron.');
    } finally {
      btn.disabled = false;
    }
  }

  async function removerSnapshotManual(nome) {
    if (!window.confirm(`Deseja remover permanentemente o snapshot manual "${nome}"?`)) {
      return;
    }
    try {
      const resp = await fetch('/api/backups/remover-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, confirmar: true }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        toast(data.erro || 'Não foi possível remover o snapshot.');
        return;
      }
      toast(`Snapshot "${nome}" removido.`);
      await carregar();
    } catch {
      toast('Erro ao remover snapshot.');
    }
  }

  function fecharModalSnapshot() {
    const modal = $('modal-backup-detalhe');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (ultimoElementoFoco && typeof ultimoElementoFoco.focus === 'function') {
      ultimoElementoFoco.focus();
    }
    ultimoElementoFoco = null;
  }

  async function abrirModalSnapshot(tier, nome, triggerEl) {
    const modal = $('modal-backup-detalhe');
    const body = $('modal-bkp-body');
    if (!modal || !body) return;

    ultimoElementoFoco = triggerEl || document.activeElement;
    $('modal-bkp-title').textContent = `Snapshot ${nome}`;
    $('modal-bkp-subtitle').textContent = `${TIER_LABELS[tier] || tier} (${tier}/${nome})`;
    body.innerHTML = '<p class="help-text">Carregando manifesto e comandos...</p>';
    modal.hidden = false;
    $('btn-fechar-modal-bkp').focus();

    try {
      const resp = await fetch(
        `/api/backups/snapshot/${encodeURIComponent(tier)}/${encodeURIComponent(nome)}`
      );
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        body.innerHTML = `<p class="help-text" style="color:var(--danger-color)">${esc(data.erro || 'Erro ao carregar detalhes.')}</p>`;
        return;
      }

      const m = data.manifest || {};
      const arq = m.arquivo || {};
      const bancos = m.bancos || [];
      const apps = m.apps || [];
      const cmds = data.comandos || {};

      const bancosRows = bancos.map((b) => `
        <tr>
          <td class="mono">${esc(b.relpath)}</td>
          <td class="mono">${esc(fmtBytes(b.size_bytes))}</td>
          <td><span class="badge ${b.integrity_check === 'ok' ? 'badge-success' : 'badge-danger'}">${esc(b.integrity_check)}</span></td>
          <td class="mono">${esc(b.sha256_curto || '—')}…</td>
        </tr>
      `).join('');

      const bancosCmdBlocks = (cmds.bancos_comandos || []).map((item) => `
        <div class="bkp-cmd-box">
          <div class="bkp-cmd-top">
            <span class="mono" style="font-size:0.78rem">${esc(item.relpath)}</span>
            <button type="button" class="btn btn-outline btn-xs btn-bkp-copy-dynamic" data-copy-label="Comando SQLite">📋 Copiar</button>
          </div>
          <pre class="code-block mono"><code>${esc(item.comando)}</code></pre>
        </div>
      `).join('');

      const appsBadges = apps.map((a) =>
        `<span class="badge badge-neutral">${esc(a.slug || a.nome)} (${esc(a.porta || '—')})</span>`
      ).join(' ');

      body.innerHTML = `
        <div class="bkp-modal-grid">
          <div class="net-stat-box">
            <span class="net-label">Data / Hora</span>
            <strong class="mono">${esc(fmtDataHora(m.timestamp))}</strong>
          </div>
          <div class="net-stat-box">
            <span class="net-label">Tamanho Total / Arquivo</span>
            <strong class="mono">${esc(fmtBytes(data.tamanho_bytes))} (${esc(arq.nome || '—')}: ${esc(fmtBytes(arq.size_bytes))})</strong>
          </div>
          <div class="net-stat-box">
            <span class="net-label">Integridade</span>
            <strong>${Number(data.sha256_count || 0)} SHA-256 • ${bancos.length} banco(s) OK • ${esc(m.duracao_segundos ?? '—')}s</strong>
          </div>
        </div>

        ${appsBadges ? `<div class="bkp-modal-section"><h4 class="form-label">Aplicações Catalogadas</h4><div class="bkp-cell-badges">${appsBadges}</div></div>` : ''}

        <div class="bkp-modal-section">
          <h4 class="form-label">Bancos SQLite (WAL-safe)</h4>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">Caminho</th>
                  <th scope="col">Tamanho</th>
                  <th scope="col">Integridade</th>
                  <th scope="col">SHA-256</th>
                </tr>
              </thead>
              <tbody>${bancosRows || '<tr><td colspan="4" class="help-text">Sem bancos registrados.</td></tr>'}</tbody>
            </table>
          </div>
        </div>

        <div class="bkp-modal-section">
          <h4 class="form-label">Comandos de Restauração</h4>
          <div class="bkp-cmd-box">
            <div class="bkp-cmd-top">
              <span><strong>Inspeção segura em pasta temporária</strong> (não altera produção)</span>
              <button type="button" class="btn btn-outline btn-xs btn-bkp-copy-dynamic" data-copy-label="Comando de inspeção">📋 Copiar</button>
            </div>
            <pre class="code-block mono"><code>${esc(cmds.inspecao_tmp || '')}</code></pre>
          </div>
          <div class="bkp-cmd-box">
            <div class="bkp-cmd-top">
              <span><strong>Restauração completa em produção</strong> (pare os serviços antes)</span>
              <button type="button" class="btn btn-outline btn-xs btn-bkp-copy-dynamic" data-copy-label="Comando de restauração completa">📋 Copiar</button>
            </div>
            <pre class="code-block mono"><code>${esc(cmds.restauracao_completa || '')}</code></pre>
          </div>
          ${bancosCmdBlocks ? `<details class="code-preview-details"><summary>Restaurar apenas 1 banco SQLite individualmente</summary>${bancosCmdBlocks}</details>` : ''}
        </div>

        ${data.git_status ? `
          <details class="code-preview-details">
            <summary>Estado Git registrado no snapshot (<code>git_status.txt</code>)</summary>
            <pre class="code-block mono">${esc(data.git_status)}</pre>
          </details>
        ` : ''}
      `;

      body.querySelectorAll('.btn-bkp-copy-dynamic').forEach((copyBtn) => {
        copyBtn.addEventListener('click', () => {
          const box = copyBtn.closest('.bkp-cmd-box');
          const codeEl = box ? box.querySelector('pre') : null;
          if (codeEl) {
            copiar(codeEl.textContent, copyBtn.getAttribute('data-copy-label') || 'Comando');
          }
        });
      });
    } catch {
      body.innerHTML = '<p class="help-text" style="color:var(--danger-color)">Erro ao comunicar com o servidor.</p>';
    }
  }

  /* Eventos */
  ['btn-bkp-completo', 'btn-bkp-bancos', 'btn-bkp-simular', 'btn-bkp-verificar'].forEach((id) => {
    const btn = $(id);
    if (btn) {
      btn.addEventListener('click', () => {
        const acao = btn.getAttribute('data-bkp-acao');
        if (acao) dispararAcao(acao);
      });
    }
  });

  if ($('btn-bkp-atualizar')) {
    $('btn-bkp-atualizar').addEventListener('click', () => carregar(true));
  }

  if ($('form-bkp-manual')) {
    $('form-bkp-manual').addEventListener('submit', (e) => {
      e.preventDefault();
      const nota = ($('bkp-manual-nota').value || '').trim();
      dispararAcao('manual', nota);
    });
  }

  if ($('form-bkp-agendamento')) {
    $('form-bkp-agendamento').addEventListener('submit', salvarAgendamento);
  }

  document.querySelectorAll('[data-bkp-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      definirFiltroTier(btn.getAttribute('data-bkp-tier') || 'todos');
    });
  });

  if ($('filtro-backups')) {
    $('filtro-backups').addEventListener('input', () => renderizarTabelaSnapshots());
  }

  if ($('btn-bkp-atualizar-logs')) {
    $('btn-bkp-atualizar-logs').addEventListener('click', () => carregar(true));
  }

  if ($('btn-bkp-copiar-logs')) {
    $('btn-bkp-copiar-logs').addEventListener('click', () => {
      copiar($('bkp-logs-pre')?.textContent || '', 'Logs de backup');
    });
  }

  if ($('btn-fechar-modal-bkp')) {
    $('btn-fechar-modal-bkp').addEventListener('click', fecharModalSnapshot);
  }

  if ($('modal-backup-detalhe')) {
    $('modal-backup-detalhe').addEventListener('click', (e) => {
      if (e.target === $('modal-backup-detalhe')) fecharModalSnapshot();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('modal-backup-detalhe') && !$('modal-backup-detalhe').hidden) {
      fecharModalSnapshot();
    }
  });

  window.CPDCoreBackups = {
    aoAbrirAba() {
      if (!carregadoUmaVez) {
        carregar(false);
      } else {
        carregar(false);
      }
    },
    carregar,
  };
})();
