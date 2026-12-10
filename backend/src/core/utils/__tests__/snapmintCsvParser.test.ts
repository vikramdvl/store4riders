import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { parseSnapmintOrdersFile } from "../snapmintCsvParser";

describe("snapmintCsvParser", () => {
  const sampleCsv = [
    "Loan App Id,Authorized Date,OrderID,Product Name,SKU Code,Order Value,Customer Name,Phone Number,Shipping Address,Shipping City,Shipping Zip,Shipping State,Email Id,To Settle Date,AWB code,Tracking Status,Courier name,Shipping Provider",
    '108575862,11/28/2026,1104261B-60C8-44E4-895E-5AA726E63752,Axor Agera Rush Full Face Helmet,AARFFH-M-White/Red,9251,Madhan Kumar,6374254565,"Hosur fasteners Maruthi nagar hosur Krishnagiri Tamil Nadu 635109",Krishnagiri,635109,Tamil Nadu,madhankumarmk2122@gmail.com,28/11/2026 01:29,,,,',
    '112701963,12/10/2026,415f5e03-8237-4ba3-b82f-328fd61f1776,Raida Hydration Backpack Ultra,RHBU-With Bladder-Black/Flu. Green,2850,Sudip HALDER,+91 9875516476,"happy family purbaichapur North 24 Parganas West Bengal 700125",North 24 Parganas,700125,West Bengal,9875516476@fastrr.com,10/12/2026 04:19,AWB999,In Transit,Delhivery,Shiprocket',
  ].join("\n");

  it("parses Snapmint CSV export directly and ignores OrderID and columns from N onward", async () => {
    const rows = await parseSnapmintOrdersFile(Buffer.from(sampleCsv, "utf8"), "allOrders.csv");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      loanAppId: "108575862",
      authorizedDate: "11/28/2026",
      productName: "Axor Agera Rush Full Face Helmet",
      sku: "AARFFH-M-White/Red",
      orderValue: 9251,
      customerName: "Madhan Kumar",
      phone: "6374254565",
      address: "Hosur fasteners Maruthi nagar hosur Krishnagiri Tamil Nadu 635109",
      city: "Krishnagiri",
      pincode: "635109",
      state: "Tamil Nadu",
      email: "madhankumarmk2122@gmail.com",
    });
    expect((rows[0] as any).snapmintOrderId).toBeUndefined();
    expect(rows[1]!.loanAppId).toBe("112701963");
    expect(rows[1]!.phone).toBe("9875516476");
  });

  it("parses Snapmint XLSX export directly from allOrders sheet", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("allOrders");
    ws.addRow([
      "Loan App Id",
      "Authorized Date",
      "OrderID",
      "Product Name",
      "SKU Code",
      "Order Value",
      "Customer Name",
      "Phone Number",
      "Shipping Address",
      "Shipping City",
      "Shipping Zip",
      "Shipping State",
      "Email Id",
      "To Settle Date",
      "AWB code",
    ]);
    ws.addRow([
      112701963,
      "12/10/2026",
      "415f5e03-8237-4ba3-b82f-328fd61f1776",
      "Axor Helmet",
      "AARFFH-M-White/Red",
      9251,
      "Madhan Kumar",
      "6374254565",
      "Maruthi nagar hosur",
      "Krishnagiri",
      "635109",
      "Tamil Nadu",
      "madhankumarmk2122@gmail.com",
      "10/12/2026 04:19",
      "IGNORED_AWB",
    ]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const rows = await parseSnapmintOrdersFile(buf, "snapmint_export.xlsx");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.loanAppId).toBe("112701963");
    expect(rows[0]!.sku).toBe("AARFFH-M-White/Red");
    expect(rows[0]!.orderValue).toBe(9251);
  });
});
