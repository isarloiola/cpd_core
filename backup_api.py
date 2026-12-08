#!/usr/bin/env python3
"""
Módulo de Gerenciamento de Backups do CPD Core.
===============================================
Expõe endpoints REST seguros para consultar o status do HD de backup,
listar/inspecionar snapshots, executar rotinas via `scripts/backup_projetos.py`,
simular restaurações e gerenciar o agendamento `cron`.

Rotas atendidas (delegadas pelo server.py):
- GET  /api/backups/overview
- GET  /api/backups/job
- GET  /api/backups/snapshot/<tier>/<nome>
- POST /api/backups/executar
- POST /api/backups/agendamento
- POST /api/backups/remover-manual
"""
from __future__ import annotations

import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
from typing import Any
import urllib.parse
import uuid

BASE_DIR = Path(__file__).resolve().parent
PROJETOS_ROOT = Path(os.environ.get("CPD_CORE_PROJETOS_DIR", str(BASE_DIR.parent.parent)))
BACKUP_SCRIPT = Path(
    os.environ.get("CPD_CORE_BACKUP_SCRIPT", str(PROJETOS_ROOT / "scripts" / "backup_projetos.py"))
)
BACKUP_MOUNT = Path(os.environ.get("CPD_CORE_BACKUP_MOUNT", "/mnt/backup"))
BACKUP_ROOT = Path(os.environ.get("CPD_CORE_BACKUP_ROOT", str(BACKUP_MOUNT / "projetos")))
SNAPSHOTS_DIR = BACKUP_ROOT / "snapshots"
LEGADO_DIR = BACKUP_ROOT / "legado-local"
LOCAL_LOG = Path(os.environ.get("CPD_CORE_BACKUP_LOG", str(PROJETOS_ROOT / "logs" / "backup.log")))
REMOTE_LOG = BACKUP_ROOT / "logs" / "backup.log"
CRON_LOG = PROJETOS_ROOT / "logs" / "backup_cron.log"

TIERS = ("diario", "semanal", "mensal", "intradia", "manual")
RETENCAO: dict[str, int | None] = {
    "diario": 14,
    "semanal": 8,
    "mensal": 12,
    "intradia": 21,
    "manual": None,
}
ACOES_PERMITIDAS: dict[str, list[str]] = {
    "completo": ["--tipo", "completo"],
    "bancos": ["--tipo", "bancos"],
    "manual": ["--tipo", "manual"],
    "verificar": ["--verificar"],
    "simular_restauracao": ["--simular-restauracao"],
}
_SNAP_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
_CRON_COMMENT_PREFIX = "# Backup automatico das aplicacoes"

_JOB_LOCK = threading.Lock()
_CRON_LOCK = threading.Lock()
_JOB_STATE: dict[str, Any] = {
    "id": None,
    "executando": False,
    "acao": None,
    "nota": None,
    "iniciado_em": None,
    "finalizado_em": None,
    "duracao_segundos": None,
    "returncode": None,
    "status": "ocioso",
    "saida_linhas": [],
}


def _agora_iso() -> str:
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def _copiar_job_state() -> dict[str, Any]:
    with _JOB_LOCK:
        return {
            **{k: v for k, v in _JOB_STATE.items() if k != "saida_linhas"},
            "saida_linhas": list(_JOB_STATE["saida_linhas"]),
        }


def _hd_montado() -> bool:
    try:
        if not BACKUP_MOUNT.exists() or not os.path.ismount(BACKUP_MOUNT):
            return False
        return os.stat(BACKUP_MOUNT).st_dev != os.stat("/").st_dev
    except OSError:
        return False


