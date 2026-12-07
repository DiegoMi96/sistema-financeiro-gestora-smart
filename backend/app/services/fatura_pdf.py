"""PDF detalhado do cliente num ciclo (o mesmo do Faturamento → cliente → PDF).

Fonte única: o endpoint GET /billing/cycles/{id}/clients/{id_smart}/pdf e o e-mail do ciclo
(anexo "detalhamento da fatura") usam esta função — o PDF baixado e o anexado ficam idênticos.
Extraído de routers/billing.py em 07/12/2026 sem mudar a lógica.
"""
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.models import BillingCycle, BillingClientSummary, BillingAdjustment


def _empresa(db: Session) -> dict:
    """Configurações → Empresa (system_settings empresa_*). Campo vazio = o PDF usa o texto de antes."""
    try:
        rows = db.execute(text("SELECT key, value FROM system_settings WHERE key = ANY(:k)"),
                          {"k": ["empresa_nome", "empresa_cnpj", "empresa_endereco", "empresa_email", "empresa_telefone", "empresa_logo"]}).fetchall()
    except Exception:
        return {}
    return {k.replace("empresa_", ""): (v or "").strip() for k, v in rows}


def _tributos(db: Session) -> list:
    from app.services import tributos as T
    return T.carregar(db)


def pdf_cliente(db: Session, cycle_id: int, id_smart: str) -> tuple:
    """(bytes do PDF, nome do arquivo). LookupError se o cliente não estiver no ciclo."""
    from app.services.pdf_generator import generate_client_invoice_pdf
    from app.models import Client

    cycle   = db.query(BillingCycle).filter(BillingCycle.id == cycle_id).first()
    summary = db.query(BillingClientSummary).filter(
        BillingClientSummary.cycle_id == cycle_id,
        BillingClientSummary.id_smart == id_smart
    ).first()
    adjs    = db.query(BillingAdjustment).filter(
        BillingAdjustment.cycle_id == cycle_id,
        BillingAdjustment.id_smart == id_smart
    ).all()
    client  = db.query(Client).filter(Client.id_smart == id_smart).first()

    if not summary:
        raise LookupError("Cliente não encontrado no ciclo")

    cpf_cnpj_raw = id_smart.replace("ss_", "").replace("SS_", "")

    # SQL GROUP BY — substitui ORM + iteração Python sobre potencialmente milhares de linhas.
    # Retorna ~10 linhas (uma por grupo×operadora) em vez de N linhas individuais.
    agg_rows = db.execute(
        text("""
            SELECT
                CASE
                    WHEN status IN ('Ativo', 'Suspenso') OR status LIKE 'Aguardando%%' THEN 'ativo'
                    WHEN status = 'Cancelamento'  THEN 'cancelamento'
                    WHEN status = 'Pré-ativo'     THEN 'pre_ativo'
                    WHEN lower(status) = 'frete'  THEN 'frete'
                    WHEN lower(status) = 'pacote mensageria' THEN 'mensageria'
                    ELSE 'outros'
                END AS grupo,
                upper(operadora) AS operadora,
                COUNT(*)                                                             AS qtd,
                COALESCE(SUM(mensalidade_cobrada), 0)                               AS mens,
                COALESCE(SUM(ativacao_cobrada), 0)                                  AS atv,
                COALESCE(SUM(CASE WHEN COALESCE(excedente_cobrado,0) > 0
                                  THEN COALESCE(credito_simcard_kb, 0)
                                  ELSE 0 END), 0) / 1024.0                          AS mb_exc,
                COUNT(*) FILTER (WHERE COALESCE(sms_cobrado, 0) > 0)                AS qtd_sms
            FROM billing_lines
            WHERE cycle_id = :cid AND id_smart = :smart
            GROUP BY 1, 2
        """),
        {"cid": cycle_id, "smart": id_smart}
    ).fetchall()

    # Dados do Asaas: external_reference (id_smart exato) > cpf_cnpj (fallback)
    asaas_cust = None
    try:
        asaas_cust = db.execute(
            text("""
                SELECT name, email, phone, mobile_phone,
                       address, address_number, complement, province, city, state, postal_code
                FROM asaas_customers_sync
                WHERE external_reference = :id_smart
                ORDER BY synced_at DESC LIMIT 1
            """),
            {"id_smart": id_smart}
        ).fetchone()
        if not asaas_cust:
            asaas_cust = db.execute(
                text("""
                    SELECT name, email, phone, mobile_phone,
                           address, address_number, complement, province, city, state, postal_code
                    FROM asaas_customers_sync
                    WHERE cpf_cnpj = :cpf
                    ORDER BY synced_at DESC LIMIT 1
                """),
                {"cpf": cpf_cnpj_raw}
            ).fetchone()
    except Exception:
        pass

    nome_fallback = getattr(summary, "nome_cliente", None) or None
    due_date = getattr(summary, "due_date", None)

    # Nº da fatura no Asaas — casa por external_reference (id_smart exato) e,
    # como o sync do Asaas não preenche esse campo hoje, cai pro fallback por
    # CPF/CNPJ. Filtra pelo vencimento do ciclo pra achar a fatura certa (o
    # mesmo cliente tem uma linha por mês em asaas_payments_sync).
    asaas_invoice_number = None
    try:
        row = db.execute(
            text("""
                SELECT invoice_number FROM asaas_payments_sync
                WHERE (external_reference = :id_smart OR customer_cpf_cnpj = :cpf)
                  AND (:due_date IS NULL OR due_date = :due_date)
                  AND invoice_number IS NOT NULL
                ORDER BY (external_reference = :id_smart) DESC, synced_at DESC
                LIMIT 1
            """),
            {"id_smart": id_smart, "cpf": cpf_cnpj_raw, "due_date": due_date}
        ).fetchone()
        asaas_invoice_number = row.invoice_number if row else None
    except Exception:
        pass

    # Nosso Número do boleto Itaú — casa pelo CPF/CNPJ (a coluna vem com
    # pontuação no relatório importado, ex. "48.836.642/0001-51") +
    # vencimento do ciclo.
    itau_nosso_numero = None
    try:
        row = db.execute(
            text("""
                SELECT nosso_numero FROM itau_boletos
                WHERE regexp_replace(cpf_cnpj, '\\D', '', 'g') = :cpf
                  AND (:due_date IS NULL OR data_vencimento = :due_date)
                ORDER BY uploaded_at DESC LIMIT 1
            """),
            {"cpf": cpf_cnpj_raw, "due_date": due_date}
        ).fetchone()
        itau_nosso_numero = row.nosso_numero if row else None
    except Exception:
        pass

    # Clube Smart: linhas de parcela, desconto de frete e mensalidade do Clube (tabela "Serviço extra" do PDF)
    try:
        extras = db.execute(
            text("""
                SELECT status, nome_pedido, total_linha FROM billing_lines
                 WHERE cycle_id = :cid AND id_smart = :smart
                   AND status IN ('Parcela Excedente', 'Parcela Multa', 'Desconto Frete Clube Smart', 'Clube Smart')
                 ORDER BY id
            """),
            {"cid": cycle_id, "smart": id_smart}
        ).fetchall()
    except Exception:
        extras = []

    output = generate_client_invoice_pdf(
        cycle, agg_rows, summary, adjs,
        extras=extras,
        client=client,
        asaas_cust=asaas_cust,
        nome_override=nome_fallback,
        cpf_cnpj_override=cpf_cnpj_raw,
        asaas_invoice_number=asaas_invoice_number,
        itau_nosso_numero=itau_nosso_numero,
        empresa=_empresa(db),
        tributos=_tributos(db),
    )

    return output.getvalue(), f"Fatura_{id_smart}_{cycle.month:02d}{cycle.year}.pdf"
