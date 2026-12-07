#!/bin/sh
set -u
isolate -b 3 --cleanup >/dev/null 2>&1; B=$(isolate -b 3 --init)/box
printf '#include <stdlib.h>\n#include <string.h>\nint main(){for(;;){char*p=malloc(16<<20); if(!p) return 3; memset(p,1,16<<20);}}\n' > $B/mem.c
printf '#include <unistd.h>\nint main(){for(;;) fork();}\n' > $B/fb.c
for f in mem fb; do isolate -b 3 -p -E PATH=/usr/bin:/bin --processes=64 --time=10 --wall-time=20 --mem=1048576 --run -- /usr/bin/gcc -O2 -o $f $f.c >/tmp/cc 2>&1; echo "biên dịch $f: rc=$? $(head -c 150 /tmp/cc)"; done
ls -la $B
show() { echo "$1: $(tr '\n' ' ' </tmp/mx | grep -o -E '(status|exitcode|exitsig|max-rss|time|time-wall):[^ ]*' | tr '\n' ' ') | $(head -c 120 /tmp/o | tr '\n' ' ')"; }
for m in 65536 131072 262144; do isolate -b 3 -M /tmp/mx --time=5 --wall-time=10 --mem=$m --run -- ./mem >/tmp/o 2>&1; show "mem.c --mem=$m"; done
for p in 1 8; do isolate -b 3 -M /tmp/mx --time=2 --wall-time=4 --mem=262144 --processes=$p --run -- ./fb >/tmp/o 2>&1; show "fork bomb --processes=$p"; done
echo "tiến trình còn sót trong pod: $(ls /proc | grep -c '^[0-9]')"
isolate -b 3 --cleanup >/dev/null
