from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any


def _normalize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return json.loads(json.dumps(rows, default=str))


def _get_field_value(row: dict[str, Any], field: str | None) -> Any:
    if not field:
        return None
    value: Any = row
    for part in str(field).split("."):
        if isinstance(value, dict):
            value = value.get(part)
        else:
            return None
    return value


def _try_parse_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        if raw.endswith("Z"):
            raw = f"{raw[:-1]}+00:00"
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            return None
    return None


def _try_parse_float(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            return float(raw)
        except ValueError:
            return None
    return None


def _coerce_pair(left: Any, right: Any) -> tuple[Any, Any]:
    left_dt = _try_parse_datetime(left)
    right_dt = _try_parse_datetime(right)
    if left_dt is not None and right_dt is not None:
        return left_dt, right_dt

    left_num = _try_parse_float(left)
    right_num = _try_parse_float(right)
    if left_num is not None and right_num is not None:
        return left_num, right_num

    return left, right


def _op_compare(left: Any, right: Any, op: str) -> bool:
    if left is None or right is None:
        return False
    left_value, right_value = _coerce_pair(left, right)
    try:
        if op == "gt":
            return left_value > right_value
        if op == "gte":
            return left_value >= right_value
        if op == "lt":
            return left_value < right_value
        if op == "lte":
            return left_value <= right_value
    except TypeError:
        return False
    return False


def _op_between(left: Any, bounds: Any) -> bool:
    if left is None or not isinstance(bounds, (list, tuple)) or len(bounds) < 2:
        return False
    low, high = bounds[0], bounds[1]
    left_low, low_value = _coerce_pair(left, low)
    left_high, high_value = _coerce_pair(left, high)
    try:
        return left_low >= low_value and left_high <= high_value
    except TypeError:
        return False


def _op_in(left: Any, values: Any) -> bool:
    if not isinstance(values, (list, tuple, set)):
        values = [values]
    if isinstance(left, (list, tuple, set)):
        return any(item in values for item in left)
    return left in values


def _op_contains(left: Any, value: Any) -> bool:
    if left is None:
        return False
    if isinstance(left, str):
        return str(value) in left
    if isinstance(left, (list, tuple, set)):
        return value in left
    return str(value) in str(left)


def _apply_single_filter(row: dict[str, Any], definition: dict[str, Any]) -> bool:
    field = definition.get("field")
    op_raw = definition.get("op", "eq")
    op = str(op_raw).lower()
    value = definition.get("value")
    left = _get_field_value(row, field)

    if op in ("eq", "="):
        return left == value
    if op in ("ne", "!="):
        return left != value
    if op in ("gt", ">"):
        return _op_compare(left, value, "gt")
    if op in ("gte", ">="):
        return _op_compare(left, value, "gte")
    if op in ("lt", "<"):
        return _op_compare(left, value, "lt")
    if op in ("lte", "<="):
        return _op_compare(left, value, "lte")
    if op == "between":
        return _op_between(left, value)
    if op == "in":
        return _op_in(left, value)
    if op in ("not_in", "notin"):
        return not _op_in(left, value)
    if op == "contains":
        return _op_contains(left, value)
    if op == "startswith":
        return isinstance(left, str) and left.startswith(str(value))
    if op == "endswith":
        return isinstance(left, str) and left.endswith(str(value))
    if op == "is_null":
        return left is None
    if op == "not_null":
        return left is not None

    return False


def _match_group(row: dict[str, Any], group: dict[str, Any]) -> bool:
    filters = group.get("filters")
    if not isinstance(filters, list) or not filters:
        return True
    logic = str(group.get("logic", "and")).lower()
    checks = []
    for item in filters:
        if isinstance(item, dict) and "filters" in item:
            checks.append(_match_group(row, item))
        elif isinstance(item, dict):
            checks.append(_apply_single_filter(row, item))
    if not checks:
        return True
    if logic == "or":
        return any(checks)
    return all(checks)


def apply_filters(
    rows: list[dict[str, Any]], definition: dict[str, Any] | list[Any] | None
) -> list[dict[str, Any]]:
    if not rows or not definition:
        return rows
    if isinstance(definition, list):
        definition = {"filters": definition}
    if not isinstance(definition, dict):
        return rows
    return [row for row in rows if _match_group(row, definition)]


def apply_filter_groups(
    rows: list[dict[str, Any]], definitions: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    result = rows
    for definition in definitions:
        result = apply_filters(result, definition)
    return result


def _metric_alias(metric: dict[str, Any]) -> str:
    if metric.get("as"):
        return str(metric["as"])
    op = str(metric.get("op", ""))
    field = metric.get("field")
    if op == "count" and (field is None or str(field) in ("*", "")):
        return "count"
    if op == "countd" and (field is None or str(field) in ("*", "")):
        return "countd"
    if field:
        return f"{op}_{field}".replace(" ", "_") if op else str(field)
    return op or "metric"


def apply_aggregation(
    rows: list[dict[str, Any]], aggregation: dict[str, Any] | None
) -> list[dict[str, Any]]:
    if not rows or not aggregation:
        return rows
    if not isinstance(aggregation, dict):
        return rows

    group_by = aggregation.get("group_by") or []
    metrics = aggregation.get("metrics") or []
    if not metrics:
        return rows

    groups: dict[tuple[Any, ...], dict[str, Any]] = {}

    for row in rows:
        key = (
            tuple(_get_field_value(row, field) for field in group_by)
            if group_by
            else ("__all__",)
        )
        group = groups.get(key)
        if group is None:
            group = {field: _get_field_value(row, field) for field in group_by}
            group["_sum"] = {}
            group["_count"] = {}
            group["_countd"] = {}
            group["_min"] = {}
            group["_max"] = {}
            group["_avg_sum"] = {}
            group["_avg_count"] = {}
            groups[key] = group

        for metric in metrics:
            if not isinstance(metric, dict):
                continue
            op = str(metric.get("op", "")).lower()
            field = metric.get("field")
            alias = _metric_alias(metric)
            value = _get_field_value(row, field) if field not in (None, "*") else None

            value_filter = metric.get("value_filter")
            if value_filter is not None and field not in (None, "*"):
                try:
                    raw = (
                        value_filter
                        if isinstance(value_filter, (list, tuple))
                        else [value_filter]
                    )
                    allowed = {str(v) for v in raw}
                except (TypeError, ValueError):
                    allowed = set()
                if allowed and (value is None or str(value) not in allowed):
                    continue

            if op == "count":
                if field in (None, "*") or value is not None:
                    group["_count"][alias] = group["_count"].get(alias, 0) + 1
            elif op == "countd":
                if field in (None, "*"):
                    group["_countd"][alias] = group["_countd"].get(alias, set())
                    group["_countd"][alias].add(id(row))
                elif value is not None:
                    s = group["_countd"].get(alias, set())
                    s.add(value)
                    group["_countd"][alias] = s
            elif op in ("sum", "avg"):
                num = _try_parse_float(value)
                if num is None:
                    continue
                group["_sum"][alias] = group["_sum"].get(alias, 0.0) + num
                if op == "avg":
                    group["_avg_sum"][alias] = group["_avg_sum"].get(alias, 0.0) + num
                    group["_avg_count"][alias] = group["_avg_count"].get(alias, 0) + 1
            elif op == "min":
                if value is None:
                    continue
                current = group["_min"].get(alias)
                if current is None:
                    group["_min"][alias] = value
                else:
                    left_value, right_value = _coerce_pair(value, current)
                    if left_value < right_value:
                        group["_min"][alias] = value
            elif op == "max":
                if value is None:
                    continue
                current = group["_max"].get(alias)
                if current is None:
                    group["_max"][alias] = value
                else:
                    left_value, right_value = _coerce_pair(value, current)
                    if left_value > right_value:
                        group["_max"][alias] = value

    results: list[dict[str, Any]] = []
    for group in groups.values():
        output = {k: v for k, v in group.items() if not k.startswith("_")}
        for alias, value in group["_count"].items():
            output[alias] = value
        for alias, value in group["_countd"].items():
            output[alias] = len(value) if isinstance(value, (set, frozenset)) else value
        for alias, value in group["_sum"].items():
            output[alias] = value
        for alias, value in group["_min"].items():
            output[alias] = value
        for alias, value in group["_max"].items():
            output[alias] = value
        for alias, value in group["_avg_sum"].items():
            count = group["_avg_count"].get(alias, 0)
            v = value / count if count else None
            output[alias] = round(v, 2) if v is not None else None
        results.append(output)

    return _normalize_rows(results)
