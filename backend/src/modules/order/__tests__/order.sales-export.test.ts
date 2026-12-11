import { describe, it, expect } from "vitest";
import { OrderService } from "../order.service";

describe("OrderService.buildTallySalesCsv", () => {
  it("exports exact 24-column Tally Sales header and computes inter-state IGST, intra-state CGST+SGST, and Partial COD", () => {
    const orders = [
      {
        _id: "ord_1",
        orderNumber: "63631",
        createdAt: "2026-11-28T10:00:00.000Z",
        paymentMethod: "payu",
        shippingAddress: {
          addressLine1: "Road No 12",
          city: "Hyderabad",
          state: "TELANGANA",
          pincode: "500034",
        },
        pricing: {
          subtotal: 2906,
          discount: 0,
          couponDiscount: 0,
          shipping: 225,
          tax: 443.29,
          total: 3131,
        },
      },
      {
        _id: "ord_2",
        orderNumber: "101083390",
        createdAt: "2026-11-28T11:00:00.000Z",
        paymentMethod: "snapmint",
        shippingAddress: {
          addressLine1: "FC Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411004",
        },
        pricing: {
          subtotal: 5498,
          discount: 0,
          couponDiscount: 0,
          shipping: 0,
          tax: 838.68,
          total: 5498,
        },
      },
      {
        _id: "ord_3",
        orderNumber: "OD-S4R-9001",
        createdAt: "2026-11-29T09:00:00.000Z",
        paymentMethod: "cod",
        customerGstin: "27AABCU9603R1ZM",
        shippingAddress: {
          addressLine1: "Andheri West",
          city: "Mumbai",
          state: "Maharashtra",
          pincode: "400053",
        },
        pricing: {
          subtotal: 5000,
          discount: 200,
          couponDiscount: 0,
          shipping: 0,
          tax: 762.71,
          total: 5000,
          codPartialPaymentAmount: 1000,
          codAmountToCollect: 4000,
        },
      },
    ];

    const csv = OrderService.buildTallySalesCsv(orders, new Map(), "Maharashtra").replace(/^\uFEFF/, "");
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(4);

    expect(lines[0]).toBe(
      "Voucher Date,Voucher Type Name,Voucher Number,Buyer/Supplier - Address,Buyer/Supplier - Pincode,Ledger Name,Ledger Amount,party name,Buyer/Supplier - State,Buyer/Supplier - GST Registration Type,Buyer/Supplier - GSTIN/UIN,Buyer/Supplier - Place of Supply,Bill Type of Ref,Bill Name,Gross Amount,Postage & Courier,Discount,Bill Amount,Output 18% IGST,Output CGST 9%,Output SGST 9%,Voucher Narration,round off,r/o dr cr"
    );

    // Row 1: Inter-state PayU with shipping
    expect(lines[1]).toContain("28/11/2026,Sales,1,");
    expect(lines[1]).toContain(",Cash Sales,2462.71,PayU-Sales,TELANGANA,Unregistered/Consumer,,TELANGANA,New Ref,63631,2906.00,225.00,,3131.00,443.29,0.00,0.00,Order No.63631,");

    // Row 2: Intra-state Snapmint without shipping
    expect(lines[2]).toContain("28/11/2026,Sales,2,");
    expect(lines[2]).toContain(",Cash Sales,4659.32,Snapmint-Sales,Maharashtra,Unregistered/Consumer,,Maharashtra,New Ref,101083390,5498.00,,,5498.00,0.00,419.34,419.34,Order No.101083390,");

    // Row 3: Partial COD + B2B GSTIN
    expect(lines[3]).toContain(',Partial-COD-Sales,Maharashtra,Regular,27AABCU9603R1ZM,Maharashtra,New Ref,OD-S4R-9001,5000.00,,200.00,5000.00,0.00,381.36,381.35,"Order No.OD-S4R-9001 (Partial COD: Adv Rs.1000, COD Rs.4000)",');
  });

  it("generates styled Excel (.xlsx) buffer with yellow/orange header fills and wrapText", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const buffer = await OrderService.buildTallySalesXlsxBuffer(
      [
        {
          _id: "ord_x1",
          orderNumber: "63631",
          createdAt: "2026-11-28T10:00:00.000Z",
          paymentMethod: "payu",
          shippingAddress: { state: "TELANGANA", pincode: "500034" },
          pricing: { shipping: 225, tax: 443.29, total: 3131 },
        },
      ],
      new Map(),
      "Maharashtra"
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const sheet = wb.getWorksheet("Sales");
    expect(sheet).toBeDefined();

    const headerRow = sheet!.getRow(1);
    expect(headerRow.getCell(1).value).toBe("Voucher Date");
    expect(headerRow.getCell(1).alignment?.wrapText).toBe(true);
    expect((headerRow.getCell(1).fill as any)?.fgColor?.argb).toBe("FFFFFF00"); // Yellow
    expect((headerRow.getCell(2).fill as any)?.fgColor?.argb).toBe("FFFFC000"); // Orange
    expect(headerRow.getCell(24).value).toBe("r/o dr cr");

    const dataRow = sheet!.getRow(2);
    expect(dataRow.getCell(8).value).toBe("PayU-Sales");
    expect(dataRow.getCell(18).value).toBe(3131);
    expect(dataRow.getCell(19).value).toBe(443.29);
  });

  it("locks 1-day YYYY-MM-DD export range to IST (+05:30) boundaries", () => {
    const filter = (OrderService as any).buildExportSalesFilter({
      fromDate: "2026-12-11",
      toDate: "2026-12-11",
      status: "active_sales",
    });

    expect(filter.createdAt.$gte.toISOString()).toBe("2026-12-10T18:30:00.000Z");
    expect(filter.createdAt.$lte.toISOString()).toBe("2026-12-11T18:29:59.999Z");
  });

  it("maps item.unitPrice and shippingAddress.pincode accurately in Order Confirmation email", () => {
    const { html } = (OrderService as any).buildOrderConfirmationEmail(
      {
        orderNumber: "OD-S4R-2612100085",
        paymentMethod: "payu",
        items: [
          {
            name: "Test Helmet",
            sku: "TEST-HELMET-M",
            quantity: 2,
            unitPrice: 1899,
          },
        ],
        pricing: {
          subtotal: 3798,
          shipping: 0,
          tax: 579.36,
          total: 3798,
        },
        shippingAddress: {
          fullName: "Shriom",
          addressLine1: "Flat 4B, Shanti Niketan Apartments",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
          phone: "+918261067922",
        },
      },
      undefined,
      { invoiceAttached: true }
    );

    expect(html).toContain("₹3798.00");
    expect(html).not.toContain(">\n        ₹0.00");
    expect(html).toContain("Pune, Maharashtra - 411001");
  });
});
