import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  XERO_MAX_ATTACHMENT_BYTES,
  applyBillLineItemUpdate,
  buildBillLineItem,
  buildCreateBillLineItems,
  formatBillLineItem,
  normalizeTracking,
  prepareAttachmentUpload,
} from "./bill-helpers.js";

test("buildCreateBillLineItems supports multi-line per-item accountCode, taxType, and tracking", () => {
  const lines = buildCreateBillLineItems({
    lineItems: [
      {
        description: "2026-12-03 Amazon — USB-C Hub",
        amount: 79.99,
        accountCode: "651",
        taxType: "NONE",
        tracking: [{ name: "Department", option: "Engineering" }],
      },
      {
        description: "2026-12-05 Anthropic — Claude Pro",
        quantity: 1,
        unitPrice: 20,
        accountCode: "678",
      },
    ],
  });

  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], {
    description: "2026-12-03 Amazon — USB-C Hub",
    accountCode: "651",
    quantity: 1,
    unitAmount: 79.99,
    taxType: "NONE",
    tracking: [{ name: "Department", option: "Engineering" }],
  });
  assert.deepEqual(lines[1], {
    description: "2026-12-05 Anthropic — Claude Pro",
    accountCode: "678",
    quantity: 1,
    unitAmount: 20,
  });
});

test("buildCreateBillLineItems enforces accountCode on lineItems[] and keeps legacy single-line compatibility", () => {
  assert.throws(
    () =>
      buildCreateBillLineItems({
        lineItems: [{ description: "Missing code", amount: 12.5 }],
      }),
    /requires an accountCode/
  );

  const legacy = buildCreateBillLineItems({
    amount: 42.5,
    description: "Legacy expense",
  });
  assert.deepEqual(legacy, [
    {
      description: "Legacy expense",
      accountCode: "400",
      quantity: 1,
      unitAmount: 42.5,
    },
  ]);
});

test("normalizeTracking rejects >2 categories or incomplete entries", () => {
  assert.throws(
    () =>
      normalizeTracking([
        { name: "A", option: "1" },
        { name: "B", option: "2" },
        { name: "C", option: "3" },
      ]),
    /at most 2/
  );
  assert.throws(() => normalizeTracking([{ name: "OnlyName" }]), /requires name and option/);
  assert.deepEqual(normalizeTracking([]), []);
});

test("applyBillLineItemUpdate updates one line's allocation without touching siblings", () => {
  const existing = [
    {
      lineItemID: "li-1",
      description: "Hardware",
      quantity: 1,
      unitAmount: 199.99,
      accountCode: "652",
      taxType: "NONE",
      tracking: [{ name: "Project", option: "Alpha" }],
    },
    {
      lineItemID: "li-2",
      description: "Software",
      quantity: 1,
      unitAmount: 20,
      accountCode: "678",
    },
  ];

  const updated = applyBillLineItemUpdate(existing, "li-1", {
    accountCode: "651",
    tracking: [{ name: "Project", option: "Beta" }],
  });

  assert.equal(updated.length, 2);
  assert.equal(updated[0].lineItemID, "li-1");
  assert.equal(updated[0].accountCode, "651");
  assert.equal(updated[0].unitAmount, 199.99);
  assert.equal(updated[0].taxType, "NONE");
  assert.deepEqual(updated[0].tracking, [{ name: "Project", option: "Beta" }]);
  assert.equal(updated[1], existing[1]);
});

test("applyBillLineItemUpdate throws for unknown lineItemId", () => {
  assert.throws(
    () => applyBillLineItemUpdate([{ lineItemID: "li-1" }], "missing", { accountCode: "651" }),
    /not found/
  );
});

test("formatBillLineItem includes accountCode, taxType, and tracking", () => {
  const formatted = formatBillLineItem({
    lineItemID: "li-9",
    description: "Cable",
    quantity: 1,
    unitAmount: 15,
    accountCode: "651",
    taxType: "NONE",
    lineAmount: 15,
    tracking: [{ name: "Dept", option: "Ops", trackingCategoryID: "c1", trackingOptionID: "o1" }],
  });

  assert.equal(formatted.lineItemId, "li-9");
  assert.equal(formatted.accountCode, "651");
  assert.equal(formatted.taxType, "NONE");
  assert.deepEqual(formatted.tracking, [
    { name: "Dept", option: "Ops", trackingCategoryID: "c1", trackingOptionID: "o1" },
  ]);
});

test("prepareAttachmentUpload validates filename characters, empty files, and 10MB limit", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xero-attach-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const pdfPath = join(dir, "packet.pdf");
  writeFileSync(pdfPath, Buffer.from("%PDF-1.4\nhello\n"));
  const prepared = prepareAttachmentUpload(pdfPath, {
    fileNameOverride: "Expenses-2026-12-Receipts.pdf",
  });
  assert.equal(prepared.fileName, "Expenses-2026-12-Receipts.pdf");
  assert.equal(prepared.mimeType, "application/pdf");
  assert.equal(prepared.sizeBytes, 15);

  assert.throws(
    () => prepareAttachmentUpload(pdfPath, { fileNameOverride: "bad:name?.pdf" }),
    /rejected by Xero/
  );

  const emptyPath = join(dir, "empty.pdf");
  writeFileSync(emptyPath, Buffer.alloc(0));
  assert.throws(() => prepareAttachmentUpload(emptyPath), /empty/);

  const hugePath = join(dir, "huge.pdf");
  writeFileSync(hugePath, Buffer.alloc(XERO_MAX_ATTACHMENT_BYTES + 1));
  assert.throws(() => prepareAttachmentUpload(hugePath), /10 MB/);
});

test("buildBillLineItem rejects missing amount/unitPrice", () => {
  assert.throws(
    () => buildBillLineItem({ description: "No price", accountCode: "651" }),
    /requires amount/
  );
});
