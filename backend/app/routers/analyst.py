"""
Router do Dashboard do Analista — Gestora Smart
Visão operacional: agenda semanal, alertas, projeção de recebimentos.
"""
import asyncio
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Body
from sqlalchemy.orm import Session
from sqlalchemy import func, and_, text
from pydantic import BaseModel
from typing import Optional
from datetime import date, timedelta, datetime
import io

from app.database import get_db, SessionLocal
from app.models import (
    BillingCycle, BillingClientSummary, BillingAdjustment,
    BillingStatus, User
)
from app.models.extra import PaymentRecord, ItauBoleto
from app.routers.auth import get_current_user
from app.services.asaas_sync import SYNC_INTERVAL as _ASAAS_SYNC_INTERVAL_SECONDS
from app.utils.business_days import effective_due_date, is_overdue, is_overdue_iso, effective_due_date_sql

# Rótulo real do intervalo de sync (era hardcoded "20" mas o valor de verdade
# em asaas_sync.py sempre foi 60*60 = 1h — corrigido 01/08/2026, junto com o
# fix de rate-limit/lock entre workers).
_asaas_sync_interval_minutes = _ASAAS_SYNC_INTERVAL_SECONDS // 60

router = APIRouter(prefix="/analyst", tags=["Dashboard Analista"])


_MESES_COMPETENCIA = ["", "JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO",
                      "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"]


def _descricao_itau(vencimento_orig) -> str | None:
    """Descrição dos boletos do Itaú (o relatório do Itaú não traz descrição): "[ Competência SETEMBRO ]".
    A competência é o mês do ciclo de faturamento = mês anterior ao vencimento do boleto
    (vencimento em outubro → competência setembro). Sem vencimento, não gera descrição."""
    try:
        d = vencimento_orig if isinstance(vencimento_orig, date) else date.fromisoformat(str(vencimento_orig)[:10])
    except Exception:
        return None
    mes = 12 if d.month == 1 else d.month - 1
    return f"[ Competência {_MESES_COMPETENCIA[mes]} ]"


# ─────────────────────────────────────────────
# SCHEMAS
# ─────────────────────────────────────────────

class PaymentCreate(BaseModel):
    cycle_id:       int
    id_smart:       str
    valor_recebido: float
    data_pagamento: date
    forma:          str   # PIX | boleto | deposito | negociacao
    observacao:     Optional[str] = None


class DueDateUpdate(BaseModel):
    cycle_id:   int
    id_smart:   str
    nova_data:  date
    motivo:     Optional[str] = None


# ─────────────────────────────────────────────
# UPLOAD PLANILHA ITAÚ
# ─────────────────────────────────────────────

