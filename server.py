#!/usr/bin/env python3
"""
Servidor Web e API do Portal Corporativo (Hub & Suíte de Escritório).
Fornece:
- Arquivos estáticos do Portal (HTML5/CSS3/JS)
- /api/state (GET/POST): Persistência de Links da Empresa, Mural de Avisos, Ramais e Cola Rápida (Clipboard na Rede)
- /api/status-links (GET): Monitoramento em tempo real (Online/Offline + latência em ms) dos sistemas da empresa
- /api/network-info (GET): Diagnóstico de IP local do cliente, IP da rede do servidor e IP Público externo
- /api/cnpj/<cnpj> (GET): Consulta resiliente de CNPJ (BrasilAPI + ReceitaWS sem bloqueio CORS)
- /api/cnpj/<cnpj>/inscricoes (GET): Consulta sob demanda de Inscrição Estadual (CNPJ.ws) e orientação de Inscrição Municipal
- /api/backups/* (GET/POST): Central de Backups do Servidor (overview, execução de rotinas, detalhes de snapshots e agendamento cron)
"""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import backup_api
import cpd_office_api

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
DATA_DIR = BASE_DIR / "data"
STATE_FILE = DATA_DIR / "portal_data.json"

MAX_JSON_BODY_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_UPLOAD_BODY_BYTES = 25 * 1024 * 1024  # 25 MB

DEFAULT_STATE = {
    "links": [
        {
            "id": "crm-gold",
            "titulo": "CRM Gold — Veículos",
            "descricao": "Módulo de gestão e vendas de veículos (Porta 9080)",
            "categoria": "CRM / Comercial",
            "url": "http://192.0.2.10:9080/crmgold",
            "icone": "car"
        },
        {
            "id": "crm-service",
            "titulo": "CRM Service — Serviços",
            "descricao": "Módulo de serviços, ordens de serviço e oficina (Porta 8090)",
            "categoria": "CRM / Oficina",
            "url": "http://192.0.2.10:8090/crmservice",
            "icone": "wrench"
        },
        {
            "id": "crm-parts",
            "titulo": "CRM Parts — Peças",
            "descricao": "Módulo de estoque, balcão e catálogo de peças (Porta 8080)",
            "categoria": "CRM / Peças",
            "url": "http://192.0.2.10:8080/crmparts",
            "icone": "box"
        },
        {
            "id": "acesso-web-01",
            "titulo": "Portal Web 01",
            "descricao": "Portal externo de Acesso Web (Servidor 01)",
            "categoria": "Acesso Web",
            "url": "https://portal01.exemplo.com.br/",
            "icone": "globe"
        },
        {
            "id": "acesso-web-02",
            "titulo": "Portal Web 02",
            "descricao": "Portal externo de Acesso Web (Servidor 02)",
            "categoria": "Acesso Web",
            "url": "https://portal02.exemplo.com.br/",
            "icone": "server"
        }
    ],
    "avisos": [
        {
            "id": "aviso-boas-vindas",
            "titulo": "Portal Corporativo Ativo",
            "mensagem": "Utilize este Hub para acessar o CRM Gold, CRM Service, CRM Parts, portais web e todas as ferramentas rápidas de escritório.",
            "autor": "TI / Administração",
            "prioridade": "info",
            "data": "11/11/2026"
        }
    ],
    "ramais": [
        {
            "id": "ramal-1",
            "nome": "Recepção / Atendimento",
            "setor": "Recepção",
            "ramal": "100",
            "telefone": "",
            "email": "recepcao@empresa.com.br"
        },
        {
            "id": "ramal-2",
            "nome": "Vendas — Veículos (CRM Gold)",
            "setor": "Comercial",
            "ramal": "101",
            "telefone": "",
            "email": "vendas@empresa.com.br"
        },
        {
            "id": "ramal-3",
            "nome": "Oficina / Pós-Venda (CRM Service)",
            "setor": "Serviços",
            "ramal": "102",
            "telefone": "",
            "email": "servicos@empresa.com.br"
        },
        {
            "id": "ramal-4",
            "nome": "Balcão de Peças (CRM Parts)",
            "setor": "Peças",
            "ramal": "103",
            "telefone": "",
            "email": "pecas@empresa.com.br"
        },
        {
            "id": "ramal-5",
            "nome": "Financeiro / Faturamento",
            "setor": "Administrativo",
            "ramal": "104",
            "telefone": "",
            "email": "financeiro@empresa.com.br"
        },
        {
            "id": "ramal-6",
            "nome": "Suporte TI",
            "setor": "Tecnologia",
            "ramal": "199",
            "telefone": "",
            "email": "ti@empresa.com.br"
        }
    ],
    "clipboard": [
        {
            "id": "clip-1",
            "titulo": "Servidor CRM Principal",
            "conteudo": "192.0.2.10",
            "autor": "Sistema",
            "hora": "Fixo"
        }
    ]
}


