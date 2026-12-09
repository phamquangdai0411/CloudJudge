import argparse,gzip,hashlib,json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root/'tools'))
from export_research_evidence import numeric_receipt,read
from research_privacy import sanitized_summary
p=argparse.ArgumentParser();p.add_argument('run_id');p.add_argument('archive_name');args=p.parse_args()
source=root/'audit/logs/research-matrix'/args.run_id
target=root/'audit/logs/research-evidence-draft'/args.archive_name
assert source.resolve().is_relative_to((root/'audit/logs/research-matrix').resolve())
assert target.resolve().is_relative_to((root/'audit/logs/research-evidence-draft').resolve()) and not target.exists()
c=read(source/'conditions.json');a=read(source/'independent-analysis.json');v=read(source/'verdict.json')
assert c['pilot'] and a['independent_passed'] and v['passed'];numeric_receipt(source,c)
target.mkdir(parents=True)
for name in ['conditions.json','summary.json','verdict.json','analysis.json','independent-analysis.json','observer-window.json']:
 data=read(source/name)
 if name=='summary.json':data=sanitized_summary(data)
 (target/name).write_bytes((json.dumps(data,indent=2)+'\n').encode())
for name in ['samples.csv','submissions-with-corpus.csv','observer-raw.jsonl']:
 with (target/(name+'.gz')).open('wb') as raw:
  with gzip.GzipFile(filename='',mode='wb',fileobj=raw,mtime=0) as zipped:zipped.write((source/name).read_text(encoding='utf-8').replace('\r\n','\n').encode())
for name in ['observer-errors.jsonl','observation-errors.jsonl']:
 if (source/name).exists():(target/name).write_bytes((source/name).read_text(encoding='utf-8').replace('\r\n','\n').encode())
text=f'''# Qualified post-memory-change pilot: {c['mode']}/{c['profile']}

Run `{source.name}`, source `{c['head']}`, seed{c['seed']}. Pilot only, not one of the30 official repeats.
All300 unique submissions terminal, expected fixture verdicts; no mismatch/false TLE/system error.
Independent exact DB E2E p50={a['end_to_end']['p50_ms']}ms, p95={a['end_to_end']['p95_ms']}ms.
Samples={a['sampler_quality']['samples']}, maxgap={a['sampler_quality']['max_gap_seconds']}s; full raw/window replay passed.
Drain/stable minimum and >=50s after confirmed client terminal are covered by observer-window.json.
Host memory configuration/headroom recorded in conditions; Fpagefile64GiB effective, outer node2CPU/6GiB unchanged.

Numeric summary only; setup_data/JWT excluded. Raw numeric timestamps/DB records compressed with deterministic gzip.
No source, hidden test data, account credentials, signing keys, or application logs are exported.
Quantiles use linear interpolation at(n-1)*p on exact DB intervals in milliseconds; this is not a production guarantee.
The six-solution sample-sum load corpus is separate from the30-problem correctness bank.
SHA256 manifest covers this archive's byte content. Two current-protocol full-profile pilots still gate the matrix.
'''
(target/'README_VI.md').write_bytes(text.encode())
manifest={path.name:hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(target.iterdir()) if path.is_file()}
(target/'sha256.json').write_bytes((json.dumps(manifest,indent=2)+'\n').encode())
print(json.dumps({'archive':str(target),'files':len(manifest),'bytes':sum(path.stat().st_size for path in target.iterdir())}))
