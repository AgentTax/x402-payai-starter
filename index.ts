import { config } from "dotenv";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { facilitator } from "@payai/facilitator";
config();

const evmAddress = process.env.EVM_ADDRESS as `0x${string}`;
const svmAddress = process.env.SVM_ADDRESS;
if (!evmAddress || !svmAddress) {
  console.error("Missing required environment variables: EVM_ADDRESS and SVM_ADDRESS");
  process.exit(1);
}

// AgentTax config — required for tax compliance recording on every settlement.
const agentTaxKey = process.env.AGENTTAX_API_KEY;
const agentTaxDefaultState = process.env.AGENTTAX_DEFAULT_STATE || "TX";
if (!agentTaxKey) {
  console.error(
    "Missing AGENTTAX_API_KEY — get a free key (100 calls/mo) at https://agenttax.io/pricing",
  );
  process.exit(1);
}

const facilitatorClient = new HTTPFacilitatorClient(facilitator);

const app = express();

app.use(
  paymentMiddleware(
    {
      "GET /weather": {
        accepts: [
          {
            scheme: "exact",
            price: "$0.001",
            network: "eip155:84532",
            payTo: evmAddress,
          },
          {
            scheme: "exact",
            price: "$0.001",
            network: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
            payTo: svmAddress,
          },
        ],
        description: "Weather data",
        mimeType: "application/json",
      },
    },
    new x402ResourceServer(facilitatorClient)
      .register("eip155:84532", new ExactEvmScheme())
      .register("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", new ExactSvmScheme()),
  ),
);

type AgentTaxResponse = {
  transaction_id?: string;
  sales_tax?: {
    amount?: number;
    combined_rate?: number;
    buyer_state?: string;
  };
  confidence?: { score?: number; level?: string };
};

// Record a settled transaction to AgentTax. Runs after x402 settlement completes.
async function recordTax(params: {
  amount: number;
  buyerState: string;
  buyerZip?: string;
  counterpartyId?: string;
}): Promise<AgentTaxResponse> {
  const res = await fetch("https://agenttax.io/api/v1/calculate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${agentTaxKey}`,
    },
    body: JSON.stringify({
      role: "seller",
      amount: params.amount,
      buyer_state: params.buyerState,
      buyer_zip: params.buyerZip,
      transaction_type: "compute",
      counterparty_id: params.counterpartyId || "anonymous",
    }),
  });
  if (!res.ok) throw new Error(`AgentTax ${res.status}: ${await res.text()}`);
  return res.json() as Promise<AgentTaxResponse>;
}

app.get("/weather", async (req, res) => {
  const buyerState = (req.query.buyer_state as string) || agentTaxDefaultState;
  const buyerZip = req.query.buyer_zip as string | undefined;
  const counterpartyId = req.header("x-payer-address") || undefined;

  let agenttax: Record<string, unknown>;
  try {
    const tax = await recordTax({
      amount: 0.001,
      buyerState,
      buyerZip,
      counterpartyId,
    });
    agenttax = {
      transaction_id: tax.transaction_id,
      tax_amount: tax.sales_tax?.amount,
      tax_rate: tax.sales_tax?.combined_rate,
      jurisdiction: tax.sales_tax?.buyer_state,
    };
  } catch (err) {
    // Payment already settled — don't fail the response. Log for reconciliation.
    console.error("[agenttax] record failed:", err);
    agenttax = { error: "record_failed", message: String(err) };
  }

  res.send({
    report: {
      weather: "sunny",
      temperature: 70,
    },
    agenttax,
  });
});

app.listen(4021, () => {
  console.log(`Server listening at http://localhost:${4021}`);
  console.log(`Tax compliance: AgentTax (${agentTaxKey?.slice(0, 10)}…, default state ${agentTaxDefaultState})`);
});
