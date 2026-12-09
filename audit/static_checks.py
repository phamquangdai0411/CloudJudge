"""Inventory and repeatable structural checks, without changing application files."""
from pathlib import Path
import datetime, json, re, subprocess, sys
import yaml
from jsonschema import Draft202012Validator, FormatChecker
sys.stdout.reconfigure(encoding='utf-8')
R=Path(__file__).resolve().parents[1]; A=R/'audit'; L=A/'logs'
out=[]
def note(x): out.append(x); print(x)
files=subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','ls-files'],cwd=R,text=True).splitlines()
(A/'tracked-files.txt').write_text('\n'.join(files)+'\n',encoding='utf-8')
note('Time Asia/Saigon: '+datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=7))).isoformat())
note('Tracked AGENTS.md files: '+str([f for f in files if Path(f).name=='AGENTS.md']))
for schema,example in [('grading-job','grading-job'),('grading-result','grading-result')]:
    s=json.loads((R/f'contracts/{schema}.schema.json').read_text(encoding='utf-8'))
    Draft202012Validator.check_schema(s)
    Draft202012Validator(s,format_checker=FormatChecker()).validate(json.loads((R/f'contracts/examples/{example}.example.json').read_text(encoding='utf-8')))
    note(schema+': schema and example valid')
for scope in ['infrastructure','monitoring','problems']:
    count=0
    for f in files:
        if f.startswith(scope+'/') and f.endswith(('.yaml','.yml')):
            list(yaml.safe_load_all((R/f).read_text(encoding='utf-8'))); count+=1
    note(f'{scope}: parsed {count} YAML files (syntax only, NOT server validation)')
for name,cmd in [('kustomize',['kubectl','kustomize','infrastructure/kubernetes/overlays/minikube']),('monitoring-kustomize',['kubectl','kustomize','monitoring'])]:
    p=subprocess.run(cmd,cwd=R,capture_output=True,text=True,encoding='utf-8')
    (L/(name+'.log')).write_text(json.dumps({'command':cmd,'exit_code':p.returncode})+'\n'+p.stdout+p.stderr,encoding='utf-8')
    note(name+': exit '+str(p.returncode))
    if p.returncode==0:
        docs=list(yaml.safe_load_all(p.stdout))
        note('resource counts: '+str({k:sum(d.get('kind')==k for d in docs if d) for k in sorted({d['kind'] for d in docs if d})}))
problems=[]
for f in files:
    if f.startswith('problems/') and f.endswith('/problem.yaml'):
        parent=(R/f).parent
        problems.append({'folder':str(parent.relative_to(R)),'statement':(parent/'statement.md').exists(),'inputs':len(list((parent/'tests').glob('*.in'))),'outputs':len(list((parent/'tests').glob('*.out')))})
note('Problem inventory: '+json.dumps(problems,ensure_ascii=False))
for f in ['grading-worker/entrypoint.sh','grading-worker/isolate.cf','infrastructure/kubernetes/base/redis/start-redis.sh']:
    b=(R/f).read_bytes(); blob=subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','show','HEAD:'+f],cwd=R)
    note(f+f': checkout CRLF={b.count(bytes([13,10]))}; Git blob CRLF={blob.count(bytes([13,10]))}')
log=(L/'worker-unit-with-dashboard.log').read_text(encoding='utf-8')
progress=''.join(m.group(1) for m in re.finditer(r'^([.s]+)\s+\[',log,re.M))
note(f'Worker progress (pytest double quiet): {progress.count(".")} passed, {progress.count("s")} skipped')
for d in sorted((R/'load-tests/results').iterdir()):
    if not d.is_dir(): continue
    summary=json.loads((d/'summary.json').read_text(encoding='utf-8'))
    metrics=summary.get('metrics',{})
    note(d.name+': '+json.dumps({k:metrics[k] for k in ('cj_verdict_mismatch','cj_end_to_end') if k in metrics}))
note('No source application edits: '+subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','diff','--stat'],cwd=R,text=True).strip())
(L/'static-checks.log').write_text('\n'.join(out)+'\n',encoding='utf-8')
