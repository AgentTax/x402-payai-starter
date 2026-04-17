# x402-payai-starter

**Tax-compliant x402 Express merchant starter for the PayAI Network.**

> Taxes included — powered by [AgentTax](https://agenttax.io).
>
> Every settled x402 transaction is recorded to AgentTax, which logs the US sales tax obligation per jurisdiction (51 states + DC + 105 local rates). When you file, the 1099-DA data is already structured — no reconstruction from chain data, no manual nexus bookkeeping.
>
> 100 calls/mo free, no credit card. Full guide: [agenttax.io/integrations/payai](https://agenttax.io/integrations/payai).

---

This starter is a fork of [`PayAINetwork/x402-express-starter`](https://github.com/PayAINetwork/x402-express-starter) (Apache-2.0) with tax compliance baked in. PayAI remains the x402 facilitator; AgentTax is the tax layer.

```typescript
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { facilitator } from "@payai/facilitator";

const app = express();

app.use(
  paymentMiddleware(
    {
      "GET /weather": {
        accepts: [
          { scheme: "exact", price: "$0.001", network: "eip155:84532", payTo: evmAddress },
          { scheme: "exact", price: "$0.001", network: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", payTo: svmAddress },
        ],
        description: "Weather data",
        mimeType: "application/json",
      },
    },
    new x402ResourceServer(new HTTPFacilitatorClient(facilitator))
      .register("eip155:84532", new ExactEvmScheme())
      .register("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", new ExactSvmScheme()),
  ),
);

// Handler runs after x402 settlement succeeds — record the tax obligation.
app.get("/weather", async (req, res) => {
  const tax = await recordTax({
    amount: 0.001,
    buyerState: req.query.buyer_state as string || process.env.AGENTTAX_DEFAULT_STATE!,
    counterpartyId: req.header("x-payer-address") || "anonymous",
  });
  res.json({
    weather: "sunny", temperature: 70,
    agenttax: {
      transaction_id: tax.transaction_id,
      tax_amount: tax.sales_tax?.amount,
      tax_rate: tax.sales_tax?.combined_rate,
      jurisdiction: tax.sales_tax?.buyer_state,
    },
  });
});
```

## Prerequisites

- Node.js v20+
- Valid EVM and SVM addresses for receiving payments
- An AgentTax API key — free at [agenttax.io/pricing](https://agenttax.io/pricing)

## Setup

1. Copy `.env-local` to `.env` and fill in:

```
EVM_ADDRESS=0x...              # Ethereum address to receive payments
SVM_ADDRESS=...                # Solana address to receive payments
AGENTTAX_API_KEY=atx_live_...  # Free at agenttax.io
AGENTTAX_DEFAULT_STATE=TX      # Fallback buyer state for tax calc (2-letter US state)
```

2. Install dependencies:

```bash
npm install
```

3. Run the server:

```bash
npm run dev
```

## How the tax layer works

PayAI's `@x402/express` middleware handles x402 settlement as usual. Your paid-route handler runs **after** successful settlement — that's where this starter calls AgentTax:

- POST `https://agenttax.io/api/v1/calculate` with the amount, `role: "seller"`, buyer state, and a counterparty identifier (typically the payer address from the `x-payer-address` header).
- AgentTax returns a `transaction_id`, the tax breakdown (`sales_tax.amount`, `sales_tax.combined_rate`, `sales_tax.buyer_state`), and a confidence score.
- The handler includes the tax info in the response body so downstream clients can see what was recorded.
- If AgentTax is unreachable, the handler still returns the resource — payment already settled — but logs `agenttax: { error: "record_failed" }` so you can reconcile later.

You've collected full payment. AgentTax has the obligation logged per state. At filing time, export the records via the AgentTax dashboard or the `/api/v1/transactions` endpoint — ready for 1099-DA or state-level remittance.

## Going to Production (PayAI)

When you're ready to move beyond the free tier, create a merchant account at [merchant.payai.network](https://merchant.payai.network) and set your API key environment variables:

```
PAYAI_API_KEY_ID=your-api-key-id
PAYAI_API_KEY_SECRET=payai_sk_your-base64-encoded-secret
```

No code changes are needed — the `@payai/facilitator` package automatically picks up these env vars and authenticates all facilitator requests with a JWT Bearer token.

## Testing the Server

You can test the server using any x402 client — see PayAI's docs for fetch/axios examples. Any request that completes the x402 settlement handshake will trigger the AgentTax recording.

## Network identifiers (CAIP-2)

- `eip155:84532` — Base Sepolia (testnet)
- `eip155:8453` — Base Mainnet
- `eip155:137` — Polygon
- `eip155:43114` — Avalanche
- `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` — Solana Devnet
- `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` — Solana Mainnet

## Extending the example

To add more paid endpoints, register them in the `paymentMiddleware` config and call `recordTax` inside each handler after settlement. See the full guide at [agenttax.io/integrations/payai](https://agenttax.io/integrations/payai) for advanced patterns (per-route classification, B2B exemptions, multi-buyer-state tracking).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for upstream attribution (Coinbase x402 examples and PayAI facilitator template). AgentTax modifications © Agentic Tax Solutions LLC.
