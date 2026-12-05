#!/bin/sh
set -u
fresh() { isolate -b $1 --cleanup >/dev/null 2>&1; isolate -b $1 --init; }
cc() { isolate -b $1 -p -E PATH=/usr/bin:/bin --processes=64 --time=10 --wall-time=20 --mem=1048576 --run -- /usr/bin/gcc -O2 -o $2 $2.c >/dev/null 2>&1 || echo "  (biên dịch $2 lỗi)"; }
run() { id=$1; shift; isolate -b $id -M /tmp/m$id "$@" >/dev/null 2>&1; echo "  $(tr '\n' ' ' < /tmp/m$id | grep -o -E '(status|time|time-wall|max-rss|exitcode|exitsig|message):[^ ]*' | tr '\n' ' ')"; }
B=$(fresh 1)/box; printf '#include <stdio.h>\nint main(){long a,b;scanf("%%ld %%ld",&a,&b);printf("%%ld\\n",a+b);}\n' > $B/sum.c; cc 1 sum; echo "3 4" > $B/in.txt
echo "== sum.c (mong đợi OK, 7)"; run 1 --time=1 --wall-time=3 --mem=262144 --stdin=in.txt --stdout=o.txt --run -- ./sum; echo "  output: $(cat $B/o.txt)"
B=$(fresh 2)/box; printf 'int main(){volatile unsigned long i=0; for(;;) i++;}\n' > $B/loop.c; cc 2 loop
echo "== vòng lặp vô hạn (mong đợi TO)"; run 2 --time=1 --wall-time=3 --mem=262144 --run -- ./loop
B=$(fresh 3)/box; printf '#include <stdlib.h>\n#include <string.h>\nint main(){for(;;){char*p=malloc(16<<20); if(!p) return 3; memset(p,1,16<<20);}}\n' > $B/mem.c; cc 3 mem
echo "== cấp phát RAM vô hạn, --mem=64MB (mong đợi RE/exit 3)"; run 3 --time=5 --wall-time=10 --mem=65536 --run -- ./mem
B=$(fresh 4)/box; printf '#include <unistd.h>\nint main(){for(;;) fork();}\n' > $B/fb.c; cc 4 fb
echo "== fork bomb, --processes=1 (mong đợi bị chặn, hết giờ)"; run 4 --time=2 --wall-time=4 --mem=65536 --processes=1 --run -- ./fb
B=$(fresh 5)/box; echo 'print(sum(map(int,input().split())))' > $B/s.py; echo "3 4" > $B/in.txt
echo "== Python (mong đợi OK, 7)"; run 5 --time=2 --wall-time=5 --mem=262144 --stdin=in.txt --stdout=o.txt --run -- /usr/bin/python3 s.py; echo "  output: $(cat $B/o.txt)"
echo "== overhead 20 lần init+run(true)+cleanup"
t0=$(date +%s%N); for i in $(seq 1 20); do isolate -b 9 --init >/dev/null; isolate -b 9 --run -- /bin/true >/dev/null 2>&1; isolate -b 9 --cleanup >/dev/null; done; t1=$(date +%s%N); echo "  trung bình: $(( (t1-t0)/20000000 )) ms/lần"
for i in 1 2 3 4 5; do isolate -b $i --cleanup >/dev/null 2>&1; done
