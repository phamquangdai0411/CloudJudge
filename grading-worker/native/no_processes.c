/* Runtime-only process creation guard. Compiler runs separately in Isolate.
 * Fail closed if seccomp cannot be installed. Filter survives exec with no_new_privs.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>
#if defined(__x86_64__)
#define CJ_ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define CJ_ARCH AUDIT_ARCH_AARCH64
#else
#error Unsupported architecture for sandbox syscall guard
#endif
#define DENY_CALL(number) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, number, 0, 1), BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM)
int main(int argc, char **argv) {
    if (argc < 2) return 125;
    struct sock_filter filter[] = {
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, CJ_ARCH, 1, 0),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
#if defined(__x86_64__)
        /* Reject x32 ABI aliases rather than permitting an alternate syscall table. */
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, 0x40000000, 0, 1),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
#endif
#ifdef __NR_fork
        DENY_CALL(__NR_fork),
#endif
#ifdef __NR_vfork
        DENY_CALL(__NR_vfork),
#endif
        DENY_CALL(__NR_clone),
#ifdef __NR_clone3
        DENY_CALL(__NR_clone3),
#endif
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    };
    struct sock_fprog program = { .len = sizeof(filter) / sizeof(filter[0]), .filter = filter };
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
        prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program)) {
        fputs("sandbox_process_guard_unavailable\n", stderr);
        return 125;
    }
    execv(argv[1], argv + 1);
    fputs("sandbox_exec_failed\n", stderr);
    return 125;
}