def carregar_estado():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not STATE_FILE.exists():
        salvar_estado(DEFAULT_STATE)
        return json.loads(json.dumps(DEFAULT_STATE))
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return json.loads(json.dumps(DEFAULT_STATE))


def salvar_estado(dados):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(
        json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def testar_link(item):
    url = item.get("url", "")
    parsed = urllib.parse.urlparse(url)
    host = parsed.hostname
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    if not host:
        return {"id": item.get("id"), "online": False, "latency_ms": None}

    inicio = time.monotonic()
    try:
        with socket.create_connection((host, int(port)), timeout=2.5):
            ms = int((time.monotonic() - inicio) * 1000)
            return {"id": item.get("id"), "online": True, "latency_ms": ms}
    except Exception:
        return {"id": item.get("id"), "online": False, "latency_ms": None}


def obter_ip_lan_servidor():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def obter_ip_publico():
    ctx = ssl.create_default_context()
    for url in ["https://api.ipify.org?format=json", "https://ipinfo.io/json"]:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "PortalCorporativo/1.0"})
            with urllib.request.urlopen(req, timeout=3.0, context=ctx) as resp:
                dados = json.loads(resp.read().decode("utf-8"))
                return {
                    "ip": dados.get("ip", "Indisponível"),
                    "org": dados.get("org", ""),
                    "city": dados.get("city", ""),
                    "region": dados.get("region", ""),
                    "internet_ok": True
                }
        except Exception:
            continue
    return {"ip": "Sem acesso externo", "org": "", "city": "", "region": "", "internet_ok": False}


