import uuid

from pydantic import Field

from backend.shared.schemas.common import APIModel


class DataPreview(APIModel):
    source_id: uuid.UUID | None = None
    dataset_id: uuid.UUID | None = None
    rows: list[dict] = Field(default_factory=list)
    columns: list[str] = Field(default_factory=list)
