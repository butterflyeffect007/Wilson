export const DEFAULT_FILENAME = "scanner.py";

export const DEFAULT_SCRIPT = `# MEV Arbitrage Scanner & Pool Price Checker for Jenny
import time
import sys

print("=== MEV ARBITRAGE SCANNER ACTIVE ===")
print("[*] Connecting to Alchemy RPC provider...")
time.sleep(0.5)
pools = [
    {"pool": "Uniswap V3 USDC/WETH", "address": "0x88e6a0c2d26fe4a1b83b3a27c1e99f8c68a2d1a3", "fee": "0.05%"},
    {"pool": "SushiSwap WETH/USDT", "address": "0x06da0fd430c1a5573420353d25dbb2f767cabceb", "fee": "0.3%"}
]

for p in pools:
    print(f"  -> CHECKING: {p['pool']} ({p['address']}) [Fee: {p['fee']}]")

print("\\n[*] Simulating slot0 price check and liquidity discrepancies...")
time.sleep(0.5)
print("SUCCESS: Current sqrtPriceX96 retrieved -> 19823910293810293810")
print("Arbitrage opportunity detected: Spread 0.42% across pools. Ready for execution.")
`;
