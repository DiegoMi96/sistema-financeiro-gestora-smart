from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from pydantic import BaseModel, EmailStr, create_model
from typing import Optional, List
from datetime import datetime
import time
from collections import defaultdict

from app.database import get_db
from app.models import User, UserRole, AuditLog
from app.core.security import verify_password, hash_password, create_access_token, decode_token
from app.core.permissions import (
    ROLE_PERMISSIONS, ROLE_LABELS, get_permission,
    get_manager_scope, target_in_scope, ALL_PERMISSIONS,
)

router = APIRouter(prefix="/auth", tags=["Autenticação"])
# auto_error=False: retorna None (em vez de 401) quando Authorization header ausente,
# permitindo que get_current_user tente o cookie antes de rejeitar.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

_LOGIN_ATTEMPTS: dict[str, list[float]] = defaultdict(list)
_LOGIN_MAX = 5
_LOGIN_WINDOW = 15 * 60  # 15 minutos


def _check_rate_limit(ip: str) -> None:
    now = time.time()
    _LOGIN_ATTEMPTS[ip] = [t for t in _LOGIN_ATTEMPTS[ip] if now - t < _LOGIN_WINDOW]
    if len(_LOGIN_ATTEMPTS[ip]) >= _LOGIN_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Muitas tentativas de login. Aguarde 15 minutos.",
        )


# ─────────────────────────────────────────────
# SCHEMAS
# ─────────────────────────────────────────────

class Token(BaseModel):
    access_token: str
    token_type: str
    user: dict


# Um campo Optional[bool]=None por permissão de ALL_PERMISSIONS, gerado a
# partir da lista única (não duplicado à mão nos dois schemas abaixo) — bug
# real corrigido em 27/09/2026: metade das permissões (Faturamento, Estoque,
# Guardião granular, Controladoria, etc.) nunca tinha campo aqui, então a
# Gestão de Acessos deixava marcar o toggle mas o FastAPI descartava o campo
# em silêncio (Pydantic ignora chave não declarada no schema por padrão) —
# essas permissões nunca eram salvas como individual, sempre caíam no padrão
# do perfil. Ver também as colunas correspondentes em app/models/__init__.py.
_PERM_FIELDS = {perm: (Optional[bool], None) for perm in ALL_PERMISSIONS}

UserCreate = create_model(
    "UserCreate",
    name=(str, ...),
    email=(EmailStr, ...),
    password=(str, ...),
    role=(UserRole, UserRole.CONTAS_RECEBER),
    custom_role_key=(Optional[str], None),
    **_PERM_FIELDS,
)

UserUpdate = create_model(
    "UserUpdate",
    name=(Optional[str], None),
    email=(Optional[EmailStr], None),  # antes não dava pra editar (achado pelo Diego)
    role=(Optional[UserRole], None),
    custom_role_key=(Optional[str], None),
    is_active=(Optional[bool], None),
    **_PERM_FIELDS,
)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


def _can_view_comissao_analistas(user: User, db) -> bool:
    if user.role == UserRole.ADMIN:
        return True
    if db is None:
        return False
    try:
        from app.models import AnalystSalary
        return db.query(AnalystSalary.id).filter(AnalystSalary.user_id == user.id).first() is not None
    except Exception:
        return False


