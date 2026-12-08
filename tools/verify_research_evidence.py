"""Offline replay of a compact matrix export, including hashes, raw windows, and exact DB quantiles."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
from export_research_evidence import numeric_receipt, invariant
from research_privacy import sanitized_summary


def verify(folder):
    folder=folder.resolve()
    manifest=json.loads((folder/'sha256.json').read_text(encoding='utf-8'))
    assert manifest
    for name,digest in manifest.items():
        path=(folder/name).resolve()
        assert path.is_relative_to(folder) and path.is_file()
        assert hashlib.sha256(path.read_bytes()).hexdigest()==digest, 'Checksum mismatch: '+name
    summary=json.loads((folder/'matrix-summary.json').read_text(encoding='utf-8'))
    verified=[];signature=None
    with tempfile.TemporaryDirectory(prefix='cloudjudge-replay-') as temporary:
        for receipt in sorted(folder.glob('*/independent-analysis.json')):
            source=receipt.parent
            condition=json.loads((source/'conditions.json').read_text(encoding='utf-8'))
            independent=json.loads(receipt.read_text(encoding='utf-8'))
            exported_summary=json.loads((source/'summary.json').read_text(encoding='utf-8'))
            assert set(exported_summary).issubset({'metrics','export_note'})
            sanitized_summary(exported_summary)
            assert independent['independent_passed']
            target=Path(temporary)/source.name;target.mkdir()
            for name in ['conditions.json','summary.json','independent-analysis.json','observer-window.json']:
                (target/name).write_bytes((source/name).read_bytes())
            for name in ['samples.csv','submissions-with-corpus.csv','observer-raw.jsonl']:
                (target/name).write_bytes(gzip.decompress((source/(name+'.gz')).read_bytes()))
            numeric_receipt(target,condition)
            current=invariant(condition)
            if signature is None:signature=current
            assert current==signature
            verified.append(source.name)
    assert len(verified)==summary['validation']['finished']
    assert json.loads(json.dumps(signature))==summary['fixed_conditions']
    if summary['validation']['complete']:
        assert len(verified)>=30 and all(group['repeats']>=5 for group in summary['groups'])
    else:
        assert summary['status'].startswith('INCOMPLETE')
    return {'checksums_verified':len(manifest),'verified_runs':verified,
            'matrix_complete':summary['validation']['complete'],
            'scope':'Offline replay verifies retained evidence, not a rerun of the application or a claim of research sufficiency.'}


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('archive',type=Path)
    print(json.dumps(verify(parser.parse_args().archive),indent=2))
