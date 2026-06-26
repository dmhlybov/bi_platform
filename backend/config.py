import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent

# 1) общее
load_dotenv(BASE_DIR / ".env.common")

if os.getenv("ENV") == "prod":
    load_dotenv(BASE_DIR / ".env.prod", override=True)
else:
    load_dotenv(BASE_DIR / ".env.local", override=True)


DB_USER = os.getenv("DB_USER", "")
DB_PASS = os.getenv("DB_PASS", "")
DB_HOST = os.getenv("DB_HOST", "")
DB_PORT = int(os.getenv("DB_PORT", "5432"))
DB_NAME = os.getenv("DB_NAME", "")

AUTH_SECRET = os.getenv("AUTH_SECRET")
AUTH_TOKEN_LIFETIME_SECONDS = int(os.getenv("AUTH_TOKEN_LIFETIME_SECONDS", "3600"))
BITRIX_CLIENT_ID = os.getenv("BITRIX_CLIENT_ID")
BITRIX_CLIENT_SECRET = os.getenv("BITRIX_CLIENT_SECRET")
BITRIX_REDIRECT_URI = os.getenv("BITRIX_REDIRECT_URI")
BITRIX_PORTAL = os.getenv("BITRIX_PORTAL")
BITRIX_FIRST_ADMIN_ID = os.getenv("BITRIX_FIRST_ADMIN_ID")
ENCRYPTION_KEY = os.getenv("ENCRYPTION_KEY")
UPLOADS_DIR = os.getenv("UPLOADS_DIR")