def _obter_info_disco() -> dict[str, Any]:
    montado = _hd_montado()
    if not montado:
        return {
            "montado": False,
            "mount_point": str(BACKUP_MOUNT),
            "total_gb": 0.0,
            "used_gb": 0.0,
            "free_gb": 0.0,
            "used_pct": 0.0,
            "nivel_alerta": "desmontado",
        }

    du = shutil.disk_usage(BACKUP_MOUNT)
    total_gb = round(du.total / (1024 ** 3), 2)
    used_gb = round(du.used / (1024 ** 3), 2)
    free_gb = round(du.free / (1024 ** 3), 2)
    used_pct = round((du.used / max(1, du.total)) * 100.0, 2)
    if used_pct >= 95.0 or free_gb < 5.0:
        nivel = "critico"
    elif used_pct >= 85.0:
        nivel = "aviso"
    else:
        nivel = "ok"

    return {
        "montado": True,
        "mount_point": str(BACKUP_MOUNT),
        "total_gb": total_gb,
        "used_gb": used_gb,
        "free_gb": free_gb,
        "used_pct": used_pct,
        "nivel_alerta": nivel,
    }


def _tamanho_diretorio(path: Path) -> int:
    total = 0
    if not path.is_dir():
        return 0
    for root, _, filenames in os.walk(path):
        for fname in filenames:
            try:
                total += (Path(root) / fname).stat().st_size
            except OSError:
                pass
    return total


def _ler_json_seguro(path: Path) -> dict[str, Any] | None:
    try:
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
    except Exception:
        pass
    return None


def _calcular_idade_horas(ts_str: str | None) -> float | None:
    if not ts_str:
        return None
    try:
        dt = datetime.datetime.fromisoformat(ts_str)
        now = datetime.datetime.now(dt.tzinfo) if dt.tzinfo else datetime.datetime.now()
        return round((now - dt).total_seconds() / 3600.0, 2)
    except Exception:
        return None


def _resumo_link_snapshot(link_name: str) -> dict[str, Any] | None:
    lp = BACKUP_ROOT / link_name
    if not lp.exists():
        return None
    try:
        snap_dir = lp.resolve()
        manifest = _ler_json_seguro(snap_dir / "manifest.json")
        if not manifest:
            return None
        arquivo = manifest.get("arquivo") or {}
        ts = manifest.get("timestamp")
        return {
            "nome": snap_dir.name,
            "tier": manifest.get("tier") or snap_dir.parent.name,
            "timestamp": ts,
            "idade_horas": _calcular_idade_horas(ts),
            "tamanho_bytes": _tamanho_diretorio(snap_dir),
            "arquivo_bytes": int(arquivo.get("size_bytes") or 0),
            "bancos_count": len(manifest.get("bancos") or []),
            "status": manifest.get("status", "OK"),
            "duracao_segundos": manifest.get("duracao_segundos"),
        }
    except Exception:
        return None


def _listar_snapshots() -> tuple[list[dict[str, Any]], dict[str, int]]:
    contagens: dict[str, int] = {t: 0 for t in TIERS}
    itens: list[dict[str, Any]] = []
    if not SNAPSHOTS_DIR.is_dir():
        return itens, {**contagens, "total": 0}

    ultimo_comp_path = (BACKUP_ROOT / "ultimo_completo").resolve() if (BACKUP_ROOT / "ultimo_completo").exists() else None
    ultimo_bancos_path = (BACKUP_ROOT / "ultimo_bancos").resolve() if (BACKUP_ROOT / "ultimo_bancos").exists() else None

    for tier in TIERS:
        tier_dir = SNAPSHOTS_DIR / tier
        if not tier_dir.is_dir():
            continue
        for entry in sorted(tier_dir.iterdir(), key=lambda p: p.name):
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            manifest = _ler_json_seguro(entry / "manifest.json")
            if not manifest or not (entry / "SHA256SUMS").is_file():
                continue
            contagens[tier] += 1
            resolved = entry.resolve()
            arquivo = manifest.get("arquivo") or {}
            bancos_raw = manifest.get("bancos") or []
            bancos_resumo = [
                {
                    "relpath": b.get("relpath"),
                    "size_bytes": int(b.get("size_bytes") or 0),
                    "integrity_check": b.get("integrity_check", "ok"),
                }
                for b in bancos_raw
            ]
            itens.append({
                "id": f"{tier}/{entry.name}",
                "tier": tier,
                "nome": entry.name,
                "timestamp": manifest.get("timestamp"),
                "tipo": manifest.get("tipo"),
                "status": manifest.get("status", "OK"),
                "nota": manifest.get("nota"),
                "duracao_segundos": manifest.get("duracao_segundos"),
                "tamanho_bytes": _tamanho_diretorio(entry),
                "arquivo_nome": arquivo.get("nome"),
                "arquivo_bytes": int(arquivo.get("size_bytes") or 0),
                "bancos_count": len(bancos_resumo),
                "bancos": bancos_resumo,
                "apps_count": len(manifest.get("apps") or []),
                "promovido_de": manifest.get("promovido_de"),
                "eh_ultimo_completo": bool(ultimo_comp_path and resolved == ultimo_comp_path),
                "eh_ultimo_bancos": bool(ultimo_bancos_path and resolved == ultimo_bancos_path),
                "pode_remover": tier == "manual",
            })

    itens.sort(key=lambda item: (item.get("timestamp") or "", item["nome"]), reverse=True)
    contagens["total"] = sum(contagens.values())
    return itens, contagens


