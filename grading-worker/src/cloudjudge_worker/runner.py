"""Unix socket grading runner. Deploy WITHOUT queue/API/Vault credentials or SA token."""

from __future__ import annotations

import json
import logging
import os
import signal
import socket
import socketserver
import threading
from pathlib import Path
from typing import Any

MAX_MESSAGE_BYTES = 8 * 1024 * 1024
# 100 tests, retries and compilation can legitimately exceed a minute; Pod/job deadline is separate.
RPC_TIMEOUT_S = 7500
logger = logging.getLogger(__name__)


def read_message(stream: Any) -> dict[str, Any]:
    raw = stream.readline(MAX_MESSAGE_BYTES + 2)
    if not raw.endswith(b"\n") or len(raw) > MAX_MESSAGE_BYTES + 1:
        raise ValueError("rpc_message_too_large_or_incomplete")
    result = json.loads(raw)
    if not isinstance(result, dict):
        raise ValueError("rpc_object_required")
    return result


def request(path: str, message: dict[str, Any], timeout_s: float = RPC_TIMEOUT_S) -> dict[str, Any]:
    raw = json.dumps(message, ensure_ascii=False).encode() + b"\n"
    if len(raw) > MAX_MESSAGE_BYTES + 1:
        raise ValueError("rpc_message_too_large")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(timeout_s)
        client.connect(path)
        with client.makefile("rwb") as stream:
            stream.write(raw)
            stream.flush()
            response = read_message(stream)
    if response.get("error"):
        # Do not reflect runner exception text into queue, logs or API.
        raise RuntimeError("runner_request_failed")
    return response


def serve() -> None:
    from .contracts import validate_job
    from .grader import GraderConfig, grade
    from .main import sandbox_self_test
    from .sandbox import IsolateSandbox

    # Fail closed if deployment accidentally passes sensitive configuration to the runner.
    forbidden = ("REDIS_", "DATABASE_", "JWT_", "VAULT_", "AWS_", "API_TOKEN")
    if any(k.startswith(forbidden) for k in os.environ):
        raise RuntimeError("runner_received_forbidden_environment")
    if Path("/var/run/secrets/kubernetes.io/serviceaccount/token").exists():
        raise RuntimeError("runner_received_serviceaccount_token")
    path = Path(os.environ.get("RUNNER_SOCKET", "/ipc/grading.sock"))
    contracts = Path(os.environ.get("CONTRACTS_DIR", "/app/contracts"))
    sandbox = IsolateSandbox(os.environ.get("ISOLATE_BIN", "/usr/local/bin/isolate"))
    config = GraderConfig(tle_reruns=int(os.environ.get("WORKER_TLE_RERUNS", "1")))
    sandbox_self_test(sandbox)

    class Handler(socketserver.StreamRequestHandler):
        def handle(self) -> None:
            self.connection.settimeout(10)
            try:
                message = read_message(self.rfile)
                if message.get("operation") == "probe":
                    response = {"ready": True}
                else:
                    validate_job(contracts, message)
                    response = grade(message, sandbox, config, 0)
                    if response.get("verdict") == "system_error":
                        response = {"error": "sandbox_infrastructure_failed"}
            except Exception as exc:
                logger.error("runner_failed (%s)", type(exc).__name__)
                response = {"error": "runner_failed"}
            self.wfile.write(json.dumps(response, ensure_ascii=False).encode() + b"\n")

    path.parent.mkdir(parents=True, exist_ok=True)
    path.unlink(missing_ok=True)
    # Sequential server: one sandbox execution at a time, no shared box concurrency.
    with socketserver.UnixStreamServer(str(path), Handler) as server:
        os.chown(path, -1, 10001)
        path.chmod(0o660)
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        signal.signal(signal.SIGINT, lambda *_: stop.set())
        server.timeout = 0.5
        while not stop.is_set():
            server.handle_request()


if __name__ == "__main__":
    try:
        serve()
    except Exception as exc:
        logger.error("runner_start_failed (%s)", type(exc).__name__)
        raise SystemExit(3) from None
