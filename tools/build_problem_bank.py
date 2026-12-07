"""Author-controlled finite fixtures. Golden answers are literal and independent of reference execution.
Reference sources MUST run only via the real sandbox verification tool, never exec/eval on host.
"""
import json
from pathlib import Path
import yaml
ROOT=Path(__file__).resolve().parents[1]
# slug,title,input format,constraints,reference expression,common wrong expression,golden (input,output)
BANK=[
('difference','Hiệu hai số','Hai số nguyên a b.','-10^9 ≤ a,b ≤ 10^9.','a[0]-a[1]','a[1]-a[0]', [('5 2','3'),('0 0','0'),('-5 2','-7'),('1000000000 -1000000000','2000000000')]),
('product','Tích hai số','Hai số nguyên a b.','-10^9 ≤ a,b ≤ 10^9.','a[0]*a[1]','a[0]+a[1]', [('3 4','12'),('0 7','0'),('-5 2','-10'),('1000000000 1000000000','1000000000000000000')]),
('max-two','Số lớn hơn','Hai số nguyên a b.','-10^9 ≤ a,b ≤ 10^9.','max(a)','min(a)', [('3 4','4'),('-5 -2','-2'),('0 0','0'),('1000000000 -1','1000000000')]),
('parity','Chẵn hay lẻ','Một số nguyên n.','-10^9 ≤ n ≤ 10^9.','"EVEN" if a[0]%2==0 else "ODD"','"EVEN" if a[0]>0 else "ODD"', [('2','EVEN'),('0','EVEN'),('-3','ODD'),('7','ODD')]),
('sign','Dấu của số','Một số nguyên n.','-10^9 ≤ n ≤ 10^9.','"POSITIVE" if a[0]>0 else "NEGATIVE" if a[0]<0 else "ZERO"','"POSITIVE" if a[0]>=0 else "NEGATIVE"', [('1','POSITIVE'),('-1','NEGATIVE'),('0','ZERO'),('-1000000000','NEGATIVE')]),
('leap-year','Năm nhuận','Một số nguyên y là năm.','1 ≤ y ≤ 9999.','"YES" if a[0]%400==0 or a[0]%4==0 and a[0]%100!=0 else "NO"','"YES" if a[0]%4==0 else "NO"', [('2000','YES'),('1900','NO'),('2024','YES'),('2023','NO')]),
('triangle','Kiểm tra tam giác','Ba số nguyên dương a b c.','1 ≤ a,b,c ≤ 10^9.','"YES" if 2*max(a)<sum(a) else "NO"','"YES" if 2*max(a)<=sum(a) else "NO"', [('3 4 5','YES'),('1 2 3','NO'),('1 1 1','YES'),('9 2 2','NO')]),
('min-three','Nhỏ nhất trong ba số','Ba số nguyên a b c.','-10^9 ≤ a,b,c ≤ 10^9.','min(a)','min(a[:2])', [('3 2 1','1'),('-8 -3 2','-8'),('0 0 0','0'),('5 5 -9','-9')]),
('sum-n','Tổng từ một đến n','Một số nguyên không âm n.','0 ≤ n ≤ 10^6.','a[0]*(a[0]+1)//2','a[0]*(a[0]-1)//2', [('0','0'),('1','1'),('10','55'),('1000000','500000500000')]),
('factorial','Giai thừa','Một số nguyên không âm n.','0 ≤ n ≤ 20.','math.factorial(a[0])','0 if a[0]==0 else math.factorial(a[0])', [('0','1'),('1','1'),('5','120'),('20','2432902008176640000')]),
('digit-sum','Tổng chữ số','Một số nguyên không âm n.','0 ≤ n ≤ 10^18.','sum(map(int,str(a[0])))','sum(map(int,str(a[0])[:-1]))', [('0','0'),('12345','15'),('1000000000000000000','1'),('999999999999999999','162')]),
('reverse-number','Đảo số nguyên','Một số nguyên không âm n.','0 ≤ n ≤ 10^18; bỏ các số 0 đứng đầu kết quả.','int(str(a[0])[::-1])','str(a[0])[::-1]', [('0','0'),('1200','21'),('12345','54321'),('1000000000000000000','1')]),
('gcd','Ước chung lớn nhất','Hai số nguyên không âm a b, không đồng thời bằng 0.','0 ≤ a,b ≤ 10^9.','math.gcd(*a)','min(a)', [('12 18','6'),('0 5','5'),('17 19','1'),('9 9','9')]),
('lcm','Bội chung nhỏ nhất','Hai số nguyên không âm a b.','0 ≤ a,b ≤ 10^6; nếu một số bằng 0 thì kết quả là 0.','math.lcm(*a)','a[0]*a[1]', [('4 6','12'),('0 5','0'),('7 13','91'),('9 9','9')]),
('prime','Kiểm tra số nguyên tố','Một số nguyên n.','0 ≤ n ≤ 10^6.','"YES" if a[0]>=2 and all(a[0]%i for i in range(2,math.isqrt(a[0])+1)) else "NO"','"YES" if a[0]%2 else "NO"', [('0','NO'),('1','NO'),('2','YES'),('49','NO'),('97','YES')]),
('divisor-count','Đếm ước dương','Một số nguyên dương n.','1 ≤ n ≤ 10000.','sum(a[0]%i==0 for i in range(1,a[0]+1))','sum(a[0]%i==0 for i in range(1,a[0]))', [('1','1'),('12','6'),('49','3'),('10000','25')]),
('fibonacci','Số Fibonacci','Một số nguyên không âm n.','0 ≤ n ≤ 90. F0=0, F1=1, Fn=Fn-1+Fn-2.','fib(a[0])','fib(a[0]+1)', [('0','0'),('1','1'),('10','55'),('90','2880067194370816120')]),
('power-two','Lũy thừa của hai','Một số nguyên không âm n.','0 ≤ n ≤ 10^18.','"YES" if a[0]>0 and a[0]&(a[0]-1)==0 else "NO"','"YES" if a[0]&(a[0]-1)==0 else "NO"', [('0','NO'),('1','YES'),('1024','YES'),('6','NO')]),
('array-max','Phần tử lớn nhất','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','max(a[1:])','max([0]+a[1:])', [('1 -5','-5'),('3 1 9 2','9'),('4 -4 -2 -3 -9','-2'),('2 0 0','0')]),
('array-sum','Tổng mảng','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','sum(a[1:])','sum(a)', [('1 7','7'),('3 -1 2 -3','-2'),('4 0 0 0 0','0'),('2 1000000000 1000000000','2000000000')]),
('count-even','Đếm phần tử chẵn','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','sum(x%2==0 for x in a[1:])','sum(x>0 and x%2==0 for x in a[1:])', [('1 0','1'),('4 -2 0 3 4','3'),('3 1 3 5','0'),('2 -8 -6','2')]),
('reverse-array','Đảo mảng','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','" ".join(map(str,a[:0:-1]))','" ".join(map(str,a[1:]))', [('1 7','7'),('3 1 2 3','3 2 1'),('4 -1 0 -1 2','2 -1 0 -1'),('2 0 0','0 0')]),
('sort-array','Sắp xếp tăng dần','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','" ".join(map(str,sorted(a[1:])))','" ".join(map(str,sorted(set(a[1:]))))', [('1 5','5'),('4 3 1 3 2','1 2 3 3'),('3 -1 -9 0','-9 -1 0'),('4 2 2 2 2','2 2 2 2')]),
('first-index','Tìm vị trí đầu tiên','Số n và x, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |x|,|ai| ≤ 10^9. In chỉ số đầu tiên từ 0, không có thì -1.','next((i for i,v in enumerate(a[2:]) if v==a[1]),-1)','next((i+1 for i,v in enumerate(a[2:]) if v==a[1]),-1)', [('1 5 5','0'),('4 2 1 2 2 3','1'),('3 9 1 2 3','-1'),('3 -1 0 2 -1','2')]),
('distinct-count','Đếm giá trị phân biệt','Số n, tiếp theo n số nguyên.','1 ≤ n ≤ 10000; |ai| ≤ 10^9.','len(set(a[1:]))','len(a[1:])', [('1 9','1'),('4 2 2 2 2','1'),('4 -1 0 -1 2','3'),('3 1 2 3','3')]),
('second-largest','Giá trị lớn thứ hai','Số n, tiếp theo n số nguyên.','2 ≤ n ≤ 10000, có ít nhất hai giá trị phân biệt; |ai| ≤ 10^9. In giá trị lớn thứ hai phân biệt.','sorted(set(a[1:]))[-2]','sorted(a[1:])[-2]', [('2 1 2','1'),('4 5 5 3 1','3'),('3 -9 -2 -4','-4'),('4 0 1 1 0','0')]),
('palindrome','Chuỗi đối xứng','Một chuỗi không chứa khoảng trắng.','1 ≤ độ dài ≤ 10000, ký tự a-z. In YES hoặc NO.','"YES" if text==text[::-1] else "NO"','"YES" if text[0]==text[-1] else "NO"', [('a','YES'),('abba','YES'),('abca','NO'),('abc','NO')]),
('vowel-count','Đếm nguyên âm','Một chuỗi không chứa khoảng trắng.','1 ≤ độ dài ≤ 10000, ký tự a-z/A-Z; nguyên âm a,e,i,o,u không phân biệt hoa thường.','sum(c.lower() in "aeiou" for c in text)','sum(c in "aeiou" for c in text)', [('AEIOU','5'),('hello','2'),('xyz','0'),('AaEe','4')]),
('word-count','Đếm từ','Một dòng văn bản.','0 ≤ độ dài ≤ 10000; từ là dãy ký tự không phải khoảng trắng.','len(text.split())','text.count(" ")+1', [('', '0'),('hello','1'),(' a  b ','2'),('one two three','3')]),
('balanced-parentheses','Ngoặc đơn cân bằng','Một chuỗi chỉ gồm dấu ( và ).','1 ≤ độ dài ≤ 10000. In YES nếu mọi tiền tố có số ( không ít hơn ) và tổng hai loại bằng nhau; ngược lại NO.','balanced(text)','"YES" if text.count("(")==text.count(")") else "NO"', [('()','YES'),(')(','NO'),('(())()','YES'),('(()','NO')]),
]
HEADER=r"""import sys,math
text=sys.stdin.read().strip()
a=list(map(int,text.split())) if text and all(c in '0123456789- \n\t\r+' for c in text) else []
def fib(n):
 x,y=0,1
 for _ in range(n): x,y=y,x+y
 return x
def balanced(s):
 b=0
 for c in s:
  b+=1 if c=='(' else -1
  if b<0:return 'NO'
 return 'YES' if b==0 else 'NO'
"""
BOUNDARIES={
 'array-max':('10000 '+'-1000000000 '*10000,'-1000000000'),
 'array-sum':('10000 '+'1000000000 '*10000,'10000000000000'),
 'count-even':('10000 '+'-2 '*10000,'10000'),
 'reverse-array':('10000 '+'1000000000 '*10000,' '.join(['1000000000']*10000)),
 'sort-array':('10000 '+' '.join(map(str,range(10000,0,-1))),' '.join(map(str,range(1,10001)))),
 'first-index':('10000 9 '+'0 '*10000,'-1'),
 'distinct-count':('10000 '+'0 '*10000,'1'),
 'second-largest':('10000 '+'1 '*9999+'2','1'),
 'palindrome':('a'*10000,'YES'),
 'vowel-count':('A'*10000,'10000'),
 'word-count':('x '*4999+'x','5000'),
 'balanced-parentheses':('('*5000+')'*5000,'YES'),
 'prime':('1000000','NO'),
 'gcd':('1000000000 500000000','500000000'),
 'lcm':('1000000 999999','999999000000')}
