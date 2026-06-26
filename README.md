# BI Console

Полностековый сервис для построения дашбордов. Пользователи подключают источники данных, создают датасеты и графики, собирают дашборды с гибким управлением доступом по ролям и тегам.

## Стек

| Слой | Технологии |
|---|---|
| Backend | FastAPI 0.111 · SQLAlchemy 2.0 async · asyncpg · Alembic · slowapi |
| Frontend | React 18.3 · Vite · Recharts · @dnd-kit |
| БД | PostgreSQL |
| Инфраструктура | Docker Compose · GitLab CI/CD |

## Функциональность

- **11 типов графиков:** линейный, столбчатый (вертикальный/горизонтальный), площадь, scatter, комбинированный, круговой, воронка, облако слов, таблица, метрика
- **4 типа источников данных:** PostgreSQL, MySQL, MS SQL, ClickHouse, REST API, Excel
- **Drag-and-drop** переупорядочивание графиков на дашборде
- **Персональные настройки:** своё название дашборда, ширина и подпись графика per-user
- **Права доступа:** явные (по пользователям) и тегово-ролевые; роли viewer / editor
- **Публичные дашборды** — доступ по токену без авторизации
- **Глобальные фильтры** дашборда с логикой AND / OR
- **Плейсхолдеры в датасетах:** `{{today}}`, `{{now}}`, `{{start_of_month}}` и др.
- **Аудит** всех действий; «Войти как» для администратора
- **Светлая / тёмная тема** (системный prefers-color-scheme + ручное переключение)

---

## Быстрый старт (локальная разработка)

### Требования

- Python 3.10+
- Node.js 20+ и Yarn
- PostgreSQL (запущенный локально или удалённо)

### 1. Backend

```bash
# Виртуальное окружение
python -m venv .venv
source .venv/bin/activate      # Linux/macOS
# .venv\Scripts\activate       # Windows

# Зависимости
pip install -r requirements.txt

# Переменные окружения — создать .env.local:
cat > .env.local << 'EOF'
DB_USER=your_user
DB_PASS=your_password
DB_HOST=localhost
DB_PORT=5432
DB_NAME=your_db
ENCRYPTION_KEY=<сгенерировать ниже>
CORS_ORIGINS=http://localhost:8081
EOF

# Сгенерировать ENCRYPTION_KEY:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# Применить миграции
alembic -c alembic.ini upgrade head

# Запуск (порт 8002)
python -m backend.main
```

Проверка: `GET http://localhost:8002/api/health`

### 2. Frontend

```bash
cd frontend
yarn install
yarn dev        # порт 8081, /api → localhost:8002
```

---

## Docker (продакшен)

PostgreSQL запускается как отдельный системный сервис, не входит в compose.

```bash
# Сборка образов
docker build -t bi-backend:latest  -f backend/Dockerfile  .
docker build -t bi-frontend:latest -f frontend/Dockerfile .

# Запуск
docker compose up -d
```

| Сервис | Порт |
|---|---|
| Backend (FastAPI) | 8002 |
| Frontend (nginx) | 8081 |

Тома: `/opt/bi_service/uploads` → `/app/backend/uploads` — файлы Excel.

---

## Переменные окружения

Приложение читает `.env.common` (в git), затем `.env.local` (dev) или `.env.prod` (prod, не в git).  
Переключение на prod: `ENV=prod`.

| Переменная | Описание |
|---|---|
| `DB_USER`, `DB_PASS`, `DB_HOST`, `DB_PORT`, `DB_NAME` | Подключение к PostgreSQL |
| `ENCRYPTION_KEY` | Fernet-ключ для шифрования секретов источников данных в БД |
| `AUTH_SECRET` | Секрет для подписи JWT |
| `CORS_ORIGINS` | Разрешённые Origins через запятую |
| `UPLOADS_DIR` | Каталог загрузок Excel (в Docker: `/app/backend/uploads`) |
| `ENV` | `prod` — подключает `.env.prod` |

**Bitrix OAuth (опционально):**  
`BITRIX_CLIENT_ID`, `BITRIX_CLIENT_SECRET`, `BITRIX_REDIRECT_URI`, `BITRIX_PORTAL`, `BITRIX_FIRST_ADMIN_ID`

---

## Структура проекта

