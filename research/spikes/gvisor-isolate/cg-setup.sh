#!/bin/sh
# cgroup v2: tiến trình không được nằm ở cgroup gốc nếu muốn bật controller cho nhánh con
set -eu
CG=/sys/fs/cgroup
mkdir -p $CG/init
for p in $(cat $CG/cgroup.procs); do echo "$p" > $CG/init/cgroup.procs 2>/dev/null || true; done
echo "+cpu +memory +pids" > $CG/cgroup.subtree_control
mkdir -p $CG/isolate
echo "+cpu +memory +pids" > $CG/isolate/cgroup.subtree_control
echo "cgroup sẵn sàng: $(cat $CG/isolate/cgroup.subtree_control)"
