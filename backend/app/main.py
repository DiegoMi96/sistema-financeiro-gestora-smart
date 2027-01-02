import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.database import Base, engine

# Importa todos os modelos para criar tabelas
import app.models
import app.models.extra          # PaymentRecord, AIAnalysis, AsaasPaymentSync
import app.models.contestation   # ContestationCycle, ContestationItem, ContestationCredit
import app.models.comissionamento  # ComissaoExtrato

# Importa routers
from app.routers import auth, billing, dashboard
from app.routers.settings import router as settings_router
from app.routers.cobranca import router as cobranca_router
from app.routers.analyst      import router as analyst_router
from app.services.asaas_client import router as asaas_router
from app.routers.previsibilidade import router as previsibilidade_router
from app.routers.contestation import router as contestation_router
from app.routers.clients        import router as clients_router
from app.routers.attention      import router as attention_router
from app.routers.analyst_commission import router as analyst_commission_router
from app.routers.organograma    import router as organograma_router, public_router as organograma_public_router
from app.routers.sheets         import router as sheets_router
from app.routers.comissionamento import router as comissionamento_router
from app.routers.cadastro_publico import router as cadastro_publico_router
from app.routers.apresentacao import router as apresentacao_router

# ── Cria enums de contestação antes do create_all (evita UniqueViolation) ──
def _ensure_contestation_enums():
    from sqlalchemy import text
    from app.database import SessionLocal
    db = SessionLocal()
    try:
        for enum_name, values in [
            ("contestationcyclestatus", ["rascunho","revisao","aprovado","enviado","credito_parcial","credito_total","encerrado"]),
            ("contestationitemtype",    ["valor_acima_contrato","pcte_adicional_indevido","linha_nao_identificada","transferencia","cs"]),
            ("contestationitemstatus",  ["detectado","contestar","ignorar","enviado","aceito","rejeitado"]),
        ]:
            exists = db.execute(text(
                "SELECT 1 FROM pg_type WHERE typname = :n"
            ), {"n": enum_name}).fetchone()
            if not exists:
                vals = ", ".join(f"'{v}'" for v in values)
                db.execute(text(f"CREATE TYPE {enum_name} AS ENUM ({vals})"))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] contestation enums skipped: {e}")
    finally:
        db.close()

_ensure_contestation_enums()

# ── Cria tabelas (checkfirst evita erro de sequence duplicada) ─
Base.metadata.create_all(bind=engine, checkfirst=True)