@router.post("/itau/upload")
async def upload_itau_boletos(
    month: int = Query(..., ge=1, le=12),
    year:  int = Query(..., ge=2020),
    file:  UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Recebe a planilha xlsx do Itaú (relatório de consulta de boletos).
    Estrutura esperada: metadados nas linhas 1-5, cabeçalho na linha 7, dados a partir da linha 8.
    Colunas: Carteira | Pagador | CPF/CNPJ | Tipo | Nosso Número | Seu Número |
             Data Emissão | Data Vencimento | Data Pagamento | Data Baixa |
             Valor Título | Valor Pago | Status
    Faz upsert pelo campo Nosso Número (chave única).
    """
    import openpyxl

    content = await file.read()
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Arquivo inválido. Envie um .xlsx do relatório Itaú.")

    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))

    # Header esperado na linha 7 (índice 6)
    header_row = rows[6] if len(rows) > 6 else None
    if not header_row or "Pagador" not in str(header_row):
        raise HTTPException(status_code=400, detail="Formato não reconhecido. Verifique se é o relatório correto.")

    def _parse_date(v):
        if not v:
            return None
        if hasattr(v, 'date'):
            return v.date()
        try:
            from datetime import datetime as _dt
            return _dt.strptime(str(v).strip()[:10], "%d/%m/%Y").date()
        except Exception:
            try:
                return date.fromisoformat(str(v).strip()[:10])
            except Exception:
                return None

    # Detecta índice da coluna de descrição pelo cabeçalho (flexível)
    _DESC_NAMES = {
        'histórico', 'historico', 'descrição', 'descricao',
        'mensagem', 'instrução', 'instrucao', 'observação', 'observacao',
        'referência', 'referencia', 'identificação', 'identificacao',
        'especificação', 'especificacao', 'especificaçao',
        'instrução 1', 'instrucao 1', 'instrução1', 'instrucao1',
        'informação', 'informacao', 'informações', 'informacoes',
        'sacador', 'sacador/avalista', 'avalista',
        'campo livre', 'campol ivre',
    }
    _DESC_FRAGMENTS = ('descri', 'instru', 'histor', 'mensa', 'observ', 'ident', 'especif', 'inform')
    desc_col_idx = None
    header_names_detected = [str(c).strip() if c else '' for c in header_row]
    for col_idx, cell in enumerate(header_row):
        if not cell:
            continue
        normalized = str(cell).strip().lower()
        if normalized in _DESC_NAMES or any(normalized.startswith(f) for f in _DESC_FRAGMENTS):
            # ignora colunas fixas conhecidas (0-12)
            if col_idx > 12:
                desc_col_idx = col_idx
                break
            # aceita se for exatamente um dos nomes conhecidos mesmo em posição fixa
            if normalized in _DESC_NAMES:
                desc_col_idx = col_idx
                break

    upload_ref = f"{year}-{month:02d}"
    inseridos = 0
    atualizados = 0

    # Coleta nossos_numeros presentes no arquivo para remoção de registros obsoletos
    nossos_numeros_arquivo: set[str] = set()
    for row in rows[7:]:
        if not row or not row[0]:
            continue
        raw_num = row[4]
        try:
            f = float(raw_num)
            nn = str(int(f)) if f == int(f) else str(f)
        except (TypeError, ValueError):
            nn = str(raw_num).strip() if raw_num is not None else None
        if nn and nn not in ("None", "nan"):
            nossos_numeros_arquivo.add(nn)

    # Remove boletos do upload_ref que não estão mais no arquivo, limitando
    # ao mês de vencimento para não apagar boletos de outros meses que foram
    # incluídos acidentalmente em um arquivo multi-mês anterior.
    if nossos_numeros_arquivo:
        db.execute(
            text("""
                DELETE FROM itau_boletos
                WHERE upload_ref = :ref
                  AND EXTRACT(YEAR  FROM data_vencimento) = :year
                  AND EXTRACT(MONTH FROM data_vencimento) = :month
                  AND nosso_numero NOT IN :nums
            """),
            {"ref": upload_ref, "year": year, "month": month, "nums": tuple(nossos_numeros_arquivo)},
        )

    for row in rows[7:]:
        if not row or not row[0]:
            continue
        raw_num = row[4]
        # Normaliza nosso_numero: Excel pode enviar inteiros como float (288 → 288.0)
        # Se for numérico sem parte decimal relevante, converte para inteiro string ("288.0" → "288")
        try:
            f = float(raw_num)
            nosso_num = str(int(f)) if f == int(f) else str(f)
        except (TypeError, ValueError):
            nosso_num = str(raw_num).strip() if raw_num is not None else None
        if not nosso_num or nosso_num in ("None", "nan"):
            continue

        status_raw = str(row[12] or "").strip().lower()

        desc_val = None
        if desc_col_idx is not None and desc_col_idx < len(row):
            raw_desc = row[desc_col_idx]
            desc_val = str(raw_desc).strip() if raw_desc is not None else None
            if not desc_val:
                desc_val = None

        valores = {
            "nosso_numero":    nosso_num,
            "carteira":        str(row[0]).strip() if row[0] else None,
            "pagador":         str(row[1]).strip()[:300] if row[1] else None,
            "cpf_cnpj":        str(row[2]).strip()[:20] if row[2] else None,
            "tipo":            str(row[3]).strip()[:50] if row[3] else None,
            "seu_numero":      str(row[5]).strip()[:50] if row[5] else None,
            "data_emissao":    _parse_date(row[6]),
            "data_vencimento": _parse_date(row[7]),
            "data_pagamento":  _parse_date(row[8]),
            "data_baixa":      _parse_date(row[9]),
            "valor_titulo":    float(row[10]) if row[10] is not None else None,
            "valor_pago":      float(row[11]) if row[11] is not None else None,
            "status":          status_raw,
            "description":     desc_val,
            "upload_ref":      upload_ref,
        }

        # Upsert atômico: evita race condition do SELECT→INSERT
        result = db.execute(text("""
            INSERT INTO itau_boletos
                (nosso_numero, carteira, pagador, cpf_cnpj, tipo, seu_numero,
                 data_emissao, data_vencimento, data_pagamento, data_baixa,
                 valor_titulo, valor_pago, status, description, upload_ref, uploaded_at)
            VALUES
                (:nosso_numero, :carteira, :pagador, :cpf_cnpj, :tipo, :seu_numero,
                 :data_emissao, :data_vencimento, :data_pagamento, :data_baixa,
                 :valor_titulo, :valor_pago, :status, :description, :upload_ref, now())
            ON CONFLICT (nosso_numero) DO UPDATE SET
                carteira        = EXCLUDED.carteira,
                pagador         = EXCLUDED.pagador,
                cpf_cnpj        = EXCLUDED.cpf_cnpj,
                tipo            = EXCLUDED.tipo,
                seu_numero      = EXCLUDED.seu_numero,
                data_emissao    = EXCLUDED.data_emissao,
                data_vencimento = EXCLUDED.data_vencimento,
                data_pagamento  = EXCLUDED.data_pagamento,
                data_baixa      = EXCLUDED.data_baixa,
                valor_titulo    = EXCLUDED.valor_titulo,
                valor_pago      = EXCLUDED.valor_pago,
                status          = EXCLUDED.status,
                description     = EXCLUDED.description,
                upload_ref      = EXCLUDED.upload_ref,
                uploaded_at     = now()
            RETURNING (xmax = 0) AS inserted
        """), valores)
        row_result = result.fetchone()
        if row_result and row_result.inserted:
            inseridos += 1
        else:
            atualizados += 1

    db.commit()
    return {
        "ok": True,
        "inseridos": inseridos,
        "desc_col_detectada": header_names_detected[desc_col_idx] if desc_col_idx is not None else None,
        "cabecalhos": header_names_detected,
        "atualizados": atualizados,
        "upload_ref": upload_ref,
    }


@router.get("/itau/status")
def itau_upload_status(
    month: int = Query(..., ge=1, le=12),
    year:  int = Query(..., ge=2020),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    upload_ref = f"{year}-{month:02d}"
    count = db.query(func.count(ItauBoleto.id)).filter(ItauBoleto.upload_ref == upload_ref).scalar()
    return {"upload_ref": upload_ref, "registros": count}


# ─────────────────────────────────────────────
# AGENDA SEMANAL
# ─────────────────────────────────────────────

@router.get("/weekly-agenda")
def get_weekly_agenda(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Retorna a agenda da semana atual:
    - Boletos vencendo nos próximos 7 dias
    - Boletos já vencidos (em aberto)
    - Projeção de recebimentos por dia
    """
    hoje      = date.today()
    fim_semana = hoje + timedelta(days=7)

    # Último ciclo aprovado ou em revisão
    cycle = db.query(BillingCycle).filter(
        BillingCycle.status.in_([BillingStatus.REVISAO, BillingStatus.APROVADO])
    ).order_by(BillingCycle.year.desc(), BillingCycle.month.desc()).first()

    if not cycle:
        return {"vencendo_semana": [], "vencidos": [], "projecao_diaria": [], "totais": {}}

    summaries = db.query(BillingClientSummary).filter(
        BillingClientSummary.cycle_id == cycle.id
    ).all()

    # Separa por categoria
    vencendo = []
    vencidos  = []
    projecao  = {}   # {data: valor}

    for s in summaries:
        if not s.due_date:
            continue

        # Já pago via Asaas → ignora
        if s.boleto_status in ("RECEIVED", "CONFIRMED"):
            continue

        total = round(s.total_final or 0, 2)
        eff = effective_due_date(s.due_date)
        esta_vencido = eff < hoje
        item  = {
            "id_smart":      s.id_smart,
            "valor":         total,
            "due_date":      s.due_date.isoformat(),
            "boleto_status": s.boleto_status,
            "boleto_url":    s.boleto_url,
            "dias_atraso":   (hoje - eff).days if esta_vencido else 0,
        }

        if esta_vencido:
            vencidos.append(item)
        elif s.due_date <= fim_semana:
            vencendo.append(item)
            # Acumula projeção por dia
            d = s.due_date.isoformat()
            projecao[d] = round(projecao.get(d, 0) + total, 2)

    # Ordena vencidos por atraso (maior primeiro)
    vencidos.sort(key=lambda x: x["dias_atraso"], reverse=True)
    vencendo.sort(key=lambda x: x["due_date"])

    # Projeção diária como lista
    projecao_lista = [
        {"data": k, "valor": v, "qtd": sum(1 for s in summaries if s.due_date and s.due_date.isoformat() == k)}
        for k, v in sorted(projecao.items())
    ]

    return {
        "cycle_id":        cycle.id,
        "periodo":         f"{cycle.month:02d}/{cycle.year}",
        "vencendo_semana": vencendo,
        "vencidos":        vencidos,
        "projecao_diaria": projecao_lista,
        "totais": {
            "qtd_vencendo":      len(vencendo),
            "valor_vencendo":    round(sum(x["valor"] for x in vencendo), 2),
            "qtd_vencidos":      len(vencidos),
            "valor_vencidos":    round(sum(x["valor"] for x in vencidos), 2),
            "valor_semana":      round(sum(x["valor"] for x in projecao_lista), 2),
        }
    }


# ─────────────────────────────────────────────
# ALERTAS
# ─────────────────────────────────────────────

@router.get("/alerts")
def get_alerts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Alertas prioritários para o analista agir hoje."""
    hoje = date.today()

    cycle = db.query(BillingCycle).filter(
        BillingCycle.status.in_([BillingStatus.REVISAO, BillingStatus.APROVADO])
    ).order_by(BillingCycle.year.desc(), BillingCycle.month.desc()).first()

    alerts = []

    if cycle:
        summaries = db.query(BillingClientSummary).filter(
            BillingClientSummary.cycle_id == cycle.id
        ).all()

        # Boletos vencidos há mais de 5 dias
        vencidos_criticos = [
            s for s in summaries
            if s.due_date and effective_due_date(s.due_date) < (hoje - timedelta(days=5))
            and s.boleto_status not in ("RECEIVED", "CONFIRMED")
        ]
        if vencidos_criticos:
            alerts.append({
                "level":   "critical",
                "icon":    "AlertTriangle",
                "title":   f"{len(vencidos_criticos)} boletos vencidos há mais de 5 dias",
                "value":   f"R$ {sum(s.total_final or 0 for s in vencidos_criticos):,.2f}",
                "action":  "Ver vencidos",
                "link":    "/analitico/vencidos",
            })

        # Vencendo hoje
        vencendo_hoje = [
            s for s in summaries
            if s.due_date == hoje
            and s.boleto_status not in ("RECEIVED", "CONFIRMED")
        ]
        if vencendo_hoje:
            alerts.append({
                "level":   "warning",
                "icon":    "Clock",
                "title":   f"{len(vencendo_hoje)} boletos vencem hoje",
                "value":   f"R$ {sum(s.total_final or 0 for s in vencendo_hoje):,.2f}",
                "action":  "Ver agenda",
                "link":    "/analitico",
            })

        # Ajustes pendentes de aprovação
        adj_pendentes = db.query(BillingAdjustment).filter(
            BillingAdjustment.cycle_id == cycle.id,
            BillingAdjustment.requires_approval == True,
            BillingAdjustment.approved_at.is_(None),
        ).count()
        if adj_pendentes:
            alerts.append({
                "level":   "info",
                "icon":    "Edit",
                "title":   f"{adj_pendentes} ajustes aguardando aprovação",
                "value":   None,
                "action":  "Ver ajustes",
                "link":    f"/faturamento/{cycle.id}",
            })

    return {"alerts": alerts, "total": len(alerts)}


# ─────────────────────────────────────────────
# REGISTRAR PAGAMENTO MANUAL
# ─────────────────────────────────────────────

@router.post("/payments", status_code=201)
def register_payment(
    data: PaymentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra um pagamento recebido fora do Asaas."""
    summary = db.query(BillingClientSummary).filter(
        BillingClientSummary.cycle_id == data.cycle_id,
        BillingClientSummary.id_smart == data.id_smart,
    ).first()

    if not summary:
        raise HTTPException(status_code=404, detail="Cliente não encontrado no ciclo")

    payment = PaymentRecord(
        cycle_id=data.cycle_id,
        id_smart=data.id_smart,
        valor_fatura=summary.total_final or 0,
        valor_recebido=data.valor_recebido,
        data_pagamento=data.data_pagamento,
        forma=data.forma,
        observacao=data.observacao,
        created_by_id=current_user.id,
    )
    db.add(payment)

    # Atualiza status do boleto no summary
    if data.valor_recebido >= (summary.total_final or 0) * 0.99:
        summary.boleto_status = "RECEIVED"
    else:
        summary.boleto_status = "PARTIAL"

    db.commit()
    return {
        "message":  "Pagamento registrado",
        "id_smart": data.id_smart,
        "valor":    data.valor_recebido,
        "status":   summary.boleto_status,
    }


@router.get("/payments/{cycle_id}/{id_smart}")
def get_payments(
    cycle_id: int,
    id_smart: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Histórico de pagamentos de um cliente no ciclo."""
    payments = db.query(PaymentRecord).filter(
        PaymentRecord.cycle_id == cycle_id,
        PaymentRecord.id_smart == id_smart,
    ).order_by(PaymentRecord.data_pagamento.desc()).all()

    return [
        {
            "id":             p.id,
            "valor_fatura":   p.valor_fatura,
            "valor_recebido": p.valor_recebido,
            "data_pagamento": p.data_pagamento.isoformat(),
            "forma":          p.forma,
            "observacao":     p.observacao,
            "created_at":     p.created_at.isoformat(),
        }
        for p in payments
    ]


# ─────────────────────────────────────────────
# ATUALIZAR VENCIMENTO
# ─────────────────────────────────────────────

@router.put("/due-date")
def update_due_date(
    data: DueDateUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Atualiza a data de vencimento de um boleto no ciclo atual."""
    summary = db.query(BillingClientSummary).filter(
        BillingClientSummary.cycle_id == data.cycle_id,
        BillingClientSummary.id_smart == data.id_smart,
    ).first()

    if not summary:
        raise HTTPException(status_code=404, detail="Cliente não encontrado")

    data_anterior      = summary.due_date
    summary.due_date   = data.nova_data
    db.commit()

    return {
        "message":        "Vencimento atualizado",
        "data_anterior":  data_anterior.isoformat() if data_anterior else None,
        "nova_data":      data.nova_data.isoformat(),
    }


# ─────────────────────────────────────────────
# RESUMO OPERACIONAL — novo layout
# ─────────────────────────────────────────────

@router.get("/operational-summary")
async def get_operational_summary(
    month: Optional[int] = Query(None),
    year:  Optional[int] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Indicadores operacionais 100% Asaas — sem vínculo com ciclos de faturamento.
    KPIs, donut, forma×situação, comportamento de pagamento, aging,
    por semana e acumulado diário.
    """
    import calendar as cal_mod

    hoje = date.today()

    # ── Período selecionado (default = mês atual) ──────────────
    sel_year  = year  or hoje.year
    sel_month = month or hoje.month

    # ── Dropdown: meses com dados reais no banco ──────────────
    MONTHS_PT = ["", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
                 "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"]
    try:
        sync_months = db.execute(text("""
            SELECT DISTINCT year, month FROM (
                SELECT EXTRACT(YEAR  FROM due_date)::int AS year,
                       EXTRACT(MONTH FROM due_date)::int AS month
                FROM asaas_payments_sync WHERE due_date IS NOT NULL
                UNION
                SELECT EXTRACT(YEAR  FROM data_vencimento)::int,
                       EXTRACT(MONTH FROM data_vencimento)::int
                FROM itau_boletos WHERE data_vencimento IS NOT NULL
            ) sub
            ORDER BY 1 DESC, 2 DESC
        """)).fetchall()
        available_cycles = [
            {"id": None, "month": r.month, "year": r.year,
             "label": f"{MONTHS_PT[r.month]} {r.year}"}
            for r in sync_months
        ]
        available_cycles.reverse()
    except Exception:
        available_cycles = []
        y, m = hoje.year, hoje.month
        for _ in range(12):
            available_cycles.append({"id": None, "month": m, "year": y,
                                      "label": f"{MONTHS_PT[m]} {y}"})
            m -= 1
            if m == 0:
                m = 12
                y -= 1
        available_cycles.reverse()

    # ── Busca dados do sync local (banco) ─────────────────────
    try:
        from app.database import SessionLocal
        _db2 = SessionLocal()
        try:
            rows = _db2.execute(text("""
                SELECT asaas_id, customer_id, customer_name, customer_cpf_cnpj,
                       value, value_original, net_value, due_date, payment_date, credit_date,
                       status, billing_type, description, external_reference
                FROM asaas_payments_sync
                WHERE EXTRACT(YEAR  FROM due_date) = :y
                  AND EXTRACT(MONTH FROM due_date) = :m
            """), {"y": sel_year, "m": sel_month}).fetchall()
        finally:
            _db2.close()

        def _row_to_dict(r):
            return {
                "id":                r.asaas_id,
                "customer":          r.customer_id,
                "name":              r.customer_name,
                "cpfCnpj":           r.customer_cpf_cnpj,
                "value":             r.value or 0,
                "originalValue":     r.value_original,
                "netValue":          r.net_value,
                "dueDate":           r.due_date.isoformat() if r.due_date else None,
                "paymentDate":       r.payment_date.isoformat() if r.payment_date else None,
                "creditDate":        r.credit_date.isoformat() if r.credit_date else None,
                "status":            r.status,
                "billingType":       r.billing_type,
                "description":       r.description,
                "externalReference": r.external_reference,
            }

        payments = [_row_to_dict(r) for r in rows]
    except Exception as _e:
        print(f"⚠️  operational-summary DB read: {_e}")
        payments = []

    # ── Carrega boletos Itaú do mês selecionado ───────────────
    # Filtra só por data_vencimento — upload_ref NÃO serve pra isso: é a chave
    # do upsert por "Nosso Número", e um boleto de agosto ainda vencido quando
    # a planilha de setembro é importada tem seu upload_ref sobrescrito pra
    # "2026-09", sumindo do resumo de agosto se upload_ref também fosse
    # filtrado aqui (achado com o Diego, 03/09/2026).
    try:
        _dbi0 = SessionLocal()
        try:
            itau_rows = _dbi0.execute(text("""
                SELECT nosso_numero, pagador, cpf_cnpj, valor_titulo, valor_pago,
                       data_vencimento, data_pagamento, status
                FROM itau_boletos
                WHERE status != 'cancelada'
                  AND EXTRACT(MONTH FROM data_vencimento) = :m
                  AND EXTRACT(YEAR  FROM data_vencimento) = :y
            """), {"m": sel_month, "y": sel_year}).fetchall()
        finally:
            _dbi0.close()
    except Exception:
        itau_rows = []

    # converte para dicts no mesmo formato dos pagamentos Asaas
    itau_payments = []
    for r in itau_rows:
        itau_payments.append({
            "id":          r.nosso_numero,
            "customer":    None,
            "name":        r.pagador,
            "cpfCnpj":     r.cpf_cnpj,
            "value":       r.valor_titulo or 0,
            "netValue":    r.valor_pago or 0,
            "dueDate":     r.data_vencimento.isoformat() if r.data_vencimento else None,
            "paymentDate": r.data_pagamento.isoformat() if r.data_pagamento else None,
            "creditDate":  r.data_pagamento.isoformat() if r.data_pagamento else None,
            # normaliza status: paga→RECEIVED, a vencer→PENDING, vencida→OVERDUE
            "status":      {"paga": "RECEIVED", "a vencer": "PENDING", "vencida": "OVERDUE"}.get(
                               (r.status or "").lower(), r.status or ""),
            "billingType": "BOLETO",
            "banco":       "Itaú",
        })

    all_payments = payments + itau_payments

    received_statuses = ("RECEIVED", "CONFIRMED")
    # status == 'OVERDUE' vem do Asaas/Itaú puro; is_overdue_iso aplica a
    # regra de dia útil por cima (vencimento no fim de semana só conta como
    # vencido depois de passar a segunda seguinte — ver business_days.py)
    vencidos  = [p for p in all_payments if p.get("status") == "OVERDUE" and is_overdue_iso(p.get("dueDate"))]
    pendentes = [p for p in all_payments if p.get("status") == "PENDING"]

    total_emitido    = sum(p.get("value", 0) for p in all_payments)
    total_vencido    = sum(p.get("value", 0) for p in vencidos)
    total_confirmado = sum(p.get("value", 0) for p in pendentes)
    qtd_total        = len(all_payments)
    qtd_vencido      = len(vencidos)

    # Recebidos: cash basis — o que entrou no caixa neste mês (credit_date/data_pagamento)
    # independe do mês de vencimento (inclui boletos de meses anteriores pagos neste mês)
    recebidos: list = []
    try:
        _db_rec = SessionLocal()
        _rec_rows = _db_rec.execute(text("""
            SELECT asaas_id, customer_id, customer_name, customer_cpf_cnpj,
                   value, value_original, net_value, due_date, payment_date, credit_date,
                   status, billing_type, description, external_reference
            FROM asaas_payments_sync
            WHERE status IN ('RECEIVED', 'CONFIRMED')
              AND credit_date IS NOT NULL
              AND EXTRACT(YEAR  FROM credit_date) = :y
              AND EXTRACT(MONTH FROM credit_date) = :m
        """), {"y": sel_year, "m": sel_month}).fetchall()
        _db_rec.close()
        recebidos = [_row_to_dict(r) for r in _rec_rows]
    except Exception:
        recebidos = [p for p in all_payments if p.get("status") in received_statuses]

    # Itaú pagos neste mês (data_pagamento), independente do upload_ref
    try:
        _dbi_rec = SessionLocal()
        _itau_rec = _dbi_rec.execute(text("""
            SELECT nosso_numero, pagador, cpf_cnpj, valor_titulo, valor_pago,
                   data_vencimento, data_pagamento, status
            FROM itau_boletos
            WHERE status = 'paga'
              AND data_pagamento IS NOT NULL
              AND EXTRACT(YEAR  FROM data_pagamento) = :y
              AND EXTRACT(MONTH FROM data_pagamento) = :m
        """), {"y": sel_year, "m": sel_month}).fetchall()
        _dbi_rec.close()
        for r in _itau_rec:
            recebidos.append({
                "id":            r.nosso_numero,
                "customer":      None,
                "name":          r.pagador,
                "cpfCnpj":       r.cpf_cnpj,
                "value":         r.valor_titulo or 0,
                "netValue":      r.valor_pago or r.valor_titulo or 0,
                "originalValue": None,
                "dueDate":       r.data_vencimento.isoformat() if r.data_vencimento else None,
                "paymentDate":   r.data_pagamento.isoformat() if r.data_pagamento else None,
                "creditDate":    r.data_pagamento.isoformat() if r.data_pagamento else None,
                "status":        "RECEIVED",
                "billingType":   "BOLETO",
                "banco":         "Itaú",
            })
    except Exception:
        pass

    total_recebido = sum(p.get("netValue") or p.get("value", 0) for p in recebidos)
    qtd_recebido   = len(recebidos)

    # Juros Asaas: value - originalValue quando originalValue preenchido (boleto pago com acréscimo)
    # Juros Itaú:  netValue (valor_pago) - value (valor_titulo) quando positivo
    total_juros = 0.0
    for p in recebidos:
        orig = p.get("originalValue")
        if orig and orig > 0:
            total_juros += max(0, (p.get("value") or 0) - orig)
        elif p.get("banco") == "Itaú":
            total_juros += max(0, (p.get("netValue") or 0) - (p.get("value") or 0))

    # ── Comportamento (creditDate vs dueDate) ──────────────────
    antes_qtd = nodia_qtd = apos_qtd = 0
    dias_list = []
    for p in recebidos:
        credit_str = p.get("creditDate") or p.get("paymentDate") or ""
        due_str    = p.get("dueDate") or ""
        if not credit_str or not due_str:
            continue
        try:
            cd = date.fromisoformat(credit_str[:10])
            dd = date.fromisoformat(due_str[:10])
            diff = (dd - cd).days
            dias_list.append(diff)
            if diff > 0:    antes_qtd += 1
            elif diff == 0: nodia_qtd += 1
            else:            apos_qtd += 1
        except Exception:
            continue
    total_pag   = (antes_qtd + nodia_qtd + apos_qtd) or 1
    prazo_medio = round(sum(dias_list) / len(dias_list), 1) if dias_list else None
    comportamento = {
        "antes_pct": round(antes_qtd / total_pag * 100, 1),
        "nodia_pct": round(nodia_qtd / total_pag * 100, 1),
        "apos_pct":  round(apos_qtd  / total_pag * 100, 1),
        "antes_qtd": antes_qtd, "nodia_qtd": nodia_qtd, "apos_qtd": apos_qtd,
    }

    # ── Por instrumento ────────────────────────────────────────
    def billing_type(p):
        bt = p.get("billingType") or "UNDEFINED"
        return "PIX" if bt in ("UNDEFINED", None, "") else bt

    instr_map: dict = {}
    for p in all_payments:
        bt = billing_type(p)
        if bt not in instr_map:
            instr_map[bt] = {"Recebida": 0.0, "Vencida": 0.0}
        if p.get("status") in received_statuses:
            instr_map[bt]["Recebida"] += p.get("netValue") or p.get("value", 0)
        elif p.get("status") == "OVERDUE" and is_overdue_iso(p.get("dueDate")):
            instr_map[bt]["Vencida"] += p.get("value", 0)
    por_instrumento = [
        {"name": k, "Recebida": round(v["Recebida"], 2), "Vencida": round(v["Vencida"], 2)}
        for k, v in instr_map.items()
    ]

    # ── Aging — todos OVERDUE com vencimento ≤ último dia do mês selecionado ──
    # (acumulado histórico, excluindo meses futuros ao mês selecionado)
    import calendar as _cal
    _last_day_sel = _cal.monthrange(sel_year, sel_month)[1]
    _aging_limit  = date(sel_year, sel_month, _last_day_sel)

    _eff_due = effective_due_date_sql("due_date")
    _AGING_SQL = text(f"""
        WITH combined AS (
            SELECT value, due_date FROM asaas_payments_sync
            WHERE status = 'OVERDUE' AND due_date >= :inicio AND due_date <= :lim
            UNION ALL
            SELECT valor_titulo AS value, data_vencimento AS due_date FROM itau_boletos
            WHERE status = 'vencida' AND data_vencimento >= :inicio AND data_vencimento <= :lim
        ),
        bucketed AS (
            SELECT
                CASE
                    WHEN (CURRENT_DATE - ({_eff_due})) BETWEEN 1  AND 4    THEN '1–4 dias'
                    WHEN (CURRENT_DATE - ({_eff_due})) BETWEEN 5  AND 7    THEN '5–7 dias'
                    WHEN (CURRENT_DATE - ({_eff_due})) BETWEEN 8  AND 15   THEN '8–15 dias'
                    WHEN (CURRENT_DATE - ({_eff_due})) BETWEEN 16 AND 30   THEN '15–30 dias'
                    ELSE '> 31 dias'
                END AS bucket,
                value
            -- CURRENT_DATE > vencimento efetivo: vencimento em fim de semana só
            -- entra no aging depois de passar a segunda seguinte (dia útil)
            FROM combined WHERE due_date IS NOT NULL AND CURRENT_DATE > ({_eff_due})
        ),
        totals AS (SELECT SUM(value) AS grand_total FROM bucketed)
        SELECT b.bucket, COUNT(*) AS qtd, SUM(b.value) AS valor,
               ROUND((SUM(b.value) / NULLIF(t.grand_total, 0) * 100)::numeric, 1) AS pct
        FROM bucketed b CROSS JOIN totals t
        GROUP BY b.bucket, t.grand_total
    """)
    _BUCKET_META = {
        "1–4 dias":   "Disparo de régua automática",
        "5–7 dias":   "Bloqueio de serviço",
        "8–15 dias":  "Contato direto por telefone",
        "15–30 dias": "Negociação e parcelamento",
        "> 31 dias":  "Escalonamento jurídico",
    }
    _BUCKET_ORDER = list(_BUCKET_META.keys())

    try:
        _ano_inicio = date(sel_year, 1, 1)
        aging_sql_rows = db.execute(_AGING_SQL, {"inicio": _ano_inicio, "lim": _aging_limit}).fetchall()
        aging_map = {r.bucket: {"qtd": r.qtd, "valor": float(r.valor or 0), "pct": float(r.pct or 0)} for r in aging_sql_rows}
    except Exception:
        aging_map = {}

    aging = [
        {
            "bucket": label,
            "qtd":   aging_map.get(label, {}).get("qtd", 0),
            "valor": round(aging_map.get(label, {}).get("valor", 0), 2),
            "pct":   aging_map.get(label, {}).get("pct", 0),
            "acao":  acao,
        }
        for label, acao in _BUCKET_META.items()
    ]

    # ── Donut ──────────────────────────────────────────────────
    donut = [
        {"name": "Recebida", "value": round(total_recebido,   2), "color": "#1E9B6B"},
        {"name": "Vencida",  "value": round(total_vencido,    2), "color": "#ef4444"},
        {"name": "Pendente", "value": round(total_confirmado, 2), "color": "#f59e0b"},
    ]

    # ── Por semana + acumulado diário ──────────────────────────
    last_day = cal_mod.monthrange(sel_year, sel_month)[1]

    def week_of_day(d: int) -> str:
        if d <= 7:  return "W1"
        if d <= 14: return "W2"
        if d <= 21: return "W3"
        return "W4"

    por_semana: dict = {
        "W1": {"planejado": 0.0, "realizado": 0.0, "label": "01–07"},
        "W2": {"planejado": 0.0, "realizado": 0.0, "label": "08–14"},
        "W3": {"planejado": 0.0, "realizado": 0.0, "label": "15–21"},
        "W4": {"planejado": 0.0, "realizado": 0.0, "label": f"22–{last_day:02d}"},
    }
    plan_por_dia: dict = {}
    real_por_dia: dict = {}

    prefix = f"{sel_year}-{sel_month:02d}"
    for p in all_payments:
        due_str = p.get("dueDate") or ""
        if due_str.startswith(prefix):
            try:
                d = int(due_str[8:10])
                por_semana[week_of_day(d)]["planejado"] += p.get("value", 0)
                plan_por_dia[d] = plan_por_dia.get(d, 0) + p.get("value", 0)
            except Exception:
                pass
    for p in recebidos:
        cd = p.get("creditDate") or p.get("paymentDate") or ""
        if cd.startswith(prefix):
            try:
                d = int(cd[8:10])
                por_semana[week_of_day(d)]["realizado"] += p.get("netValue") or p.get("value", 0)
                real_por_dia[d] = real_por_dia.get(d, 0) + (p.get("netValue") or p.get("value", 0))
            except Exception:
                pass
    for wk in por_semana.values():
        wk["planejado"] = round(wk["planejado"], 2)
        wk["realizado"] = round(wk["realizado"], 2)

    acumulado_diario = []
    cum_plan = cum_real = 0.0
    for d in range(1, last_day + 1):
        cum_plan += plan_por_dia.get(d, 0)
        cum_real += real_por_dia.get(d, 0)
        acumulado_diario.append({
            "dia": f"{d:02d}",
            "Planejado": round(cum_plan, 2),
            "Realizado": round(cum_real, 2),
        })

    # ── KPIs derivados ─────────────────────────────────────────
    taxa_inadimplencia = round(total_vencido / total_emitido * 100, 1) if total_emitido else 0
    ticket_recebido    = round(total_recebido / qtd_recebido, 2) if qtd_recebido else 0
    ticket_vencido     = round(total_vencido  / qtd_vencido,  2) if qtd_vencido  else 0

    alerta_aging = None
    if aging and aging[0]["qtd"] > 0 and aging[0]["qtd"] == qtd_vencido:
        alerta_aging = (
            f"Todas as {qtd_vencido} cobranças vencidas têm entre 1 e 3 dias de atraso. "
            "Janela crítica de ação."
        )

    # ── Curva de caixa (histograma dia a dia) ──────────────────
    curva_caixa = [
        {
            "dia":       f"{d:02d}",
            "previsto":  round(plan_por_dia.get(d, 0), 2),
            "realizado": round(real_por_dia.get(d, 0), 2),
        }
        for d in range(1, last_day + 1)
        if plan_por_dia.get(d, 0) > 0 or real_por_dia.get(d, 0) > 0
    ]

    # ── Taxa histórica de conversão — filtrada pelo mês selecionado ──
    try:
        from app.database import SessionLocal as _SL
        _db3 = _SL()
        conv = _db3.execute(text("""
            SELECT
                COUNT(DISTINCT customer_id) FILTER (
                    WHERE status IN ('RECEIVED','CONFIRMED')
                ) AS pagaram,
                COUNT(DISTINCT customer_id) AS com_historico
            FROM asaas_payments_sync
            WHERE customer_id IS NOT NULL
              AND EXTRACT(YEAR  FROM due_date) = :y
              AND EXTRACT(MONTH FROM due_date) = :m
        """), {"y": sel_year, "m": sel_month}).fetchone()
        _db3.close()
        taxa_conversao_historica = {
            "pct":     round(conv.pagaram / conv.com_historico * 100, 1) if (conv and conv.com_historico) else 0,
            "base":    conv.com_historico or 0 if conv else 0,
            "pagaram": conv.pagaram or 0 if conv else 0,
        }
    except Exception:
        taxa_conversao_historica = {"pct": 0, "base": 0, "pagaram": 0}

    # ── Taxa de conversão da régua ────────────────────────────
    # Dos clientes com boleto vencido no mês anterior (M-1) — Asaas E Itaú —
    # quantos % pagaram (credit_date/data_pagamento) a partir do 1º dia de
    # M-1 até hoje. Cada cliente é cobrado por só um dos dois bancos, sem
    # sobreposição (confirmado com o Diego em 01/09/2026 — card antes só
    # somava o Asaas e ficava bem menor que o vencido real), então os totais
    # de cada fonte só se somam — sem necessidade de dedup por CPF/CNPJ.
    try:
        from app.database import SessionLocal as _SL2
        import calendar as _cal2
        _pm = sel_month - 1 if sel_month > 1 else 12
        _py = sel_year if sel_month > 1 else sel_year - 1
        _prev_first = date(_py, _pm, 1)
        _db4 = _SL2()
        regua = _db4.execute(text("""
            WITH overdue_prev AS (
                SELECT DISTINCT customer_id
                FROM asaas_payments_sync
                WHERE status = 'OVERDUE'
                  AND customer_id IS NOT NULL
                  AND EXTRACT(YEAR  FROM due_date) = :py
                  AND EXTRACT(MONTH FROM due_date) = :pm
            ),
            regularizados AS (
                SELECT DISTINCT p.customer_id
                FROM asaas_payments_sync p
                JOIN overdue_prev o ON o.customer_id = p.customer_id
                WHERE p.status IN ('RECEIVED', 'CONFIRMED')
                  AND p.credit_date IS NOT NULL
                  AND p.credit_date >= :from_date
            )
            SELECT
                COUNT(DISTINCT o.customer_id) AS total_overdue,
                COUNT(DISTINCT r.customer_id) AS regularizados,
                COALESCE(SUM(aps.value), 0) AS valor_total_overdue
            FROM overdue_prev o
            LEFT JOIN regularizados r ON r.customer_id = o.customer_id
            LEFT JOIN asaas_payments_sync aps
                   ON aps.customer_id = o.customer_id
                  AND aps.status = 'OVERDUE'
                  AND EXTRACT(YEAR  FROM aps.due_date) = :py
                  AND EXTRACT(MONTH FROM aps.due_date) = :pm
        """), {"py": _py, "pm": _pm, "from_date": _prev_first}).fetchone()

        asaas_total = (regua.total_overdue or 0) if regua else 0
        asaas_reg   = (regua.regularizados or 0) if regua else 0
        asaas_valor = float(regua.valor_total_overdue or 0) if regua else 0

        # Itaú (itau_boletos) — mesma lógica, chave por cpf_cnpj em vez de customer_id.
        itau_total, itau_reg, itau_valor = 0, 0, 0.0
        try:
            regua_itau = _db4.execute(text("""
                WITH overdue_prev AS (
                    SELECT DISTINCT cpf_cnpj
                    FROM itau_boletos
                    WHERE status = 'vencida'
                      AND cpf_cnpj IS NOT NULL
                      AND EXTRACT(YEAR  FROM data_vencimento) = :py
                      AND EXTRACT(MONTH FROM data_vencimento) = :pm
                ),
                regularizados AS (
                    SELECT DISTINCT b.cpf_cnpj
                    FROM itau_boletos b
                    JOIN overdue_prev o ON o.cpf_cnpj = b.cpf_cnpj
                    WHERE b.status = 'paga'
                      AND b.data_pagamento IS NOT NULL
                      AND b.data_pagamento >= :from_date
                )
                SELECT
                    COUNT(DISTINCT o.cpf_cnpj) AS total_overdue,
                    COUNT(DISTINCT r.cpf_cnpj) AS regularizados,
                    COALESCE(SUM(ib.valor_titulo), 0) AS valor_total_overdue
                FROM overdue_prev o
                LEFT JOIN regularizados r ON r.cpf_cnpj = o.cpf_cnpj
                LEFT JOIN itau_boletos ib
                       ON ib.cpf_cnpj = o.cpf_cnpj
                      AND ib.status = 'vencida'
                      AND EXTRACT(YEAR  FROM ib.data_vencimento) = :py
                      AND EXTRACT(MONTH FROM ib.data_vencimento) = :pm
            """), {"py": _py, "pm": _pm, "from_date": _prev_first}).fetchone()
            itau_total = (regua_itau.total_overdue or 0) if regua_itau else 0
            itau_reg   = (regua_itau.regularizados or 0) if regua_itau else 0
            itau_valor = float(regua_itau.valor_total_overdue or 0) if regua_itau else 0
        except Exception:
            pass
        _db4.close()

        total_overdue   = asaas_total + itau_total
        regularizados_n = asaas_reg + itau_reg
        valor_total     = asaas_valor + itau_valor
        pct_regua = round(regularizados_n / total_overdue * 100, 1) if total_overdue else 0
        taxa_conversao_regua = {
            "pct":                pct_regua,
            "total_overdue":      total_overdue,
            "regularizados":      regularizados_n,
            "valor_total_overdue": round(valor_total, 2),
            "mes_ref":            f"{_pm:02d}/{_py}",
        }
    except Exception:
        taxa_conversao_regua = {"pct": 0, "total_overdue": 0, "regularizados": 0, "valor_total_overdue": 0, "mes_ref": ""}

    # ── Resumo por banco (Asaas = asaas_payments_sync; Itaú = billing_client_summaries) ──
    try:
        import calendar as _cal_b
        _last_day_b = _cal_b.monthrange(sel_year, sel_month)[1]

        # Asaas — do banco local (mês selecionado)
        _eff_due_b = effective_due_date_sql("due_date")
        _dbb = SessionLocal()
        asaas_rows = _dbb.execute(text(f"""
            SELECT
                SUM(value)                                                  AS faturado,
                SUM(CASE WHEN status = 'PENDING'
                          AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
                         THEN value ELSE 0 END)                           AS a_vencer_30d,
                SUM(CASE WHEN status = 'OVERDUE' AND CURRENT_DATE > ({_eff_due_b})
                         THEN value ELSE 0 END)                           AS vencido_ativo,
                COUNT(CASE WHEN status = 'OVERDUE' AND CURRENT_DATE > ({_eff_due_b})
                           THEN 1 END)                                     AS qtd_vencido
            FROM asaas_payments_sync
            WHERE EXTRACT(YEAR  FROM due_date) = :y
              AND EXTRACT(MONTH FROM due_date) = :m
        """), {"y": sel_year, "m": sel_month}).fetchone()
        _dbb.close()

        asaas_fat = round(asaas_rows.faturado or 0, 2)
        asaas_av = round(asaas_rows.a_vencer_30d or 0, 2)
        asaas_vv = round(asaas_rows.vencido_ativo or 0, 2)
        asaas_qt = int(asaas_rows.qtd_vencido or 0)
        asaas_tot = asaas_av + asaas_vv
        asaas_inadimp = round(asaas_vv / asaas_tot * 100, 1) if asaas_tot else 0

        # Itaú — da planilha importada (itau_boletos). Filtra só por
        # data_vencimento, não por upload_ref (ver comentário em
        # operational-summary sobre o upload_ref ser sobrescrito quando um
        # boleto ainda vencido reaparece na planilha do mês seguinte).
        _eff_venc_b = effective_due_date_sql("data_vencimento")
        _dbi = SessionLocal()
        itau_row = _dbi.execute(text(f"""
            SELECT
                SUM(valor_titulo)                                            AS faturado,
                SUM(CASE WHEN status = 'a vencer'
                          AND data_vencimento BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
                         THEN valor_titulo ELSE 0 END)       AS a_vencer_30d,
                SUM(CASE WHEN status = 'vencida' AND CURRENT_DATE > ({_eff_venc_b})
                         THEN valor_titulo ELSE 0 END)       AS vencido_ativo,
                COUNT(CASE WHEN status = 'vencida' AND CURRENT_DATE > ({_eff_venc_b})
                           THEN 1 END)                        AS qtd_vencido,
                MAX(uploaded_at)                                             AS ultima_importacao
            FROM itau_boletos
            WHERE status != 'cancelada'
              AND EXTRACT(MONTH FROM data_vencimento) = :m
              AND EXTRACT(YEAR  FROM data_vencimento) = :y
        """), {"m": sel_month, "y": sel_year}).fetchone()
        _dbi.close()

        itau_fat = round(itau_row.faturado or 0, 2)
        itau_av = round(itau_row.a_vencer_30d or 0, 2)
        itau_vv = round(itau_row.vencido_ativo or 0, 2)
        itau_qt = int(itau_row.qtd_vencido or 0)

        resumo_banco = []
        if asaas_av > 0 or asaas_vv > 0 or asaas_fat > 0:
            resumo_banco.append({
                "banco": "Asaas",
                "faturado": asaas_fat,
                "a_vencer_30d": asaas_av,
                "vencido_ativo": asaas_vv,
                "inadimplencia_pct": asaas_inadimp,
                "qtd_vencido": asaas_qt,
            })
        if itau_av > 0 or itau_vv > 0 or itau_fat > 0:
            itau_tot = itau_av + itau_vv
            itau_ultima = itau_row.ultima_importacao
            resumo_banco.append({
                "banco": "Itaú",
                "faturado": itau_fat,
                "a_vencer_30d": itau_av,
                "vencido_ativo": itau_vv,
                "inadimplencia_pct": round(itau_vv / itau_tot * 100, 1) if itau_tot else 0,
                "qtd_vencido": itau_qt,
                "ultima_importacao": itau_ultima.isoformat() if itau_ultima else None,
            })
        resumo_banco.sort(key=lambda x: x["banco"])

        insight_banco = None
        asaas_b = next((b for b in resumo_banco if b["banco"] == "Asaas"), None)
        itau_b  = next((b for b in resumo_banco if b["banco"] == "Itaú"),  None)
        total_av_total = sum(b["a_vencer_30d"] for b in resumo_banco)
        if itau_b and asaas_b and total_av_total:
            itau_pct = round(itau_b["a_vencer_30d"] / total_av_total * 100, 1)
            insight_banco = (
                f"O Itaú representa {itau_pct}% do risco dos próximos 30 dias "
                f"mas tem {itau_b['inadimplencia_pct']}% de inadimplência registrada nesta base. "
                f"O risco Asaas está concentrado nos {asaas_b['qtd_vencido']} boletos vencidos."
                if asaas_b and asaas_b["qtd_vencido"] > 0 else
                f"O Itaú representa {itau_pct}% do volume a vencer nos próximos 30 dias."
            )
        elif asaas_b and total_av_total:
            insight_banco = f"Asaas concentra todo o volume do mês. {asaas_b['qtd_vencido']} boleto(s) vencido(s) em aberto."
    except Exception as _e:
        resumo_banco = []
        insight_banco = None

    # ── Lista de vencidos — mesma fonte do aging (DB) ────────────
    from collections import defaultdict

    def _fmt_cnpj(raw: str) -> str:
        d = (raw or "").replace(".", "").replace("/", "").replace("-", "").strip()
        if len(d) == 14:
            return f"{d[:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:]}"
        if len(d) == 11:
            return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
        return raw or ""

    _eff_aps_due = effective_due_date_sql("aps.due_date")
    _eff_ib_venc = effective_due_date_sql("ib.data_vencimento")
    _eff_min_due = effective_due_date_sql("MIN(due_date)")
    try:
        lv_rows = db.execute(text(f"""
            WITH asaas_venc AS (
                SELECT aps.customer_cpf_cnpj AS cnpj, aps.customer_name AS nome,
                       'Asaas' AS banco, aps.value, aps.due_date,
                       aps.description,
                       aps.invoice_number AS num_boleto,
                       acs.email,
                       CASE
                           WHEN (CURRENT_DATE - ({_eff_aps_due})) BETWEEN 1  AND 4  THEN '1–4 dias'
                           WHEN (CURRENT_DATE - ({_eff_aps_due})) BETWEEN 5  AND 7  THEN '5–7 dias'
                           WHEN (CURRENT_DATE - ({_eff_aps_due})) BETWEEN 8  AND 15 THEN '8–15 dias'
                           WHEN (CURRENT_DATE - ({_eff_aps_due})) BETWEEN 16 AND 30 THEN '15–30 dias'
                           ELSE '> 31 dias'
                       END AS bucket
                FROM asaas_payments_sync aps
                LEFT JOIN (
                    SELECT DISTINCT ON (cpf_cnpj) cpf_cnpj, email
                    FROM asaas_customers_sync
                    ORDER BY cpf_cnpj, id
                ) acs ON acs.cpf_cnpj = aps.customer_cpf_cnpj
                WHERE aps.status = 'OVERDUE' AND aps.due_date >= :inicio AND aps.due_date <= :lim
                  AND CURRENT_DATE > ({_eff_aps_due})
            ),
            itau_venc AS (
                SELECT ib.cpf_cnpj AS cnpj, ib.pagador AS nome,
                       'Itaú' AS banco, ib.valor_titulo AS value, ib.data_vencimento AS due_date,
                       ib.description,
                       ib.nosso_numero AS num_boleto,
                       acs.email,
                       CASE
                           WHEN (CURRENT_DATE - ({_eff_ib_venc})) BETWEEN 1  AND 4  THEN '1–4 dias'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc})) BETWEEN 5  AND 7  THEN '5–7 dias'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc})) BETWEEN 8  AND 15 THEN '8–15 dias'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc})) BETWEEN 16 AND 30 THEN '15–30 dias'
                           ELSE '> 31 dias'
                       END AS bucket
                FROM itau_boletos ib
                LEFT JOIN (
                    SELECT DISTINCT ON (cpf_cnpj) cpf_cnpj, email
                    FROM asaas_customers_sync
                    ORDER BY cpf_cnpj, id
                ) acs ON acs.cpf_cnpj = REGEXP_REPLACE(ib.cpf_cnpj, '[^0-9]', '', 'g')
                WHERE ib.status = 'vencida' AND ib.data_vencimento >= :inicio AND ib.data_vencimento <= :lim
                  AND CURRENT_DATE > ({_eff_ib_venc})
            ),
            combined AS (SELECT * FROM asaas_venc UNION ALL SELECT * FROM itau_venc)
            SELECT
                cnpj, MAX(nome) AS nome, banco, bucket,
                SUM(value) AS valor, COUNT(*) AS qtd,
                MIN(due_date) AS vencimento_orig,
                (CURRENT_DATE - ({_eff_min_due}))::int AS dias,
                MAX(email) AS email,
                MAX(description) AS description,
                STRING_AGG(DISTINCT num_boleto::text, ', ') AS num_boleto
            FROM combined
            WHERE due_date IS NOT NULL
            GROUP BY cnpj, banco, bucket
            ORDER BY valor DESC
        """), {"inicio": date(sel_year, sel_month, 1), "lim": _aging_limit}).fetchall()

        lista_vencidos = [
            {
                "customer_id":    None,
                "nome":           r.nome or "Não identificado",
                "cnpj":           _fmt_cnpj(r.cnpj or ""),
                "valor":          round(float(r.valor or 0), 2),
                "qtd":            int(r.qtd),
                "vencimento_orig": str(r.vencimento_orig) if r.vencimento_orig else None,
                "dias":           int(r.dias or 0),
                "bucket":         r.bucket,
                "banco":          r.banco,
                "email":          r.email,
                "description":    r.description,
                "num_boleto":     r.num_boleto,
                "score":          "novo",
                "historico_rec":  0,
                "historico_tot":  int(r.qtd),
            }
            for r in lv_rows
        ]
    except Exception:
        lista_vencidos = []

    # Descrição dos boletos Itaú (o relatório do Itaú não traz descrição): "[ Competência SETEMBRO ]"
    for _row in lista_vencidos:
        if _row["banco"] == "Itaú" and not _row.get("description"):
            _row["description"] = _descricao_itau(_row.get("vencimento_orig"))

    # ── Clientes a vencer nos próximos 15 dias ─────────────────
    quinze_dias = hoje + timedelta(days=15)
    _INSTRUMENTO = {
        "BOLETO": "Boleto", "PIX": "PIX", "UNDEFINED": "PIX",
        "CREDIT_CARD": "Cartão", "DEBIT_CARD": "Cartão Déb",
    }

    # — Asaas PENDING next 15d —
    pend_15_asaas = []
    for p in pendentes:
        due_str = p.get("dueDate") or ""
        try:
            dd = date.fromisoformat(due_str[:10])
        except Exception:
            continue
        if hoje <= dd <= quinze_dias:
            pend_15_asaas.append(p)

    asaas_ids_15 = list({p["customer"] for p in pend_15_asaas if p.get("customer")})
    if asaas_ids_15:
        try:
            name_rows_15 = db.execute(
                text("SELECT asaas_id, nome FROM clients WHERE asaas_id = ANY(:ids)"),
                {"ids": asaas_ids_15},
            ).fetchall()
            id_to_nome_15 = {r.asaas_id: r.nome for r in name_rows_15}
        except Exception:
            id_to_nome_15 = {}
    else:
        id_to_nome_15 = {}

    # group by customer (Asaas)
    map_15: dict = defaultdict(lambda: {"valor": 0.0, "qtd": 0, "due_date": None, "billing_type": "BOLETO"})
    for p in pend_15_asaas:
        cid = p.get("customer") or ""
        map_15[cid]["valor"]    += p.get("value", 0)
        map_15[cid]["qtd"]      += 1
        if not map_15[cid]["due_date"]:
            map_15[cid]["due_date"]     = p.get("dueDate")
            map_15[cid]["billing_type"] = p.get("billingType", "BOLETO")

    # — Itaú PENDING next 15d (from DB) —
    try:
        _sel_cycle = db.query(BillingCycle).filter(
            BillingCycle.month == sel_month,
            BillingCycle.year  == sel_year,
        ).first()
        itau_rows = db.execute(text("""
            SELECT bcs.id_smart, c.nome, c.asaas_id,
                   bcs.total_final, bcs.due_date
            FROM billing_client_summaries bcs
            LEFT JOIN clients c ON c.id_smart = bcs.id_smart
            WHERE bcs.asaas_boleto_id IS NULL
              AND bcs.boleto_status = 'PENDING'
              AND bcs.due_date BETWEEN :hoje AND :lim
              AND bcs.cycle_id = :cid
        """), {"hoje": hoje, "lim": quinze_dias, "cid": _sel_cycle.id}).fetchall() if _sel_cycle else []
    except Exception:
        itau_rows = []

    a_vencer_15d = []
    for cid, info in map_15.items():
        dd = date.fromisoformat(info["due_date"][:10]) if info["due_date"] else None
        a_vencer_15d.append({
            "nome":        id_to_nome_15.get(cid, cid),
            "valor":       round(info["valor"], 2),
            "qtd":         info["qtd"],
            "due_date":    info["due_date"],
            "dias":        (dd - hoje).days if dd else None,
            "banco":       "Asaas",
            "instrumento": _INSTRUMENTO.get(info["billing_type"], "Boleto"),
        })
    for r in itau_rows:
        dd = r.due_date
        a_vencer_15d.append({
            "nome":        r.nome or r.id_smart or "",
            "valor":       round(r.total_final or 0, 2),
            "qtd":         1,
            "due_date":    dd.isoformat() if dd else None,
            "dias":        (dd - hoje).days if dd else None,
            "banco":       "Itaú",
            "instrumento": "Boleto",
        })
    a_vencer_15d.sort(key=lambda x: x["valor"], reverse=True)

    return {
        "periodo":          f"{sel_month:02d}/{sel_year}",
        "available_cycles": available_cycles,
        "qtd_total":        qtd_total,
        "emitido":          round(total_emitido, 2),
        "recebido":         round(total_recebido, 2),
        "juros":            round(total_juros, 2),
        "vencido":          round(total_vencido, 2),
        "confirmado":       round(total_confirmado, 2),
        "qtd_recebido":     qtd_recebido,
        "qtd_vencido":      qtd_vencido,
        "qtd_pendente":     len(pendentes),
        "recebido_pct":     round(total_recebido / total_emitido * 100, 1) if total_emitido else 0,
        "taxa_inadimplencia":  taxa_inadimplencia,
        "prazo_medio":         prazo_medio,
        "ticket_recebido":     ticket_recebido,
        "ticket_vencido":      ticket_vencido,
        "comportamento":       comportamento,
        "por_instrumento":     por_instrumento,
        "aging":               aging,
        "alerta_aging":        alerta_aging,
        "donut":               donut,
        "por_semana":               por_semana,
        "acumulado_diario":         acumulado_diario,
        "calendario":               {str(d): round(v, 2) for d, v in plan_por_dia.items()},
        "curva_caixa":              curva_caixa,
        "taxa_conversao_historica": taxa_conversao_historica,
        "taxa_conversao_regua":     taxa_conversao_regua,
        "resumo_banco":             resumo_banco,
        "insight_banco":            insight_banco,
        "lista_vencidos":           lista_vencidos,
        "a_vencer_15d":             a_vencer_15d,
    }


@router.get("/payment-planning")
async def payment_planning(
    month: int = Query(..., ge=1, le=12),
    year:  int = Query(..., ge=2020),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Planejamento comportamental: previsão de recebimento baseada nos últimos
    3 meses de comportamento por CNPJ/CPF (credit_date vs due_date).
    """
    import calendar as cal_mod
    from datetime import date as _date

    last_day    = cal_mod.monthrange(year, month)[1]
    target_start = _date(year, month, 1)

    hm, hy = month - 3, year
    while hm <= 0:
        hm += 12
        hy -= 1
    hist_start = _date(hy, hm, 1)

    # Overrides de vencimento planejado vindos da Lista de Vencidos do mês
    import re as _re
    from app.models.extra import VencidoNota as _VencidoNota

    def _digits(s):
        return _re.sub(r'\D', '', s or '')

    _notas = db.query(_VencidoNota).filter(
        _VencidoNota.mes == month,
        _VencidoNota.ano == year,
        _VencidoNota.vencimento_planejado.isnot(None),
    ).all()
    # chave: apenas dígitos do CNPJ/CPF → DATA completa planejada (não só o
    # dia). O campo já guarda a data certa no banco; o bug (reportado pelo
    # Diego em 24/08/2026) era descartar o mês/ano aqui e travar o valor
    # dentro do mês do vencimento original — mesma classe do bug já
    # corrigido pro offset histórico logo abaixo.
    planned_overrides = {_digits(n.cnpj): n.vencimento_planejado for n in _notas if n.vencimento_planejado}

    try:
        _db2 = SessionLocal()
        try:
            # Offset em dias corridos reais (credit_date - due_date), não em
            # "dia do mês" — a versão anterior comparava EXTRACT(DAY...) dos
            # dois lados, o que dava um número sem sentido sempre que o
            # pagamento cruzava de mês (ex.: vence 25/jan, paga 05/fev virava
            # offset -20 em vez dos +11 dias de atraso reais). HAVING COUNT>=3
            # evita aplicar o desvio com base em amostra pequena demais.
            # 07/10/2026 (pedido do Diego): o comportamento é do CNPJ, INDEPENDENTE DO BANCO.
            # Com a troca do CNPJ emissor, 246 boletos (R$ 1,77 mi) foram pro Itaú e, aqui,
            # entravam só pela data de vencimento; o histórico (só Asaas, agrupado pelo texto
            # do documento) não era aplicado a eles. Agora o histórico junta Asaas + Itaú
            # (boletos 'paga') pelos DÍGITOS do CNPJ/CPF e vale pros dois bancos.
            # Mínimo de pagamentos: 3 -> 2. Teste retroativo (ago e set/2026): com mínimo 3, em
            # agosto o erro semanal voltava a 46% (igual ao vencimento) por falta de amostra;
            # com mínimo 2 fica em ~7% (agosto) e ~4% (setembro). Média (não mediana): acerta
            # melhor a distribuição por semana.
            hist_rows = _db2.execute(text(r"""
                SELECT doc, ROUND(AVG(off)::numeric, 1) AS avg_offset
                FROM (
                    SELECT regexp_replace(customer_cpf_cnpj, '\D', '', 'g') AS doc,
                           (credit_date - due_date) AS off
                    FROM asaas_payments_sync
                    WHERE status IN ('RECEIVED', 'CONFIRMED')
                      AND credit_date IS NOT NULL
                      AND due_date IS NOT NULL
                      AND due_date >= :hist_start
                      AND due_date < :target_start
                      AND customer_cpf_cnpj IS NOT NULL
                    UNION ALL
                    SELECT regexp_replace(cpf_cnpj, '\D', '', 'g') AS doc,
                           (data_pagamento - data_vencimento) AS off
                    FROM itau_boletos
                    WHERE status = 'paga'
                      AND data_pagamento IS NOT NULL
                      AND data_vencimento IS NOT NULL
                      AND data_vencimento >= :hist_start
                      AND data_vencimento < :target_start
                      AND cpf_cnpj IS NOT NULL
                ) h
                WHERE doc <> ''
                GROUP BY doc
                HAVING COUNT(*) >= 2
            """), {"hist_start": hist_start, "target_start": target_start}).fetchall()

            hist_offsets = {r.doc: float(r.avg_offset or 0) for r in hist_rows}

            curr_rows = _db2.execute(text("""
                SELECT customer_cpf_cnpj, value, net_value,
                       due_date, credit_date, status
                FROM asaas_payments_sync
                WHERE EXTRACT(YEAR  FROM due_date) = :y
                  AND EXTRACT(MONTH FROM due_date) = :m
            """), {"y": year, "m": month}).fetchall()
        finally:
            _db2.close()
    except Exception as e:
        print(f"⚠️  payment-planning: {e}")
        return {
            "planejado_por_dia": [], "por_semana": {},
            "acumulado": [], "cobertura_pct": 0,
            "clientes_com_historico": 0, "clientes_sem_historico": 0,
        }

    plan_por_dia: dict = {}
    real_por_dia: dict = {}
    clientes_com: set = set()
    clientes_sem: set = set()
    valor_mes_seguinte     = 0.0
    clientes_mes_seguinte: set = set()
    itau_qtd = itau_com_comp = 0
    itau_valor = itau_valor_com_comp = 0.0

    # Asaas — planejado
    # Prioridade: 1) venc. planejado da Lista de Vencidos  2) offset histórico  3) due_date
    #
    # Cliente com offset histórico grande o suficiente pra empurrar a data
    # prevista pra fora do mês do vencimento (cliente que atrasa cronicamente)
    # NÃO entra na previsão deste mês — antes o `min(..., last_day)` travava
    # a data dentro do próprio mês, inflando a previsão com dinheiro que na
    # prática só cai no mês seguinte. Fica separado em valor_mes_seguinte,
    # visível no card, em vez de simplesmente desaparecer.
    for r in curr_rows:
        if not r.due_date:
            continue
        cpf_cnpj  = r.customer_cpf_cnpj
        valor     = r.net_value or r.value or 0
        cnpj_key  = _digits(cpf_cnpj)

        if cnpj_key and cnpj_key in planned_overrides:
            clientes_com.add(cnpj_key)
            venc_planejado = planned_overrides[cnpj_key]
            if venc_planejado.year == year and venc_planejado.month == month:
                pred_day = max(1, min(venc_planejado.day, last_day))
                plan_por_dia[pred_day] = plan_por_dia.get(pred_day, 0) + valor
            else:
                # Vencimento planejado cai em outro mês — some do planejado
                # deste mês (antes ficava travado aqui usando só o número do
                # dia, ignorando pra qual mês o Diego tinha movido o boleto).
                valor_mes_seguinte += valor
                clientes_mes_seguinte.add(cnpj_key)
        elif cnpj_key and cnpj_key in hist_offsets:
            clientes_com.add(cnpj_key)
            offset    = round(hist_offsets[cnpj_key])
            pred_date = r.due_date + timedelta(days=offset)
            if pred_date.year == year and pred_date.month == month:
                plan_por_dia[pred_date.day] = plan_por_dia.get(pred_date.day, 0) + valor
            else:
                valor_mes_seguinte += valor
                clientes_mes_seguinte.add(cnpj_key)
        else:
            if cnpj_key:
                clientes_sem.add(cnpj_key)
            pred_day = r.due_date.day
            plan_por_dia[pred_day] = plan_por_dia.get(pred_day, 0) + valor

    # Asaas — realizado (cash basis: credit_date no mês selecionado, independe do due_date)
    try:
        _db_rec = SessionLocal()
        _rec_rows = _db_rec.execute(text("""
            SELECT net_value, value, credit_date
            FROM asaas_payments_sync
            WHERE status IN ('RECEIVED', 'CONFIRMED')
              AND credit_date IS NOT NULL
              AND EXTRACT(YEAR  FROM credit_date) = :y
              AND EXTRACT(MONTH FROM credit_date) = :m
        """), {"y": year, "m": month}).fetchall()
        _db_rec.close()
        for r in _rec_rows:
            if r.credit_date:
                rd = r.credit_date.day
                real_por_dia[rd] = real_por_dia.get(rd, 0) + (r.net_value or r.value or 0)
    except Exception as _e:
        print(f"⚠️  payment-planning Asaas realizado: {_e}")

    # Itaú — planejado (data_vencimento do mês) + realizado (data_pagamento no mês)
    # Filtra só por data_vencimento (não upload_ref — ver comentário em
    # operational-summary).
    try:
        _db_itau = SessionLocal()
        _itau_plan = _db_itau.execute(text("""
            SELECT valor_titulo, data_vencimento, cpf_cnpj
            FROM itau_boletos
            WHERE status != 'cancelada'
              AND EXTRACT(MONTH FROM data_vencimento) = :m
              AND EXTRACT(YEAR  FROM data_vencimento) = :y
        """), {"m": month, "y": year}).fetchall()
        for r in _itau_plan:
            if r.data_vencimento:
                cnpj_key = _digits(r.cpf_cnpj)
                valor_itau = r.valor_titulo or 0
                itau_qtd += 1
                itau_valor += valor_itau
                if cnpj_key and cnpj_key in planned_overrides:
                    clientes_com.add(cnpj_key)
                    venc_planejado = planned_overrides[cnpj_key]
                    if venc_planejado.year == year and venc_planejado.month == month:
                        d = max(1, min(venc_planejado.day, last_day))
                        plan_por_dia[d] = plan_por_dia.get(d, 0) + valor_itau
                    else:
                        valor_mes_seguinte += valor_itau
                        clientes_mes_seguinte.add(cnpj_key)
                elif cnpj_key and cnpj_key in hist_offsets:
                    # Mesmo comportamento do CNPJ no Asaas/Itaú, independente do banco
                    # (antes o Itaú entrava só pela data de vencimento — 07/10/2026).
                    clientes_com.add(cnpj_key)
                    itau_com_comp += 1
                    itau_valor_com_comp += valor_itau
                    pred_date = r.data_vencimento + timedelta(days=round(hist_offsets[cnpj_key]))
                    if pred_date.year == year and pred_date.month == month:
                        plan_por_dia[pred_date.day] = plan_por_dia.get(pred_date.day, 0) + valor_itau
                    else:
                        valor_mes_seguinte += valor_itau
                        clientes_mes_seguinte.add(cnpj_key)
                else:
                    if cnpj_key:
                        clientes_sem.add(cnpj_key)
                    d = max(1, min(r.data_vencimento.day, last_day))
                    plan_por_dia[d] = plan_por_dia.get(d, 0) + valor_itau

        _itau_real = _db_itau.execute(text("""
            SELECT valor_pago, valor_titulo, data_pagamento
            FROM itau_boletos
            WHERE status = 'paga'
              AND data_pagamento IS NOT NULL
              AND EXTRACT(MONTH FROM data_pagamento) = :m
              AND EXTRACT(YEAR  FROM data_pagamento) = :y
        """), {"m": month, "y": year}).fetchall()
        _db_itau.close()
        for r in _itau_real:
            if r.data_pagamento:
                rd = r.data_pagamento.day
                real_por_dia[rd] = real_por_dia.get(rd, 0) + (r.valor_pago or r.valor_titulo or 0)
    except Exception as _e:
        print(f"⚠️  payment-planning Itaú: {_e}")

    def _wk(d: int) -> str:
        if d <= 7:  return "W1"
        if d <= 14: return "W2"
        if d <= 21: return "W3"
        return "W4"

    por_semana = {
        "W1": {"planejado": 0.0, "label": "01–07"},
        "W2": {"planejado": 0.0, "label": "08–14"},
        "W3": {"planejado": 0.0, "label": "15–21"},
        "W4": {"planejado": 0.0, "label": f"22–{last_day:02d}"},
    }

    planejado_list = []
    acumulado      = []
    cum_plan = cum_real = 0.0

    for d in range(1, last_day + 1):
        vp = round(plan_por_dia.get(d, 0), 2)
        vr = round(real_por_dia.get(d, 0), 2)
        planejado_list.append({"dia": f"{d:02d}", "planejado": vp, "realizado": vr})
        por_semana[_wk(d)]["planejado"] += vp
        cum_plan += vp
        cum_real += vr
        acumulado.append({
            "dia": f"{d:02d}",
            "Planejado": round(cum_plan, 2),
            "Realizado": round(cum_real, 2),
        })

    for wk in por_semana.values():
        wk["planejado"] = round(wk["planejado"], 2)

    total     = len(clientes_com) + len(clientes_sem)
    cobertura = round(len(clientes_com) / total * 100, 1) if total else 0

    return {
        "planejado_por_dia":            planejado_list,
        "por_semana":                   por_semana,
        "acumulado":                    acumulado,
        "clientes_com_historico":       len(clientes_com),
        "clientes_sem_historico":       len(clientes_sem),
        "cobertura_pct":                cobertura,
        # Valor de clientes com atraso histórico grande o bastante pra cair
        # fora deste mês — não somado no planejado acima (ver loop "Asaas —
        # planejado"). Card do frontend deve mostrar isso separado, não
        # escondido.
        "valor_previsto_mes_seguinte":     round(valor_mes_seguinte, 2),
        "clientes_previsto_mes_seguinte":  len(clientes_mes_seguinte),
        # Quanto do Itaú está sendo previsto pelo comportamento do CNPJ (histórico dos
        # dois bancos) e quanto ainda cai no vencimento por falta de histórico.
        "itau": {
            "boletos":                itau_qtd,
            "valor":                  round(itau_valor, 2),
            "boletos_por_comportamento": itau_com_comp,
            "valor_por_comportamento":   round(itau_valor_com_comp, 2),
        },
    }


