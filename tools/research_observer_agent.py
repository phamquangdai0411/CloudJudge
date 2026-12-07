"""In-cluster read-only sampler. Stdout contains numeric state or error classes only."""
import json
import os
import ssl
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import redis
from redis.backoff import NoBackoff
from redis.retry import Retry
from research_observation import observe, sampling_delay


class ObservationFailure(Exception):
    def __init__(self, component, cause):
        self.component = component
        self.error_class = type(cause).__name__
        self.http_status = getattr(cause, 'code', None)


def guarded(component, reader):
    def call():
        try:
            return reader()
        except Exception as exc:
            raise ObservationFailure(component, exc) from None
    return call


def main():
    account = Path('/var/run/secrets/kubernetes.io/serviceaccount')
    context = ssl.create_default_context(cafile=str(account / 'ca.crt'))
    token = (account / 'token').read_text().strip()
    timeout = 2
    client = redis.Redis(
        host='redis.cloudjudge.svc', port=6379,
        username=os.environ['REDIS_USERNAME'], password=os.environ['REDIS_PASSWORD'],
        socket_timeout=timeout, socket_connect_timeout=timeout,
        retry=Retry(NoBackoff(), 0), decode_responses=True,
    )

    def deployment(namespace, name):
        url = f'https://kubernetes.default.svc/apis/apps/v1/namespaces/{namespace}/deployments/{name}'
        request = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + token})
        with urllib.request.urlopen(request, context=context, timeout=timeout) as response:
            return json.load(response)

    def queue():
        pipe = client.pipeline(transaction=False)
        for key in ['pending', 'inflight']:
            pipe.llen('cloudjudge:grading:' + key)
        return pipe.execute()

    deadline = time.monotonic() + 4800
    while time.monotonic() < deadline:
        started = time.monotonic()
        try:
            row = observe(
                guarded('worker', lambda: deployment('cloudjudge-judge', 'grading-worker')),
                guarded('backend', lambda: deployment('cloudjudge', 'backend')),
                guarded('queue', queue),
            )
            print(json.dumps({'type': 'sample', **row}), flush=True)
        except Exception as exc:
            # Never serialize exception text: connection objects can contain credentials.
            print(json.dumps({'type': 'error', 'utc': datetime.now(timezone.utc).isoformat(),
                              'error_class': getattr(exc, 'error_class', type(exc).__name__),
                              'component': getattr(exc, 'component', 'observer'),
                              'http_status': getattr(exc, 'http_status', None)}), flush=True)
        time.sleep(sampling_delay(started, time.monotonic()))
    client.close()


if __name__ == '__main__':
    main()