def user_to_dict(user: User, db=None) -> dict:
    custom_role_key = getattr(user, "custom_role_key", None)

    # Resolve label do perfil personalizado se houver
    role_label = ROLE_LABELS.get(user.role, str(user.role))
    if custom_role_key and db is not None:
        try:
            from app.routers.settings import SystemSetting
            row = db.query(SystemSetting).filter(SystemSetting.key == "custom_roles").first()
            if row and row.value:
                import json as _json
                for cr in _json.loads(row.value):
                    if cr.get("slug") == custom_role_key:
                        role_label = cr.get("label", custom_role_key)
                        break
        except Exception:
            pass

    return {
        "id":              user.id,
        "name":            user.name,
        "email":           user.email,
        "role":            user.role,
        "role_label":      role_label,
        "custom_role_key": custom_role_key,
        "is_active":       user.is_active,
        "permissions": {
            **{perm: get_permission(user, perm, db)
               for perm in ROLE_PERMISSIONS[UserRole.ADMIN].keys()},
            # Aba Comissionamento (analistas) — calculada, sem coluna: admin ou analista cadastrado
            "can_view_fat_comissao": _can_view_comissao_analistas(user, db),
        },
        # Valor bruto da coluna individual (None = "segue o perfil", nunca
        # decidido) — diferente de "permissions" acima, que já resolve pro
        # valor efetivo e por isso não dá pra saber se foi ou não decidido
        # individualmente. Usado pelo indicador "X pendente(s)" na tela de
        # Gestão de Acessos (28/09/2026, pedido do Diego).
        "permission_overrides": {
            perm: getattr(user, perm, None)
            for perm in ROLE_PERMISSIONS[UserRole.ADMIN].keys()
        },
        # Área de gestão restrita (None = irrestrito/Admin) — usada pelo
        # frontend pra saber se o usuário logado é um "gestor de área" e
        # deve enxergar só uma fatia da tela de Gestão de Acessos.
        "manager_scope": get_manager_scope(user, db) if db is not None else None,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


# ─────────────────────────────────────────────
# DEPENDÊNCIA — usuário atual
# ─────────────────────────────────────────────

def get_current_user(
    token_header: Optional[str] = Depends(oauth2_scheme),
    access_token: Optional[str] = Cookie(default=None),
    db: Session = Depends(get_db),
) -> User:
    # Cookie tem prioridade (A2); header Bearer fica como fallback para compatibilidade.
    token = access_token or token_header
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token inválido ou expirado",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_exception

    payload = decode_token(token)
    if not payload:
        raise credentials_exception

    user_id = payload.get("sub")
    if not user_id:
        raise credentials_exception

    user = db.query(User).filter(User.id == int(user_id), User.is_active == True).first()
    if not user:
        raise credentials_exception

    return user


# ─────────────────────────────────────────────
# ROTAS
# ─────────────────────────────────────────────

def _set_auth_cookie(response: Response, token: str) -> None:
    from app.config import settings
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        secure=not settings.DEBUG,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        domain=settings.COOKIE_DOMAIN or None,
        path="/",
    )


@router.post("/login", response_model=Token)
def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    ip = request.client.host if request.client else "unknown"
    _check_rate_limit(ip)

    user = db.query(User).filter(User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        _LOGIN_ATTEMPTS[ip].append(time.time())
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email ou senha incorretos",
        )
    if not user.is_active:
        raise HTTPException(status_code=400, detail="Usuário inativo")

    _LOGIN_ATTEMPTS.pop(ip, None)
    token = create_access_token({"sub": str(user.id), "role": user.role})
    _set_auth_cookie(response, token)

    # Auditoria
    db.add(AuditLog(user_id=user.id, action="auth.login", entity="user", entity_id=user.id))
    db.commit()

    return {"access_token": token, "token_type": "bearer", "user": user_to_dict(user, db)}


@router.post("/logout")
def logout(response: Response):
    from app.config import settings
    response.delete_cookie(
        key="access_token",
        domain=settings.COOKIE_DOMAIN or None,
        path="/",
    )
    return {"message": "Logout realizado"}


