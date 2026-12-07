import sys,math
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
print("YES" if a[0]>=2 and all(a[0]%i for i in range(2,math.isqrt(a[0])+1)) else "NO")
