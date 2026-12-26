#!/usr/bin/env python3
import os
import sys
import subprocess
import json
import urllib.request
import urllib.error

WORKSPACE_DIR = os.path.expanduser("~/Wilson")
REPO_URL = "https://github.com/butterflyeffect007/Wilson.git"
REPO_WEB_URL = "https://github.com/butterflyeffect007/Wilson"
PAGES_URL = "https://butterflyeffect007.github.io/Wilson/"
BRANCH = "main"


def run_command(cmd, cwd=WORKSPACE_DIR):
    print(f"[EXEC] Running: {cmd}")
    result = subprocess.run(cmd, shell=True, cwd=cwd, capture_output=True, text=True)
    if result.stdout:
        print(result.stdout)
    if result.stderr:
        print(f"[STDERR] {result.stderr}")
    return result.returncode == 0


def init_repository():
    if not os.path.exists(WORKSPACE_DIR):
        os.makedirs(WORKSPACE_DIR, exist_ok=True)
        print(f"[INIT] Created workspace at {WORKSPACE_DIR}")

    if not os.path.exists(os.path.join(WORKSPACE_DIR, ".git")):
        run_command(f"git clone {REPO_URL} .")
    else:
        run_command("git pull origin main")


def apply_patch(file_path, content):
    full_path = os.path.join(WORKSPACE_DIR, file_path)
    os.makedirs(os.path.dirname(full_path), exist_ok=True)
    with open(full_path, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"[PATCH] Successfully wrote update to {file_path}")


def commit_and_push(message="Autonomous update via Wilson Executor"):
    run_command("git add .")
    run_command(f'git commit -m "{message}"')
    success = run_command("git push origin main")
    if success:
        print("[SUCCESS] Changes pushed to GitHub live.")
    else:
        print("[PENDING] Changes staged and committed locally. Awaiting 'Live' confirmation to push.")


# ADDITION: validate the workspace before any release attempt.
def validate_workspace():
    print("[VALIDATE] Checking repository and project...")
    if not os.path.isdir(os.path.join(WORKSPACE_DIR, ".git")):
        print("[FAIL] Git repository is not initialized.")
        return False

    if not os.path.isfile(os.path.join(WORKSPACE_DIR, "package.json")):
        print("[FAIL] package.json is missing; cannot validate the Wilson app.")
        return False

    try:
        with open(os.path.join(WORKSPACE_DIR, "package.json"), encoding="utf-8") as f:
            package = json.load(f)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"[FAIL] package.json could not be read: {exc}")
        return False

    scripts = package.get("scripts", {})
    checks = []
    if "build" in scripts:
        checks.append(["npm", "run", "build"])
    for name in scripts:
        if name.startswith("test:"):
            checks.append(["npm", "run", name])

    if not checks:
        print("[FAIL] No build or test scripts were found.")
        return False

    for command in checks:
        print(f"[VALIDATE] {' '.join(command)}")
        try:
            result = subprocess.run(command, cwd=WORKSPACE_DIR, text=True)
        except OSError as exc:
            print(f"[FAIL] Could not start validation command: {exc}")
            return False
        if result.returncode != 0:
            print(f"[FAIL] Validation failed: {' '.join(command)}")
            return False

    print(f"[PASS] {len(checks)} build/test checks passed.")
    return True


# ADDITION: require an explicit, exact LIVE authorization.
def request_live_approval():
    print("\n[APPROVAL] Review the changes before deployment.")
    print("[APPROVAL] Current diff:")
    subprocess.run(["git", "--no-pager", "diff", "--stat"], cwd=WORKSPACE_DIR)
    subprocess.run(["git", "--no-pager", "status", "--short"], cwd=WORKSPACE_DIR)
    approval = input("\nType LIVE to authorize pushing these changes: ").strip()
    if approval != "LIVE":
        print("[STOP] No deployment performed. Changes remain local.")
        return False
    return True


# ADDITION: verify the pushed commit and the public Pages response.
def deploy_and_verify():
    commit_and_push()

    local_head = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=WORKSPACE_DIR,
        capture_output=True, text=True
    )
    if local_head.returncode != 0:
        print("[FAIL] Could not identify the committed local revision.")
        return False

    remote_head = subprocess.run(
        ["git", "ls-remote", "origin", f"refs/heads/{BRANCH}"],
        cwd=WORKSPACE_DIR, capture_output=True, text=True
    )
    if remote_head.returncode != 0 or not remote_head.stdout.strip():
        print("[FAIL] Could not verify the remote branch head.")
        return False

    pushed_sha = remote_head.stdout.split()[0]
    expected_sha = local_head.stdout.strip()
    if pushed_sha != expected_sha:
        print(f"[FAIL] Remote HEAD {pushed_sha} does not match local HEAD {expected_sha}.")
        return False

    print(f"[PASS] GitHub branch {BRANCH} points to {pushed_sha}.")

    try:
        request = urllib.request.Request(
            PAGES_URL, headers={"User-Agent": "Wilson-Executor/1.0"}
        )
        with urllib.request.urlopen(request, timeout=20) as response:
            print(f"[VERIFY] GitHub Pages HTTP {response.status}: {response.geturl()}")
            if response.status < 200 or response.status >= 400:
                return False
    except (urllib.error.URLError, TimeoutError) as exc:
        print(f"[WARN] Git push verified, but Pages could not be verified: {exc}")
        return False

    worker_url = os.environ.get("WILSON_WORKER_HEALTH_URL")
    if worker_url:
        try:
            request = urllib.request.Request(
                worker_url, headers={"User-Agent": "Wilson-Executor/1.0"}
            )
            with urllib.request.urlopen(request, timeout=15) as response:
                print(f"[VERIFY] Worker health endpoint HTTP {response.status}.")
                if response.status < 200 or response.status >= 400:
                    return False
        except (urllib.error.URLError, TimeoutError) as exc:
            print(f"[WARN] Worker endpoint verification failed: {exc}")
            return False
    else:
        print("[SKIP] Worker verification: WILSON_WORKER_HEALTH_URL is not configured.")

    print("[SUCCESS] Push verified; public Pages endpoint responded.")
    return True


if __name__ == "__main__":
    init_repository()

    status = subprocess.run(
        ["git", "status", "--porcelain"], cwd=WORKSPACE_DIR,
        capture_output=True, text=True
    )
    if status.returncode != 0:
        print("[FAIL] Could not read Git working-tree status.")
        sys.exit(1)
    if not status.stdout.strip():
        print("[READY] Repository is clean. No changes to release.")
        sys.exit(0)

    if not validate_workspace():
        print("[STOP] Validation failed. Nothing was pushed.")
        sys.exit(1)

    if not request_live_approval():
        sys.exit(0)

    if not deploy_and_verify():
        print("[INCOMPLETE] Deployment verification did not fully pass.")
        sys.exit(1)
