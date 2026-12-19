# Optional codesentinel-python-web:1 image. Build from stdin without a project context.
FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
RUN apt-get update && apt-get install -y --no-install-recommends chromium-headless-shell fonts-liberation && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir playwright==1.58.0
