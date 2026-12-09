"""Disposable Redis ACL test environment. No existing containers/cluster are changed."""
from pathlib import Path
import os, secrets, subprocess, sys, json, datetime
sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[1]
LOG = ROOT/'audit/logs'
IMAGE='cloudjudge-audit-worker:20261207'
NET='cloudjudge-audit-20261207'
REDIS='cloudjudge-audit-redis-20261207'
pw=secrets.token_hex(24)
def run(name,args,timeout=120,env=None):
    p=subprocess.run(args,cwd=ROOT,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout,env=env)
    output=(p.stdout+p.stderr).replace(pw,'<REDACTED>')
    meta={'command':[a.replace(pw,'<REDACTED>') for a in args], 'exit_code':p.returncode,'utc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
    target=LOG/(name+'.log')
    if target.exists() and not (LOG/(name+'-first.log')).exists():
        (LOG/(name+'-first.log')).write_bytes(target.read_bytes())
    target.write_text(json.dumps(meta)+'\n'+output,encoding='utf-8')
    print(name, 'exit',p.returncode,output[-2500:])
    return p.returncode
if len(sys.argv)>1 and sys.argv[1]=='benign':
    cfg=ROOT/'audit/fixtures/isolate.cf'
    sys.exit(run('sandbox-benign-three-languages',['docker','run','--rm','--network','none','--privileged','--user','root','--memory','1g','--cpus','1','--pids-limit','128','--tmpfs','/var/local/lib/isolate:rw,size=256m','--tmpfs','/run/isolate:rw,size=16m','-v',str(cfg)+':/usr/local/etc/isolate:ro',IMAGE,'pytest','-o','addopts=','-q','-p','no:cacheprovider','-rs','tests/test_sandbox_integration.py','-k','accepted or compile_error or wrong_answer'],180))
run('docker-info-authorized',['docker','info','--format','{{.OSType}}'])
run('kubectl-context-authorized',['kubectl','config','current-context'])
run('worker-entrypoint-original',['docker','run','--rm','--network','none','--entrypoint','/usr/local/bin/worker-entrypoint',IMAGE])
run('worker-lint-container',['docker','run','--rm','--network','none',IMAGE,'ruff','check','--no-cache','.'])
run('worker-format-container',['docker','run','--rm','--network','none',IMAGE,'ruff','format','--check','--no-cache','.'])
run('worker-unit-with-dashboard',['docker','run','--rm','--network','none','--memory','512m','--cpus','1','--pids-limit','128','-e','CJ_SANDBOX_TESTS=0','-v',str(ROOT/'monitoring')+':/app/monitoring:ro',IMAGE,'pytest','-q','-p','no:cacheprovider','-rs'])
try:
    if run('audit-network-create',['docker','network','create','--internal',NET]): sys.exit(1)
    env=dict(os.environ,REDIS_BACKEND_PASSWORD=pw,REDIS_WORKER_PASSWORD=pw,REDIS_KEDA_PASSWORD=pw)
    args=['docker','run','-d','--name',REDIS,'--network',NET,'--memory','384m','--cpus','0.5','--pids-limit','64']
    for key in ('REDIS_BACKEND_PASSWORD','REDIS_WORKER_PASSWORD','REDIS_KEDA_PASSWORD'): args+=['-e',key]
    fixture=ROOT/'audit/fixtures/redis'
    fixture.mkdir(parents=True,exist_ok=True)
    for fname in ('redis.conf','start-redis.sh'):
        data=subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','show','HEAD:infrastructure/kubernetes/base/redis/'+fname],cwd=ROOT)
        (fixture/fname).write_bytes(data)
    isolate_fixture=ROOT/'audit/fixtures/isolate.cf'
    isolate_fixture.write_bytes(subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','show','HEAD:grading-worker/isolate.cf'],cwd=ROOT))
    args+=['-v',str(fixture)+':/etc/redis:ro','redis:8-alpine','sh','/etc/redis/start-redis.sh']
    if run('audit-redis-start',args,180,env): sys.exit(1)
    # docker exec ping has no authentication material; retry bounded to startup readiness.
    run('audit-redis-ready',['docker','exec',REDIS,'redis-cli','ping'])
    run('audit-redis-server-log',['docker','logs',REDIS])
    env.update(REDIS_TEST_WORKER_URL=f'redis://worker:{pw}@{REDIS}:6379/0',REDIS_TEST_BACKEND_URL=f'redis://backend:{pw}@{REDIS}:6379/0')
    base=['docker','run','--rm','--network',NET,'--memory','512m','--cpus','1','--pids-limit','128','-e','CJ_SANDBOX_TESTS=0','-e','REDIS_TEST_WORKER_URL','-e','REDIS_TEST_BACKEND_URL']
    run('worker-redis-acl',base+[IMAGE,'pytest','-q','-p','no:cacheprovider','-rs','tests/test_consumer_redis.py'],env=env)
    # Only benign sum submission, root for isolate namespaces in a disposable Linux VM container.
    run('queue-grader-smoke-lf',base+['--privileged','--user','root','--tmpfs','/var/local/lib/isolate:rw,size=256m','--tmpfs','/run/isolate:rw,size=16m','-v',str(isolate_fixture)+':/usr/local/etc/isolate:ro','-v',str(ROOT/'audit')+':/audit:ro',IMAGE,'python','/audit/queue_smoke.py'],env=env)
    run('fault-probes',['docker','run','--rm','--network','none','-v',str(ROOT/'audit')+':/audit:ro',IMAGE,'python','/audit/fault_probes.py'])
finally:
    run('audit-redis-cleanup',['docker','rm','-f',REDIS])
    run('audit-network-cleanup',['docker','network','rm',NET])
