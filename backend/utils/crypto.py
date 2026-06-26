from __future__ import annotations

import json

from cryptography.fernet import Fernet

from backend.config import ENCRYPTION_KEY


class EncryptionError(RuntimeError):
    pass


def _get_fernet() -> Fernet:
    if not ENCRYPTION_KEY:
        raise EncryptionError("APP encryption key is not configured")
    return Fernet(ENCRYPTION_KEY)


def encrypt_json(payload: dict) -> str:
    data = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    token = _get_fernet().encrypt(data)
    return token.decode("utf-8")


def decrypt_json(token: str) -> dict:
    data = _get_fernet().decrypt(token.encode("utf-8"))
    return json.loads(data.decode("utf-8"))
