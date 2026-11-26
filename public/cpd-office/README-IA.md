# 🏢 Módulo Isolado: CPD Office & Quest (Escritório Virtual da TI)

> **INSTRUÇÃO PARA AGENTES DE IA:**
> Este módulo foi projetado de forma **100% desacoplada** do restante do Portal Corporativo (`CPD Core`) para permitir manutenção rápida e segura sem mexer no código principal.

## 📁 Estrutura de Arquivos do Módulo

- **Backend (Python):**
  - `apps/portal-corporativo/cpd_office_api.py` — Gerencia estado em tempo real (posições no mapa 2D, loja física atual de cada T.I, chat, alertas de reunião/café/SOS loja, pauta de reunião e XP/missões).
  - `apps/portal-corporativo/data/cpd_office_state.json` — Persistência automática gerada pelo módulo.
  - No `server.py`, há apenas um repasse (`if rota.startswith("/api/cpd-office/")`) para `cpd_office_api`. **Não misture lógica do jogo dentro do `server.py`.**

- **Frontend (HTML/CSS/JS Dinâmico):**
  - `apps/portal-corporativo/public/cpd-office/config.js` — **Edite aqui** para adicionar/alterar integrantes da TI, lojas do grupo, salas do mapa ou missões diárias.
  - `apps/portal-corporativo/public/cpd-office/cpd-office.css` — Estilos isolados com prefixo `.cpdo-` (zero conflito com `css/styles.css`).
  - `apps/portal-corporativo/public/cpd-office/cpd-office.js` — Engine 2D em `<canvas>`, sincronização multiplayer, chat por sala/proximidade, quadro de lojas e gatilhos de abertura (Easter Egg + Botão discreto + Tecla `ESC` Boss Key).
