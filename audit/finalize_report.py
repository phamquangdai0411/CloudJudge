"""Generate the tracker from the handover matrix, and check every file:line citation."""
from pathlib import Path
import csv,json,re,subprocess,sys
sys.stdout.reconfigure(encoding='utf-8')
R=Path(__file__).resolve().parents[1]; A=R/'audit'
report=(A/'REPORT_VI.md').read_text(encoding='utf-8')
# Explicitly separate documentary, code, test, executed and experimental evidence.
details={
'A1.1':('docs/handover.md:39','setup-minikube.sh + ingress.yaml','CI kubectl kustomize','Render offline exit0','README mô tả lịch sử; chưa live cluster'),
'A1.2':('infrastructure/kubernetes/README.md:40','postgres/statefulset.yaml PVC/probes','database/tests/schema_smoke.sql','Chưa DB runtime; YAML/render qua','Chưa đo restart/PVC trong phiên'),
'A1.3':('docs/worker-contract.md:19','redis/start-redis.sh + redis.conf + PVC','tests/test_consumer_redis.py','4 test Redis ACL thật qua; fixture LF','audit/logs/worker-redis-acl.log; chưa durability'),
'A1.4':('docs/worker-contract.md:8','Redis trong server.ts/main.py','Không cần test RabbitMQ','Đối chiếu code','Không áp dụng'),
'A1.5':('infrastructure/kubernetes/README.md:182','judge/app NetworkPolicy + Calico setup','Kiểm chứng mô tả trong README','Chưa live CNI/allow-deny','Mô tả lịch sử; chưa log cluster phiên'),
'A1.6':('infrastructure/kubernetes/README.md:138','backend/deployment.yaml HPA 70%,1..4','tests/backend-cpu-load.js','Chỉ render; chưa CPU load','README có số liệu; chưa tái kiểm tra'),
'A1.7':('docs/worker-contract.md:33','worker/keda.yaml pending/inflight 0..5','load-tests + consumer inflight tests','Render; transport test không phải KEDA test','conditions/samples trong load-tests/results'),
'A1.8':('load-tests/compare-workers.sh:5','fixed1/keda2/keda5; thiếu HPA worker','Chưa switch/HPA-worker tests','Tìm toàn bộ tracked manifests + render','Chưa HPA-worker data'),
'A1.9':('monitoring/README.md:40','PodMonitor/exporter/dashboard','test_dashboard.py + test_metrics.py','3 dashboard tests + metrics trong 115 pass; render','Mô tả số liệu cũ; chưa live targets'),
'A1.10':('docs/handover.md:21','scripts Bash; CRLF checkout Windows','CI Linux không runtime entrypoint smoke','Entrypoint exit255; LF fixture tách nguyên nhân','Log runtime trong audit'),
'A2.1':('grading-worker/README.md:3','consumer.py + grader.py','test_consumer.py/test_sandbox_integration.py','Real Redis→Isolate sum accepted; runc','Log smoke; chưa API/PG/gVisor'),
'A2.2':('grading-worker/README.md:28','grader.py/checker.py/verdict.py','test_grader_unit.py/test_checker.py/test_verdict.py + sandbox integration','Unit qua; 7 benign sandbox accepted/CE C/C++/Python + WA Python qua trên runc','audit/logs/sandbox-benign-three-languages.log; chưa gVisor/tải mới'),
'A2.3':('grading-worker/README.md:27','sandbox.py Limits; grader headroom/RSS','test_security.py/test_sandbox_integration.py','Chưa suite giới hạn; sum smoke','Chưa số liệu giới hạn trên gVisor phiên'),
'A2.4':('research/spike-gvisor-isolate.md:1','1 worker container, Isolate, runtime gvisor','test_security.py','Không chạy suite security','Chưa isolation proof mới'),
'A2.5':('docs/worker-contract.md:19','consumer.py/reaper.py','test_consumer.py/test_reaper.py/test_consumer_redis.py','4 Redis tests qua; fault window xác nhận bằng FakeRedis','Log fault + Redis; chưa Pod crash thật'),
'A2.6':('docs/worker-contract.md:50','Backend applyCompleted guard status/attempt','backend/tests/integration/api.test.ts:178','Worker duplicate mock test qua; chưa API test','Chưa duplicate-corpus runtime proof'),
'A2.7':('grading-worker/README.md:25','main.py signal + sandbox cleanup + grace60','Consumer/reaper tests, sandbox tests','Code review; chưa kill Pod khi compile','Chưa graceful stress mới'),
'A2.8':('grading-worker/README.md:43','Dockerfile runtime/test + entrypoint','CI build; không entrypoint smoke','Build test stage0; original entrypoint255','README size450MB/cold3.5s lịch sử; chưa đo lại'),
'A2.9':('docs/worker-contract.md:1','contracts schemas/examples','test_contracts.py + sandbox/security tests','Schemas/examples/unit qua; security suite skip','Research mô tả trước; chưa log gVisor mới'),
'HĐ.1':('docs/handover.md:63','routes/submissions + outbox/result-consumer','backend/tests/integration/api.test.ts:161','Đọc code; queue smoke tách API','Có results k6 cũ; chưa full E2E SHA này'),
'HĐ.2':('docs/handover.md:107','1 sample-sum + FE status + load-tests scripts','frontend tests + backend tests','Đếm 1 bài,3 test pairs; không chấm bộ30','Có k6 cũ; chưa survey lớp'),
}
rows=[]
for line in report.splitlines():
    if not re.match(r'^\| (?:A[12]\.\d+|HĐ\.\d+) \|',line): continue
    vals=[v.strip().replace('`','') for v in line.strip('|').split('|')]
    code,owner,item,status,evidence,impact,accept=vals
    doc,impl,tests,executed,data=details[code]
    rows.append([code,owner,item,status,doc,impl,tests,executed,data,evidence,impact,accept,'P1' if code!='A1.4' else 'Không áp dụng','Chưa nghiệm thu toàn bộ' if status!='Không áp dụng' else 'Không áp dụng'])
