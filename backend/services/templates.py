from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

TEMPLATE_RE = re.compile(r"\{\{\s*(\w+)(?::([^}]+))?\s*\}\}")


def _template_context() -> dict[str, date | datetime]:
    now = datetime.now(timezone.utc)
    today = now.date()
    start_of_week = today - timedelta(days=today.weekday())
    end_of_week = start_of_week + timedelta(days=6)
    start_of_month = today.replace(day=1)
    if today.month == 12:
        next_month = date(today.year + 1, 1, 1)
    else:
        next_month = date(today.year, today.month + 1, 1)
    end_of_month = next_month - timedelta(days=1)
    start_of_year = date(today.year, 1, 1)
    end_of_year = date(today.year, 12, 31)

    return {
        "now": now,
        "today": today,
        "yesterday": today - timedelta(days=1),
        "start_of_week": start_of_week,
        "end_of_week": end_of_week,
        "start_of_month": start_of_month,
        "end_of_month": end_of_month,
        "start_of_year": start_of_year,
        "end_of_year": end_of_year,
    }


def render_template_str(value: str) -> str:
    if "{{" not in value:
        return value
    context = _template_context()

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        fmt = match.group(2)
        data = context.get(key)
        if data is None:
            return match.group(0)
        if isinstance(data, (datetime, date)):
            return data.strftime(fmt) if fmt else data.isoformat()
        return str(data)

    return TEMPLATE_RE.sub(_replace, value)


def render_template_value(value: Any) -> Any:
    if isinstance(value, str):
        return render_template_str(value)
    if isinstance(value, list):
        return [render_template_value(item) for item in value]
    if isinstance(value, dict):
        return {key: render_template_value(item) for key, item in value.items()}
    return value