# ── Migrations incrementais (ADD COLUMN IF NOT EXISTS) ────────
def _run_migrations():
    from sqlalchemy import text
    from app.database import SessionLocal
    db = SessionLocal()

    # Adiciona novos valores ao enum userrole (PostgreSQL exige commit imediato)
    try:
        for v in ("logistica", "backoffice", "comercial"):
            db.execute(text(f"ALTER TYPE userrole ADD VALUE IF NOT EXISTS '{v}'"))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] enum update skipped: {e}")

    # Novo status "erro" pra ciclo de faturamento (04/08/2026) — antes uma
    # falha no motor deixava o ciclo com aparência de "ainda não processado"
    # (RASCUNHO, 0 linhas), sem nenhum aviso visível.
    try:
        # O tipo billingstatus no Postgres guarda os valores pelo NOME do
        # membro Python (RASCUNHO/REVISAO/APROVADO/FECHADO, maiúsculo), não
        # pelo .value ("rascunho" etc — só usado nas comparações em Python,
        # graças ao mixin `str`). Confirmado testando o insert via ORM:
        # manda literalmente 'ERRO', não 'erro'. Mesma classe de bug do
        # enum userrole (ver task "Corrigir erro ao criar usuário com
        # perfil Backoffice") — SQLAlchemy usa .name por padrão sem
        # values_callable.
        db.execute(text("ALTER TYPE billingstatus ADD VALUE IF NOT EXISTS 'ERRO'"))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] billingstatus enum update skipped: {e}")

    # Garante que billing_cycles.created_at existe (usado na sync de clientes)
    try:
        db.execute(text("""
            DO $$ BEGIN
                ALTER TABLE billing_cycles ADD COLUMN IF NOT EXISTS created_at
                    TIMESTAMPTZ DEFAULT NOW();
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.commit()
    except Exception:
        db.rollback()

    # Índices compostos e faltantes — grandes ganhos em queries de status+data
    try:
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_aps_status_due    ON asaas_payments_sync (status, due_date)"))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_aps_credit_date   ON asaas_payments_sync (credit_date)"))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_ib_status_venc    ON itau_boletos (status, data_vencimento)"))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_ib_pagamento      ON itau_boletos (data_pagamento)"))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_ba_cycle_created  ON billing_adjustments (cycle_id, created_at DESC)"))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] index creation skipped: {e}")

    cols = [
        ("billing_adjustments", "analista",        "VARCHAR(100)"),
        ("billing_adjustments", "consultor",        "VARCHAR(150)"),
        ("billing_adjustments", "num_fatura",       "VARCHAR(50)"),
        ("billing_adjustments", "data_vencimento",  "DATE"),
        ("billing_adjustments", "ofensor",          "VARCHAR(50)"),
        # Novos campos da base completa
        ("billing_lines", "id_pedido",             "VARCHAR(255)"),
        ("billing_lines", "id_contrato",           "VARCHAR(255)"),
        ("billing_lines", "franquia_mb",           "FLOAT"),
        ("billing_lines", "reajuste_2024_pct",     "FLOAT"),
        ("billing_lines", "reajuste_2025_pct",     "FLOAT"),
        ("itau_boletos",  "description",            "TEXT"),
        ("asaas_payments_sync", "invoice_number",   "VARCHAR(50)"),
        ("billing_cycles", "error_message",         "TEXT"),
        ("billing_cycles", "data_inicio",           "DATE"),
        ("billing_cycles", "data_fim",              "DATE"),
        ("asaas_payments_sync", "original_due_date", "DATE"),
        ("asaas_payments_sync", "date_created", "DATE"),                 # quando o boleto foi criado no Asaas (régua: aviso de lançamento)
        ("client_profiles", "telefone2", "VARCHAR(30)"),
        ("client_profiles", "email2", "VARCHAR(150)"),
        ("client_profiles", "cnpj_manual", "BOOLEAN DEFAULT FALSE"),
        ("client_profiles", "arquivado", "BOOLEAN DEFAULT FALSE"),
        ("client_profiles", "arquivado_em", "TIMESTAMPTZ"),
        ("client_profiles", "arquivado_motivo", "VARCHAR(200)"),
        ("cobranca_etapas", "wa_texto", "TEXT"),
        ("cobranca_etapas", "layout", "TEXT"),
        ("cobranca_etapas", "itau", "TEXT"),              # texto/layout próprios dos boletos do Itaú (26/11/2026)
        ("cobranca_etapas", "anexa_boleto", "BOOLEAN DEFAULT FALSE"),    # etapa que leva o boleto (PDF do Itaú / link do Asaas)
        ("billing_client_summaries", "total_clube",      "FLOAT DEFAULT 0"),
        ("billing_client_summaries", "total_desc_clube", "FLOAT DEFAULT 0"),
    ]
    try:
        cols.append(("users", "custom_role_key", "VARCHAR(100)"))
        cols.append(("users", "can_view_smt",    "BOOLEAN"))
        cols.append(("users", "can_view_comissao", "BOOLEAN"))
        # Resto de ALL_PERMISSIONS (27/09/2026) — colunas que faltavam e
        # faziam a Gestão de Acessos descartar em silêncio quase toda
        # permissão individual (ver comentário no model User). Mesma ordem
        # de app/core/permissions.py::ALL_PERMISSIONS.
        cols.append(("users", "can_view_faturamento", "BOOLEAN"))
        cols.append(("users", "can_view_logistica", "BOOLEAN"))
        cols.append(("users", "can_view_organograma", "BOOLEAN"))
        cols.append(("users", "can_edit_organograma", "BOOLEAN"))
        cols.append(("users", "can_view_controladoria", "BOOLEAN"))
        cols.append(("users", "can_view_configuracoes", "BOOLEAN"))
        cols.append(("users", "can_create_adjustment", "BOOLEAN"))
        cols.append(("users", "can_approve_adjustment", "BOOLEAN"))
        cols.append(("users", "can_upload_files", "BOOLEAN"))
        cols.append(("users", "can_sync_asaas", "BOOLEAN"))
        cols.append(("users", "can_view_financial_values", "BOOLEAN"))
        cols.append(("users", "can_export_excel", "BOOLEAN"))
        cols.append(("users", "can_export_pdf", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_indicadores", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_dre", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_sales", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_ops", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_logistics", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_rh", "BOOLEAN"))
        cols.append(("users", "can_view_ctrl_fluxo_caixa", "BOOLEAN"))
        cols.append(("users", "can_view_fat_ciclos", "BOOLEAN"))
        cols.append(("users", "can_view_fat_ciclo_detalhe", "BOOLEAN"))
        cols.append(("users", "can_view_fat_cliente_detalhe", "BOOLEAN"))
        cols.append(("users", "can_view_fat_clientes", "BOOLEAN"))
        cols.append(("users", "can_view_fat_diagnostico_ia", "BOOLEAN"))
        cols.append(("users", "can_view_cont_ciclos", "BOOLEAN"))
        cols.append(("users", "can_view_cont_ciclo_detalhe", "BOOLEAN"))
        cols.append(("users", "can_view_cont_allcom", "BOOLEAN"))
        cols.append(("users", "can_view_guardiao", "BOOLEAN"))
        cols.append(("users", "can_view_estoque", "BOOLEAN"))
        cols.append(("users", "can_view_est_dashboard", "BOOLEAN"))
        cols.append(("users", "can_view_est_geral", "BOOLEAN"))
        cols.append(("users", "can_view_est_smart", "BOOLEAN"))
        cols.append(("users", "can_view_est_smt", "BOOLEAN"))
        cols.append(("users", "can_view_est_upload", "BOOLEAN"))
        cols.append(("users", "can_view_est_saida_dashboard", "BOOLEAN"))
        cols.append(("users", "can_view_est_saida_resumo", "BOOLEAN"))
        cols.append(("users", "can_view_est_saida_dia", "BOOLEAN"))
        cols.append(("users", "can_view_est_saida_retornos", "BOOLEAN"))
        cols.append(("users", "can_view_est_canc_dashboard", "BOOLEAN"))
        cols.append(("users", "can_view_est_canc_multa", "BOOLEAN"))
        cols.append(("users", "can_view_est_config", "BOOLEAN"))
        cols.append(("users", "can_view_grd_dashboard", "BOOLEAN"))
        cols.append(("users", "can_view_grd_importacoes", "BOOLEAN"))
        cols.append(("users", "can_view_grd_timeline", "BOOLEAN"))
        cols.append(("users", "can_view_grd_analises", "BOOLEAN"))
        cols.append(("users", "can_view_grd_envios", "BOOLEAN"))
        cols.append(("users", "can_view_grd_nao_acionados", "BOOLEAN"))
        cols.append(("users", "can_view_grd_upload", "BOOLEAN"))
        cols.append(("users", "can_view_grd_alerts", "BOOLEAN"))
        cols.append(("users", "can_view_grd_history", "BOOLEAN"))
        cols.append(("users", "can_view_grd_historico_mensal", "BOOLEAN"))
        cols.append(("users", "can_view_grd_clientes", "BOOLEAN"))
        cols.append(("users", "can_view_grd_configuracoes", "BOOLEAN"))
        # Comissionamento — granular por aba/perfil (28/09/2026)
        cols.append(("users", "can_view_com_consolidado", "BOOLEAN"))
        cols.append(("users", "can_view_com_executivo", "BOOLEAN"))
        cols.append(("users", "can_view_com_vendedor", "BOOLEAN"))
        cols.append(("users", "can_view_com_dealer", "BOOLEAN"))
        cols.append(("users", "can_view_com_indicadores", "BOOLEAN"))
        cols.append(("users", "can_view_com_projeto_especial", "BOOLEAN"))
        cols.append(("users", "can_view_com_gestor_operacoes", "BOOLEAN"))
        cols.append(("users", "can_view_com_diretor_comercial", "BOOLEAN"))
        cols.append(("users", "can_view_com_diretor_adm", "BOOLEAN"))
        cols.append(("users", "can_view_com_cadastro", "BOOLEAN"))
        cols.append(("users", "can_view_com_importar", "BOOLEAN"))
        cols.append(("cobranca_envios", "manual", "BOOLEAN"))      # Cobrança v2 — e-mail gerado à mão na Carteira (04/12/2026)
        for table, col, typ in cols:
            db.execute(text(f"""
                DO $$ BEGIN
                    ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {typ};
                EXCEPTION WHEN others THEN NULL;
                END $$;
            """))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] add columns skipped: {e}")

    # C1 (auditoria 02/01/2027): client_id de billing_adjustments era NOT NULL
    # no banco mas o modelo Python já declara nullable=True. Ajuste nunca foi
    # criado no sistema legado, impedindo qualquer ajuste manual.
    try:
        db.execute(text("""
            ALTER TABLE billing_adjustments
                ALTER COLUMN client_id DROP NOT NULL;
        """))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[migrations] billing_adjustments.client_id nullable: {e}")

    finally:
        db.close()

_run_migrations()

# ── Lifespan (background sync) ────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    from app.services.asaas_sync import sync_loop
    from app.services.comissionamento_retention import retention_loop
    from app.services.cobranca import regua_loop
    from app.services.analyst_commission_freeze import freeze_loop
    tasks = [asyncio.create_task(sync_loop()), asyncio.create_task(retention_loop()), asyncio.create_task(regua_loop()),
             asyncio.create_task(freeze_loop())]
    yield
    for task in tasks:
        task.cancel()
    for task in tasks:
        try:
            await task
        except asyncio.CancelledError:
            pass

# ── App ───────────────────────────────────────────────────────
app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    # Segurança: docs/openapi só em DEBUG. Em produção não expõe o mapa da API.
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
    openapi_url="/openapi.json" if settings.DEBUG else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in [settings.FRONTEND_URL, settings.CONTROLADORIA_URL, "http://localhost:3000"] if o],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(billing.router)
app.include_router(cobranca_router)   # régua de cobrança (aba Cobrança do Faturamento)
app.include_router(dashboard.router)
app.include_router(analyst_router)
app.include_router(asaas_router)
app.include_router(settings_router)
app.include_router(previsibilidade_router)
app.include_router(contestation_router)
app.include_router(clients_router)
app.include_router(analyst_commission_router)   # aba Comissionamento dos analistas (adimplência)
app.include_router(attention_router)   # aba Atenção do Faturamento (clientes proporcional/desconto)
app.include_router(organograma_router)
app.include_router(organograma_public_router)   # fotos do organograma (público — <img src>)
app.include_router(sheets_router)
app.include_router(comissionamento_router)
app.include_router(cadastro_publico_router)   # recebe o formulário do link público (sem login, só escrita)
app.include_router(apresentacao_router)       # link público de apresentação da Controladoria (token, só leitura)


@app.get("/health")
def health():
    return {"status": "ok", "version": settings.APP_VERSION}


# ── Seed inicial (admin padrão) ────────────────────────────────
@app.on_event("startup")
def seed_organograma():
    """Popula o organograma inicial se a tabela estiver vazia."""
    from app.database import SessionLocal
    from app.models import OrgMember
    db = SessionLocal()
    try:
        if db.query(OrgMember).count() > 0:
            return
        # ── Raízes ──────────────────────────────────────────────
        paulo  = OrgMember(name="Paulo Attie",   role_title="CEO & CO-FOUNDER",      department="Diretoria", member_type="CLT", sort_order=0,  show_in_institucional=True, show_in_comercial=True)
        diego_m = OrgMember(name="Diego Moleiro", role_title="CO-FOUNDER",           department="Diretoria", member_type="CLT", sort_order=1,  show_in_institucional=True, show_in_comercial=False)
        db.add_all([paulo, diego_m])
        db.flush()

        # ── Nível 2 ──────────────────────────────────────────────
        diego_mir = OrgMember(name="Diego Miranda",   role_title="Dir. Administrativo",  department="Administrativo", member_type="CLT", parent_id=paulo.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        thalles   = OrgMember(name="Thalles Marques", role_title="Gerente Operacional",  department="Operações",      member_type="CLT", parent_id=paulo.id, sort_order=1, show_in_institucional=True, show_in_comercial=False)
        johnny    = OrgMember(name="Johnny Herbert",  role_title="Dir. Comercial",       department="Comercial",      member_type="CLT", parent_id=paulo.id, sort_order=2, show_in_institucional=True, show_in_comercial=True)
        db.add_all([diego_mir, thalles, johnny])
        db.flush()

        # ── Administrativo ───────────────────────────────────────
        carlo  = OrgMember(name="Carlo Augusto", role_title="Lider de Contas a Receber", department="Administrativo", member_type="CLT", parent_id=diego_mir.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        mel    = OrgMember(name="Melissa",        role_title="Analista Administrativo/DP", department="Administrativo", member_type="CLT", parent_id=diego_mir.id, sort_order=1, show_in_institucional=True, show_in_comercial=False)
        fern   = OrgMember(name="Fernanda",       role_title="Facilitis",               department="Administrativo", member_type="CLT", parent_id=diego_mir.id, sort_order=2, show_in_institucional=True, show_in_comercial=False)
        jur    = OrgMember(name="Jurídico",       role_title="Jurídico",                department="Administrativo", member_type="Vaga", is_vacancy=True, parent_id=diego_mir.id, sort_order=3, show_in_institucional=True, show_in_comercial=False)
        cont   = OrgMember(name="Contabilidade",  role_title="Contabilidade",           department="Administrativo", member_type="Vaga", is_vacancy=True, parent_id=diego_mir.id, sort_order=4, show_in_institucional=True, show_in_comercial=False)
        db.add_all([carlo, mel, fern, jur, cont])
        db.flush()

        brenda = OrgMember(name="Brenda Moreira", role_title="Analista Contas a Receber", department="Administrativo", member_type="CLT", parent_id=carlo.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        db.add(brenda)
        db.flush()

        # ── Operações ────────────────────────────────────────────
        jonathan = OrgMember(name="Jonathan Oliveira",  role_title="Suporte Técnico N2", department="Operações", member_type="CLT", parent_id=thalles.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        gabriel_a = OrgMember(name="Gabriel (Allcom)",  role_title="Engenharia",          department="Operações", member_type="PJ",  parent_id=thalles.id, sort_order=1, show_in_institucional=True, show_in_comercial=False)
        lucas    = OrgMember(name="Lucas Oliveira",     role_title="Lider de Logística",  department="Operações", member_type="CLT", parent_id=thalles.id, sort_order=2, show_in_institucional=True, show_in_comercial=False)
        gabriela_b = OrgMember(name="Gabriela",         role_title="Backoffice",          department="Operações", member_type="CLT", parent_id=thalles.id, sort_order=3, show_in_institucional=True, show_in_comercial=False)
        db.add_all([jonathan, gabriel_a, lucas, gabriela_b])
        db.flush()

        amanda  = OrgMember(name="Amanda Oliva",    role_title="Suporte Técnico N2", department="Operações", member_type="CLT", parent_id=jonathan.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        gabriel_o = OrgMember(name="Gabriel Oliveira", role_title="Suporte Técnico N2", department="Operações", member_type="CLT", parent_id=jonathan.id, sort_order=1, show_in_institucional=True, show_in_comercial=False)
        daniel  = OrgMember(name="Daniel",          role_title="Analista de Logística", department="Operações", member_type="CLT", parent_id=lucas.id,    sort_order=0, show_in_institucional=True, show_in_comercial=False)
        db.add_all([amanda, gabriel_o, daniel])
        db.flush()

        luiz = OrgMember(name="Luiz", role_title="Suporte Técnico N1", department="Operações", member_type="CLT", parent_id=gabriel_o.id, sort_order=0, show_in_institucional=True, show_in_comercial=False)
        db.add(luiz)
        db.flush()

        # ── Comercial ────────────────────────────────────────────
        decio   = OrgMember(name="Décio",    role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=0, show_in_institucional=True, show_in_comercial=True)
        vitoria = OrgMember(name="Vitória",  role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=1, show_in_institucional=True, show_in_comercial=True)
        claudia = OrgMember(name="Claudia",  role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=2, show_in_institucional=True, show_in_comercial=True)
        renato  = OrgMember(name="Renato",   role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=3, show_in_institucional=True, show_in_comercial=True)
        patrick = OrgMember(name="Patrick",  role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=4, show_in_institucional=True, show_in_comercial=True)
        henrique = OrgMember(name="Henrique", role_title="Gerente de EXP", department="Comercial", member_type="CLT", parent_id=johnny.id, sort_order=5, show_in_institucional=True, show_in_comercial=True)
        db.add_all([decio, vitoria, claudia, renato, patrick, henrique])
        db.flush()

        julia    = OrgMember(name="Julia",    role_title="Vendedor", department="Comercial", member_type="CLT", parent_id=decio.id,   sort_order=0, show_in_institucional=True, show_in_comercial=True)
        gab_vend = OrgMember(name="Gabriela", role_title="Vendedor", department="Comercial", member_type="CLT", parent_id=vitoria.id, sort_order=0, show_in_institucional=True, show_in_comercial=True)
        daiane   = OrgMember(name="Daiane",   role_title="Vendedor", department="Comercial", member_type="CLT", parent_id=claudia.id, sort_order=0, show_in_institucional=True, show_in_comercial=True)
        embreve  = OrgMember(name="Em breve", role_title="Vendedor", department="Comercial", member_type="Vaga", is_vacancy=True, parent_id=renato.id, sort_order=0, show_in_institucional=True, show_in_comercial=True)
        db.add_all([julia, gab_vend, daiane, embreve])
        db.commit()
        print("✅ Organograma inicial criado.")
    except Exception as e:
        db.rollback()
        print(f"[seed_organograma] erro: {e}")
    finally:
        db.close()


@app.on_event("startup")
def seed_admin():
    from app.database import SessionLocal
    from app.models import User, UserRole
    from app.core.security import hash_password

    db = SessionLocal()
    try:
        if not db.query(User).filter(User.email == "admin@gestorasmart.com.br").first():
            import os, secrets
            # Segurança: não usar senha padrão conhecida. Usa GSM_ADMIN_PASSWORD do
            # ambiente; se ausente, gera uma aleatória forte e a imprime no log uma vez.
            admin_pwd = os.getenv("GSM_ADMIN_PASSWORD") or secrets.token_urlsafe(18)
            db.add(User(
                name="Administrador",
                email="admin@gestorasmart.com.br",
                hashed_password=hash_password(admin_pwd),
                role=UserRole.ADMIN,
            ))
            db.commit()
            if os.getenv("GSM_ADMIN_PASSWORD"):
                print("✅ Usuário admin criado: admin@gestorasmart.com.br (senha via GSM_ADMIN_PASSWORD)")
            else:
                print(f"✅ Usuário admin criado: admin@gestorasmart.com.br | SENHA GERADA (troque já): {admin_pwd}")
    finally:
        db.close()


