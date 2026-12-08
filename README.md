# CPD Core — Painel de Ferramentas Corporativas, Buscador de CEP & CPD Office 2D

![Python](https://img.shields.io/badge/Python-3.10%2B%20Stdlib-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero%20External%20Libs-10B981?style=for-the-badge)
![Frontend](https://img.shields.io/badge/Frontend-HTML5%20%2F%20CSS3%20%2F%20Vanilla%20JS-8B5CF6?style=for-the-badge)
![Accessibility](https://img.shields.io/badge/Accessibility-W3C%20%2F%20WCAG%202.1%20AA-F59E0B?style=for-the-badge)

Hub corporativo e intranet de produtividade para equipes de TI e operação, desenvolvido com **Python Stdlib (`ThreadingHTTPServer`)** — sem dependências externas — aliado a uma interface responsiva em **HTML5 semântico, CSS3 moderno e Vanilla JS (ES6+)**, incluindo o módulo dedicado **Buscador de CEP** e o módulo isolado **CPD Office 2D**.

---

## Principais Funcionalidades

### 1. Hub de Sistemas, Mural, Ramais & Cola Rápida
- **Atalhos & Monitoramento Ao Vivo:** verifica em paralelo (`ThreadPoolExecutor`) o status Online/Offline e a latência em milissegundos de cada sistema cadastrado.
- **Mural de Avisos & Ramais:** gerenciamento dinâmico persistido em `data/portal_data.json`.
- **Cola Rápida na Rede:** compartilhamento instantâneo de textos e imagens (via `Ctrl+V` ou upload) entre estações da LAN.

### 2. Consulta Cadastral de CNPJ + Investigação de IE/IM
- **Consulta Principal (`/api/cnpj/<cnpj>`):** busca resiliente via **BrasilAPI v1** com fallback automático para **ReceitaWS** (sem bloqueio CORS), exibindo Razão Social, Fantasia, Situação Cadastral, CNAE, Endereço, Contato e QSA.
- **Investigação Sob Demanda de IE / IM (`/api/cnpj/<cnpj>/inscricoes`):** botão dedicado que consulta **Inscrição Estadual (IE)** via **CNPJ.ws** com **cache em memória (TTL de 15 min)** para respeitar o rate limit gratuito, destacando IE ativa na UF sede, IEs de outras UFs, link oficial para **CCC/SINTEGRA** e direcionamento de **Inscrição Municipal (IM)** para a prefeitura / Portal Nacional NFS-e.

### 3. Utilitários de Escritório & Diagnóstico de Rede
- **Validador & Limpador Instantâneo:** validação matemática de **CPF**, **CNPJ**, **Chave NF-e (44 dígitos)** e boletos com cópia sem pontuação para ERP/CRM.
- **Gerador de QR Code (PNG/SVG) + Link de WhatsApp** e consulta de **DDD / Bancos**.
- **Diagnóstico de IP/Rede & Chips de Serviços Ativos:** identifica IP do cliente, IP LAN do servidor, hostname, IP público externo e exibe **chips interativos de serviços ativos** (`CPD Core :8080`, `Buscador CEP :8081` e `AutoDocs :8082`) com resolução dinâmica de host e protocolo + resumo copiável.
- **Scripts `.BAT` & Repositório Local:** scripts administrativos prontos para Windows (destravar spooler de impressão, reset completo de rede/DNS/Winsock, sincronizador NTP.br e rotina de desligamento) + upload/compartilhamento local de arquivos na rede.

### 4. Buscador de CEP Dedicado (`public/buscador-cep/`)
- Módulo standalone acessível em `/buscador-cep/` (ou em servidor HTTP próprio):
  - Consulta **CEP → Endereço** e **Logradouro → CEP** usando **BrasilAPI v2** + **ViaCEP** com fallback automático.
  - Histórico local, cópia em 1 clique e link direto para mapa.

### 5. Módulo Isolado CPD Office 2D (`public/cpd-office/` + `cpd_office_api.py`)
- Escritório virtual multiplayer em **HTML5 `<canvas>`** 100% desacoplado do portal principal:
  - Movimentação por teclado (WASD/Setas) ou clique no mapa entre **Central CPD**, **Sala de Reunião**, **Refeitório** e **6 Unidades**.
  - Chat em tempo real com balões no mapa, alertas rápidos (reunião, café, SOS unidade), pauta compartilhada, notas por unidade e gamificação por XP/missões diárias.

---

## Segurança & Privacidade

- **Escopo de Rede (Intranet / LAN Confiável):** o portal foi projetado para operar em rede corporativa interna sem autenticação individual; **não exponha diretamente na internet pública** sem proxy reverso (Nginx/Caddy) com TLS/HTTPS, controle de acesso/VPN ou autenticação básica.
- **Hardening Nativo em `server.py`:**
  - Validação TLS estrita nas chamadas HTTPS externas (`ssl.create_default_context()`).
  - Cabeçalhos de segurança HTTP em todas as respostas (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`).
  - Limites explícitos de tamanho de payload JSON/upload (`HTTP 413`), validação estrutural do corpo (`HTTP 400`), contenção anti **Path Traversal** no upload de arquivos para `public/downloads/` e mensagens de erro sanitizadas sem vazamento de stacktraces/exceções internas.
- **Separação Público vs. Privado:** dados operacionais (`data/*.json`), overrides de equipe (`public/cpd-office/config.local.js`), `.env`, bancos locais e binários em `public/downloads/` são bloqueados pelo `.gitignore`.
- Consulte [SECURITY.md](SECURITY.md) para detalhes completos e reporte responsável de vulnerabilidades.

---

## Arquitetura & Rotas da API

```text
cpd_core/
├── server.py                  # Servidor HTTP multithread, headers de segurança, proxy APIs e JSON store
├── cpd_office_api.py          # Backend isolado do escritório virtual 2D (estado + sync + ações)
├── backup_api.py              # Backend isolado da Central de Backups (GFS, auditoria, cron)
├── SECURITY.md                # Política de segurança, escopo de rede e boas práticas de deploy
├── data/                      # Dados em runtime e overrides locais (ignorados no Git)
└── public/
    ├── index.html             # Interface principal (WCAG 2.1 AA, Dark/Light mode)
    ├── css/styles.css         # Design System v2.0
    ├── js/app.js              # Lógica do portal, CNPJ/IE, limpador, QR, rede e repositório
    ├── js/backups.js          # Interface da Central de Backups (monitoramento, jobs e cron)
    ├── js/qrcode.js           # Gerador local de QR Code (SVG/Canvas)
    ├── downloads/             # Scripts .BAT de automação Windows
    ├── buscador-cep/          # Módulo dedicado de consulta de CEP e logradouros
    └── cpd-office/            # Engine 2D Canvas, estilos isolados e config do escritório virtual
```

| Método | Rota | Descrição |
|---|---|---|
| `GET` / `POST` | `/api/state` | Lê e atualiza links, avisos, ramais, clipboard e repositório |
| `GET` | `/api/status-links` | Monitoramento em tempo real (status + latência) dos links cadastrados |
| `GET` | `/api/network-info` | Diagnóstico de IP local, LAN do servidor e IP público |
| `GET` | `/api/cnpj/<cnpj>` | Consulta cadastral de CNPJ (BrasilAPI + ReceitaWS) |
| `GET` | `/api/cnpj/<cnpj>/inscricoes` | Investigação sob demanda de Inscrição Estadual (CNPJ.ws + cache TTL) e orientação de IM |
| `POST` | `/api/upload-file` | Upload de utilitários/arquivos para `public/downloads/` (com limite e sanitização de nome) |
| `GET` / `POST` | `/api/cpd-office/*` | Estado em tempo real, heartbeat de posição e ações do CPD Office 2D |
| `GET` / `POST` | `/api/backups/*` | Central de Backups: telemetria do HD, snapshots GFS, auditoria, simulação de restore e agendamento `cron` |

---

## Como Executar

> **Zero dependências externas:** requer apenas **Python 3.10+**.

### Portal Completo (Portal + Buscador de CEP + CPD Office 2D)

```bash
git clone https://github.com/isarloiola/cpd_core.git
cd cpd_core
python3 server.py --port 8080
```

Acesse:
- **Portal CPD Core:** `http://localhost:8080`
- **Buscador de CEP:** `http://localhost:8080/buscador-cep/`

### Executar Apenas o Buscador de CEP Dedicado (Opcional)

```bash
python3 -m http.server 8081 --directory public/buscador-cep
```

---

## Customização Privada (Sem Alterar Código Versionado)

Para configurar links internos, equipe de TI, unidades ou pacotes privados sem commitar dados sensíveis no repositório:

1. **Links, Avisos, Ramais e Repositório:** edite pela própria interface web ou em `data/portal_data.json` (ignorado pelo `.gitignore`).
2. **Equipe e Unidades no CPD Office 2D (Backend):** crie `data/cpd_office_config.json` com as chaves `TEAM_ROSTER`, `STORES_CATALOG`, `DEFAULT_NOTES` e `DEFAULT_PAUTA`.
3. **Equipe e Unidades no CPD Office 2D (Frontend):** crie `public/cpd-office/config.local.js` definindo `window.CPD_OFFICE_CONFIG` (carregado automaticamente após `config.js`).