@router.get("/acumulado-detail")
async def acumulado_detail(
    month: int = Query(..., ge=1, le=12),
    year:  int = Query(..., ge=2020),
    current_user: User = Depends(get_current_user),
):
    """Detalhe diário para exportação do Acumulado: cliente, vencimento, pagamento, valor."""
    rows = []
    try:
        _db = SessionLocal()
        asaas_rows = _db.execute(text("""
            SELECT customer_name, due_date, credit_date,
                   net_value, value
            FROM asaas_payments_sync
            WHERE status IN ('RECEIVED', 'CONFIRMED')
              AND credit_date IS NOT NULL
              AND EXTRACT(YEAR  FROM credit_date) = :y
              AND EXTRACT(MONTH FROM credit_date) = :m
            ORDER BY credit_date, customer_name
        """), {"y": year, "m": month}).fetchall()
        for r in asaas_rows:
            rows.append({
                "nome":       r.customer_name or "—",
                "vencimento": r.due_date.isoformat() if r.due_date else None,
                "pagamento":  r.credit_date.isoformat() if r.credit_date else None,
                "valor":      round(float(r.net_value or r.value or 0), 2),
                "banco":      "Asaas",
            })
        itau_rows = _db.execute(text("""
            SELECT pagador, data_vencimento, data_pagamento,
                   valor_pago, valor_titulo
            FROM itau_boletos
            WHERE status = 'paga'
              AND data_pagamento IS NOT NULL
              AND EXTRACT(YEAR  FROM data_pagamento) = :y
              AND EXTRACT(MONTH FROM data_pagamento) = :m
            ORDER BY data_pagamento, pagador
        """), {"y": year, "m": month}).fetchall()
        _db.close()
        for r in itau_rows:
            rows.append({
                "nome":       r.pagador or "—",
                "vencimento": r.data_vencimento.isoformat() if r.data_vencimento else None,
                "pagamento":  r.data_pagamento.isoformat() if r.data_pagamento else None,
                "valor":      round(float(r.valor_pago or r.valor_titulo or 0), 2),
                "banco":      "Itaú",
            })
    except Exception:
        pass
    rows.sort(key=lambda r: (r["pagamento"] or "", r["nome"]))
    return {"rows": rows}


