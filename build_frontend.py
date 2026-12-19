"""Build OpenPDrive's embedded web UI from a source checkout."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
assets = root / "assets"
constants = (root / "application/constants/constants.go").read_text(encoding="utf-8")
version = re.search(r'var BackendVersion = "([^"]+)"', constants).group(1)
env = dict(os.environ)
env.setdefault("NODE_OPTIONS", "--max-old-space-size=8192")
env["HUSKY"] = "0"
node = shutil.which("node")
yarn = shutil.which("yarn")
if not node or not yarn:
    raise SystemExit("Install Node.js and Yarn Classic before building.")
subprocess.run([yarn, "install", "--frozen-lockfile", "--non-interactive"], cwd=assets, env=env, check=True)
env.update(npm_package_name="cloudreve-frontend", npm_package_version=version)
subprocess.run([node, "node_modules/vite/bin/vite.js", "build"], cwd=assets, env=env, check=True)
target = root / "application/statics/assets.zip"
with tempfile.TemporaryDirectory(dir=target.parent) as temp:
    archive = Path(temp) / "assets.zip"
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as out:
        for file in sorted((assets / "build").rglob("*")):
            if file.is_file():
                out.write(file, file.relative_to(root).as_posix())
    with ZipFile(archive) as result:
        metadata = json.loads(result.read("assets/build/version.json"))
        if metadata != {"name": "cloudreve-frontend", "version": version}:
            raise ValueError("Incompatible frontend version")
        if not result.read("assets/build/index.html") or result.testzip():
            raise ValueError("Invalid frontend archive")
    archive.replace(target)
print("Built", target)
