# Reuse an already installed Debian 12 FFmpeg runtime, pinned by local image ID.
# No package installation/network is used. Override only after revalidating toolchain.
ARG FFMPEG_IMAGE=ghcr.io/open-webui/open-webui@sha256:7f1b0a1a50cfbac23da3b16f96bc968fd757b26dc9e54e93813d61768ea9184e
FROM ${FFMPEG_IMAGE} AS ffmpeg
USER 0
RUN python -c "import pathlib,re,shutil,subprocess; root=pathlib.Path('/media-runtime'); paths=set(['/usr/bin/ffmpeg','/usr/bin/ffprobe']); [paths.update(re.findall(r'(/[A-Za-z0-9_./+-]+)',subprocess.check_output(['ldd',p],text=True))) for p in ['/usr/bin/ffmpeg','/usr/bin/ffprobe']]; [(root.joinpath((('usr'+p) if p.startswith('/lib') else p.lstrip('/'))).parent.mkdir(parents=True,exist_ok=True),shutil.copy2(p,root.joinpath((('usr'+p) if p.startswith('/lib') else p.lstrip('/'))))) for p in paths if pathlib.Path(p).is_file()]"
FROM vega-converter:local
USER 0
COPY --from=ffmpeg /media-runtime/ /
RUN ldconfig && ffmpeg -version && ffprobe -version
USER 65532:65532