@router.get("/regua-clientes")
def regua_clientes(
    month: int = Query(default=None),
    year:  int = Query(default=None),
    current_user: User = Depends(get_current_user),
):
    """Clientes com OVERDUE no mês anterior (M-1) — quem pagou e quem não pagou."""
    hoje = date.today()
    m = month or hoje.month
    y = year  or hoje.year
    pm = m - 1 if m > 1 else 12
    py = y   if m > 1 else y - 1
    prev_first = date(py, pm, 1)

    db2 = SessionLocal()
    try:
        rows = db2.execute(text("""
            WITH overdue_prev AS (
                SELECT DISTINCT customer_id, customer_name, customer_cpf_cnpj,
                       SUM(value) AS valor_vencido
                FROM asaas_payments_sync
                WHERE status = 'OVERDUE'
                  AND customer_id IS NOT NULL
                  AND EXTRACT(YEAR  FROM due_date) = :py
                  AND EXTRACT(MONTH FROM due_date) = :pm
                GROUP BY customer_id, customer_name, customer_cpf_cnpj
            ),
            regularizados AS (
                SELECT DISTINCT p.customer_id
                FROM asaas_payments_sync p
                JOIN overdue_prev o ON o.customer_id = p.customer_id
                WHERE p.status IN ('RECEIVED', 'CONFIRMED')
                  AND p.credit_date IS NOT NULL
                  AND p.credit_date >= :from_date
            )
            SELECT
                o.customer_id, o.customer_name AS nome, o.customer_cpf_cnpj AS cnpj,
                o.valor_vencido,
                CASE WHEN r.customer_id IS NOT NULL THEN true ELSE false END AS pagou
            FROM overdue_prev o
            LEFT JOIN regularizados r ON r.customer_id = o.customer_id
        """), {"py": py, "pm": pm, "from_date": prev_first}).fetchall()
    except Exception:
        rows = []

    # Itaú (itau_boletos) — mesmos clientes vencidos do mês anterior, chave
    # por cpf_cnpj (banco separado do Asaas, sem sobreposição de clientes).
    try:
        rows_itau = db2.execute(text("""
            WITH overdue_prev AS (
                SELECT cpf_cnpj, MAX(pagador) AS pagador, SUM(valor_titulo) AS valor_vencido
                FROM itau_boletos
                WHERE status = 'vencida'
                  AND cpf_cnpj IS NOT NULL
                  AND EXTRACT(YEAR  FROM data_vencimento) = :py
                  AND EXTRACT(MONTH FROM data_vencimento) = :pm
                GROUP BY cpf_cnpj
            ),
            regularizados AS (
                SELECT DISTINCT b.cpf_cnpj
                FROM itau_boletos b
                JOIN overdue_prev o ON o.cpf_cnpj = b.cpf_cnpj
                WHERE b.status = 'paga'
                  AND b.data_pagamento IS NOT NULL
                  AND b.data_pagamento >= :from_date
            )
            SELECT
                o.cpf_cnpj AS cnpj, o.pagador AS nome, o.valor_vencido,
                CASE WHEN r.cpf_cnpj IS NOT NULL THEN true ELSE false END AS pagou
            FROM overdue_prev o
            LEFT JOIN regularizados r ON r.cpf_cnpj = o.cpf_cnpj
        """), {"py": py, "pm": pm, "from_date": prev_first}).fetchall()
    except Exception:
        rows_itau = []
    db2.close()

    def _fmt(raw):
        d = (raw or "").replace(".", "").replace("/", "").replace("-", "").strip()
        if len(d) == 14:
            return f"{d[:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:]}"
        if len(d) == 11:
            return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
        return raw or ""

    def _row(r):
        return {
            "nome":         r.nome or "Não identificado",
            "cnpj":         _fmt(r.cnpj),
            "valor_vencido": round(float(r.valor_vencido or 0), 2),
            "pagou":        bool(r.pagou),
        }

    clientes = [_row(r) for r in rows] + [_row(r) for r in rows_itau]
    clientes.sort(key=lambda c: (not c["pagou"], -c["valor_vencido"]))

    return {"mes_ref": f"{pm:02d}/{py}", "clientes": clientes}


