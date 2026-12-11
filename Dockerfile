FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    LIFEQUEST_DATA_DIR=/data \
    LIFEQUEST_DB=/data/lifequest.db \
    LIFEQUEST_STORE_DB=/data/lifequest-v2.db \
    LIFEQUEST_BACKUP_DIR=/data/backups \
    LIFEQUEST_TZ=Europe/Madrid \
    LIFEQUEST_REQUIRE_PASSWORD=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
# Everything that must survive a redeploy lives here. Mount a persistent volume at /data.
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
