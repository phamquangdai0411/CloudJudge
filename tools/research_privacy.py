"""Allowlist numeric k6 summary data; setup_data may contain live synthetic JWTs."""
import json
import re


def sanitized_summary(value):
    metrics=value.get('metrics')
    if not isinstance(metrics,dict) or not metrics:
        raise ValueError('Missing k6 metrics')
    result={'metrics':metrics,'export_note':'Only metrics retained; setup_data and other non-metric fields excluded to prevent token export.'}
    encoded=json.dumps(result)
    for pattern in [r'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}',
                    r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'gh[pousr]_[A-Za-z0-9]{20,}']:
        if re.search(pattern,encoded):
            raise ValueError('Credential pattern in numeric summary; export refused')
    return result
