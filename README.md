# xero-expenses-mcp

MCP (Model Context Protocol) server for Xero accounting. Supports Invoices, Bills, Expenses (Bank Transactions), and Expense Claims with PKCE authentication.

## Features

- **Invoices (ACCREC)** - Create sales invoices to send to customers
- **Bills (ACCPAY)** - Create bills you'll pay later
- **Expenses** - Create "Spend Money" bank transactions for already-paid expenses
- **Expense Claims** - Create receipts and submit expense claims for reimbursement
- **Attachments** - Attach PDFs and images to invoices, bills, expenses, and receipts
- **PKCE Auth** - Desktop app OAuth flow (no client secret required)

## Installation

```bash
npx xero-expenses-mcp
```

Or install globally:

```bash
npm install -g xero-expenses-mcp
```

## Xero App Setup

1. Go to [Xero Developer Portal](https://developer.xero.com/app/manage)
2. Create a new app:
   - **App name**: Your choice (e.g., "Expense Manager")
   - **Integration type**: "Mobile or desktop app" (uses PKCE, no secret needed)
   - **Redirect URI**: `http://localhost:3000/callback`
3. Note your **Client ID**

## Claude Code Configuration

Add to your Claude Code MCP settings:

```json
{
  "mcpServers": {
    "xero-expenses": {
      "command": "npx",
      "args": ["xero-expenses-mcp"],
      "env": {
        "XERO_CLIENT_ID": "YOUR_CLIENT_ID"
      }
    }
  }
}
```

Or use the CLI:

```bash
claude mcp add xero-expenses -- npx xero-expenses-mcp
```

Then set environment variables in your shell or `.env` file.

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `XERO_CLIENT_ID` | Yes | Your Xero app's client ID |
| `XERO_CLIENT_SECRET` | No | Only for Web apps (not PKCE) |
| `XERO_REDIRECT_URI` | No | Default: `http://localhost:3000/callback` |

## Authentication

Run standalone interactive OAuth (avoids MCP tool-call timeouts during browser login):

```bash
XERO_CLIENT_ID=... node index.js auth
```

Tokens are stored in `~/.xero-mcp/token.json` and automatically refreshed by the MCP server.

## Available Tools

### Accounts & Contacts
- `xero_list_accounts` - List expense accounts/categories
- `xero_list_bank_accounts` - List bank accounts
- `xero_list_contacts` - Search vendors/contacts
- `xero_list_tracking_categories` - List tracking categories and options for per-line allocation
- `xero_list_users` - List organization users (for legacy expense claims)

### Invoices (Accounts Receivable)
- `xero_create_invoice` - Create a sales invoice to send to customers
- `xero_list_draft_invoices` - List draft sales invoices
- `xero_get_invoice` - Get sales invoice details
- `xero_update_draft_invoice` - Update a draft sales invoice
- `xero_delete_draft_invoice` - Delete a draft sales invoice
- `xero_attach_file_to_invoice` - Attach file to an invoice

### Bills (Accounts Payable — recommended for reimbursements)
- `xero_create_bill` - Create a DRAFT bill with single line or `lineItems[]` (per-line `accountCode`, `taxType`, `tracking`)
- `xero_list_draft_bills` - List draft bills
- `xero_get_bill` - Get bill details including per-line allocations
- `xero_add_line_item_to_bill` - Add one allocated line item to a DRAFT bill
- `xero_add_line_items_to_bill` - Append multiple allocated line items to a DRAFT bill in one call
- `xero_update_bill_line_item` - Reallocate or edit one line item on a DRAFT bill
- `xero_submit_bill` - Change a DRAFT bill to SUBMITTED
- `xero_attach_file` - Attach a file (≤10 MB) to a bill; supports `fileName` override and `overwrite: true` for replacing a merged receipt packet PDF

### Expenses (Bank Transactions)
- `xero_create_expense` - Create a "Spend Money" transaction
- `xero_attach_file_to_expense` - Attach file to an expense

### Expense Claims (deprecated Feb 2027)
- `xero_create_expense_claim` - Create receipt + expense claim
- `xero_attach_file_to_receipt` - Attach file to a receipt

## Example Usage

In Claude Code:

```
"Create an expense for $45.50 lunch at Cafe Example on 2024-01-15, categorize as Business Meals (account 620)"
```

Claude will use the `xero_create_expense_claim` tool with:
```json
{
  "vendorName": "Cafe Example",
  "amount": 45.50,
  "description": "Lunch",
  "accountCode": "620",
  "date": "2024-01-15"
}
```

## Token Storage

Tokens are stored in `~/.xero-mcp/token.json`. To re-authenticate, delete this file.

## License

MIT
