# 独立 Python 3.11 插件容器骨架。宿主机无需安装 Python。
FROM python:3.11-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PLUGIN_RUNNER_PORT=8090

COPY server.py /app/server.py

EXPOSE 8090

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=6 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/health', timeout=3)"

CMD ["python", "/app/server.py"]
