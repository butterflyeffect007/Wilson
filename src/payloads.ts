export const solanaTransactionPayload = {
  maxSupportedTransactionVersion: 0,
  commitment: "confirmed" as const,
  preflightCommitment: "confirmed" as const,
  tokenTypes: ["all"],
};

export const walletTransactionPayload = {
  maxSupportedTransactionVersion: 0,
  commitment: "confirmed" as const,
  preflightCommitment: "confirmed" as const,
  tokenTypes: ["all"],
  walletConfig: {
    autoConnect: true,
    supportedWallets: ["phantom", "solflare"],
  },
};