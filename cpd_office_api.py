#!/usr/bin/env python3
"""
MÓDULO ISOLADO: CPD Office & Quest (Escritório Virtual 2D & Gamificação da TI)
=============================================================================
Objetivo:
- Melhorar a comunicação, união e gamificação da equipe de TI distribuída entre
  as unidades (Matriz, Norte, Sul, Leste, Oeste, Centro).
- Arquitetura 100% desacoplada do restante do Portal Corporativo para facilitar
  manutenção por IA sem risco de quebrar o código principal.

Rotas atendidas (delegadas pelo server.py):
- GET  /api/cpd-office/state  -> Estado completo (posições, lojas, chat, missões, pauta)
- POST /api/cpd-office/sync   -> Heartbeat de posição (x, y), loja física e status do T.I
- POST /api/cpd-office/action -> Ações (chat, alerta reunião/café/SOS loja, missões, pauta)
"""

import datetime
import json
from pathlib import Path
import threading
import time

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OFFICE_STATE_FILE = DATA_DIR / "cpd_office_state.json"
OFFICE_CONFIG_FILE = DATA_DIR / "cpd_office_config.json"

_LOCK = threading.Lock()

# Elenco e unidades padrão de demonstração (podem ser sobrescritos por data/cpd_office_config.json)
TEAM_ROSTER = {
    "gestor": {
        "id": "gestor",
        "nome": "Gestor TI",
        "cargo": "Chefe de TI",
        "loja_padrao": "matriz",
        "cor": "#f59e0b",
        "spawn_x": 300,
        "spawn_y": 170,
    },
    "supervisor": {
        "id": "supervisor",
        "nome": "Supervisor TI",
        "cargo": "Supervisor de TI",
        "loja_padrao": "matriz",
        "cor": "#8b5cf6",
        "spawn_x": 360,
        "spawn_y": 170,
    },
    "analista1": {
        "id": "analista1",
        "nome": "Analista 1",
        "cargo": "Analista de TI",
        "loja_padrao": "matriz",
        "cor": "#38bdf8",
        "spawn_x": 160,
        "spawn_y": 180,
    },
    "analista2": {
        "id": "analista2",
        "nome": "Analista 2",
        "cargo": "Analista de TI",
        "loja_padrao": "norte",
        "cor": "#10b981",
        "spawn_x": 220,
        "spawn_y": 180,
    },
    "analista3": {
        "id": "analista3",
        "nome": "Analista 3",
        "cargo": "Analista de TI",
        "loja_padrao": "sul",
        "cor": "#f43f5e",
        "spawn_x": 160,
        "spawn_y": 250,
    },
    "analista4": {
        "id": "analista4",
        "nome": "Analista 4",
        "cargo": "Analista de TI",
        "loja_padrao": "leste",
        "cor": "#a855f7",
        "spawn_x": 220,
        "spawn_y": 250,
    },
    "aprendiz1": {
        "id": "aprendiz1",
        "nome": "Aprendiz A",
        "cargo": "Jovem Aprendiz (Unidade Oeste)",
        "loja_padrao": "oeste",
        "loja_fixa": True,
        "cor": "#22c55e",
        "spawn_x": 790,
        "spawn_y": 465,
    },
    "aprendiz2": {
        "id": "aprendiz2",
        "nome": "Aprendiz B",
        "cargo": "Jovem Aprendiz (Unidade Matriz)",
        "loja_padrao": "matriz",
        "loja_fixa": True,
        "cor": "#06b6d4",
        "spawn_x": 540,
        "spawn_y": 465,
    },
}

STORES_CATALOG = {
    "matriz": "Unidade Matriz",
    "norte": "Unidade Norte",
    "sul": "Unidade Sul",
    "leste": "Unidade Leste",
    "oeste": "Unidade Oeste",
    "centro": "Unidade Centro",
}

