import { readFileSync } from "fs";
import { basename } from "path";

export const XERO_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB Xero API limit

/**
 * Normalize tracking category allocations for a Xero LineItem.
 * Accepts [{ name, option, trackingCategoryID?, trackingOptionID? }] (max 2 per Xero spec).
 */
export function normalizeTracking(tracking) {
  if (tracking == null) return undefined;
  if (!Array.isArray(tracking)) {
    throw new Error("tracking must be an array of { name, option } objects");
  }
  if (tracking.length === 0) return [];
  if (tracking.length > 2) {
    throw new Error("Xero allows at most 2 tracking categories per line item");
  }

  return tracking.map((entry, idx) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`tracking[${idx}] must be an object`);
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const option = typeof entry.option === "string" ? entry.option.trim() : "";
    const trackingCategoryID =
      typeof entry.trackingCategoryID === "string" && entry.trackingCategoryID.trim()
        ? entry.trackingCategoryID.trim()
        : undefined;
    const trackingOptionID =
      typeof entry.trackingOptionID === "string" && entry.trackingOptionID.trim()
        ? entry.trackingOptionID.trim()
        : undefined;

    if ((!name || !option) && (!trackingCategoryID || !trackingOptionID)) {
      throw new Error(
        `tracking[${idx}] requires name and option (or trackingCategoryID and trackingOptionID)`
      );
    }

    const normalized = {};
    if (name) normalized.name = name;
    if (option) normalized.option = option;
    if (trackingCategoryID) normalized.trackingCategoryID = trackingCategoryID;
    if (trackingOptionID) normalized.trackingOptionID = trackingOptionID;
    return normalized;
  });
}

/**
 * Build a Xero ACCPAY LineItem with per-line accountCode, optional taxType, and optional tracking.
 */
export function buildBillLineItem(item, { requireAccountCode = false } = {}) {
  if (!item || typeof item !== "object") {
    throw new Error("Line item must be an object");
  }

  const description = typeof item.description === "string" ? item.description.trim() : "";
  if (!description) {
    throw new Error("Line item description is required");
  }

  const rawAccountCode =
    item.accountCode != null ? String(item.accountCode).trim() : "";
  if (requireAccountCode && !rawAccountCode) {
    throw new Error(`Line item "${description}" requires an accountCode`);
  }

  const lineItem = {
    description,
    accountCode: rawAccountCode || "400",
  };

  if (item.lineItemId || item.lineItemID) {
    lineItem.lineItemID = item.lineItemId || item.lineItemID;
  }

  if (item.quantity != null && item.unitPrice != null) {
    if (!Number.isFinite(Number(item.quantity)) || !Number.isFinite(Number(item.unitPrice))) {
      throw new Error(`Line item "${description}" has invalid quantity or unitPrice`);
    }
    lineItem.quantity = Number(item.quantity);
    lineItem.unitAmount = Number(item.unitPrice);
  } else if (item.quantity != null && item.unitAmount != null) {
    if (!Number.isFinite(Number(item.quantity)) || !Number.isFinite(Number(item.unitAmount))) {
      throw new Error(`Line item "${description}" has invalid quantity or unitAmount`);
    }
    lineItem.quantity = Number(item.quantity);
    lineItem.unitAmount = Number(item.unitAmount);
  } else if (item.amount != null) {
    if (!Number.isFinite(Number(item.amount))) {
      throw new Error(`Line item "${description}" has invalid amount`);
    }
    lineItem.quantity = 1;
    lineItem.unitAmount = Number(item.amount);
  } else {
    throw new Error(`Line item "${description}" requires amount or quantity + unitPrice`);
  }

  if (item.taxType != null && String(item.taxType).trim() !== "") {
    lineItem.taxType = String(item.taxType).trim();
  }

  const tracking = normalizeTracking(item.tracking);
  if (tracking !== undefined) {
    lineItem.tracking = tracking;
  }

  return lineItem;
}

/**
 * Format a Xero LineItem returned by the API into the MCP response shape.
 */
