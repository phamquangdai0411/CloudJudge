"""Read host memory without spawning a process; keep Windows commit exhaustion out of new trials."""
import ctypes
import os


def snapshot():
    if os.name != 'nt':
        return {'platform': os.name, 'memory_probe': 'Windows commit guard not available'}
    import winreg

    class MemoryStatus(ctypes.Structure):
        _fields_ = [('length', ctypes.c_ulong), ('load_percent', ctypes.c_ulong)] + [
            (name, ctypes.c_ulonglong) for name in ['physical_total', 'physical_available',
                                                   'commit_limit', 'commit_available',
                                                   'virtual_total', 'virtual_available', 'extended_available']]
    status = MemoryStatus()
    status.length = ctypes.sizeof(status)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        raise ctypes.WinError()
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,
                        r'SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management') as key:
        paging_files = winreg.QueryValueEx(key, 'PagingFiles')[0]
    return {'platform': 'nt', 'physical_total_bytes': status.physical_total,
            'physical_available_bytes': status.physical_available,
            'commit_limit_bytes': status.commit_limit,
            'commit_available_bytes': status.commit_available,
            'paging_files': paging_files,
            'scope': 'Host-wide snapshot, not a per-application attribution or dedicated benchmark host'}


def require_headroom(value, minimum_bytes=16 * 1024**3):
    if value['platform'] == 'nt' and value['commit_available_bytes'] < minimum_bytes:
        raise RuntimeError('Host commit headroom below 16 GiB; do not start another load trial')


def fixed_condition(value):
    return {key: value[key] for key in ['platform', 'physical_total_bytes', 'commit_limit_bytes', 'paging_files'] if key in value}
