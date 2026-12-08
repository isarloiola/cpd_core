# Política de Segurança (`SECURITY.md`)

## Versões Suportadas

| Branch / Versão | Suporte de Segurança |
| :--- | :--- |
| `main` (último commit) | Suportado |

---

## Escopo de Implantação

O **CPD Core** é uma ferramenta de **intranet corporativa**, projetada para operar em rede local confiável (LAN / VPN), sem banco de credenciais ou autenticação individual integrada.

- **Não exponha diretamente à internet pública.** Caso precise de acesso externo, utilize proxy reverso (Nginx/Caddy) com **HTTPS/TLS**, VPN corporativa e/ou camada de autenticação no proxy.
- **Customizações privadas nunca devem ser versionadas:** mantenha `data/*.json`, `public/cpd-office/config.local.js`, arquivos `.env` e binários internos fora do controle de versão (já protegidos via `.gitignore`).

---

## Controles Implementados (`server.py`)

1. **Validação TLS Estrita:** chamadas HTTPS para serviços públicos externos (`BrasilAPI`, `ReceitaWS`, `CNPJ.ws`, identificação de IP) utilizam `ssl.create_default_context()` com verificação de certificado e hostname ativadas.
2. **Cabeçalhos de Segurança HTTP:** todas as respostas enviam `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` e `Referrer-Policy: strict-origin-when-cross-origin`.
3. **Proteção de Payload & Upload:**
   - Limite de **2 MB** para requisições JSON (`/api/state`, `/api/cpd-office/*`, `/api/backups/*`) e **25 MB** para upload de utilitários (`/api/upload-file`), retornando `HTTP 413` se excedidos e `HTTP 400` para JSON/cabeçalho inválido.
   - Sanitização de nome de arquivo e contenção estrita de caminho via `Path.resolve()` para impedir **Path Traversal** em `public/downloads/`.
4. **Mensagens de Erro Sanitizadas:** exceções internas de rede/IO não são devolvidas ao cliente nas respostas JSON.
5. **Isolamento da Central de Backups (`/api/backups/*`):** ações executadas por *allowlist* sem `shell=True`, contenção estrita de caminhos via `Path.resolve()` em snapshots e remoções (restritas à camada `manual/`), geração de `cron` somente a partir de campos numéricos validados e omissão de arquivos sensíveis (`.env` e `crontab.txt`) nas respostas HTTP.

---

## Reporte Responsável de Vulnerabilidades

Caso identifique uma possível falha de segurança neste projeto:

- **Não abra uma Issue pública** com detalhes exploráveis.
- Utilize a aba **Security → Advisories → Report a vulnerability** (*GitHub Private Vulnerability Reporting*) diretamente neste repositório.
- Descreva o cenário encontrado e os passos mínimos para reprodução em ambiente isolado.
