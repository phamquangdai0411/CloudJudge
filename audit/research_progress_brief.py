import json,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
p=subprocess.run([sys.executable,'-X','utf8',str(root/'audit/research_progress.py')],cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=35)
if p.returncode:
 print(json.dumps({'observation_available':False,'exit_code':p.returncode}));sys.exit(0)
value,end=json.JSONDecoder().raw_decode(p.stdout)
progress=value['progress'];agent=value.get('agent',{});hpa=value.get('hpa_diagnostic',{})
out={'run':progress.get('run_id'),'phase':progress.get('phase'),'elapsed':progress.get('elapsed_seconds'),'client_terminal':progress.get('container_terminal_confirmed'),'samples':agent.get('samples'),'errors':agent.get('errors'),'max_gap':agent.get('max_gap_s'),'max_pending':agent.get('max_pending'),'last':agent.get('last',progress.get('sample')),'docker':p.stdout[end:].strip()}
if isinstance(hpa,dict):out['hpa']={k:hpa.get(k) for k in ['current_replicas','desired_replicas','metrics']}
print(json.dumps(out))