def consultar_cnpj_remoto(cnpj_limpo):
    ctx = ssl.create_default_context()
    headers = {"User-Agent": "PortalCorporativo/1.0", "Accept": "application/json"}

    # 1. Tenta BrasilAPI v1
    try:
        req = urllib.request.Request(
            f"https://brasilapi.com.br/api/cnpj/v1/{cnpj_limpo}", headers=headers
        )
        with urllib.request.urlopen(req, timeout=6.0, context=ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return {"ok": True, "fonte": "BrasilAPI", "dados": data}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "not_found": True, "erro": "CNPJ não encontrado na Receita Federal."}
    except Exception:
        pass

    # 2. Fallback: ReceitaWS
    try:
        req = urllib.request.Request(
            f"https://receitaws.com.br/v1/cnpj/{cnpj_limpo}", headers=headers
        )
        with urllib.request.urlopen(req, timeout=6.0, context=ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("status") == "ERROR":
                return {"ok": False, "not_found": True, "erro": data.get("message", "CNPJ inválido.")}
            # Normaliza para o mesmo formato básico
            normalizado = {
                "cnpj": cnpj_limpo,
                "razao_social": data.get("nome", ""),
                "nome_fantasia": data.get("fantasia", ""),
                "descricao_situacao_cadastral": data.get("situacao", ""),
                "data_inicio_atividade": data.get("abertura", ""),
                "porte": data.get("porte", ""),
                "natureza_juridica": data.get("natureza_juridica", ""),
                "capital_social": data.get("capital_social", ""),
                "cnae_fiscal_descricao": (data.get("atividade_principal") or [{}])[0].get("text", ""),
                "cnae_fiscal": (data.get("atividade_principal") or [{}])[0].get("code", ""),
                "logradouro": data.get("logradouro", ""),
                "numero": data.get("numero", ""),
                "complemento": data.get("complemento", ""),
                "bairro": data.get("bairro", ""),
                "municipio": data.get("municipio", ""),
                "uf": data.get("uf", ""),
                "cep": data.get("cep", ""),
                "ddd_telefone_1": data.get("telefone", ""),
                "email": data.get("email", ""),
                "qsa": [
                    {"nome_socio": s.get("nome", ""), "qualificacao_socio": s.get("qual", "")}
                    for s in (data.get("qsa") or [])
                ]
            }
            return {"ok": True, "fonte": "ReceitaWS", "dados": normalizado}
    except Exception:
        return {"ok": False, "erro": "Não foi possível consultar o CNPJ no momento."}


_CNPJWS_CACHE = {}
_CNPJWS_LOCK = threading.Lock()
_CNPJWS_TTL_SECONDS = 900


def _normalizar_inscricoes_cnpjws(cnpj_limpo, data, from_cache=False):
    """Normaliza Inscrições Estaduais e dados municipais retornados pelo CNPJ.ws."""
    est = data.get("estabelecimento") or {}
    estado_sede = est.get("estado") or {}
    cidade_sede = est.get("cidade") or {}
    uf_sede = (estado_sede.get("sigla") or "").upper()
    municipio_sede = cidade_sede.get("nome") or ""

    ies = []
    for item in (est.get("inscricoes_estaduais") or []):
        numero = str(item.get("inscricao_estadual") or "").strip()
        if not numero:
            continue
        uf_obj = item.get("estado") or {}
        ies.append({
            "numero": numero,
            "uf": (uf_obj.get("sigla") or "").upper(),
            "estado_nome": uf_obj.get("nome") or "",
            "ativo": bool(item.get("ativo")),
            "atualizado_em": item.get("atualizado_em") or "",
        })

    # Ordena priorizando IE ativa na UF sede, depois ativas, depois demais
    ies.sort(key=lambda x: (not x["ativo"], x["uf"] != uf_sede, x["uf"], x["numero"]))
    ie_principal = next((x for x in ies if x["ativo"] and x["uf"] == uf_sede), None)
    if not ie_principal:
        ie_principal = next((x for x in ies if x["ativo"]), None)
    if not ie_principal and ies:
        ie_principal = ies[0]

    return {
        "ok": True,
        "fonte": "CNPJ.ws",
        "cache": from_cache,
        "cnpj": cnpj_limpo,
        "uf_sede": uf_sede,
        "municipio_sede": municipio_sede,
        "possui_ie": len(ies) > 0,
        "possui_ie_ativa": any(x["ativo"] for x in ies),
        "ie_principal": ie_principal,
        "inscricoes_estaduais": ies,
        "inscricao_municipal": {
            "disponivel_api_nacional": False,
            "municipio_sede": municipio_sede,
            "uf_sede": uf_sede,
            "observacao": (
                "Não existe base pública nacional unificada para Inscrição Municipal (IM); "
                "cada prefeitura mantém seu próprio cadastro."
            ),
        },
    }


def consultar_inscricoes_cnpj(cnpj_limpo):
    """Consulta Inscrição Estadual sob demanda via publica.cnpj.ws com cache TTL."""
    agora = time.time()
    with _CNPJWS_LOCK:
        cached = _CNPJWS_CACHE.get(cnpj_limpo)
        if cached and (agora - cached[0]) < _CNPJWS_TTL_SECONDS:
            return _normalizar_inscricoes_cnpjws(cnpj_limpo, cached[1], from_cache=True)

    ctx = ssl.create_default_context()
    headers = {"User-Agent": "PortalCorporativo/1.0", "Accept": "application/json"}
    try:
        req = urllib.request.Request(
            f"https://publica.cnpj.ws/cnpj/{cnpj_limpo}", headers=headers
        )
        with urllib.request.urlopen(req, timeout=8.0, context=ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        with _CNPJWS_LOCK:
            _CNPJWS_CACHE[cnpj_limpo] = (time.time(), data)
        return _normalizar_inscricoes_cnpjws(cnpj_limpo, data, from_cache=False)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            return {
                "ok": False,
                "rate_limited": True,
                "erro": "Limite gratuito da base CNPJ.ws atingido (3 consultas/min). Aguarde ~1 minuto e tente novamente.",
            }
        if e.code == 404:
            return {
                "ok": False,
                "not_found": True,
                "erro": "CNPJ não encontrado na base do CNPJ.ws.",
            }
        return {"ok": False, "erro": f"Erro HTTP {e.code} ao consultar Inscrição Estadual."}
    except Exception:
        return {"ok": False, "erro": "Não foi possível investigar inscrições no momento."}


class PortalRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        super().end_headers()

    def _read_json_body(self, max_bytes):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            self.send_json({"ok": False, "erro": "Content-Length inválido."}, status=400)
            return None
        if length < 0:
            self.send_json({"ok": False, "erro": "Content-Length inválido."}, status=400)
            return None
        if length > max_bytes:
            self.send_json({"ok": False, "erro": "Payload excede o limite permitido."}, status=413)
            return None
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self.send_json({"ok": False, "erro": "JSON inválido"}, status=400)
            return None
        if not isinstance(body, dict):
            self.send_json({"ok": False, "erro": "JSON deve ser um objeto."}, status=400)
            return None
        return body

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        rota = parsed.path

        if rota == "/cpd-office/config.local.js":
            local_cfg = PUBLIC_DIR / "cpd-office" / "config.local.js"
            if not local_cfg.is_file():
                body = b"/* sem override local */\n"
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)
                return

        if rota.startswith("/api/cpd-office/"):
            status_code, payload = cpd_office_api.handle_get(rota)
            return self.send_json(payload, status=status_code)

        if rota.startswith("/api/backups/"):
            status_code, payload = backup_api.handle_get(rota)
            return self.send_json(payload, status=status_code)

        if rota == "/api/state":
            return self.send_json(carregar_estado())

        if rota == "/api/status-links":
            estado = carregar_estado()
            links = estado.get("links", [])
            with ThreadPoolExecutor(max_workers=8) as pool:
                resultados = list(pool.map(testar_link, links))
            mapa = {r["id"]: r for r in resultados}
            return self.send_json({
                "verificado_em": datetime.datetime.now().strftime("%H:%M:%S"),
                "status": mapa
            })

        if rota == "/api/network-info":
            client_ip = self.client_address[0]
            server_ip = obter_ip_lan_servidor()
            pub = obter_ip_publico()
            return self.send_json({
                "client_ip": client_ip,
                "server_lan_ip": server_ip,
                "hostname": socket.gethostname(),
                "public_ip": pub.get("ip"),
                "isp": pub.get("org"),
                "localizacao": f"{pub.get('city', '')} {pub.get('region', '')}".strip(),
                "internet_ok": pub.get("internet_ok", False),
                "hora_servidor": datetime.datetime.now().strftime("%d/%m/%Y %H:%M:%S")
            })

        if rota.startswith("/api/cnpj/"):
            subrota = rota.split("/api/cnpj/", 1)[1].strip("/")
            if subrota.endswith("/inscricoes"):
                cnpj_part = subrota[:-len("/inscricoes")].strip("/")
                cnpj = "".join(ch for ch in cnpj_part if ch.isdigit())
                if len(cnpj) != 14:
                    return self.send_json({"ok": False, "erro": "CNPJ deve ter 14 dígitos."}, status=400)
                resultado = consultar_inscricoes_cnpj(cnpj)
                if resultado.get("ok"):
                    status = 200
                elif resultado.get("rate_limited"):
                    status = 429
                elif resultado.get("not_found"):
                    status = 404
                else:
                    status = 502
                return self.send_json(resultado, status=status)

            cnpj = "".join(ch for ch in subrota if ch.isdigit())
            if len(cnpj) != 14:
                return self.send_json({"ok": False, "erro": "CNPJ deve ter 14 dígitos."}, status=400)
            resultado = consultar_cnpj_remoto(cnpj)
            return self.send_json(resultado, status=200 if resultado.get("ok") else 404)

        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/cpd-office/"):
            body = self._read_json_body(MAX_JSON_BODY_BYTES)
            if body is None:
                return
            status_code, payload = cpd_office_api.handle_post(parsed.path, body)
            return self.send_json(payload, status=status_code)

        if parsed.path.startswith("/api/backups/"):
            body = self._read_json_body(MAX_JSON_BODY_BYTES)
            if body is None:
                return
            status_code, payload = backup_api.handle_post(parsed.path, body)
            return self.send_json(payload, status=status_code)

        if parsed.path not in ("/api/state", "/api/upload-file"):
            return self.send_json({"ok": False, "erro": "Rota inválida"}, status=404)

        max_bytes = MAX_UPLOAD_BODY_BYTES if parsed.path == "/api/upload-file" else MAX_JSON_BODY_BYTES
        body = self._read_json_body(max_bytes)
        if body is None:
            return

        if parsed.path == "/api/upload-file":
            try:
                dl_dir = PUBLIC_DIR / "downloads"
                dl_dir.mkdir(parents=True, exist_ok=True)
                raw_name = os.path.basename(str(body.get("nome_arquivo") or "arquivo.bin"))
                safe_name = "".join(c for c in raw_name if c.isalnum() or c in "._- ").strip(" .") or "arquivo.bin"
                if safe_name in (".", ".."):
                    safe_name = "arquivo.bin"
                dest_path = (dl_dir / safe_name).resolve()
                if dest_path.parent != dl_dir.resolve():
                    return self.send_json({"ok": False, "erro": "Nome de arquivo inválido."}, status=400)
                data_url = body.get("arquivo_data_url") or ""
                if "," in data_url:
                    b64_part = data_url.split(",", 1)[1]
                    dest_path.write_bytes(base64.b64decode(b64_part))
                    body.pop("arquivo_data_url", None)
                    body["url_download"] = f"./downloads/{safe_name}"
                estado = carregar_estado()
                lista = estado.get("links", [])
                lista.insert(0, body)
                estado["links"] = lista
                salvar_estado(estado)
                return self.send_json({"ok": True, "estado": estado})
            except Exception:
                return self.send_json({"ok": False, "erro": "Falha ao processar o upload do arquivo."}, status=500)

        estado = carregar_estado()
        acao = body.get("acao")
        secao = body.get("secao")  # links | avisos | ramais | clipboard

        if secao not in ("links", "avisos", "ramais", "clipboard"):
            return self.send_json({"ok": False, "erro": "Seção inválida"}, status=400)

        lista = estado.get(secao, [])

        if acao == "adicionar":
            item = body.get("item") or {}
            item["id"] = item.get("id") or f"{secao}-{int(time.time() * 1000)}"
            if secao in ("avisos", "clipboard"):
                lista.insert(0, item)
                if secao == "clipboard" and len(lista) > 15:
                    lista = lista[:15]
            else:
                lista.append(item)
            estado[secao] = lista
            salvar_estado(estado)
            return self.send_json({"ok": True, "estado": estado})

        if acao == "remover":
            item_id = body.get("id")
            estado[secao] = [x for x in lista if x.get("id") != item_id]
            salvar_estado(estado)
            return self.send_json({"ok": True, "estado": estado})

        if acao == "limpar_clipboard":
            estado["clipboard"] = []
            salvar_estado(estado)
            return self.send_json({"ok": True, "estado": estado})

        return self.send_json({"ok": False, "erro": "Ação desconhecida"}, status=400)


def main():
    parser = argparse.ArgumentParser(description="Servidor do Portal Corporativo")
    parser.add_argument("--port", type=int, default=8080, help="Porta HTTP (padrão: 8080)")
    args = parser.parse_args()

    carregar_estado()
    server = ThreadingHTTPServer(("0.0.0.0", args.port), PortalRequestHandler)
    print(f"Portal Corporativo rodando em http://0.0.0.0:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
