export const DEFAULT_FILENAME = "wilson_check.py";

export const DEFAULT_SCRIPT = `# Wilson terminal starter
# This example checks the local Python runtime only.
# It does not connect to an RPC provider or execute transactions.

import platform
import sys

print("Wilson terminal is ready.")
print(f"Python: {sys.version.split()[0]}")
print(f"Platform: {platform.platform()}")
print("Local runtime check complete. No network requests or transactions were made.")
`;