def _info_legado() -> dict[str, Any]:
    if not LEGADO_DIR.is_dir():
        return {"existe": False, "arquivos_count": 0, "tamanho_bytes": 0}
    arquivos = 0
    tamanho = 0
    for root, _, filenames in os.walk(LEGADO_DIR):
        for fname in filenames:
            try:
                tamanho += (Path(root) / fname).stat().st_size
                arquivos += 1
            except OSError:
                pass
    return {"existe": True, "arquivos_count": arquivos, "tamanho_bytes": tamanho}


def _ler_logs_recentes(limite: int = 50) -> list[str]:
    alvo = REMOTE_LOG if (_hd_montado() and REMOTE_LOG.is_file()) else LOCAL_LOG
    if not alvo.is_file():
        return []
    try:
        linhas = [ln for ln in alvo.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
        return linhas[-limite:]
    except Exception:
        return []


def _registrar_log(nivel: str, mensagem: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    linha = f"[{ts}] [{nivel}] [CPD-Core] {mensagem}\n"
    alvos = [LOCAL_LOG]
    if _hd_montado():
        alvos.append(REMOTE_LOG)
    for path in alvos:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with open(path, "a", encoding="utf-8") as fh:
                fh.write(linha)
        except Exception:
            pass


def _parse_int_estrito(val: Any, minimo: int, maximo: int) -> int | None:
    if isinstance(val, bool) or not isinstance(val, int):
        return None
    if minimo <= val <= maximo:
        return val
    return None


def _ler_crontab_linhas() -> list[str]:
    proc = subprocess.run(["crontab", "-l"], capture_output=True, text=True)
    if proc.returncode != 0:
        return []
    return proc.stdout.splitlines()


def _ler_agendamento_cron() -> dict[str, Any]:
    diario: dict[str, Any] = {
        "ativo": False,
        "hora": 2,
        "minuto": 30,
        "expressao": "30 2 * * *",
    }
    intradia: dict[str, Any] = {
        "ativo": False,
        "horas": [12, 18],
        "minuto": 30,
        "dias": "1-6",
        "expressao": "30 12,18 * * 1-6",
    }
    verificacao: dict[str, Any] = {
        "ativo": False,
        "dia_semana": 0,
        "hora": 4,
        "minuto": 30,
        "expressao": "30 4 * * 0",
    }
    linhas_raw: list[str] = []

    for raw in _ler_crontab_linhas():
        line = raw.strip()
        if not line or line.startswith("#") or "backup_projetos.py" not in line:
            continue
        linhas_raw.append(line)
        parts = line.split(None, 5)
        if len(parts) < 6:
            continue
        m_field, h_field, _, _, dow_field, cmd_field = parts
        expr = " ".join(parts[:5])

        if "--tipo completo" in cmd_field:
            try:
                diario = {
                    "ativo": True,
                    "hora": int(h_field),
                    "minuto": int(m_field),
                    "expressao": expr,
                }
            except ValueError:
                diario["ativo"] = True
                diario["expressao"] = expr
        elif "--tipo bancos" in cmd_field:
            try:
                horas_list = sorted({int(x) for x in h_field.split(",") if x.strip()})
                intradia = {
                    "ativo": True,
                    "horas": horas_list or [12, 18],
                    "minuto": int(m_field),
                    "dias": dow_field if dow_field in ("1-6", "1-5", "*") else "1-6",
                    "expressao": expr,
                }
            except ValueError:
                intradia["ativo"] = True
                intradia["expressao"] = expr
        elif "--verificar" in cmd_field:
            try:
                dow = int(dow_field)
                if dow == 7:
                    dow = 0
                verificacao = {
                    "ativo": True,
                    "dia_semana": dow if 0 <= dow <= 6 else 0,
                    "hora": int(h_field),
                    "minuto": int(m_field),
                    "expressao": expr,
                }
            except ValueError:
                verificacao["ativo"] = True
                verificacao["expressao"] = expr

    return {
        "diario": diario,
        "intradia": intradia,
        "verificacao": verificacao,
        "linhas_raw": linhas_raw,
    }


def _sanitizar_nota(nota: Any) -> str:
    if not nota:
        return ""
    return re.sub(r"[^a-zA-Z0-9_-]+", "_", str(nota)).strip("_")[:40]


def _executar_job_background(job_id: str, acao: str, nota: str, cli_args: list[str]) -> None:
    inicio = time.monotonic()
    try:
        proc = subprocess.run(
            [sys.executable, str(BACKUP_SCRIPT), *cli_args],
            capture_output=True,
            text=True,
            timeout=600,
        )
        combinado = "\n".join(p for p in (proc.stdout, proc.stderr) if p).splitlines()
        linhas = [ln for ln in combinado if ln.strip()][-60:]
        rc = proc.returncode
        status = "ok" if rc == 0 else "erro"
    except subprocess.TimeoutExpired:
        linhas = ["[ERRO] Execução excedeu o limite de 600 segundos."]
        rc = -1
        status = "erro"
    except Exception as exc:
        linhas = [f"[ERRO] Falha ao executar script de backup: {exc}"]
        rc = -1
        status = "erro"

    duracao = round(time.monotonic() - inicio, 2)
    with _JOB_LOCK:
        if _JOB_STATE["id"] == job_id:
            _JOB_STATE.update({
                "executando": False,
                "finalizado_em": _agora_iso(),
                "duracao_segundos": duracao,
                "returncode": rc,
                "status": status,
                "saida_linhas": linhas,
            })


def _handle_overview() -> tuple[int, dict[str, Any]]:
    disco = _obter_info_disco()
    if disco["montado"]:
        snapshots, contagens = _listar_snapshots()
        ultimo_completo = _resumo_link_snapshot("ultimo_completo")
        ultimo_bancos = _resumo_link_snapshot("ultimo_bancos")
        ultimo_status = _ler_json_seguro(BACKUP_ROOT / "ultimo_status.json")
        legado = _info_legado()
    else:
        snapshots = []
        contagens = {**{t: 0 for t in TIERS}, "total": 0}
        ultimo_completo = None
        ultimo_bancos = None
        ultimo_status = None
        legado = {"existe": False, "arquivos_count": 0, "tamanho_bytes": 0}

    return 200, {
        "ok": True,
        "disponivel": BACKUP_SCRIPT.is_file(),
        "disco": disco,
        "resumo": {
            "ultimo_completo": ultimo_completo,
            "ultimo_bancos": ultimo_bancos,
            "ultimo_status": ultimo_status,
            "legado": legado,
            "contagens": contagens,
            "retencao": RETENCAO,
        },
        "snapshots": snapshots,
        "agendamento": _ler_agendamento_cron(),
        "tarefa_atual": _copiar_job_state(),
        "logs_recentes": _ler_logs_recentes(50),
    }


def _handle_snapshot_detalhe(rota: str) -> tuple[int, dict[str, Any]]:
    prefixo = "/api/backups/snapshot/"
    resto = rota[len(prefixo):].strip("/")
    partes_raw = resto.split("/")
    if len(partes_raw) != 2:
        return 400, {"ok": False, "erro": "Caminho de snapshot inválido."}

    tier = urllib.parse.unquote(partes_raw[0])
    nome = urllib.parse.unquote(partes_raw[1])
    if tier not in TIERS or not _SNAP_NAME_RE.fullmatch(nome) or nome in (".", ".."):
        return 400, {"ok": False, "erro": "Identificador de snapshot inválido."}

    if not _hd_montado():
        return 503, {"ok": False, "erro": "HD de backup não está montado."}

    tier_dir = (SNAPSHOTS_DIR / tier).resolve()
    snap_dir = (tier_dir / nome).resolve()
    if snap_dir.parent != tier_dir or not snap_dir.is_dir():
        return 404, {"ok": False, "erro": "Snapshot não encontrado."}

    manifest = _ler_json_seguro(snap_dir / "manifest.json")
    if not manifest:
        return 404, {"ok": False, "erro": "Manifesto do snapshot ausente ou inválido."}

    bancos_limpos = []
    bancos_comandos = []
    for b in manifest.get("bancos") or []:
        rel = str(b.get("relpath") or "")
        sha = str(b.get("sha256") or "")
        bancos_limpos.append({
            "relpath": rel,
            "size_bytes": int(b.get("size_bytes") or 0),
            "integrity_check": b.get("integrity_check", "ok"),
            "sha256_curto": sha[:16] if sha else "",
        })
        if rel:
            bancos_comandos.append({
                "relpath": rel,
                "comando": (
                    f"rm -f '{PROJETOS_ROOT / rel}-wal' '{PROJETOS_ROOT / rel}-shm' '{PROJETOS_ROOT / rel}-journal' && "
                    f"cp -a '{snap_dir / 'databases' / rel}' '{PROJETOS_ROOT / rel}'"
                ),
            })

    arq = manifest.get("arquivo") or {}
    arq_sha = str(arq.get("sha256") or "")
    manifest_sanitizado = {
        "timestamp": manifest.get("timestamp"),
        "snapshot": manifest.get("snapshot", nome),
        "tipo": manifest.get("tipo"),
        "tier": tier,
        "nota": manifest.get("nota"),
        "hostname": manifest.get("hostname"),
        "python_version": manifest.get("python_version"),
        "status": manifest.get("status", "OK"),
        "duracao_segundos": manifest.get("duracao_segundos"),
        "promovido_de": manifest.get("promovido_de"),
        "apps": manifest.get("apps") or [],
        "bancos": bancos_limpos,
        "arquivo": {
            "nome": arq.get("nome"),
            "size_bytes": int(arq.get("size_bytes") or 0),
            "sha256_curto": arq_sha[:16] if arq_sha else "",
        },
        "disco_backup": manifest.get("disco_backup") or {},
    }

    git_status_path = snap_dir / "git_status.txt"
    git_status = ""
    if git_status_path.is_file():
        git_status = git_status_path.read_text(encoding="utf-8", errors="replace")[:8192]

    sha_file = snap_dir / "SHA256SUMS"
    sha256_count = 0
    if sha_file.is_file():
        sha256_count = sum(1 for ln in sha_file.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip())

    return 200, {
        "ok": True,
        "tier": tier,
        "nome": nome,
        "tamanho_bytes": _tamanho_diretorio(snap_dir),
        "sha256_count": sha256_count,
        "pode_remover": tier == "manual",
        "manifest": manifest_sanitizado,
        "git_status": git_status,
        "comandos": {
            "inspecao_tmp": f"python3 {BACKUP_SCRIPT} --restaurar {tier}/{nome} --destino /tmp/restore_inspecao",
            "restauracao_completa": (
                f"python3 {BACKUP_SCRIPT} --restaurar {tier}/{nome} "
                f"--destino {PROJETOS_ROOT} --confirmar-sobrescrita"
            ),
            "bancos_comandos": bancos_comandos,
        },
    }


def _handle_executar(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    acao = str(body.get("acao") or "").strip()
    if acao not in ACOES_PERMITIDAS:
        return 400, {"ok": False, "erro": "Ação de backup inválida."}

    if not BACKUP_SCRIPT.is_file():
        return 503, {"ok": False, "erro": "Script de backup não encontrado no servidor."}
    if not _hd_montado():
        return 503, {"ok": False, "erro": "HD de backup não está montado no momento."}

    nota = _sanitizar_nota(body.get("nota"))
    cli_args = list(ACOES_PERMITIDAS[acao])
    if acao == "manual" and nota:
        cli_args.extend(["--nota", nota])

    with _JOB_LOCK:
        if _JOB_STATE["executando"]:
            return 409, {
                "ok": False,
                "erro": f"Já existe uma tarefa em andamento ({_JOB_STATE['acao']}). Aguarde concluir.",
                "job": {
                    **{k: v for k, v in _JOB_STATE.items() if k != "saida_linhas"},
                    "saida_linhas": list(_JOB_STATE["saida_linhas"]),
                },
            }
        job_id = uuid.uuid4().hex[:12]
        _JOB_STATE.update({
            "id": job_id,
            "executando": True,
            "acao": acao,
            "nota": nota or None,
            "iniciado_em": _agora_iso(),
            "finalizado_em": None,
            "duracao_segundos": None,
            "returncode": None,
            "status": "executando",
            "saida_linhas": [f"Iniciando '{acao}'..."],
        })
        job_copy = {
            **{k: v for k, v in _JOB_STATE.items() if k != "saida_linhas"},
            "saida_linhas": list(_JOB_STATE["saida_linhas"]),
        }

    th = threading.Thread(
        target=_executar_job_background,
        args=(job_id, acao, nota, cli_args),
        daemon=True,
    )
    th.start()
    return 202, {"ok": True, "job": job_copy}


def _handle_agendamento(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    diario = body.get("diario")
    intradia = body.get("intradia")
    verificacao = body.get("verificacao")

    if not isinstance(diario, dict) or not isinstance(intradia, dict) or not isinstance(verificacao, dict):
        return 400, {"ok": False, "erro": "Estrutura de agendamento inválida."}

    if not isinstance(diario.get("ativo"), bool):
        return 400, {"ok": False, "erro": "Campo diario.ativo deve ser booleano."}
    d_hora = _parse_int_estrito(diario.get("hora"), 0, 23)
    d_min = _parse_int_estrito(diario.get("minuto"), 0, 59)
    if d_hora is None or d_min is None:
        return 400, {"ok": False, "erro": "Horário do backup diário inválido (hora 0-23, minuto 0-59)."}

    if not isinstance(intradia.get("ativo"), bool):
        return 400, {"ok": False, "erro": "Campo intradia.ativo deve ser booleano."}
    raw_horas = intradia.get("horas")
    if not isinstance(raw_horas, list) or not (1 <= len(raw_horas) <= 4):
        return 400, {"ok": False, "erro": "Informe de 1 a 4 horários (horas 0-23) para o backup intradia."}
    horas_validas: list[int] = []
    for h in raw_horas:
        hv = _parse_int_estrito(h, 0, 23)
        if hv is None:
            return 400, {"ok": False, "erro": "Hora inválida na lista intradia (use valores 0-23)."}
        if hv not in horas_validas:
            horas_validas.append(hv)
    horas_validas.sort()

    i_min = _parse_int_estrito(intradia.get("minuto"), 0, 59)
    i_dias = intradia.get("dias")
    if i_min is None or i_dias not in ("1-6", "1-5", "*"):
        return 400, {"ok": False, "erro": "Minuto ou dias da semana inválidos para o backup intradia."}

    if not isinstance(verificacao.get("ativo"), bool):
        return 400, {"ok": False, "erro": "Campo verificacao.ativo deve ser booleano."}
    v_dow = _parse_int_estrito(verificacao.get("dia_semana"), 0, 6)
    v_hora = _parse_int_estrito(verificacao.get("hora"), 0, 23)
    v_min = _parse_int_estrito(verificacao.get("minuto"), 0, 59)
    if v_dow is None or v_hora is None or v_min is None:
        return 400, {"ok": False, "erro": "Parâmetros inválidos para a auditoria semanal."}

    py_bin = "/usr/bin/python3" if os.path.exists("/usr/bin/python3") else sys.executable
    novas_linhas: list[str] = []
    if diario["ativo"]:
        novas_linhas.append(
            f"{d_min} {d_hora} * * * {py_bin} {BACKUP_SCRIPT} --tipo completo --cron >>{CRON_LOG} 2>&1"
        )
    if intradia["ativo"]:
        horas_expr = ",".join(str(h) for h in horas_validas)
        novas_linhas.append(
            f"{i_min} {horas_expr} * * {i_dias} {py_bin} {BACKUP_SCRIPT} --tipo bancos --cron >>{CRON_LOG} 2>&1"
        )
    if verificacao["ativo"]:
        novas_linhas.append(
            f"{v_min} {v_hora} * * {v_dow} {py_bin} {BACKUP_SCRIPT} --verificar --cron >>{CRON_LOG} 2>&1"
        )

    with _CRON_LOCK:
        existentes = _ler_crontab_linhas()
        preservadas = [
            ln
            for ln in existentes
            if "backup_projetos.py" not in ln and not ln.strip().startswith(_CRON_COMMENT_PREFIX)
        ]
        while preservadas and not preservadas[-1].strip():
            preservadas.pop()

        if novas_linhas:
            comentario = f"{_CRON_COMMENT_PREFIX} ({PROJETOS_ROOT} -> {BACKUP_ROOT})"
            if preservadas:
                preservadas.append("")
            preservadas.append(comentario)
            preservadas.extend(novas_linhas)

        payload = ("\n".join(preservadas) + "\n") if preservadas else ""
        try:
            subprocess.run(["crontab", "-"], input=payload, text=True, check=True, capture_output=True)
        except subprocess.CalledProcessError as exc:
            return 500, {"ok": False, "erro": f"Falha ao atualizar o crontab: {exc.stderr.strip()}"}

    _registrar_log("INFO", "Agendamento cron atualizado via interface web.")
    return 200, {"ok": True, "agendamento": _ler_agendamento_cron()}


def _handle_remover_manual(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    with _JOB_LOCK:
        if _JOB_STATE["executando"]:
            return 409, {"ok": False, "erro": "Aguarde a tarefa em andamento finalizar antes de remover."}

    if body.get("confirmar") is not True:
        return 400, {"ok": False, "erro": "Confirmação explícita obrigatória para remover snapshot."}

    nome = str(body.get("nome") or "").strip()
    if not _SNAP_NAME_RE.fullmatch(nome) or nome in (".", ".."):
        return 400, {"ok": False, "erro": "Nome de snapshot manual inválido."}

    if not _hd_montado():
        return 503, {"ok": False, "erro": "HD de backup não está montado."}

    manual_dir = (SNAPSHOTS_DIR / "manual").resolve()
    target = (manual_dir / nome).resolve()
    if target.parent != manual_dir or not target.is_dir() or not (target / "manifest.json").is_file():
        return 404, {"ok": False, "erro": "Snapshot manual não encontrado."}

    shutil.rmtree(target)
    _registrar_log("INFO", f"Snapshot manual removido pela interface: {nome}")

    status_file = BACKUP_ROOT / "ultimo_status.json"
    status_atual = _ler_json_seguro(status_file)
    if status_atual is not None:
        _, contagens = _listar_snapshots()
        status_atual["atualizado_em"] = _agora_iso()
        status_atual["contagens_por_tier"] = {t: contagens[t] for t in TIERS}
        status_atual["disco_backup"] = {
            k: v for k, v in _obter_info_disco().items() if k in ("total_gb", "used_gb", "free_gb", "used_pct")
        }
        tmp_status = status_file.parent / f".tmp_ultimo_status_{os.getpid()}.json"
        tmp_status.write_text(json.dumps(status_atual, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.chmod(tmp_status, 0o640)
        os.replace(tmp_status, status_file)

    return 200, {"ok": True, "removido": nome}


def handle_get(rota: str) -> tuple[int, dict[str, Any]]:
    if rota == "/api/backups/overview":
        return _handle_overview()
    if rota == "/api/backups/job":
        return 200, {"ok": True, "job": _copiar_job_state()}
    if rota.startswith("/api/backups/snapshot/"):
        return _handle_snapshot_detalhe(rota)
    return 404, {"ok": False, "erro": "Endpoint de backups não encontrado."}


def handle_post(rota: str, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if rota == "/api/backups/executar":
        return _handle_executar(body)
    if rota == "/api/backups/agendamento":
        return _handle_agendamento(body)
    if rota == "/api/backups/remover-manual":
        return _handle_remover_manual(body)
    return 404, {"ok": False, "erro": "Endpoint de backups não encontrado."}