export function formatBillLineItem(li) {
  return {
    lineItemId: li.lineItemID,
    description: li.description,
    quantity: li.quantity,
    unitAmount: li.unitAmount,
    accountCode: li.accountCode,
    taxType: li.taxType,
    lineAmount: li.lineAmount,
    tracking: (li.tracking || []).map((t) => ({
      name: t.name,
      option: t.option,
      trackingCategoryID: t.trackingCategoryID,
      trackingOptionID: t.trackingOptionID,
    })),
  };
}

/**
 * Build the lineItems array for creating a bill.
 * Supports either an explicit `lineItems[]` array (each with its own accountCode/taxType/tracking)
 * or legacy single-line fields (`amount`, `description`, `accountCode`, `taxType`, `tracking`).
 */
export function buildCreateBillLineItems({
  lineItems,
  amount,
  quantity,
  unitPrice,
  description,
  accountCode,
  taxType,
  tracking,
}) {
  if (lineItems != null) {
    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      throw new Error("lineItems must be a non-empty array when provided");
    }
    return lineItems.map((li) => buildBillLineItem(li, { requireAccountCode: true }));
  }

  return [
    buildBillLineItem(
      {
        description: description || "Expense",
        amount,
        quantity,
        unitPrice,
        accountCode,
        taxType,
        tracking,
      },
      { requireAccountCode: false }
    ),
  ];
}

/**
 * Update a single existing DRAFT bill line item by lineItemId (preserving all other lines and allocations).
 */
export function applyBillLineItemUpdate(existingLineItems, lineItemId, patch) {
  if (!Array.isArray(existingLineItems) || existingLineItems.length === 0) {
    throw new Error("Bill has no line items to update");
  }

  const index = existingLineItems.findIndex((li) => li.lineItemID === lineItemId);
  if (index === -1) {
    throw new Error(`Line item ${lineItemId} not found on bill`);
  }

  const current = existingLineItems[index];
  const merged = {
    lineItemID: current.lineItemID,
    description: patch.description !== undefined ? patch.description : current.description,
    accountCode: patch.accountCode !== undefined ? patch.accountCode : current.accountCode,
    taxType: patch.taxType !== undefined ? patch.taxType : current.taxType,
    tracking: patch.tracking !== undefined ? patch.tracking : current.tracking,
  };

  if (patch.quantity != null && patch.unitPrice != null) {
    merged.quantity = patch.quantity;
    merged.unitPrice = patch.unitPrice;
  } else if (patch.amount != null) {
    merged.amount = patch.amount;
  } else {
    merged.quantity = current.quantity ?? 1;
    merged.unitAmount = current.unitAmount;
  }

  const built = buildBillLineItem(merged, { requireAccountCode: true });

  return existingLineItems.map((li, i) => (i === index ? built : li));
}

/**
 * Validate attachment file before upload and resolve filename + MIME type.
 */
export function prepareAttachmentUpload(filePath, { fileNameOverride } = {}) {
  const fileName = (fileNameOverride || basename(filePath)).trim();
  if (!fileName) {
    throw new Error("Attachment filename cannot be empty");
  }
  const invalidChars = /[<>:"/\\|?*\0+]/;
  if (invalidChars.test(fileName)) {
    throw new Error(
      `Attachment filename "${fileName}" contains characters rejected by Xero (< > : " / \\ | ? * +)`
    );
  }

  const fileContent = readFileSync(filePath);
  if (fileContent.length === 0) {
    throw new Error(`Attachment file "${filePath}" is empty`);
  }
  if (fileContent.length > XERO_MAX_ATTACHMENT_BYTES) {
    const mb = (fileContent.length / (1024 * 1024)).toFixed(2);
    throw new Error(
      `Attachment "${fileName}" is ${mb} MB, exceeding Xero's 10 MB per-file limit`
    );
  }

  const ext = fileName.split(".").pop().toLowerCase();
  const mimeTypes = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
  };

  return {
    fileName,
    fileContent,
    mimeType: mimeTypes[ext] || "application/octet-stream",
    sizeBytes: fileContent.length,
  };
}
