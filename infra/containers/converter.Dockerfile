FROM ghcr.io/astral-sh/uv@sha256:e5b65587bce7de595f299855d7385fe7fca39b8a74baa261ba1b7147afa78e58
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr=5.3.0-2 tesseract-ocr-eng=1:4.1.0-2 tesseract-ocr-rus=1:4.1.0-2 poppler-utils && rm -rf /var/lib/apt/lists/*
RUN test "$(dpkg-query -W -f='${Version}' poppler-utils)" = '22.12.0-2+deb12u3'
COPY apps/converter/requirements.lock /app/requirements.lock
RUN uv pip install --system --no-cache --require-hashes -r /app/requirements.lock
COPY apps/converter/vega_converter /app/vega_converter
USER 65532:65532
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENTRYPOINT ["python", "-m", "vega_converter"]
