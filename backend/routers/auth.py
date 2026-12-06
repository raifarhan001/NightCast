from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from typing import List
from uuid import UUID

from config import settings
from database import get_db
import models
import schemas
import auth

router = APIRouter(prefix="/auth", tags=["auth"])


def _should_use_secure_cookie(request: Request) -> bool:
    if settings.COOKIE_SECURE is not None:
        return settings.COOKIE_SECURE
    if settings.is_production:
        return True
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    return proto == "https"


def _set_session_cookies(response: Response, request: Request, access_token: str) -> None:
    cookie_secure = _should_use_secure_cookie(request)
    cookie_samesite = "lax"

    response.set_cookie(
        key="access_token",
        value=f"Bearer {access_token}",
        httponly=True,
        max_age=2592000,
        samesite=cookie_samesite,
        secure=cookie_secure,
        path="/",
    )
    response.set_cookie(
        key="nightcast_token",
        value=access_token,
        httponly=True,
        max_age=2592000,
        samesite=cookie_samesite,
        secure=cookie_secure,
        path="/",
    )


@router.post("/register", response_model=schemas.Token, status_code=status.HTTP_201_CREATED)
def register(
    request: Request,
    response: Response,
    user_data: schemas.UserCreate,
    db: Session = Depends(get_db),
):
    clean_email = user_data.email.strip().lower()
    existing_user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    bootstrap_email = settings.ADMIN_BOOTSTRAP_EMAIL.strip().lower()
    if bootstrap_email:
        is_admin = clean_email == bootstrap_email
    else:
        is_admin = db.query(models.User.id).count() == 0

    hashed_password = auth.get_password_hash(user_data.password)
    new_user = models.User(
        email=clean_email,
        hashed_password=hashed_password,
        is_admin=is_admin,
    )

    try:
        db.add(new_user)
        db.flush()

        if not bootstrap_email and is_admin:
            earlier = (
                db.query(models.User.id)
                .filter(models.User.id != new_user.id)
                .first()
            )
            if earlier:
                new_user.is_admin = False

        primary_profile = models.Profile(
            user_id=new_user.id,
            name="Primary Profile",
            avatar_url="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256&h=256",
        )
        db.add(primary_profile)
        db.flush()

        db.add(models.Setting(profile_id=primary_profile.id))
        db.commit()
        db.refresh(new_user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    access_token = auth.create_access_token(
        data={"sub": new_user.email.strip().lower(), "is_admin": bool(new_user.is_admin)}
    )
    _set_session_cookies(response, request, access_token)

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "is_admin": new_user.is_admin,
        "user": new_user,
    }


@router.post("/login", response_model=schemas.Token)
def login(
    request: Request,
    response: Response,
    login_data: schemas.UserLogin,
    db: Session = Depends(get_db),
):
    clean_email = login_data.email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if not user or not auth.verify_password(login_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )

    access_token = auth.create_access_token(
        data={"sub": user.email.strip().lower(), "is_admin": bool(user.is_admin)}
    )
    _set_session_cookies(response, request, access_token)

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "is_admin": user.is_admin,
        "user": user,
    }


@router.post("/logout")
async def logout(request: Request, response: Response):
    for tok in auth.extract_all_tokens(request):
        await auth.revoke_token(tok)

    cookie_secure = _should_use_secure_cookie(request)
    cookie_samesite = "lax"
    response.delete_cookie("access_token", path="/", httponly=True, samesite=cookie_samesite, secure=cookie_secure)
    response.delete_cookie("nightcast_token", path="/", httponly=True, samesite=cookie_samesite, secure=cookie_secure)
    response.delete_cookie("profile_id", path="/", samesite=cookie_samesite, secure=cookie_secure)
    return {"message": "Successfully logged out"}


@router.get("/me", response_model=schemas.UserResponse)
def get_me(current_user: models.User = Depends(auth.get_current_user)):
    return current_user


@router.get("/profiles", response_model=List[schemas.ProfileResponse])
def get_profiles(
    current_user: models.User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    profiles = (
        db.query(models.Profile)
        .options(joinedload(models.Profile.settings))
        .filter(models.Profile.user_id == current_user.id)
        .all()
    )
    if not profiles:
        default_profile = auth._get_or_create_default_profile(db, current_user)
        profiles = [default_profile]
    return profiles


@router.post("/profiles", response_model=schemas.ProfileResponse)
def create_profile(
    profile_data: schemas.ProfileCreate,
    current_user: models.User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    existing_count = db.query(models.Profile.id).filter(models.Profile.user_id == current_user.id).count()
    if existing_count >= 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maximum of 5 profiles allowed per account",
        )

    new_profile = models.Profile(
        user_id=current_user.id,
        name=profile_data.name,
        avatar_url=profile_data.avatar_url
        or "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256&h=256",
    )
    db.add(new_profile)
    db.flush()
    db.add(models.Setting(profile_id=new_profile.id))
    db.commit()
    db.refresh(new_profile)
    return new_profile


@router.delete("/profiles/{profile_id}")
def delete_profile(
    profile_id: UUID,
    current_user: models.User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    profile = (
        db.query(models.Profile)
        .filter(models.Profile.id == profile_id, models.Profile.user_id == current_user.id)
        .first()
    )
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found")

    count = db.query(models.Profile.id).filter(models.Profile.user_id == current_user.id).count()
    if count <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last remaining profile")

    db.delete(profile)
    db.commit()
    return {"message": "Profile deleted"}


@router.get("/settings", response_model=schemas.SettingResponse)
def get_settings(
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    settings_obj = db.query(models.Setting).filter(models.Setting.profile_id == active_profile.id).first()
    if not settings_obj:
        settings_obj = models.Setting(profile_id=active_profile.id)
        db.add(settings_obj)
        db.commit()
        db.refresh(settings_obj)
    return settings_obj


@router.put("/settings", response_model=schemas.SettingResponse)
def update_settings(
    settings_data: schemas.SettingUpdate,
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    settings_obj = db.query(models.Setting).filter(models.Setting.profile_id == active_profile.id).first()
    if not settings_obj:
        settings_obj = models.Setting(profile_id=active_profile.id)
        db.add(settings_obj)

    if settings_data.theme is not None:
        settings_obj.theme = settings_data.theme
    if settings_data.autoplay is not None:
        settings_obj.autoplay = settings_data.autoplay
    if settings_data.subtitles_enabled is not None:
        settings_obj.subtitles_enabled = settings_data.subtitles_enabled
    if settings_data.preferred_language is not None:
        settings_obj.preferred_language = settings_data.preferred_language

    db.commit()
    db.refresh(settings_obj)
    return settings_obj
