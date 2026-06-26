from __future__ import annotations


def _normalize_sql(sql: str) -> str:
    return sql.strip().rstrip(";")


def validate_select_query(sql: str) -> str:
    if not sql:
        raise ValueError("SQL is required")
    normalized = _normalize_sql(sql)
    if ";" in normalized:
        raise ValueError("Multiple statements are not allowed")
    lowered = normalized.lstrip().lower()
    if not (lowered.startswith("select") or lowered.startswith("with")):
        raise ValueError("Only SELECT queries are allowed")
    return normalized


def build_preview_sql(sql: str, limit: int, offset: int = 0) -> str:
    normalized = validate_select_query(sql)
    safe_limit = max(int(limit), 1)
    safe_offset = max(int(offset), 0)
    return f"SELECT * FROM ({normalized}) AS bi_preview LIMIT {safe_limit} OFFSET {safe_offset}"