DEFAULT_NOTES = {
    "matriz": "Suporte local ativo. Tudo operando normal.",
    "norte": "Links e estações operacionais.",
    "sul": "Monitorando rede e impressoras.",
    "leste": "Sistemas CRM verificados.",
    "oeste": "Suporte local ativo.",
    "centro": "Operação normal.",
}

DEFAULT_PAUTA = (
    "1. Alinhamento diário das unidades (Matriz, Norte, Sul, Leste, Oeste, Centro)\n"
    "2. Acompanhamento de chamados e suporte local\n"
    "3. Prioridades do dia da equipe de TI"
)

if OFFICE_CONFIG_FILE.is_file():
    try:
        _local_cfg = json.loads(OFFICE_CONFIG_FILE.read_text(encoding="utf-8"))
        if isinstance(_local_cfg.get("TEAM_ROSTER"), dict):
            TEAM_ROSTER = _local_cfg["TEAM_ROSTER"]
        if isinstance(_local_cfg.get("STORES_CATALOG"), dict):
            STORES_CATALOG = _local_cfg["STORES_CATALOG"]
        if isinstance(_local_cfg.get("DEFAULT_NOTES"), dict):
            DEFAULT_NOTES = _local_cfg["DEFAULT_NOTES"]
        if isinstance(_local_cfg.get("DEFAULT_PAUTA"), str):
            DEFAULT_PAUTA = _local_cfg["DEFAULT_PAUTA"]
    except Exception:
        pass

# Estado volátil em RAM para movimentação em tempo real (evita I/O de disco a cada passo)
_LIVE_PLAYERS = {}


def _hoje_str():
    return datetime.datetime.now().strftime("%Y-%m-%d")


def _hora_str():
    return datetime.datetime.now().strftime("%H:%M")


def _default_persistent_state():
    perfis = {}
    for tid, info in TEAM_ROSTER.items():
        perfis[tid] = {
            "id": tid,
            "nome": info["nome"],
            "cargo": info["cargo"],
            "xp": 100,
            "nivel": 1,
            "cafes_hoje": 0,
            "apoios_dados": 0,
            "x": info["spawn_x"],
            "y": info["spawn_y"],
            "dir": "down",
            "zona": "cpd",
            "status": "trabalhando",
            "loja_atual": info["loja_padrao"],
            "status_msg": "Pronto para a jornada",
            "missoes_dia": {},
            "ultimo_dia_missao": _hoje_str(),
        }

    return {
        "perfis": perfis,
        "pauta_reuniao": DEFAULT_PAUTA,
        "notas_lojas": dict(DEFAULT_NOTES),
        "chat": [
            {
                "id": "msg-init",
                "autor_id": "sistema",
                "autor_nome": "Central CPD",
                "loja": "CPD Core",
                "texto": "Bem-vindos ao Escritório Virtual da TI! Use o mapa para encontrar a equipe, ir ao Refeitório ou alinhar na Sala de Reunião mesmo em lojas diferentes.",
                "tipo": "sistema",
                "hora": _hora_str(),
                "ts": time.time(),
            }
        ],
        "alertas": [],
    }


def _carregar_persistente():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not OFFICE_STATE_FILE.exists():
        inicial = _default_persistent_state()
        _salvar_persistente(inicial)
        return inicial
    try:
        dados = json.loads(OFFICE_STATE_FILE.read_text(encoding="utf-8"))
        # Garante que todos os 8 membros existam caso o JSON seja antigo
        padrao = _default_persistent_state()
        perfis = dados.get("perfis", {})
        for tid, p_def in padrao["perfis"].items():
            if tid not in perfis:
                perfis[tid] = p_def
            else:
                # Reseta missões diárias quando vira o dia
                if perfis[tid].get("ultimo_dia_missao") != _hoje_str():
                    perfis[tid]["missoes_dia"] = {}
                    perfis[tid]["cafes_hoje"] = 0
                    perfis[tid]["ultimo_dia_missao"] = _hoje_str()
        dados["perfis"] = perfis
        if "notas_lojas" not in dados:
            dados["notas_lojas"] = padrao["notas_lojas"]
        if "pauta_reuniao" not in dados:
            dados["pauta_reuniao"] = padrao["pauta_reuniao"]
        if "chat" not in dados:
            dados["chat"] = padrao["chat"]
        if "alertas" not in dados:
            dados["alertas"] = []
        return dados
    except Exception:
        return _default_persistent_state()


