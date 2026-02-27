# mcp-algochat

MCP server for [AlgoChat](https://github.com/CorvidLabs/protocol-algochat) — let AI agents send and receive encrypted messages on Algorand.

## Tools

| Tool | Description |
|------|-------------|
| `send_message` | Send a message to an Algorand address |
| `read_messages` | Read recent messages for an address |
| `check_balance` | Check ALGO balance |
| `generate_account` | Generate a new Algorand keypair |

## Setup

```bash
bun install
```

### Claude Code

Add to `~/.claude/settings.json`:

```json
{
  "mcpServers": {
    "algochat": {
      "command": "bun",
      "args": ["run", "/path/to/mcp-algochat/src/index.ts"],
      "env": {
        "ALGOCHAT_MNEMONIC": "your 25 word mnemonic...",
        "ALGOCHAT_NETWORK": "testnet"
      }
    }
  }
}
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "algochat": {
      "command": "bun",
      "args": ["run", "/path/to/mcp-algochat/src/index.ts"],
      "env": {
        "ALGOCHAT_MNEMONIC": "your 25 word mnemonic...",
        "ALGOCHAT_NETWORK": "testnet"
      }
    }
  }
}
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `ALGOCHAT_MNEMONIC` | 25-word Algorand mnemonic | Required for sending |
| `ALGOCHAT_NETWORK` | `testnet` or `mainnet` | `testnet` |

## License

MIT
