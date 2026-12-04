# Módulo Isolado: CPD Office & Quest (Escritório Virtual da TI)

> **Arquitetura Desacoplada:**
> Este módulo foi projetado de forma **100% independente** do restante do Portal Corporativo (`CPD Core`) para permitir evolução rápida e segura sem acoplamento com o código principal.

## Estrutura de Arquivos do Módulo

- **Backend (Python):**
  - `cpd_office_api.py` — Gerencia estado em tempo real (posições no mapa 2D, unidade física atual de cada integrante, chat, alertas de reunião/café/SOS unidade, pauta de reunião e XP/missões).
  - `data/cpd_office_state.json` — Persistência automática gerada pelo módulo em runtime (ignorada no Git).
  - No `server.py`, há apenas um repasse (`if rota.startswith("/api/cpd-office/")`) para `cpd_office_api`. Mantenha a lógica isolada fora do `server.py`.

- **Frontend (HTML/CSS/JS Dinâmico):**
  - `public/cpd-office/config.js` — Configuração padrão demonstrativa (integrantes genéricos, unidades, salas do mapa e missões diárias).
  - `public/cpd-office/cpd-office.css` — Estilos isolados com prefixo `.cpdo-` (zero conflito com `public/css/styles.css`).
  - `public/cpd-office/cpd-office.js` — Engine 2D em `<canvas>`, sincronização multiplayer, chat por sala/proximidade, quadro de unidades e gatilhos de abertura (Easter Egg, botão discreto e tecla `ESC` Boss Key).

## Customização Privada (Não Versionada)

Para usar equipe, cargos e nomes reais das unidades em produção **sem expor dados no Git**:
- **Frontend:** crie `public/cpd-office/config.local.js` definindo `window.CPD_OFFICE_CONFIG` (carregado automaticamente após `config.js` e ignorado pelo `.gitignore`).
- **Backend:** crie `data/cpd_office_config.json` com as chaves `TEAM_ROSTER`, `STORES_CATALOG`, `DEFAULT_NOTES` e `DEFAULT_PAUTA` (também ignorado pelo `.gitignore`).