def _salvar_persistente(dados):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OFFICE_STATE_FILE.write_text(
        json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _calcular_nivel(xp):
    return max(1, int(xp // 100) + 1)


def _inicializar_jogadores_em_memoria(persistente):
    agora = time.time()
    for tid, info in TEAM_ROSTER.items():
        if tid not in _LIVE_PLAYERS:
            perfil = persistente["perfis"].get(tid, {})
            _LIVE_PLAYERS[tid] = {
                "id": tid,
                "nome": info["nome"],
                "cargo": info["cargo"],
                "cor": info["cor"],
                "x": float(perfil.get("x", info["spawn_x"])),
                "y": float(perfil.get("y", info["spawn_y"])),
                "dir": perfil.get("dir", "down"),
                "zona": perfil.get("zona", "cpd"),
                "status": perfil.get("status", "trabalhando"),
                "loja_atual": perfil.get("loja_atual", info["loja_padrao"]),
                "status_msg": perfil.get("status_msg", "Disponível"),
                "balao_texto": "",
                "balao_expira": 0,
                "last_seen": 0,
            }
        else:
            # Se ficou mais de 45s sem mandar heartbeat, marca como offline/assíncrono
            p = _LIVE_PLAYERS[tid]
            if p.get("last_seen", 0) > 0 and (agora - p["last_seen"]) > 45:
                p["status"] = "offline"
            if p.get("balao_expira", 0) < agora:
                p["balao_texto"] = ""


def _montar_payload_completo(persistente):
    _inicializar_jogadores_em_memoria(persistente)
    agora = time.time()
    jogadores = {}
    for tid, live in _LIVE_PLAYERS.items():
        perfil = persistente["perfis"].get(tid, {})
        xp = perfil.get("xp", 100)
        online = (agora - live.get("last_seen", 0)) <= 45 and live.get("status") != "offline"
        jogadores[tid] = {
            **live,
            "online": online,
            "xp": xp,
            "nivel": _calcular_nivel(xp),
            "cafes_hoje": perfil.get("cafes_hoje", 0),
            "apoios_dados": perfil.get("apoios_dados", 0),
            "missoes_dia": perfil.get("missoes_dia", {}),
        }

    # Mantém apenas alertas dos últimos 20 minutos
    alertas_ativos = [
        a for a in persistente.get("alertas", [])
        if (agora - a.get("ts", 0)) <= 1200
    ]

    return {
        "ok": True,
        "servidor_hora": _hora_str(),
        "jogadores": jogadores,
        "pauta_reuniao": persistente.get("pauta_reuniao", ""),
        "notas_lojas": persistente.get("notas_lojas", {}),
        "chat": persistente.get("chat", [])[-40:],
        "alertas": alertas_ativos[-10:],
    }


def handle_get(path):
    """Atende GET /api/cpd-office/state"""
    with _LOCK:
        persistente = _carregar_persistente()
        return 200, _montar_payload_completo(persistente)


def handle_post(path, body):
    """Atende POST /api/cpd-office/sync e /api/cpd-office/action"""
    with _LOCK:
        persistente = _carregar_persistente()
        _inicializar_jogadores_em_memoria(persistente)
        agora = time.time()

        if path == "/api/cpd-office/sync":
            tid = str(body.get("id") or "").lower()
            if tid in _LIVE_PLAYERS:
                p = _LIVE_PLAYERS[tid]
                perfil = persistente["perfis"][tid]
                mudou_disco = False

                if "x" in body and "y" in body:
                    novo_x = round(max(30, min(930, float(body["x"]))), 1)
                    novo_y = round(max(40, min(540, float(body["y"]))), 1)
                    if abs(p.get("x", 0) - novo_x) >= 1 or abs(p.get("y", 0) - novo_y) >= 1:
                        mudou_disco = True
                    p["x"] = novo_x
                    p["y"] = novo_y
                    perfil["x"] = novo_x
                    perfil["y"] = novo_y
                if "dir" in body:
                    p["dir"] = str(body["dir"])[:10]
                    perfil["dir"] = p["dir"]
                if "zona" in body:
                    nova_zona = str(body["zona"])[:30]
                    if p.get("zona") != nova_zona:
                        mudou_disco = True
                    p["zona"] = nova_zona
                    perfil["zona"] = nova_zona
                if "status" in body:
                    novo_st = str(body["status"])[:30]
                    if p.get("status") != novo_st:
                        mudou_disco = True
                    p["status"] = novo_st
                    perfil["status"] = novo_st
                p["last_seen"] = agora

                if "loja_atual" in body and body["loja_atual"] in STORES_CATALOG:
                    nova_loja = body["loja_atual"]
                    if p.get("loja_atual") != nova_loja:
                        p["loja_atual"] = nova_loja
                        perfil["loja_atual"] = nova_loja
                        mudou_disco = True

                if "status_msg" in body:
                    nova_msg = str(body["status_msg"]).strip()[:80]
                    if p.get("status_msg") != nova_msg:
                        p["status_msg"] = nova_msg
                        perfil["status_msg"] = nova_msg
                        mudou_disco = True

                if mudou_disco:
                    _salvar_persistente(persistente)

            return 200, _montar_payload_completo(persistente)

        if path == "/api/cpd-office/action":
            acao = body.get("acao")
            tid = str(body.get("id") or "").lower()
            if tid not in TEAM_ROSTER:
                return 400, {"ok": False, "erro": "Integrante da TI não reconhecido."}

            perfil = persistente["perfis"][tid]
            live = _LIVE_PLAYERS[tid]
            live["last_seen"] = agora
            default_loja = next(iter(STORES_CATALOG), "matriz")
            nome_loja = STORES_CATALOG.get(live.get("loja_atual", default_loja), "CPD")

            # 1. Enviar mensagem de chat (balão no mapa + mural)
            if acao == "chat":
                texto = str(body.get("texto") or "").strip()[:180]
                if texto:
                    live["balao_texto"] = texto
                    live["balao_expira"] = agora + 9.0
                    nova_msg = {
                        "id": f"msg-{int(agora * 1000)}",
                        "autor_id": tid,
                        "autor_nome": perfil["nome"],
                        "cargo": perfil["cargo"],
                        "loja": nome_loja,
                        "texto": texto,
                        "tipo": str(body.get("tipo") or "normal"),
                        "hora": _hora_str(),
                        "ts": agora,
                    }
                    persistente["chat"].append(nova_msg)
                    persistente["chat"] = persistente["chat"][-50:]
                    _salvar_persistente(persistente)
                return 200, _montar_payload_completo(persistente)

            # 2. Disparar alerta rápido para reunir equipe / pedir apoio entre lojas / café
            if acao == "alerta":
                tipo_alerta = str(body.get("tipo_alerta") or "reuniao")
                detalhe = str(body.get("detalhe") or "").strip()[:140]

                if tipo_alerta == "reuniao":
                    titulo = f"📢 {perfil['nome']} chamou para alinhamento na Sala de Reunião!"
                    texto_padrao = detalhe or "Pessoal, venham para a Sala de Reunião no mapa para alinharmos rápido!"
                elif tipo_alerta == "cafe":
                    titulo = f"☕ {perfil['nome']} está no Refeitório para um café!"
                    texto_padrao = detalhe or "Alguém em pausa para um café e resenha rápida no Refeitório?"
                    perfil["cafes_hoje"] = perfil.get("cafes_hoje", 0) + 1
                    perfil["xp"] = perfil.get("xp", 100) + 15
                elif tipo_alerta == "sos_loja":
                    titulo = f"🆘 Apoio solicitado por {perfil['nome']} na loja {nome_loja}!"
                    texto_padrao = detalhe or f"Preciso de uma mão remota aqui na unidade {nome_loja}!"
                else:
                    titulo = f"🔔 Aviso de {perfil['nome']} ({nome_loja})"
                    texto_padrao = detalhe or "Confira o mapa do escritório virtual."

                live["balao_texto"] = texto_padrao[:90]
                live["balao_expira"] = agora + 12.0

                alerta_obj = {
                    "id": f"alerta-{int(agora * 1000)}",
                    "autor_id": tid,
                    "autor_nome": perfil["nome"],
                    "loja": nome_loja,
                    "tipo": tipo_alerta,
                    "titulo": titulo,
                    "texto": texto_padrao,
                    "hora": _hora_str(),
                    "ts": agora,
                }
                persistente["alertas"].append(alerta_obj)
                persistente["alertas"] = persistente["alertas"][-15:]
                persistente["chat"].append({
                    "id": f"msg-{int(agora * 1000)}",
                    "autor_id": tid,
                    "autor_nome": perfil["nome"],
                    "cargo": perfil["cargo"],
                    "loja": nome_loja,
                    "texto": f"{titulo} — {texto_padrao}",
                    "tipo": "alerta",
                    "hora": _hora_str(),
                    "ts": agora,
                })
                _salvar_persistente(persistente)
                return 200, _montar_payload_completo(persistente)

            # 3. Completar missão diária de gamificação da jornada
            if acao == "missao":
                missao_id = str(body.get("missao_id") or "")
                xp_ganho = int(body.get("xp") or 25)
                titulo_missao = str(body.get("titulo") or "Missão concluída")[:80]
                missoes_dia = perfil.setdefault("missoes_dia", {})
                if not missoes_dia.get(missao_id):
                    missoes_dia[missao_id] = _hora_str()
                    perfil["xp"] = perfil.get("xp", 100) + max(5, min(150, xp_ganho))
                    if missao_id == "apoio_colega":
                        perfil["apoios_dados"] = perfil.get("apoios_dados", 0) + 1
                    live["balao_texto"] = f"✅ {titulo_missao} (+{xp_ganho} XP)"
                    live["balao_expira"] = agora + 7.0
                    persistente["chat"].append({
                        "id": f"msg-{int(agora * 1000)}",
                        "autor_id": tid,
                        "autor_nome": perfil["nome"],
                        "cargo": perfil["cargo"],
                        "loja": nome_loja,
                        "texto": f"Concluiu: {titulo_missao} (+{xp_ganho} XP)",
                        "tipo": "conquista",
                        "hora": _hora_str(),
                        "ts": agora,
                    })
                    _salvar_persistente(persistente)
                return 200, _montar_payload_completo(persistente)

            # 4. Atualizar pauta compartilhada da Sala de Reunião ou status de uma Loja
            if acao == "atualizar_quadro":
                if "pauta_reuniao" in body:
                    persistente["pauta_reuniao"] = str(body["pauta_reuniao"])[:1200]
                if "loja_id" in body and "nota_loja" in body:
                    lid = str(body["loja_id"])
                    if lid in STORES_CATALOG:
                        persistente["notas_lojas"][lid] = str(body["nota_loja"])[:300]
                _salvar_persistente(persistente)
                return 200, _montar_payload_completo(persistente)

            return 400, {"ok": False, "erro": "Ação desconhecida no CPD Office."}

    return 404, {"ok": False, "erro": "Rota não encontrada no módulo CPD Office."}
