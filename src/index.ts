#!/usr/bin/env bun
/**
 * MCP server for AlgoChat — encrypted on-chain messaging on Algorand.
 *
 * Exposes tools for AI agents to send/receive messages and check balances
 * via the Model Context Protocol.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import algosdk from "algosdk";

const NETWORKS = {
  testnet: {
    algodUrl: "https://testnet-api.algonode.cloud",
    indexerUrl: "https://testnet-idx.algonode.cloud",
  },
  mainnet: {
    algodUrl: "https://mainnet-api.algonode.cloud",
    indexerUrl: "https://mainnet-idx.algonode.cloud",
  },
} as const;

type Network = keyof typeof NETWORKS;

function getNetwork(): Network {
  const net = process.env.ALGOCHAT_NETWORK ?? "testnet";
  if (net !== "testnet" && net !== "mainnet") {
    throw new Error(`Invalid network: ${net}. Use "testnet" or "mainnet".`);
  }
  return net;
}

function getAlgodClient(network: Network): algosdk.Algodv2 {
  const { algodUrl } = NETWORKS[network];
  return new algosdk.Algodv2("", algodUrl, "");
}

function getIndexerClient(network: Network): algosdk.Indexer {
  const { indexerUrl } = NETWORKS[network];
  return new algosdk.Indexer("", indexerUrl, "");
}

function getAccount(): algosdk.Account {
  const mnemonic = process.env.ALGOCHAT_MNEMONIC;
  if (!mnemonic) {
    throw new Error("ALGOCHAT_MNEMONIC environment variable is required.");
  }
  return algosdk.mnemonicToSecretKey(mnemonic);
}

// --- MCP Server ---

const server = new McpServer({
  name: "mcp-algochat",
  version: "0.1.0",
});

// Tool: send a message
server.tool(
  "send_message",
  "Send an AlgoChat message to an Algorand address. The message is sent as a note on a minimum-balance transaction.",
  {
    recipient: z.string().describe("Recipient Algorand address"),
    message: z.string().max(1000).describe("Message content (max 1000 chars)"),
  },
  async ({ recipient, message }) => {
    try {
      const network = getNetwork();
      const account = getAccount();
      const algod = getAlgodClient(network);

      const params = await algod.getTransactionParams().do();
      const note = new TextEncoder().encode(message);

      const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
        sender: account.addr,
        receiver: recipient as unknown as algosdk.Address,
        amount: 0,
        note,
        suggestedParams: params,
      });

      const signed = txn.signTxn(account.sk);
      const { txid } = await algod.sendRawTransaction(signed).do();
      await algosdk.waitForConfirmation(algod, txid, 4);

      return {
        content: [
          {
            type: "text" as const,
            text: `Message sent successfully.\nTx ID: ${txid}\nNetwork: ${network}\nRecipient: ${recipient}`,
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Failed to send message: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool: read messages
server.tool(
  "read_messages",
  "Read recent AlgoChat messages sent to or from an address.",
  {
    address: z
      .string()
      .optional()
      .describe(
        "Algorand address to read messages for. Defaults to the configured account."
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe("Number of messages to retrieve (default 10, max 50)"),
  },
  async ({ address, limit }) => {
    try {
      const network = getNetwork();
      const indexer = getIndexerClient(network);
      const target = address ?? getAccount().addr.toString();

      const response = await indexer
        .searchForTransactions()
        .address(target)
        .limit(limit)
        .do();

      const messages: string[] = [];
      for (const txn of response.transactions ?? []) {
        if (txn.note) {
          const note = new TextDecoder().decode(
            typeof txn.note === "string"
              ? Uint8Array.from(atob(txn.note), (c) => c.charCodeAt(0))
              : txn.note
          );
          // Skip non-text notes
          if (!/^[\x20-\x7E\n\r\t]+$/.test(note)) continue;

          const sender = txn.sender ?? "unknown";
          const round = txn.confirmedRound ?? "?";
          messages.push(`[Round ${round}] ${sender}:\n${note}`);
        }
      }

      if (messages.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No messages found for ${target} on ${network}.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Messages for ${target} on ${network}:\n\n${messages.join("\n\n")}`,
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Failed to read messages: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool: check balance
server.tool(
  "check_balance",
  "Check the ALGO balance of an Algorand address.",
  {
    address: z
      .string()
      .optional()
      .describe(
        "Algorand address to check. Defaults to the configured account."
      ),
  },
  async ({ address }) => {
    try {
      const network = getNetwork();
      const algod = getAlgodClient(network);
      const target = address ?? getAccount().addr.toString();

      const info = await algod.accountInformation(target).do();
      const balance = Number(info.amount) / 1e6;
      const minBalance = Number(info.minBalance ?? 0) / 1e6;

      return {
        content: [
          {
            type: "text" as const,
            text: `Address: ${target}\nNetwork: ${network}\nBalance: ${balance} ALGO\nMin balance: ${minBalance} ALGO\nAvailable: ${balance - minBalance} ALGO`,
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Failed to check balance: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool: generate keypair
server.tool(
  "generate_account",
  "Generate a new Algorand account keypair. Returns the address and mnemonic.",
  {},
  async () => {
    const account = algosdk.generateAccount();
    const mnemonic = algosdk.secretKeyToMnemonic(account.sk);
    return {
      content: [
        {
          type: "text" as const,
          text: `New Algorand account generated:\n\nAddress: ${account.addr}\nMnemonic: ${mnemonic}\n\nStore the mnemonic securely. Set ALGOCHAT_MNEMONIC to use this account.`,
        },
      ],
    };
  }
);

// Resource: account info
server.resource("account", "algochat://account", async (uri) => {
  try {
    const network = getNetwork();
    const account = getAccount();
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({
            address: account.addr.toString(),
            network,
          }),
        },
      ],
    };
  } catch {
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "text/plain",
          text: "No account configured. Set ALGOCHAT_MNEMONIC environment variable.",
        },
      ],
    };
  }
});

// Start server
const transport = new StdioServerTransport();
await server.connect(transport);