@router.get("/sync-status")
async def get_sync_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retorna quando foi o último sync do Asaas e quantos registros há no banco local."""
    try:
        row = db.execute(text("""
            SELECT MAX(synced_at) AS last_sync, COUNT(*) AS total
            FROM asaas_payments_sync
        """)).fetchone()
        return {
            "last_sync": row.last_sync.isoformat() if row and row.last_sync else None,
            "total_payments": row.total if row else 0,
            "sync_interval_minutes": _asaas_sync_interval_minutes,
        }
    except Exception:
        return {"last_sync": None, "total_payments": 0, "sync_interval_minutes": 20}


@router.post("/sync-now")
async def trigger_sync(
    current_user: User = Depends(get_current_user),
):
    """Dispara um sync manual imediato (admin)."""
    from app.services.asaas_sync import run_sync
    result = await run_sync()
    return result


# ─────────────────────────────────────────────
# NOTAS DE VENCIDOS (vencimento planejado + observação)
# ─────────────────────────────────────────────

class VencidoNotaUpsert(BaseModel):
    vencimento_planejado: Optional[str] = None  # YYYY-MM-DD
    observacao: Optional[str] = None


@router.get("/vencidos-notas")
def get_vencidos_notas(
    mes: int = Query(..., ge=1, le=12),
    ano: int = Query(..., ge=2020),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models.extra import VencidoNota
    notas = db.query(VencidoNota).filter(
        VencidoNota.mes == mes,
        VencidoNota.ano == ano,
    ).all()
    return {
        n.cnpj: {
            "vencimento_planejado": str(n.vencimento_planejado) if n.vencimento_planejado else None,
            "observacao": n.observacao,
        }
        for n in notas
    }


@router.put("/vencidos-notas/{cnpj}")
def upsert_vencido_nota(
    cnpj: str,
    mes: int = Query(..., ge=1, le=12),
    ano: int = Query(..., ge=2020),
    data: VencidoNotaUpsert = Body(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models.extra import VencidoNota
    from datetime import date as _date

    nota = db.query(VencidoNota).filter(
        VencidoNota.cnpj == cnpj,
        VencidoNota.mes == mes,
        VencidoNota.ano == ano,
    ).first()

    if not nota:
        nota = VencidoNota(cnpj=cnpj, mes=mes, ano=ano)
        db.add(nota)

    if data.vencimento_planejado is not None:
        try:
            nota.vencimento_planejado = _date.fromisoformat(data.vencimento_planejado) if data.vencimento_planejado else None
        except ValueError:
            nota.vencimento_planejado = None
    else:
        nota.vencimento_planejado = None

    nota.observacao = data.observacao
    db.commit()
    return {"ok": True}


# ─────────────────────────────────────────────
# TEMPLATE XLSX + UPLOAD EM LOTE
# ─────────────────────────────────────────────

@router.get("/vencidos-template")
async def download_vencidos_template(
    mes: int = Query(..., ge=1, le=12),
    ano: int = Query(..., ge=2020),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Gera planilha xlsx com a lista de vencidos do mês + notas existentes."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment
    from fastapi.responses import Response as FastResponse
    from app.models.extra import VencidoNota
    from datetime import date as _date
    import calendar as _cal

    _last_day = _cal.monthrange(ano, mes)[1]
    _inicio   = _date(ano, mes, 1)
    _lim      = _date(ano, mes, _last_day)

    # Mesma consulta da tabela da tela (lista de vencidos): agrupada por
    # CNPJ + banco + faixa de atraso, com TODAS as colunas (valor, vencimento,
    # dias, banco, email, descrição, nº do boleto). Assim a planilha sai
    # idêntica ao que aparece na tela. + id_smart via histórico de faturamento.
    _eff_aps_due_t = effective_due_date_sql("aps.due_date")
    _eff_ib_venc_t = effective_due_date_sql("ib.data_vencimento")
    _eff_min_due_t = effective_due_date_sql("MIN(due_date)")
    try:
        rows = db.execute(text(f"""
            WITH asaas_venc AS (
                SELECT aps.customer_cpf_cnpj AS cnpj, aps.customer_name AS nome,
                       'Asaas' AS banco, aps.value, aps.due_date,
                       aps.description, aps.invoice_number AS num_boleto, acs.email,
                       CASE
                           WHEN (CURRENT_DATE - ({_eff_aps_due_t})) BETWEEN 1  AND 4  THEN '1-4'
                           WHEN (CURRENT_DATE - ({_eff_aps_due_t})) BETWEEN 5  AND 7  THEN '5-7'
                           WHEN (CURRENT_DATE - ({_eff_aps_due_t})) BETWEEN 8  AND 15 THEN '8-15'
                           WHEN (CURRENT_DATE - ({_eff_aps_due_t})) BETWEEN 16 AND 30 THEN '16-30'
                           ELSE '31+'
                       END AS bucket
                FROM asaas_payments_sync aps
                LEFT JOIN (
                    SELECT DISTINCT ON (cpf_cnpj) cpf_cnpj, email
                    FROM asaas_customers_sync ORDER BY cpf_cnpj, id
                ) acs ON acs.cpf_cnpj = aps.customer_cpf_cnpj
                WHERE aps.status = 'OVERDUE'
                  AND aps.due_date >= :inicio AND aps.due_date <= :lim
                  AND CURRENT_DATE > ({_eff_aps_due_t})
            ),
            itau_venc AS (
                SELECT ib.cpf_cnpj AS cnpj, ib.pagador AS nome,
                       'Itaú' AS banco, ib.valor_titulo AS value, ib.data_vencimento AS due_date,
                       ib.description, ib.nosso_numero AS num_boleto, acs.email,
                       CASE
                           WHEN (CURRENT_DATE - ({_eff_ib_venc_t})) BETWEEN 1  AND 4  THEN '1-4'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc_t})) BETWEEN 5  AND 7  THEN '5-7'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc_t})) BETWEEN 8  AND 15 THEN '8-15'
                           WHEN (CURRENT_DATE - ({_eff_ib_venc_t})) BETWEEN 16 AND 30 THEN '16-30'
                           ELSE '31+'
                       END AS bucket
                FROM itau_boletos ib
                LEFT JOIN (
                    SELECT DISTINCT ON (cpf_cnpj) cpf_cnpj, email
                    FROM asaas_customers_sync ORDER BY cpf_cnpj, id
                ) acs ON acs.cpf_cnpj = REGEXP_REPLACE(ib.cpf_cnpj, '[^0-9]', '', 'g')
                WHERE ib.status = 'vencida'
                  AND ib.data_vencimento >= :inicio AND ib.data_vencimento <= :lim
                  AND CURRENT_DATE > ({_eff_ib_venc_t})
            ),
            combined AS (SELECT * FROM asaas_venc UNION ALL SELECT * FROM itau_venc),
            grp AS (
                SELECT cnpj, MAX(nome) AS nome, banco,
                       SUM(value) AS valor,
                       MIN(due_date) AS vencimento_orig,
                       (CURRENT_DATE - ({_eff_min_due_t}))::int AS dias,
                       MAX(email) AS email, MAX(description) AS description,
                       STRING_AGG(DISTINCT num_boleto::text, ', ') AS num_boleto
                FROM combined
                WHERE due_date IS NOT NULL
                GROUP BY cnpj, banco, bucket
            ),
            id_smart_map AS (
                SELECT REGEXP_REPLACE(id_smart, '[^0-9]', '', 'g') AS cnpj_raw,
                       MAX(id_smart) AS id_smart
                FROM billing_client_summaries GROUP BY 1
            )
            SELECT
                REGEXP_REPLACE(g.cnpj, '[^0-9]', '', 'g') AS cnpj_raw,
                g.nome, g.banco, g.valor, g.vencimento_orig, g.dias,
                g.email, g.description, g.num_boleto,
                -- Prefere o id_smart do histórico de faturamento; se o cliente
                -- não tem histórico (ex.: boleto avulso no Asaas), monta pelo
                -- padrão do sistema: 'ss_' + CPF/CNPJ (11 ou 14 dígitos).
                COALESCE(
                    m.id_smart,
                    CASE WHEN LENGTH(REGEXP_REPLACE(g.cnpj, '[^0-9]', '', 'g')) IN (11, 14)
                         THEN 'ss_' || REGEXP_REPLACE(g.cnpj, '[^0-9]', '', 'g')
                         ELSE '' END
                ) AS id_smart
            FROM grp g
            LEFT JOIN id_smart_map m
                ON m.cnpj_raw = REGEXP_REPLACE(g.cnpj, '[^0-9]', '', 'g')
            ORDER BY g.valor DESC
        """), {"inicio": _inicio, "lim": _lim}).fetchall()
    except Exception as _e:
        print(f"⚠️  vencidos-template query: {_e}")
        rows = []

    notas = {
        n.cnpj: n
        for n in db.query(VencidoNota).filter(
            VencidoNota.mes == mes,
            VencidoNota.ano == ano,
        ).all()
    }

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"Vencidos {mes:02d}-{ano}"

    header_fill = PatternFill("solid", fgColor="3CB54A")
    header_font = Font(color="FFFFFF", bold=True, size=10)
    lock_fill   = PatternFill("solid", fgColor="F3F4F6")
    lock_font   = Font(color="9CA3AF", size=9)

    headers = [
        ("ID_Smart",          16),
        ("Cliente",           34),
        ("CNPJ",              20),
        ("Valor",             14),
        ("Vencimento",        13),
        ("Dias",               7),
        ("Banco",             10),
        ("Email",             30),
        ("Descrição Boleto",  42),
        ("Nº Boleto",         18),
        ("Venc. Planejado",   18),
        ("Observação",        42),
    ]

    for col, (h, width) in enumerate(headers, 1):
        cell           = ws.cell(row=1, column=col, value=h)
        cell.fill      = header_fill
        cell.font      = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[chr(64 + col)].width = width

    ws.row_dimensions[1].height = 22

    def _fmt_cnpj(raw: str) -> str:
        d = (raw or "").strip()
        if len(d) == 14:
            return f"{d[:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:]}"
        if len(d) == 11:
            return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
        return raw or ""

    # Descrição dos boletos Itaú (o relatório do Itaú não traz descrição) — mesma regra da tela.
    def _descricao(r):
        if r.description:
            return r.description
        if r.banco == "Itaú":
            return _descricao_itau(r.vencimento_orig) or ""
        return ""

    def _lock(col, value, align="left"):
        c = ws.cell(row=i, column=col, value=value)
        c.fill = lock_fill; c.font = lock_font
        c.alignment = Alignment(horizontal=align)
        return c

    for i, r in enumerate(rows, 2):
        cnpj_raw = r.cnpj_raw or ""
        nota     = notas.get(cnpj_raw)
        vp_val   = str(nota.vencimento_planejado) if nota and nota.vencimento_planejado else ""
        obs_val  = nota.observacao if nota and nota.observacao else ""

        # Colunas de referência (fundo cinza) — vêm do sistema, não editar
        _lock(1, r.id_smart or "")
        _lock(2, r.nome or "")
        _lock(3, _fmt_cnpj(cnpj_raw))
        cval = _lock(4, float(r.valor or 0), "right"); cval.number_format = "#,##0.00"
        cvenc = _lock(5, r.vencimento_orig or "", "center")
        if r.vencimento_orig:
            cvenc.number_format = "DD/MM/YYYY"
        _lock(6, int(r.dias or 0), "center")
        _lock(7, r.banco or "", "center")
        _lock(8, r.email or "", "left")
        _lock(9, _descricao(r), "left")
        _lock(10, (r.num_boleto or "").strip(", "), "left")

        # Colunas editáveis (fundo branco) — Venc. Planejado e Observação
        c11 = ws.cell(row=i, column=11, value=vp_val)
        c11.font = Font(size=9); c11.alignment = Alignment(horizontal="center")
        c12 = ws.cell(row=i, column=12, value=obs_val)
        c12.font = Font(size=9); c12.alignment = Alignment(horizontal="left")

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"vencidos_{ano}_{mes:02d}.xlsx"
    return FastResponse(
        content=buf.read(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/vencidos-upload")
async def upload_vencidos_planilha(
    mes: int = Query(..., ge=1, le=12),
    ano: int = Query(..., ge=2020),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Lê xlsx enviado e faz upsert em lote dos campos Venc. Planejado e Observação."""
    import openpyxl
    from app.models.extra import VencidoNota
    from datetime import date as _date

    content = await file.read()
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Arquivo inválido. Envie um .xlsx.")

    ws   = wb.active
    rows = list(ws.iter_rows(values_only=True))

    if len(rows) < 2:
        raise HTTPException(status_code=400, detail="Planilha vazia ou sem dados.")

    header   = [str(h or "").strip().lower() for h in rows[0]]
    cnpj_idx = next((i for i, h in enumerate(header) if "cnpj" in h), None)
    vp_idx   = next((i for i, h in enumerate(header) if "venc" in h and "plan" in h), None)
    obs_idx  = next((i for i, h in enumerate(header) if "observ" in h), None)

    if cnpj_idx is None or vp_idx is None or obs_idx is None:
        raise HTTPException(
            status_code=400,
            detail="Colunas obrigatórias não encontradas. Use a planilha modelo com colunas: CNPJ, Venc. Planejado, Observação",
        )

    updated = 0
    errors  = []
    notas_vistas: dict = {}

    for row_num, row in enumerate(rows[1:], 2):
        if not row or len(row) <= max(cnpj_idx, vp_idx, obs_idx):
            continue

        raw_cnpj = str(row[cnpj_idx] or "").replace(".", "").replace("/", "").replace("-", "").strip()
        if not raw_cnpj or raw_cnpj in ("None", "nan"):
            continue

        vp_raw  = str(row[vp_idx]  or "").strip()
        obs_raw = str(row[obs_idx] or "").strip()

        vp_date = None
        if vp_raw and vp_raw not in ("None", "nan"):
            try:
                vp_date = _date.fromisoformat(vp_raw[:10])
            except ValueError:
                try:
                    parts   = vp_raw.split("/")
                    vp_date = _date(int(parts[2]), int(parts[1]), int(parts[0]))
                except Exception:
                    errors.append(f"Linha {row_num}: data inválida '{vp_raw}'")
                    continue

        # o mesmo CNPJ pode aparecer em várias linhas (um cliente com mais de um boleto vencido):
        # a nota é por cliente, então reaproveita a já tratada nesta planilha (a última linha vale)
        nota = notas_vistas.get(raw_cnpj)
        if nota is None:
            nota = db.query(VencidoNota).filter(
                VencidoNota.cnpj == raw_cnpj,
                VencidoNota.mes  == mes,
                VencidoNota.ano  == ano,
            ).first()
            if not nota:
                nota = VencidoNota(cnpj=raw_cnpj, mes=mes, ano=ano)
                db.add(nota)
            notas_vistas[raw_cnpj] = nota

        nota.vencimento_planejado = vp_date
        nota.observacao           = obs_raw or None
        updated += 1

    db.commit()
    return {"updated": updated, "errors": errors}