```
├── backend/
│   ├── api/routes/         # FastAPI роутеры (auth, dashboards, datasets, charts, …)
│   ├── auth/               # JWT, Bitrix OAuth, RBAC-декораторы
│   ├── core/app/           # Фабрика приложения, CORS, логирование, middleware
│   ├── models/             # SQLAlchemy ORM-модели
│   ├── services/           # Бизнес-логика (datasets, sql, transforms, templates, …)
│   ├── shared/schemas/     # Pydantic-схемы
│   └── utils/crypto.py     # Fernet-шифрование
├── frontend/
│   └── src/
│       ├── pages/          # Страницы (Dashboards, Charts, Datasets, Sources, Admin, …)
│       ├── components/     # Переиспользуемые компоненты
│       ├── styles/         # Design system (CSS-переменные, компоненты)
│       └── api/index.js    # Все обращения к API
├── migration/versions/     # Alembic-миграции
└── docker-compose.yml
```

---

## API (обзор)

Все маршруты под префиксом `/api`.

| Группа | Маршруты |
|---|---|
| Авторизация | `POST /auth/jwt/login`, `GET /auth/users/me`, `POST /auth/bitrix/login` |
| Дашборды | `GET/POST /dashboards`, `PATCH/DELETE /dashboards/{id}` |
| — Персональные настройки | `GET/PATCH /dashboards/{id}/my-settings` |
| — Графики на дашборде | `POST /dashboards/{id}/charts`, `PATCH /dashboards/{id}/charts/{id}` |
| — Настройки графика (per-user) | `PATCH /dashboards/{id}/charts/{id}/preference` |
| — Фильтры | `POST /dashboards/{id}/filters`, `DELETE /dashboards/{id}/filters/{id}` |
| — Доступ | `GET/POST /dashboards/{id}/access`, `POST /dashboards/{id}/access/by-tag` |
| — Публичный | `GET /dashboards/public/{token}` |
| Источники данных | `GET/POST/PATCH/DELETE /data-sources`, `POST /data-sources/{id}/test` |
| Датасеты | `GET/POST/PATCH/DELETE /datasets`, `POST /datasets/{id}/refresh` |
| Чарты | `GET/POST/PATCH/DELETE /charts`, `POST /charts/{id}/duplicate` |
| Администрирование | `GET/POST/PATCH /admin/users`, `POST /admin/users/{id}/login-as` |
| Аудит | `GET /audit` |
| Здоровье | `GET /health` |

Удаление возвращает `204 No Content`. Rate limit на авторизацию: 10 запросов/мин.

---

## Плейсхолдеры в датасетах

В SQL-запросах, параметрах API, имени листа Excel поддерживаются динамические значения (UTC):

| Плейсхолдер | Пример значения |
|---|---|
| `{{now}}` | `2024-03-15T12:00:00` |
| `{{today}}` | `2024-03-15` |
| `{{yesterday}}` | `2024-03-14` |
| `{{start_of_month}}` | `2024-03-01` |
| `{{end_of_month}}` | `2024-03-31` |
| `{{start_of_week}}` | `2024-03-11` |
| `{{start_of_year}}` | `2024-01-01` |

Формат через strftime: `{{today:%d.%m.%Y}}`, `{{now:%Y-%m-%dT%H:%M:%SZ}}`.

---

## Формат фильтров

```json
{
  "logic": "and",
  "filters": [
    { "field": "date",    "op": "between", "value": ["2024-01-01", "2024-01-31"] },
    { "field": "country", "op": "in",      "value": ["RU", "KZ"] },
    { "field": "amount",  "op": "gte",     "value": 100 }
  ]
}
```

Операторы: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `between`, `in`, `not_in`, `is_null`, `not_null`.

---

## Миграции БД

```bash
# Применить все миграции
alembic -c alembic.ini upgrade head

# Создать новую миграцию после изменения моделей
alembic -c alembic.ini revision --autogenerate -m "описание"
```

---

## CI/CD (GitLab)

| Стадия | Что делает |
|---|---|
| `lint` | ruff (backend), yarn install/list (frontend) |
| `smoke` | Сборка образов, запуск на портах 18002/18081, проверка `/api/health` |
| `deploy` | Сборка и push backend-образа в registry |
| `migrate` | `alembic upgrade head` на раннере с `.env.common` + `.env.prod` |
| `health` | Проверка прод-здоровья по `PROD_HEALTH_URL` |
| `cleanup` | Очистка старых образов на раннере |

---

## Разработка

```bash
# Линтинг backend
ruff check backend
ruff format backend

# Проверка типов (опционально)
mypy backend
```

Публичная регистрация отключена — пользователей создаёт администратор.
