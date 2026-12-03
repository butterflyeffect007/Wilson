export const DEFAULT_FILENAME = "hacker_dashboard.py";

export const DEFAULT_SCRIPT = `# Hacker Dashboard for Jenny: Systems Vulnerabilities & Liquidity Retrieval Endpoint
import time
import sys

print("=== ARCHITECT HACKER DASHBOARD ACTIVE ===")
print("[*] Scanning edge nodes and systems vulnerabilities...")
time.sleep(0.5)
vulnerabilities = [
    {"node": "edge-704.proxy", "vector": "API entry-point poisoning", "severity": "CRITICAL"},
    {"node": "gateway-9.io", "vector": "Zero-day matrix hop", "severity": "HIGH"},
    {"node": "vault-sync.net", "vector": "Session cache desync", "severity": "CRITICAL"}
]

for v in vulnerabilities:
    print(f"  -> FOUND: [{v['severity']}] {v['node']} via {v['vector']}")

print("\\n[*] Tracing endpoint routing to liquidity retrieval matrix...")
time.sleep(0.5)
print("SUCCESS: Endpoint routed -> 0xLIQUIDITY_VAULT_RETR_PRIMARY [SECURE HOPS: 12]")
print("Ready for Architect interactive override.")
`;
