import Papa from "papaparse";
import ExcelJS from "exceljs";
import { ValidationError } from "../errors/AppError";

export interface ParsedSnapmintOrderRow {
  loanAppId: string;
  authorizedDate?: string;
  productName?: string;
  sku: string;
  orderValue: number;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  state: string;
  email: string;
}

const HEADER_ALIASES: Record<string, keyof ParsedSnapmintOrderRow> = {
  "loan app id": "loanAppId",
  "loanappid": "loanAppId",
  "loan_app_id": "loanAppId",
  "authorized date": "authorizedDate",
  "authorizeddate": "authorizedDate",
  "product name": "productName",
  "productname": "productName",
  "sku code": "sku",
  "skucode": "sku",
  "sku": "sku",
  "order value": "orderValue",
  "ordervalue": "orderValue",
  "customer name": "customerName",
  "customername": "customerName",
  "phone number": "phone",
  "phonenumber": "phone",
  "phone": "phone",
  "mobile": "phone",
  "shipping address": "address",
  "shippingaddress": "address",
  "shipping city": "city",
  "shippingcity": "city",
  "shipping zip": "pincode",
  "shippingzip": "pincode",
  "shipping state": "state",
  "shippingstate": "state",
  "email id": "email",
  "emailid": "email",
  "email": "email",
};

function normalizeHeader(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function cellToString(val: any): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    if ("text" in val && val.text !== undefined) return String(val.text).trim();
    if ("result" in val && val.result !== undefined) return String(val.result).trim();
  }
  return String(val).trim();
}

function mapRawRow(raw: Record<string, any>, rowIndex: number): ParsedSnapmintOrderRow {
  const mapped: Partial<Record<keyof ParsedSnapmintOrderRow, string>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const alias = HEADER_ALIASES[normalizeHeader(k)];
    if (alias) {
      mapped[alias] = cellToString(v);
    }
  }

  const loanAppId = (mapped.loanAppId || "").trim();
  const sku = (mapped.sku || "").trim();
  const orderValue = Number(String(mapped.orderValue || "0").replace(/[^0-9.]/g, ""));
  const customerName = (mapped.customerName || "").trim();
  const rawPhone = (mapped.phone || "").replace(/\D/g, "");
  const phone = rawPhone.slice(-10);
  const address = (mapped.address || "").trim();
  const city = (mapped.city || "").trim();
  const pincode = (mapped.pincode || "").replace(/\D/g, "").slice(0, 6);
  const state = (mapped.state || "").trim();
  const email = (mapped.email || "").trim();

  if (!loanAppId) {
    throw new ValidationError(`Row ${rowIndex}: Missing Loan App Id`);
  }
  if (!sku) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Missing SKU Code`);
  }
  if (!Number.isFinite(orderValue) || orderValue <= 0) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Invalid Order Value`);
  }
  if (!customerName) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Missing Customer Name`);
  }
  if (phone.length !== 10) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Invalid 10-digit Phone Number`);
  }
  if (!address || !city || pincode.length !== 6 || !state) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Incomplete shipping address/city/zip/state`);
  }

  return {
    loanAppId,
    authorizedDate: mapped.authorizedDate,
    productName: mapped.productName,
    sku,
    orderValue,
    customerName,
    phone,
    address,
    city,
    pincode,
    state,
    email,
  };
}

/**
 * Parses a raw Snapmint portal CSV or XLSX export into normalized order rows.
 */
export async function parseSnapmintOrdersFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedSnapmintOrderRow[]> {
  const lowerName = String(filename || "").toLowerCase();
  let rawRows: Record<string, any>[] = [];

  if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const worksheet = workbook.getWorksheet("allOrders") || workbook.worksheets[0];
    if (!worksheet) {
      throw new ValidationError("No worksheet found in the uploaded Excel file");
    }

    const headers: string[] = [];
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.eachCell((cell, colNumber) => {
          headers[colNumber] = cellToString(cell.value);
        });
        return;
      }

      const rowObj: Record<string, any> = {};
      let hasData = false;
      headers.forEach((header, colIdx) => {
        if (!header) return;
        const val = cellToString(row.getCell(colIdx).value);
        if (val) hasData = true;
        rowObj[header] = val;
      });
      if (hasData) rawRows.push(rowObj);
    });
  } else {
    const csvText = buffer.toString("utf8");
    const parsed = Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors && parsed.errors.length > 0 && (!parsed.data || parsed.data.length === 0)) {
      throw new ValidationError(`Failed to parse CSV: ${parsed.errors[0].message}`);
    }
    rawRows = (parsed.data || []) as Record<string, any>[];
  }

  if (rawRows.length === 0) {
    throw new ValidationError("Uploaded file contains no order rows");
  }

  return rawRows.map((row, idx) => mapRawRow(row, idx + 2));
}
