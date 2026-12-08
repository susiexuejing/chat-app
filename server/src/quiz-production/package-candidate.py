"""Build an inert, reproducible backend source archive from one exact Git commit."""
from __future__ import annotations

import argparse
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import tarfile


PROD = "server/src/quiz-production/"
PUBLIC = "server/src/quiz-public/"
BANK = "server/qa/ef394-pnvs-offline/"
FILES = (
    *(PROD + name for name in (
        "RELEASE-CANDIDATE.md",
        "account-store.candidate.sql",
        "bootstrap.candidate.mjs",
        "http-transport.candidate.mjs",
        "nginx/ceshi.production.conf.candidate",
        "otp-challenge.candidate.sql",
        "otp-runtime.candidate.mjs",
        "pg-deps/package.json",
        "pg-deps/pnpm-lock.yaml",
        "pg-peer.candidate.mjs",
        "release-check.candidate.mjs",
        "report-runtime.candidate.mjs",
        "rotating-sms.candidate.mjs",
        "service.candidate.mjs",
        "sms-budget.candidate.sql",
        "sms-budget.mjs",
        "supervisor.candidate.mjs",
        "systemd/ef-ceshi-production.service",
        "systemd/ef-ceshi-production.socket",
        "unix-ingress.candidate.mjs",
    )),
    PUBLIC + "pnvs.mjs",
    PUBLIC + "pnvs-deps/package.json",
    PUBLIC + "pnvs-deps/package-lock.json",
    BANK + "approved-quiz93.json",
    BANK + "approved-quiz93.mjs",
)


def git(*args):
    return subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE).stdout


def files_at(commit):
    for path in sorted(FILES):
        mode, kind, revision_path = git("ls-tree", commit, "--", path).decode().rstrip("\n").split(" ", 2)
        revision, recorded_path = revision_path.split("\t", 1)
        if mode != "100644" or kind != "blob" or recorded_path != path or not re.fullmatch(r"[a-f0-9]{40}", revision):
            raise ValueError("Expected a regular tracked source file")
        content = git("cat-file", "blob", revision)
        if not 0 < len(content) < 2_000_000:
            raise ValueError("Source refused by size guard")
        yield path, content


def archive_for(files):
    stream = BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as zipped:
        with tarfile.open(fileobj=zipped, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for name, content in files:
                info = tarfile.TarInfo(name)
                info.size = len(content)
                info.mode = 0o644
                tar.addfile(info, BytesIO(content))
    return stream.getvalue()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--commit", required=True)
    cli.add_argument("--output", type=Path, required=True)
    opts = cli.parse_args()
    commit = opts.commit
    if not re.fullmatch(r"[a-f0-9]{40}", commit) or git("rev-parse", "HEAD").decode().strip() != commit:
        raise ValueError("Expected exact reviewed checkout")
    files = tuple(files_at(commit))
    archive = archive_for(files)
    if archive != archive_for(files):
        raise ValueError("Non-reproducible archive")
    manifest = {
        "schema": "ceshi-backend-candidate-source-v1",
        "status": "inactive-source-only",
        "commit": commit,
        "archiveSha256": sha256(archive).hexdigest(),
        "files": {name: sha256(data).hexdigest() for name, data in files},
    }
    with tarfile.open(fileobj=BytesIO(archive), mode="r:gz") as tar:
        if [x.name for x in tar.getmembers()] != sorted(FILES):
            raise ValueError("Unexpected archive members")
        for member in tar.getmembers():
            if not member.isfile() or sha256(tar.extractfile(member).read()).hexdigest() != manifest["files"][member.name]:
                raise ValueError("Invalid archived file")
    opts.output.mkdir(parents=True, exist_ok=False)
    (opts.output / "ceshi-backend-source.tar.gz").write_bytes(archive)
    (opts.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