for code,item,status,impl,need in [
 ('B1','Kiến trúc NCKH','Đạt một phần','BLMOVE/reaper; 1 container worker','Đánh giá khác biệt runner riêng, secrets/localhost'),
 ('B2-RQ1/RQ2','Thực nghiệm autoscaling','Đạt một phần','9 bộ kết quả; fixed/KEDA scripts','HPA worker; late-burst 60+240; ≥5 lần; seed; pod-phút; đuôi scale-down'),
 ('B3','Thư viện mã hóa','Đạt một phần','Vault infra có; chưa library envelope theo trường/lớp','Thư viện interface KMS, DEK/KEK, AAD/blind index, rotation tests'),
 ('B4-RQ3','Benchmark mã hóa','Chưa có','Chưa tìm thấy trong tracked repository','Off/cache/no-cache tích hợp thật, raw latency/Vault calls'),
 ('B5-RQ4','Policy/đối chiếu pháp lý/ethics','Đạt một phần','Gatekeeper fixtures; chưa OPA CI/RQ4/compliance matrix','Số liệu cấy lỗi; legal nguồn chính thức; consent/survey/incident'),
 ('B6','Sản phẩm nghiên cứu/dùng thử lớp','Đạt một phần','Có tài liệu triển khai; chưa tìm thấy các sản phẩm còn lại','Báo cáo/bài báo/slides/bằng chứng lớp theo phạm vi thống nhất')]:
    rows.append([code,'Cần thống nhất người phụ trách',item,status,'Xem mục 7 REPORT_VI.md',impl,'Xem mục 7; không coi test mock là kết quả','Kiểm tra inventory/code/data; không thực nghiệm RQ mới','Chỉ load-tests có dữ liệu cũ','audit/tracked-files.txt; REPORT mục7','Không dùng quy lỗi cho Hân/Đại',need,'Cần thống nhất','Chưa nghiệm thu'])
with (A/'CHECKLIST.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['Mã','Người phụ trách','Hạng mục','Trạng thái','Tài liệu mô tả','Code/cấu hình','Kiểm thử có trong repo','Đã chạy kiểm chứng phiên này','Số liệu thực nghiệm/tái lập','Bằng chứng','Ảnh hưởng tới Công','Điều kiện bàn giao/thiếu gì','Ưu tiên','Theo dõi']);w.writerows(rows)
refs=re.findall(r'`([^`\n]+):(\d+)`',report)
errors=[]; verified=[]
for name,line in refs:
    p=R/name
    if not p.is_file(): errors.append(f'Missing citation file: {name}:{line}');continue
    n=int(line); lines=p.read_text(encoding='utf-8-sig',errors='replace').splitlines()
    if not 1<=n<=len(lines): errors.append(f'Out of range: {name}:{line} total={len(lines)}')
    else: verified.append(f'{name}:{line}: {lines[n-1]}')
(A/'logs/citations-verified.log').write_text('\n'.join(verified)+'\nERRORS: '+str(errors)+'\n',encoding='utf-8')
tracked=subprocess.check_output(['git','-c','safe.directory=F:/cloud/CloudJudge','diff','--name-only'],cwd=R,text=True).strip()
summary={'checklist_rows':len(rows),'citations_verified':len(verified),'citation_errors':errors,'tracked_files_modified':tracked,'report_bytes':(A/'REPORT_VI.md').stat().st_size}
(A/'logs/final-verification.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary,ensure_ascii=False))
if errors or tracked:sys.exit(1)
