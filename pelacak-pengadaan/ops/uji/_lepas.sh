# Dipakai oleh skrip ops/uji/*.sh (di-source). Melepas project compose uji: container dan jaringannya dihapus,
# volume dan folder uji dibiarkan (bukan "down -v"), jadi isi database dan backup uji tetap bisa diperiksa.
# Tanpa ini setiap uji meninggalkan jaringan Docker; sekitar 30 jaringan menghabiskan rentang alamat Docker.
# Dijalankan dari / supaya compose bekerja dari nama project saja, tanpa membaca compose.yaml dan .env repo.
lepas_project() {
  for p in "$@"; do (cd / && docker compose -p "$p" down --remove-orphans >/dev/null 2>&1) || true; done
}
# Perintah yang dicetak untuk project yang sengaja dibiarkan (uji gagal).
cara_lepas() { echo "(cd / && docker compose -p $1 down)"; }
