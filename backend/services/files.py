from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import UploadFile

from backend.config import UPLOADS_DIR


def resolve_uploads_dir() -> Path:
    path = Path(UPLOADS_DIR)
    if not path.is_absolute():
        root_dir = Path(__file__).resolve().parents[2]
        path = root_dir / path
    path.mkdir(parents=True, exist_ok=True)
    return path


async def save_upload_file(upload: UploadFile) -> Path:
    uploads_dir = resolve_uploads_dir()
    suffix = Path(upload.filename or "upload").suffix
    filename = f"{uuid.uuid4().hex}{suffix}"
    dest = uploads_dir / filename
    with dest.open("wb") as buffer:
        while True:
            chunk = await upload.read(1024 * 1024)
            if not chunk:
                break
            buffer.write(chunk)
    await upload.close()
    return dest
