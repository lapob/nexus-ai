"""Avvia SearXNG su Windows, solo su questo PC. Uso: python serve.py <cartella app> <porta> <registro>."""
import logging
import sys
import types

app_root, port, log_path = sys.argv[1], int(sys.argv[2]), sys.argv[3]
log = open(log_path, "w", encoding="utf-8", buffering=1)
sys.stdout = sys.stderr = log
sys.path.insert(0, app_root)

# SearXNG importa `pwd` (solo Unix) per un messaggio d'errore di Valkey, che qui non si usa.
pwd = types.ModuleType("pwd")
pwd.getpwuid = lambda uid: None
sys.modules["pwd"] = pwd

from searx.webapp import app  # noqa: E402
from waitress import serve  # noqa: E402

logging.getLogger("waitress.queue").setLevel(logging.ERROR)


def local_only(environ, start_response):
    # Nessun proxy davanti: l'indirizzo del client è sempre questo PC.
    environ["HTTP_X_REAL_IP"] = "127.0.0.1"
    return app(environ, start_response)


serve(local_only, host="127.0.0.1", port=port, threads=8, ident=None)