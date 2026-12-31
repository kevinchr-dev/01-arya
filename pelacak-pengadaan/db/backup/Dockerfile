# Image untuk maintenance dan offsite: postgres:18 (alat backup bawaan) ditambah restic untuk salinan di luar server.
FROM postgres:18
RUN apt-get update \
 && apt-get install -y --no-install-recommends restic ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && restic version