@router.get("/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user_to_dict(current_user, db)


@router.post("/change-password")
def change_password(
    data: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Senha atual incorreta")

    current_user.hashed_password = hash_password(data.new_password)
    db.commit()
    return {"message": "Senha alterada com sucesso"}


# ─── Gestão de Usuários (Admin only) ──────────────────────────

@router.get("/users")
def list_users(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_permission(current_user, "can_manage_users", db):
        raise HTTPException(status_code=403, detail="Sem permissão")
    scope = get_manager_scope(current_user, db)
    users = db.query(User).order_by(User.name).all()
    if scope is not None:
        # Gestor de área: só enxerga usuários de perfis Analista da própria área.
        users = [u for u in users if target_in_scope(scope, u.role, u.custom_role_key, db)]
    return [user_to_dict(u, db) for u in users]


@router.post("/users", status_code=201)
def create_user(
    data: UserCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_permission(current_user, "can_manage_users", db):
        raise HTTPException(status_code=403, detail="Sem permissão")

    scope = get_manager_scope(current_user, db)
    if scope is not None and not target_in_scope(scope, data.role, data.custom_role_key, db):
        raise HTTPException(status_code=403, detail="Você só pode criar usuários dentro da sua área de gestão")

    if db.query(User).filter(User.email == data.email).first():
        raise HTTPException(status_code=400, detail="E-mail já cadastrado")

    user = User(
        name=data.name,
        email=data.email,
        hashed_password=hash_password(data.password),
        role=data.role,
        custom_role_key=data.custom_role_key,
    )
    # Aplica TODAS as permissões individuais (era uma lista manual de 6 campos
    # aqui — bug real: qualquer permissão fora dessa lista era descartada na
    # criação, mesmo já existindo na tela e no schema UserCreate).
    for perm in ALL_PERMISSIONS:
        setattr(user, perm, getattr(data, perm, None))
    db.add(user)
    db.add(AuditLog(
        user_id=current_user.id, action="user.create",
        entity="user", details={"email": data.email, "role": data.role}
    ))
    db.commit()
    db.refresh(user)
    return user_to_dict(user, db)


@router.put("/users/{user_id}")
def update_user(
    user_id: int,
    data: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_permission(current_user, "can_manage_users", db):
        raise HTTPException(status_code=403, detail="Sem permissão")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    scope = get_manager_scope(current_user, db)
    if scope is not None:
        if not target_in_scope(scope, user.role, user.custom_role_key, db):
            raise HTTPException(status_code=403, detail="Usuário fora da sua área de gestão")
        new_role = data.role if data.role is not None else user.role
        new_custom_role_key = data.custom_role_key if data.custom_role_key is not None else user.custom_role_key
        if not target_in_scope(scope, new_role, new_custom_role_key, db):
            raise HTTPException(status_code=403, detail="Você não pode atribuir esse perfil")

    if data.email is not None and data.email != user.email:
        if db.query(User).filter(User.email == data.email, User.id != user_id).first():
            raise HTTPException(status_code=400, detail="E-mail já cadastrado por outro usuário")

    # Campos enviados como null por quem edita: só valem pros que PODEM ser nulos —
    # perfil personalizado (custom_role_key) e as permissões individuais (None = "segue
    # o perfil"). Antes era exclude_none=True, que descartava esse null: trocar um usuário
    # de um perfil personalizado (ex.: "Gestor de Operações") para um perfil nativo mudava o
    # role mas MANTINHA o custom_role_key — e o perfil personalizado continuava mandando
    # nas permissões, "voltando" o acesso pro perfil antigo (achado 09/10/2026, Johnny).
    _anulaveis = {"custom_role_key", *ALL_PERMISSIONS}
    for field, value in data.model_dump(exclude_unset=True).items():
        if value is None and field not in _anulaveis:
            continue
        setattr(user, field, value)

    db.add(AuditLog(
        user_id=current_user.id, action="user.update",
        entity="user", entity_id=user_id
    ))
    db.commit()
    db.refresh(user)
    return user_to_dict(user, db)


@router.delete("/users/{user_id}")
def deactivate_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_permission(current_user, "can_manage_users", db):
        raise HTTPException(status_code=403, detail="Sem permissão")
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Não é possível desativar seu próprio usuário")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    scope = get_manager_scope(current_user, db)
    if scope is not None and not target_in_scope(scope, user.role, user.custom_role_key, db):
        raise HTTPException(status_code=403, detail="Usuário fora da sua área de gestão")

    user.is_active = False
    db.commit()
    return {"message": "Usuário desativado"}


# Tabelas com FK nullable pra users.id — limpas (SET NULL) antes de excluir de
# vez, pra preservar o histórico/auditoria sem travar o DELETE. Não inclui
# billing_adjustments.created_by_id nem payment_records.created_by_id, que são
# NOT NULL de propósito (exigência de auditoria financeira — ver except abaixo).
_NULLABLE_USER_REFS = [
    ("client_reajustes",     "applied_by"),
    ("billing_cycles",       "created_by"),
    ("billing_cycles",       "approved_by"),
    ("billing_adjustments",  "approved_by_id"),
    ("audit_logs",           "user_id"),
    ("ai_analyses",          "created_by"),
    ("contestation_cycles",  "created_by"),
    ("contestation_cycles",  "approved_by"),
    ("contestation_items",   "reviewed_by"),
    ("contestation_credits", "created_by"),
    ("allcom_pedidos",       "uploaded_by"),
]


@router.delete("/users/{user_id}/permanent")
def delete_user_permanently(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Exclusão DEFINITIVA (diferente de desativar). Pedido do Diego 01/08/2026:
    "se o cara não faz parte da empresa é melhor excluir" — reduzir acesso
    acumulado em vez de só marcar como inativo.
    """
    if not get_permission(current_user, "can_manage_users", db):
        raise HTTPException(status_code=403, detail="Sem permissão")
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Não é possível excluir seu próprio usuário")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    scope = get_manager_scope(current_user, db)
    if scope is not None and not target_in_scope(scope, user.role, user.custom_role_key, db):
        raise HTTPException(status_code=403, detail="Usuário fora da sua área de gestão")

    for table, col in _NULLABLE_USER_REFS:
        db.execute(text(f"UPDATE {table} SET {col} = NULL WHERE {col} = :uid"), {"uid": user_id})

    try:
        db.delete(user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Não é possível excluir definitivamente: este usuário criou ajustes de "
                "faturamento ou pagamentos manuais que precisam manter o vínculo por "
                "exigência de auditoria financeira. Desative o acesso em vez de excluir."
            ),
        )

    db.add(AuditLog(user_id=current_user.id, action="user.delete_permanent", entity="user", entity_id=user_id))
    db.commit()
    return {"message": "Usuário excluído definitivamente"}
    return {"message": "Usuário desativado"}


@router.get("/smt-url")
def smt_url(current_user: User = Depends(get_current_user)):
    """Retorna a URL do dashboard SMT externo."""
    from app.config import settings
    return {"url": settings.SMT_URL}


@router.get("/controladoria-url")
def controladoria_sso_url(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Gera URL SSO para o dashboard externo incluindo quais abas o usuário pode ver."""
    if not get_permission(current_user, "can_view_controladoria", db):
        raise HTTPException(status_code=403, detail="Sem permissão para Controladoria")
    import os
    sso_key = os.getenv("CONTROLADORIA_SSO_KEY", "")
    if not sso_key:
        raise HTTPException(status_code=503, detail="SSO não configurado")

    tab_map = {
        "dre":         "can_view_ctrl_dre",
        "fluxo_caixa": "can_view_ctrl_fluxo_caixa",
        "balanco":     "can_view_ctrl_balanco",
        "indicadores": "can_view_ctrl_indicadores",
    }
    allowed_tabs = [tab for tab, perm in tab_map.items() if get_permission(current_user, perm, db)]

    url = f"https://dashboard.gestorasmart.com.br/sso?key={sso_key}"
    if allowed_tabs:
        url += f"&tabs={','.join(allowed_tabs)}"
    return {"url": url}
