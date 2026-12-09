import ast,csv,hashlib,json,re,subprocess,datetime
from pathlib import Path
root=Path(__file__).resolve().parents[1]
folder=root/'audit/logs/research-matrix/20261208t072723z-fixed-steady-1-b18b0f'
c=json.loads((folder/'conditions.json').read_text(encoding='utf-8'))
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
sql="SELECT s.id,s.language,s.status,s.created_at,s.started_at,s.finished_at,s.worker_id,s.attempt,s.max_time_ms,s.max_memory_kb,md5(s.source_code) AS source_md5 FROM submissions s JOIN users u ON u.id=s.user_id WHERE u.email LIKE :'run' ORDER BY s.created_at,s.id;"
args=base+['-n','cloudjudge','exec','-i','postgres-0','--','sh','-c','psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"','sh','k6-'+folder.name+'-%']
p=subprocess.run(args,input=sql,capture_output=True,text=True,encoding='utf-8',timeout=30,check=True)
(folder/'recovered-submissions.csv').write_bytes(p.stdout.encode())
rows=list(csv.DictReader(p.stdout.splitlines()))
text=(root/'load-tests/lib/common.js').read_text(encoding='utf-8').split('export const SOLUTIONS = [',1)[1].split('\n];',1)[0]
pattern=r"name: '([^']+)'.*?language: '([^']+)'.*?expected: '([^']+)'.*?source: ('(?:\\.|[^'\\])*')"
lookup={hashlib.md5(ast.literal_eval(lit).encode()).hexdigest():(name,lang,expected) for name,lang,expected,lit in re.findall(pattern,text,re.S)}
assert len(lookup)==6
terminal=[r for r in rows if r['finished_at']]
unknown=[r['id'] for r in rows if r['source_md5'] not in lookup]
mismatch=[r['id'] for r in terminal if r['source_md5'] in lookup and (r['language'],r['status'])!=lookup[r['source_md5']][1:]]
recovery={'run_id':folder.name,'recovered_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'qualifies_for_matrix':False,'reason':'Windows CreateProcess failed with WinError 1455 (paging/commit limit); controller stopped client in finally; missing complete measurement window and terminal confirmation. No reconstructed pass.','expected_submissions':300,'persisted':len(rows),'terminal':len(terminal),'unknown_corpus_ids':unknown,'terminal_mismatch_ids':mismatch,'unfinished_ids':[r['id'] for r in rows if not r['finished_at']],'system_error_ids':[r['id'] for r in terminal if r['status']=='system_error'],'source_exported':False}
recovery['mismatch_details']=[{**{k:r[k] for k in ['id','language','status','created_at','started_at','finished_at','max_time_ms','max_memory_kb','attempt']},'fixture':lookup[r['source_md5']][0],'expected':lookup[r['source_md5']][2]} for r in terminal if r['id'] in mismatch]
query="SELECT r.submission_id,r.ord,r.verdict,r.time_ms,r.memory_kb,r.exit_code,r.signal,r.message FROM submission_test_results r JOIN submissions s ON s.id=r.submission_id JOIN users u ON u.id=s.user_id WHERE u.email LIKE :'run' AND s.status='time_limit_exceeded' AND md5(s.source_code) IN ("+','.join("'"+key+"'" for key,item in lookup.items() if item[2]=='accepted')+") ORDER BY r.submission_id,r.ord;"
tests=subprocess.run(args,input=query,capture_output=True,text=True,encoding='utf-8',timeout=30,check=True)
recovery['false_tle_test_details']=list(csv.DictReader(tests.stdout.splitlines()))
(folder/'recovery-analysis.json').write_bytes((json.dumps(recovery,indent=2)+'\n').encode())
print(json.dumps({k:v for k,v in recovery.items() if k not in ['unfinished_ids']}))
