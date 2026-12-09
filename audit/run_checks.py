"""Read-only project checks; all generated files stay in audit/."""
from pathlib import Path
import datetime, json, os, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / 'audit'
LOGS = AUDIT / 'logs'
LOGS.mkdir(exist_ok=True)
def run(name, argv, cwd=ROOT, timeout=90, extra=None):
    env = dict(os.environ, PYTHONIOENCODING='utf-8', PYTHONDONTWRITEBYTECODE='1')
    env.update(extra or {})
    try:
        p = subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=timeout)
        code, output = p.returncode, p.stdout + p.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        code, output = -1, str(e)
    entry = {'name': name, 'utc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'command': argv, 'cwd': str(cwd), 'exit_code': code}
    (LOGS / (name+'.log')).write_text(json.dumps(entry, ensure_ascii=False)+'\n'+output, encoding='utf-8')
    print(json.dumps(entry, ensure_ascii=False))
    print(output[-6000:])
    return code

if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'environment':
        run('git-status-initial', ['git','-c','safe.directory=F:/cloud/CloudJudge','status','--short'])
        run('git-revision', ['git','-c','safe.directory=F:/cloud/CloudJudge','log','-1','--format=%H %D %cI'])
        run('git-remote', ['git','-c','safe.directory=F:/cloud/CloudJudge','remote','-v'])
        run('docker-info', ['docker','info','--format','{{.OSType}}'])
        run('kubectl-context', ['kubectl','config','current-context'])
        run('kustomize', ['kubectl','kustomize','infrastructure/kubernetes/overlays/minikube'])
        run('monitoring-kustomize', ['kubectl','kustomize','monitoring'])
        run('python-version', [sys.executable,'--version'])
        run('node-version', ['node','--version'])
    if mode == 'deps':
        run('pip-audit-deps', [sys.executable,'-m','pip','install','--target',str(AUDIT/'deps'),'pytest>=8,<10','redis>=8,<9','prometheus-client>=0.21,<1','ruff>=0.15'], timeout=180)
    if mode == 'tests':
        env = {'PYTHONPATH':os.pathsep.join([str(AUDIT/'deps'), str(ROOT/'grading-worker/src')]), 'TEMP':str(AUDIT/'tmp'), 'TMP':str(AUDIT/'tmp')}
        (AUDIT/'tmp').mkdir(exist_ok=True)
        run('worker-pytest-full', [sys.executable,'-m','pytest','-p','no:cacheprovider','--basetemp='+str(AUDIT/'tmp/pytest'),'-rs'], ROOT/'grading-worker',extra=env)
        run('worker-pytest-portable', [sys.executable,'-m','pytest','-p','no:cacheprovider','--basetemp='+str(AUDIT/'tmp/portable'),'-rs','--ignore=tests/test_grader_unit.py','--ignore=tests/test_sandbox_integration.py','--ignore=tests/test_security.py'],ROOT/'grading-worker',extra=env)
        run('worker-ruff', [str(AUDIT/'deps/bin/ruff.exe'),'check','--no-cache','.'],ROOT/'grading-worker')
        run('worker-ruff-format', [str(AUDIT/'deps/bin/ruff.exe'),'format','--check','--no-cache','.'],ROOT/'grading-worker')
