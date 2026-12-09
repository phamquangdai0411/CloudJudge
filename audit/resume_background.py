"""Detached recovery launcher for the remaining original experiment tuples, with the original mutex."""
import argparse,ctypes,hashlib,json,os,subprocess,sys,time
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'audit/logs/research-resume'
sys.path.insert(0,str(ROOT/'audit'));sys.path.insert(0,str(ROOT/'tools'))
from research_background import git,save
from resume_matrix import plan,preflight,HEAD,BASE
def now():return datetime.now(timezone.utc).isoformat()
def run(args,timeout=30):return subprocess.run(args,cwd=ROOT,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
def execute():
    OUT.mkdir(exist_ok=True)
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    kernel.CreateMutexW.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_wchar_p];kernel.CreateMutexW.restype=ctypes.c_void_p
    kernel.CloseHandle.argtypes=[ctypes.c_void_p];kernel.ReleaseMutex.argtypes=[ctypes.c_void_p]
    name='Local\\CloudJudgeResearch-'+hashlib.sha256(str(ROOT).lower().encode()).hexdigest()[:24]
    mutex=kernel.CreateMutexW(None,True,name)
    if not mutex or ctypes.get_last_error()==183:raise RuntimeError('A research pipeline is already live; no duplicate launch')
    state={'pid':os.getpid(),'started_at':now(),'phase_started_at':now(),'head':HEAD,'status':'recovering','phase':'lab-recovery','controller_pid':None,'mutex':name,'temporary_keep_awake':False}
    try:
        assert git('rev-parse','HEAD')==HEAD and not git('status','--porcelain','--untracked-files=no')
        kernel.SetThreadExecutionState(0x80000001);state['temporary_keep_awake']=True;save(OUT/'state.json',state)
        env=dict(os.environ,MINIKUBE_HOME=str(ROOT/'audit/minikube-home'),KUBECONFIG=str(ROOT/'audit/kubeconfig-remediation'))
        for _ in range(120):
            p=run(['docker','info','--format','{{.OSType}}'],timeout=10)
            if p.returncode==0 and p.stdout.strip()=='linux':break
            time.sleep(5)
        else:raise RuntimeError('Docker Linux not available after login; no measurements started')
        with (OUT/'minikube-recovery.log').open('wb') as log:
            p=subprocess.run([str(ROOT/'audit/bin/minikube-windows-amd64.exe'),'start','-p','cloudjudge-remediation'],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=900)
            assert p.returncode==0,'Minikube recovery failed; retain log'
        expected,completed,reference=plan()
        # No load until the original runtime memory and lab images/resources/readiness match.
        for _ in range(120):
            try:memory=preflight(reference);break
            except (AssertionError,subprocess.SubprocessError,ValueError,KeyError):time.sleep(5)
        else:raise RuntimeError('Original conditions/readiness not restored within10min; no load started')
        sql="SELECT count(*) FROM submissions WHERE status IN ('queued','running');"
        p=run(BASE+['-n','cloudjudge','exec','postgres-0','--','sh','-c','psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"','sh',sql])
        assert p.returncode==0 and p.stdout.strip()=='0','Global unfinished submissions must be reconciled first'
        worker=json.loads(run(BASE+['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json']).stdout)['items'][0]['metadata']['name']
        p=run(BASE+['-n','cloudjudge-judge','exec',worker,'-c','runner','--','uname','-r'])
        assert p.returncode==0 and p.stdout.strip()==reference['runner_kernel']
        for check in ['tools/check_test_tls.py','tools/check_worker_network.py']:
            for attempt in range(1,4):
                p=run([sys.executable,'-X','utf8',check],timeout=60)
                with (OUT/(Path(check).stem+'.log')).open('ab') as stream:
                    stream.write((json.dumps({'at':now(),'attempt':attempt,'exit_code':p.returncode})+'\n'+p.stdout+p.stderr+'\n').encode())
                if p.returncode==0:break
                time.sleep(3)
            assert p.returncode==0, 'Post-reboot finite preflight failed: '+check
        state.update(status='running',phase='official-matrix-resume',phase_started_at=now(),qualified_before_resume=len(completed),remaining=30-len(completed),preflight_memory=memory)
        with (OUT/'matrix.log').open('ab') as log:
            child=subprocess.Popen([sys.executable,'-X','utf8',str(ROOT/'audit/resume_matrix.py'),'--execute'],cwd=ROOT,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
            state['controller_pid']=child.pid;save(OUT/'state.json',state);code=child.wait()
        state.update(last_exit_code=code,status='completed' if code==0 else 'failed',finished_at=now())
        if code:raise RuntimeError('Resumed matrix failed; preserve receipts and log')
    except BaseException as exc:
        state.update(status='failed',finished_at=now(),error_class=type(exc).__name__);raise
    finally:
        kernel.SetThreadExecutionState(0x80000000);state['temporary_keep_awake']=False;save(OUT/'state.json',state)
        kernel.ReleaseMutex(mutex);kernel.CloseHandle(mutex)
def main():
    parser=argparse.ArgumentParser();group=parser.add_mutually_exclusive_group(required=True);group.add_argument('--start',action='store_true');group.add_argument('--execute',action='store_true');a=parser.parse_args()
    OUT.mkdir(exist_ok=True)
    if a.execute:return execute()
    # Launch only once; live wrapper acquires the exact same workspace mutex as the original launcher.
    with (OUT/'launcher.log').open('ab') as log:
        child=subprocess.Popen([sys.executable,'-X','utf8',str(Path(__file__).resolve()),'--execute'],cwd=ROOT,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,close_fds=True,creationflags=subprocess.DETACHED_PROCESS|subprocess.CREATE_NEW_PROCESS_GROUP|subprocess.CREATE_BREAKAWAY_FROM_JOB)
    save(OUT/'launch.json',{'pid':child.pid,'created_at':now(),'head':HEAD,'command':'audit/resume_background.py --execute','adapter_sha256':hashlib.sha256((ROOT/'audit/resume_matrix.py').read_bytes()).hexdigest(),'launcher_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest()})
    print(json.dumps({'pid':child.pid,'run_dir':str(OUT)}))
if __name__=='__main__':main()
