from __future__ import annotations

import enum


class UserType(str, enum.Enum):
    employee = "employee"
    client = "client"


class AccessRole(str, enum.Enum):
    viewer = "viewer"
    editor = "editor"


class DataSourceType(str, enum.Enum):
    postgres = "postgres"
    mysql = "mysql"
    mssql = "mssql"
    clickhouse = "clickhouse"
    api = "api"
    excel = "excel"


class DatasetType(str, enum.Enum):
    sql = "sql"
    api = "api"
    excel = "excel"


class ChartType(str, enum.Enum):
    line = "line"
    bar = "bar"
    horizontal_bar = "horizontal_bar"
    area = "area"
    scatter = "scatter"
    composed = "composed"
    pie = "pie"
    funnel = "funnel"
    wordcloud = "wordcloud"
    table = "table"
    metric = "metric"
