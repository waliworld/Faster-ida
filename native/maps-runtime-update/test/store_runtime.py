"""Exercise the exact Store base and the companion without starting a car service."""
from pathlib import Path
import os
import shlex
import shutil
import subprocess
import tarfile
import tempfile
import time

source = Path(__file__).resolve().parents[1]
root = source.parents[1]
base_files = root / "store-packages/waze-on-cluster/files"


def run(*args, env, **opts):
    return subprocess.run(args, env=env, check=True, timeout=12, **opts)


with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    base, addon, state, cache = [d / p for p in ("base", "addon", "state", "queries")]
    for folder in (base, addon, state):
        folder.mkdir()
    for name in ("shutdown-queries.sh", "file-digest.sh"):
        shutil.copy2(source / name, addon / name)
    shutil.copy2(root / "native/waze-on-cluster/patch/shutdown_mark.sh", addon / "shutdown_mark.sh")
    # The legacy selector only knows the hashes from this specific release.
    with tarfile.open(root / "store-assets/waze-on-cluster@1.16.13.tgz") as archive:
        for name in ("shutdown_mark.sh", "waze-on-cluster"):
            (base / name).write_bytes(archive.extractfile("files/" + name).read())
            assert (base / name).read_bytes() != (base_files / name).read_bytes()
    (base / "waze-on-cluster").chmod(0o755)
    shutil.copy2(root / "store-packages/maps-runtime-update/files/select-receiver", addon / "select-receiver")
    (addon / "select-receiver").chmod(0o755)
    receiver = addon / "receiver"
    receiver.write_text('#!/bin/sh\nprintf "metrics %s\\n" "$*"\n')
    receiver.chmod(0o755)
    ctl = d / "systemctl"
    ctl.write_text('''#!/usr/bin/env python3
import os,sys,time
key = 'A' if sys.argv[2] == 'carplay.service' else 'B'
with open(os.environ['COUNT'], 'a') as f: f.write(key+'\\n')
time.sleep(float(os.environ[key]))
print('ActiveState=active\\nResult=success\\nExecMainStartTimestampMonotonic=1')
''')
    ctl.chmod(0o755)
    for name, text in (("boot", "fixture"), ("uptime", "125.00 0"), ("stat", "btime 0")):
        (d / name).write_text(text)
    env = dict(os.environ, FASTER_MAPS_BASE=str(base), FASTER_MAPS_QUERY_DIR=str(cache),
               FASTER_MAPS_SYSTEMCTL=str(ctl), WOC_SYSTEMCTL=str(addon / "shutdown-queries.sh"),
               WOC_STATE_DIR=str(state), WOC_RUN_DIR=str(d), WOC_BOOT_ID=str(d / "boot"),
               WOC_UPTIME=str(d / "uptime"), WOC_PROC_STAT=str(d / "stat"),
               WOC_SIN_DIR=str(d / "unused"), COUNT=str(d / "count"), A="0", B="0")
    args = ("-c", "saved.conf", "-s", "src_crop=old")
    assert run(addon / "select-receiver", *args, env=env, capture_output=True).stdout == b"metrics -c saved.conf -s src_crop=old\n"
    # Exercise the installed service command, including its two shell expansion stages.
    command = (source / "60-faster-maps-receiver.conf").read_text().split("ExecStart=")[-1].strip()
    command = command.replace("/var/opt/maps-runtime-update/current", str(addon))
    command = command.replace("/var/opt/waze-on-cluster/current", str(base)).replace("$$", "$")
    argv = shlex.split(command)
    assert argv.pop() == "$WOC_SRC_CROP"
    assert run(*argv, "-s", "src_crop=old", env=env, capture_output=True).stdout == (
        f"metrics -c {base}/waze-on-cluster.conf -s src_crop=old\n".encode()
    )
    # An executable with a missing interpreter must fall back. Make the matched
    # base non-executable so the test observes that attempt without running it.
    content = receiver.read_bytes()
    receiver.write_text("#!/missing-maps-test-interpreter\n")
    baseline = base / "waze-on-cluster"
    baseline.chmod(0o644)
    failure = subprocess.run([*argv], env=env, capture_output=True, timeout=5)
    assert failure.returncode and str(baseline).encode() in failure.stderr
    assert b"using the base receiver" in failure.stderr
    baseline.chmod(0o755)
    receiver.write_bytes(content)
    # Simulate a unit missing the standalone hash command. The installed
    # selector and the shutdown helper must still identify their matched files.
    no_hash = d / "limited"
    no_hash.mkdir()
    (no_hash / "sha256sum").write_text("#!/bin/sh\nexit 127\n")
    (no_hash / "sha256sum").chmod(0o755)
    limited = dict(env, PATH=str(no_hash) + os.pathsep + env["PATH"])
    assert run(addon / "select-receiver", *args, env=limited, capture_output=True).stdout.startswith(b"metrics ")
    run("sh", addon / "shutdown-queries.sh", "prepare", env=limited)
    assert (cache / "carplay.service").stat().st_size and (cache / "aapd.service").stat().st_size
    baseline = base / "waze-on-cluster"
    baseline.write_text('#!/bin/sh\nprintf "new base %s\\n" "$*"\n')
    baseline.chmod(0o755)
    assert run(addon / "select-receiver", *args, env=env, capture_output=True).stdout == b"new base -c saved.conf -s src_crop=old\n"

    # The two older shell selectors must also hand over to a newer base.
    for version in ("1.0.0", "1.0.1"):
        with tarfile.open(root / f"store-assets/maps-runtime-update@{version}.tgz") as archive:
            for name in ("receiver.sh", "file-digest.sh"):
                if "files/" + name in archive.getnames():
                    (addon / name).write_bytes(archive.extractfile("files/" + name).read())
        assert run("sh", addon / "receiver.sh", *args, env=env, capture_output=True).stdout == (
            b"new base -c saved.conf -s src_crop=old\n"
        )

    def check_shutdown(a, b, expected, max_wait=None, standalone=False):
        for name in ("shutdown", "shutdown-aapd"):
            (state / name).unlink(missing_ok=True)
        (d / "count").write_text("")
        e = dict(env, A=a, B=b)
        start = time.monotonic()
        commands = [[base / "shutdown_mark.sh"]]
        if standalone:
            e["WOC_SYSTEMCTL"] = str(ctl)
        else:
            commands.insert(0, [addon / "shutdown-queries.sh", "prepare"])
        for command in commands:
            run("sh", *command, env=e, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elapsed = time.monotonic() - start
        assert sorted((d / "count").read_text().splitlines()) == ["A", "B"]
        assert {p.name for p in state.iterdir()} == expected
        assert all(p.read_text() == "fixture running ran up 125\n" for p in state.iterdir())
        assert not list(cache.glob("*.service*"))
        if max_wait:
            assert elapsed < max_wait, elapsed
        print(f"CarPlay {a}s, AA {b}s: {len(expected)} records, {elapsed:.2f}s")

    check_shutdown("0", "0", {"shutdown", "shutdown-aapd"})
    check_shutdown("0.75", "0", {"shutdown", "shutdown-aapd"})
    check_shutdown("9", "0", {"shutdown-aapd"}, 5.5)
    check_shutdown("0", "9", {"shutdown"}, 5.5)
    check_shutdown("9", "9", set(), 5.5)
    # Test the current reader both with and without the old companion.
    shutil.copy2(base_files / "shutdown_mark.sh", base / "shutdown_mark.sh")
    run("sh", addon / "shutdown-queries.sh", "prepare", env=env)
    assert not list(cache.glob("*.service*"))
    check_shutdown("0", "0", {"shutdown", "shutdown-aapd"})
    check_shutdown("9", "9", set(), 5.5)
    check_shutdown("0", "0", {"shutdown", "shutdown-aapd"}, standalone=True)
    check_shutdown("9", "9", set(), 5.5, standalone=True)
print("Receiver selection, arguments, rollback and shutdown query checks passed")
