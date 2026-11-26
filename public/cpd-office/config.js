/**
 * CONFIGURAÇÃO CENTRAL DO ESCRITÓRIO VIRTUAL DA TI (CPD OFFICE)
 * =============================================================
 * Arquivo de demonstração genérica. Para personalizar equipe e unidades
 * localmente sem versionar no Git, crie public/cpd-office/config.local.js.
 */
window.CPD_OFFICE_CONFIG = {
  versao: "1.0.0",

  // Equipe de TI (demonstração)
  equipe: [
    {
      id: "gestor",
      nome: "Gestor TI",
      cargo: "Chefe de TI",
      papel: "chefia",
      badge: "👑 Chefe",
      lojaPadrao: "matriz",
      lojaFixa: false,
      cor: "#f59e0b",
      corSecundaria: "#fef3c7",
      spawn: { x: 300, y: 170 }
    },
    {
      id: "supervisor",
      nome: "Supervisor TI",
      cargo: "Supervisor de TI",
      papel: "supervisao",
      badge: "⭐ Supervisor",
      lojaPadrao: "matriz",
      lojaFixa: false,
      cor: "#8b5cf6",
      corSecundaria: "#ede9fe",
      spawn: { x: 360, y: 170 }
    },
    {
      id: "analista1",
      nome: "Analista 1",
      cargo: "Analista de TI",
      papel: "analista",
      badge: "💻 T.I",
      lojaPadrao: "matriz",
      lojaFixa: false,
      cor: "#38bdf8",
      corSecundaria: "#e0f2fe",
      spawn: { x: 155, y: 185 }
    },
    {
      id: "analista2",
      nome: "Analista 2",
      cargo: "Analista de TI",
      papel: "analista",
      badge: "💻 T.I",
      lojaPadrao: "norte",
      lojaFixa: false,
      cor: "#10b981",
      corSecundaria: "#d1fae5",
      spawn: { x: 225, y: 185 }
    },
    {
      id: "analista3",
      nome: "Analista 3",
      cargo: "Analista de TI",
      papel: "analista",
      badge: "💻 T.I",
      lojaPadrao: "sul",
      lojaFixa: false,
      cor: "#f43f5e",
      corSecundaria: "#ffe4e6",
      spawn: { x: 155, y: 255 }
    },
    {
      id: "analista4",
      nome: "Analista 4",
      cargo: "Analista de TI",
      papel: "analista",
      badge: "💻 T.I",
      lojaPadrao: "leste",
      lojaFixa: false,
      cor: "#a855f7",
      corSecundaria: "#f3e8ff",
      spawn: { x: 225, y: 255 }
    },
    {
      id: "aprendiz1",
      nome: "Aprendiz A",
      cargo: "Jovem Aprendiz (Unidade Oeste)",
      papel: "aprendiz",
      badge: "⚡ Aprendiz • Oeste",
      lojaPadrao: "oeste",
      lojaFixa: true,
      cor: "#22c55e",
      corSecundaria: "#dcfce7",
      spawn: { x: 785, y: 465 }
    },
    {
      id: "aprendiz2",
      nome: "Aprendiz B",
      cargo: "Jovem Aprendiz (Unidade Matriz)",
      papel: "aprendiz",
      badge: "⚡ Aprendiz • Matriz",
      lojaPadrao: "matriz",
      lojaFixa: true,
      cor: "#06b6d4",
      corSecundaria: "#cffafe",
      spawn: { x: 535, y: 465 }
    }
  ],

  // Unidades / Filiais
  lojas: [
    {
      id: "matriz",
      nome: "Unidade Matriz",
      curto: "Matriz",
      cor: "#06b6d4",
      fixo: "Aprendiz B (Suporte Local)",
      icone: "🏢",
      postoMapa: { x: 480, y: 400, w: 120, h: 125 }
    },
    {
      id: "norte",
      nome: "Unidade Norte",
      curto: "Norte",
      cor: "#3b82f6",
      fixo: "Rotativo TI",
      icone: "🧭",
      postoMapa: { x: 610, y: 400, w: 115, h: 125 }
    },
    {
      id: "sul",
      nome: "Unidade Sul",
      curto: "Sul",
      cor: "#f43f5e",
      fixo: "Rotativo TI",
      icone: "📍",
      postoMapa: { x: 735, y: 270, w: 100, h: 115 }
    },
    {
      id: "leste",
      nome: "Unidade Leste",
      curto: "Leste",
      cor: "#a855f7",
      fixo: "Rotativo TI",
      icone: "🚘",
      postoMapa: { x: 845, y: 270, w: 100, h: 115 }
    },
    {
      id: "oeste",
      nome: "Unidade Oeste",
      curto: "Oeste",
      cor: "#22c55e",
      fixo: "Aprendiz A (Suporte Local)",
      icone: "🏬",
      postoMapa: { x: 735, y: 400, w: 105, h: 125 }
    },
    {
      id: "centro",
      nome: "Unidade Centro",
      curto: "Centro",
      cor: "#f59e0b",
      fixo: "Rotativo TI",
      icone: "🏁",
      postoMapa: { x: 850, y: 400, w: 95, h: 125 }
    }
  ],

  // Salas / Ambientes do Mapa Virtual (960x560)
  zonas: [
    {
      id: "cpd",
      nome: "🖥️ Central CPD & Bancada",
      descricao: "Bancada técnica, servidores CRM e mesas principais da TI",
      corFundo: "rgba(139, 92, 246, 0.09)",
      corBorda: "#8b5cf6",
      rect: { x: 20, y: 45, w: 430, h: 255 },
      spawn: { x: 240, y: 210 }
    },
    {
      id: "reuniao",
      nome: "🤝 Sala de Reunião & Alinhamento",
      descricao: "Ponto de encontro para reunir toda a TI mesmo em unidades diferentes",
      corFundo: "rgba(56, 189, 248, 0.09)",
      corBorda: "#38bdf8",
      rect: { x: 470, y: 45, w: 470, h: 205 },
      spawn: { x: 700, y: 155 }
    },
    {
      id: "refeitorio",
      nome: "☕ Refeitório & Copa da TI",
      descricao: "Máquina de café, mesas de almoço e bate-papo para descomprimir",
      corFundo: "rgba(245, 158, 11, 0.09)",
      corBorda: "#f59e0b",
      rect: { x: 20, y: 320, w: 430, h: 215 },
      spawn: { x: 230, y: 435 }
    },
    {
      id: "lojas",
      nome: "🏬 Hub das Unidades (Remotas)",
      descricao: "Portais das 6 unidades para ver quem está onde e pedir apoio remoto",
      corFundo: "rgba(16, 185, 129, 0.07)",
      corBorda: "#10b981",
      rect: { x: 470, y: 265, w: 475, h: 270 },
      spawn: { x: 600, y: 345 }
    }
  ],

  // Status rápidos que o T.I pode escolher
  statusOpcoes: [
    { id: "trabalhando", label: "💻 Na bancada / Atendendo", icone: "💻" },
    { id: "reuniao", label: "🤝 Em Alinhamento / Reunião", icone: "🤝" },
    { id: "refeitorio", label: "☕ No Refeitório / Almoço", icone: "☕" },
    { id: "atendendo_loja", label: "🔧 Atendimento presencial na Unidade", icone: "🔧" },
    { id: "remoto", label: "🌐 Em acesso remoto", icone: "🌐" },
    { id: "deslocamento", label: "🚗 Em deslocamento entre unidades", icone: "🚗" }
  ],

  // Missões Diárias de Gamificação da Jornada de Trabalho
  missoesDiarias: [
    {
      id: "checkin_loja",
      titulo: "📍 Check-in de Unidade (Informar unidade de hoje)",
      descricao: "Confirmar em qual unidade você está atuando hoje para toda a equipe saber.",
      xp: 25
    },
    {
      id: "alinhamento_ti",
      titulo: "🤝 Alinhamento na Sala de Reunião",
      descricao: "Ir até a Sala de Reunião no mapa para ver ou atualizar a pauta do dia.",
      xp: 35
    },
    {
      id: "apoio_colega",
      titulo: "🛟 Apoio Remoto entre Unidades",
      descricao: "Prestar suporte remoto ou trocar ideia com colega de outra unidade.",
      xp: 50
    },
    {
      id: "check_crm_rede",
      titulo: "🖧 Verificar Racks CRM & Links das Unidades",
      descricao: "Inspecionar os servidores no CPD Central e validar se estão todos online.",
      xp: 30
    },
    {
      id: "pausa_cafe",
      titulo: "☕ Pausa Café no Refeitório",
      descricao: "Passar no Refeitório para tomar um café e recarregar a energia.",
      xp: 20
    }
  ]
};