def main():
 manifest=[]
 requirements={'difference':'In a - b.','product':'In a × b.','max-two':'In giá trị lớn hơn (bằng nhau thì in giá trị chung).','parity':'In EVEN nếu n chẵn, ngược lại ODD.','sign':'In POSITIVE nếu n dương, NEGATIVE nếu âm, ZERO nếu bằng 0.','leap-year':'In YES nếu y chia hết 400 hoặc chia hết 4 nhưng không chia hết 100; ngược lại NO.','triangle':'In YES nếu ba độ dài tạo thành tam giác không suy biến, ngược lại NO.','min-three':'In giá trị nhỏ nhất.','sum-n':'In tổng 1+2+...+n; với n=0 in 0.','factorial':'In n!; quy ước 0!=1.','digit-sum':'In tổng các chữ số thập phân của n.','reverse-number':'In số tạo bởi các chữ số đảo ngược, không có số 0 thừa ở đầu.','gcd':'In ước chung lớn nhất của a và b.','lcm':'In bội chung nhỏ nhất không âm.','prime':'In YES nếu n là số nguyên tố (có đúng hai ước dương), ngược lại NO.','divisor-count':'In số ước dương của n.','fibonacci':'In Fn theo định nghĩa đã cho.','power-two':'In YES nếu n=2^k với số nguyên k≥0; ngược lại NO.','array-max':'In phần tử lớn nhất trong mảng.','array-sum':'In tổng n phần tử, không tính n.','count-even':'In số phần tử chia hết cho 2, kể cả 0 và số âm chẵn.','reverse-array':'In n phần tử theo thứ tự ngược, cách nhau bởi khoảng trắng.','sort-array':'In n phần tử theo thứ tự tăng không giảm, giữ các phần tử trùng.','first-index':'In vị trí đầu tiên của x trong mảng như ràng buộc.','distinct-count':'In số giá trị khác nhau trong mảng.','second-largest':'In giá trị lớn thứ hai phân biệt.','palindrome':'In YES nếu đọc xuôi và ngược giống nhau; ngược lại NO.','vowel-count':'In số ký tự nguyên âm.','word-count':'In số từ, dòng rỗng có 0 từ.','balanced-parentheses':'Kiểm tra cân bằng như định nghĩa, in YES hoặc NO.'}
 for slug,title,fmt,constraints,expr,wrong,cases in BANK:
  cases=list(cases)+([BOUNDARIES[slug]] if slug in BOUNDARIES else [])
  directory=ROOT/'problems'/slug
  directory.mkdir(exist_ok=True);(directory/'tests').mkdir(exist_ok=True)
  tests=[]
  for i,(inp,out) in enumerate(cases,1):
   inp=inp.rstrip()+'\n';out=out+'\n'
   (directory/'tests'/f'{i:02}.in').write_text(inp,encoding='utf-8');(directory/'tests'/f'{i:02}.out').write_text(out,encoding='utf-8')
   tests.append(dict(order=i,input=f'tests/{i:02}.in',output=f'tests/{i:02}.out',weight=1,sample=i==1))
  meta=dict(slug=slug,title=title,difficulty='medium' if slug in ['balanced-parentheses','second-largest','prime'] else 'easy',tags=['co-ban'],allowed_languages=['c','cpp','python'],limits=dict(time_limit_ms=1000,memory_limit_kb=262144,output_limit_kb=128),checker=dict(type='token'),tests=tests)
  (directory/'problem.yaml').write_text(yaml.safe_dump(meta,allow_unicode=True,sort_keys=False),encoding='utf-8')
  statement=f'# {title}\n\n## Yêu cầu\n{requirements[slug]} {constraints}\n\n## Đầu vào\n{fmt}\n\n## Đầu ra\nIn kết quả theo yêu cầu trên, kết thúc bằng xuống dòng.\n\n## Ràng buộc\n{constraints}\n\n## Ví dụ\nĐầu vào:\n```text\n{cases[0][0]}\n```\nĐầu ra:\n```text\n{cases[0][1]}\n```\n'
  (directory/'statement.md').write_text(statement,encoding='utf-8')
  for kind,expression in [('reference',expr),('wrong',wrong)]:
   ref=ROOT/'qa'/kind;ref.mkdir(exist_ok=True);(ref/(slug+'.py')).write_text(HEADER+'print('+expression+')\n',encoding='utf-8')
  manifest.append(dict(slug=slug,title=title,test_count=len(cases),oracle='Literal golden cases reviewed separately from reference expressions',wrong_variant=wrong,limit_basis='Finite basic operations; inputs <=10000 elements except bounded numeric formulas; 1000ms CPU/256MiB provisional until real-run verification'))
 (ROOT/'qa/bank-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 print('Wrote',len(manifest),'distinct new problems; not yet claimed verified')
if __name__=='__main__':main()
