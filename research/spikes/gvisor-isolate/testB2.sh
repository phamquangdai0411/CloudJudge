#!/bin/sh
set -u
sh /usr/local/bin/cg-setup.sh >/dev/null
fresh() { isolate --cg -b $1 --cleanup >/dev/null 2>&1; isolate --cg -b $1 --init; }
cc() { isolate --cg -b $1 -p -E PATH=/usr/bin:/bin --processes=64 --time=10 --wall-time=20 --cg-mem=524288 --run -- /usr/bin/gcc -O2 -o $2 $2.c >/dev/null 2>&1; }
run() { id=$1; shift; isolate --cg -b $id -M /tmp/m$id "$@" >/dev/null 2>&1; echo "  $(tr '\n' ' ' < /tmp/m$id | grep -o -E '(status|time|time-wall|cg-oom-killed|exitcode|exitsig):[^ ]*' | tr '\n' ' ')"; }
B=$(fresh 1)/box; printf 'int main(){volatile unsigned long i=0; for(;;) i++;}\n' > $B/loop.c; cc 1 loop
echo "== Vòng lặp vô hạn, time=1s (mong đợi TO)"; run 1 --time=1 --wall-time=3 --cg-mem=262144 --run -- ./loop
B=$(fresh 2)/box; printf 'int main(){for(;;);}\n' > $B/sl.c; printf '#include <unistd.h>\nint main(){sleep(30);}\n' > $B/sl.c; cc 2 sl
echo "== sleep 30s, wall=3s (mong đợi TO theo wall-time)"; run 2 --time=1 --wall-time=3 --cg-mem=262144 --run -- ./sl
B=$(fresh 3)/box; echo 'print(sum(map(int,input().split())))' > $B/sum.py; echo "3 4" > $B/in.txt
echo "== Python ở box mới (mong đợi không còn cg-oom-killed)"; run 3 --time=2 --wall-time=5 --cg-mem=262144 --stdin=in.txt --stdout=o.txt --run -- /usr/bin/python3 sum.py; echo "  output: $(cat $B/o.txt)"
B=$(fresh 4)/box; printf 'int main(){int a=1,b=0; return a/b;}\n' > $B/dz.c; cc 4 dz
echo "== Chia cho 0 (mong đợi SG, tín hiệu 8)"; run 4 --time=1 --wall-time=3 --cg-mem=262144 --run -- ./dz
echo "== Đo overhead: 20 lần init+run(true)+cleanup"
t0=$(date +%s%N); for i in $(seq 1 20); do isolate --cg -b 9 --init >/dev/null; isolate --cg -b 9 --run -- /bin/true >/dev/null 2>&1; isolate --cg -b 9 --cleanup >/dev/null; done; t1=$(date +%s%N)
echo "  trung bình: $(( (t1-t0)/20000000 )) ms/lần"
