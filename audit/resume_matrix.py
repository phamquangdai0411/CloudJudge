"""Resume selection only; execute the unchanged committed measurement driver and all its gates."""
import argparse,hashlib,json,os,runpy,subprocess,sys
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from export_research_evidence import numeric_receipt,read,invariant
from research_host_resources import snapshot,fixed_condition,require_headroom
import research_protocol
HEAD='f951ff7ed075f7dd35ed61973bb5ee01f575b35d'
PROTOCOL=ROOT/'audit/logs/research-matrix/protocol-20261208T081811Z.json'
ORIGINAL_SCHEDULE=research_protocol.schedule
BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def command(args):return subprocess.check_output(args,cwd=ROOT,text=True,encoding='utf-8',timeout=30)
def k(args):return json.loads(command(BASE+args))
def plan():
    assert command(['git','rev-parse','HEAD']).strip()==HEAD
    assert not command(['git','status','--porcelain','--untracked-files=no']).strip()
    expected=[tuple(job) for job in read(PROTOCOL)['jobs']]
    assert expected==ORIGINAL_SCHEDULE(42,5) and len(set(expected))==30
    completed={};reference=None
    for folder in sorted(PROTOCOL.parent.iterdir()):
        if not folder.is_dir() or not (folder/'conditions.json').exists():continue
        c=read(folder/'conditions.json')
        if c['head']!=HEAD or c['pilot']:continue
        job=(c['mode'],c['profile'],c['seed'],c['repeat'])
        if not (folder/'independent-analysis.json').exists():
            raise RuntimeError('A measured attempt lacks a qualified receipt; investigate before resuming')
        assert read(folder/'verdict.json')['passed'] and read(folder/'independent-analysis.json')['independent_passed']
        numeric_receipt(folder,c)
        assert job in expected and job not in completed
        if reference is None:reference=c
        assert invariant(c)==invariant(reference)
        completed[job]=folder.name
    assert reference and len(completed)>=4
    return expected,completed,reference
def preflight(reference):
    memory=snapshot();require_headroom(memory)
    assert fixed_condition(memory)==fixed_condition(reference['host_memory_before']), 'Original host memory conditions not restored; no load launched'
    assert command(['docker','inspect','--format','{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}','cloudjudge-remediation']).strip()==reference['outer_node_quota']
    assert [n['metadata']['name'] for n in k(['get','nodes','-o','json'])['items']]==['cloudjudge-remediation']
    for ns in ['cloudjudge','cloudjudge-judge']:
        pods=k(['-n',ns,'get','pods','-o','json'])['items']
        actual={(ns,c['name'],c['imageID']) for pod in pods if not pod['metadata'].get('deletionTimestamp') for c in pod['status'].get('containerStatuses',[]) if c['name']!='observer'}
        expected={(p['namespace'],c['name'],c['imageID']) for p in reference['images'] if p['namespace']==ns for c in p['containers'] if c['name']!='observer'}
        assert actual==expected, 'Image provenance drift: '+ns
        for pod in pods:
            if pod['metadata'].get('deletionTimestamp'):continue
            assert all(c.get('ready') for c in pod['status'].get('containerStatuses',[])), 'Wait for application readiness'
    for ns,name,key in [('cloudjudge','backend','backend_resources'),('cloudjudge-judge','grading-worker','worker_resources')]:
        deployment=k(['-n',ns,'get','deployment',name,'-o','json'])
        assert {c['name']:c['resources'] for c in deployment['spec']['template']['spec']['containers']}==reference[key]
    assert k(['-n','cloudjudge','get','hpa','backend','-o','json'])['spec']==reference['backend_hpa']
    assert k(['-n','kube-system','get','deployment','metrics-server','-o','json'])['spec']['template']['spec']['containers'][0]['args']==reference['metric_server_args']
    assert k(['get','runtimeclass','gvisor','-o','json'])['handler']==reference['runtime_class']
    for ns,name in [('kube-system','metrics-server'),('keda','keda-operator'),('keda','keda-operator-metrics-apiserver'),('ingress-nginx','ingress-nginx-controller')]:
        deployment=k(['-n',ns,'get','deployment',name,'-o','json'])
        assert deployment['status'].get('readyReplicas',0)==deployment['spec']['replicas'], 'Wait for infrastructure readiness: '+name
    return memory
def main():
    parser=argparse.ArgumentParser();parser.add_argument('--execute',action='store_true');args=parser.parse_args()
    expected,completed,reference=plan();remaining=[job for job in expected if job not in completed]
    record={'observed_at':datetime.now(timezone.utc).isoformat(),'head':HEAD,'source_protocol':str(PROTOCOL),'source_protocol_sha256':hashlib.sha256(PROTOCOL.read_bytes()).hexdigest(),'adapter_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'completed':[{'job':list(job),'run_id':name} for job,name in completed.items()],'remaining':remaining,'changes':'Selection of uncompleted original schedule tuples only. Unchanged committed driver, workload, observer, analyzers, per-run environmental guards and all measurement rules. No pilot/QA rerun; exact old receipts/protocol reused.','mode':'execute' if args.execute else 'plan-only'}
    if args.execute:record['preflight_memory']=preflight(reference)
    folder=ROOT/'audit/logs/research-resume';folder.mkdir(exist_ok=True)
    (folder/('execution-plan.json' if args.execute else 'dry-plan.json')).write_bytes((json.dumps(record,indent=2)+'\n').encode())
    print(json.dumps({'completed':len(completed),'remaining':len(remaining),'mode':record['mode']}),flush=True)
    if not args.execute:return
    assert len(completed)+len(remaining)==30
    def selected(seed,repeats):
        assert seed==42 and repeats==5 and ORIGINAL_SCHEDULE(seed,repeats)==expected
        return remaining
    research_protocol.schedule=selected
    sys.argv=[str(ROOT/'tools/run_research_matrix.py'),'--matrix','--repeats','5','--seed','42']
    # run_path executes the original file at its original __file__; measurement hashes are unchanged.
    runpy.run_path(str(ROOT/'tools/run_research_matrix.py'),run_name='__main__')
if __name__=='__main__':main()
