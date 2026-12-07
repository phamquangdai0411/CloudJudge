from pathlib import Path
import subprocess
import sys
root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
files = subprocess.check_output(["git", "-c", "safe.directory=" + root.as_posix(), "ls-files"], cwd=root, text=True).splitlines()
if not files:
    # A checkout-index export has no .git metadata. Still check its actual files.
    files = [p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file() and ".git" not in p.parts]
count = 0
for name in files:
    path = root / name
    if path.suffix in {".sh", ".cf", ".conf"} or path.name == "Dockerfile":
        data = path.read_bytes()
        if b"\r" in data or data.startswith(b"\xef\xbb\xbf"):
            raise SystemExit("CR/BOM in Linux file: " + name)
        if path.suffix == ".sh" and not data.startswith(b"#!"):
            raise SystemExit("Missing shebang: " + name)
        count += 1
assert count > 0, "No Linux files checked"
print(f"{count} Linux files verified: LF, no BOM, valid shebangs")
