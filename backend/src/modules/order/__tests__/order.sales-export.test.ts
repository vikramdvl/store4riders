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

describe("OrderService Cancelled & Failed CSV export (SR-42)", () => {
  it("builds exact status filters matching Admin Orders tabs", () => {
    const cancelledQ = (OrderService as any).buildCancelledFailedCsvQuery({ status: "cancelled" });
    expect(cancelledQ.status).toBe("cancelled");

    const failedQ = (OrderService as any).buildCancelledFailedCsvQuery({ status: "failed" });
    expect(failedQ.status).toEqual({ $in: ["failed", "pending_payment"] });

    const bothQ = (OrderService as any).buildCancelledFailedCsvQuery({ status: "both" });
    expect(bothQ.status).toEqual({ $in: ["cancelled", "failed", "pending_payment"] });
  });

  it("applies IST date boundaries and throws when fromDate is after toDate", () => {
    const filter = (OrderService as any).buildCancelledFailedCsvQuery({
      status: "cancelled",
      fromDate: "2026-12-20",
      toDate: "2026-12-20",
      paymentMethod: "prepaid",
      search: "#OD-S4R-100",
    });

    expect(filter.paymentMethod).toEqual({ $ne: "cod" });
    expect(Array.isArray(filter.$and)).toBe(true);
    const dateCond = filter.$and[0];
    expect(dateCond.$or[0].cancelledAt.$gte.toISOString()).toBe("2026-12-19T18:30:00.000Z");
    expect(dateCond.$or[0].cancelledAt.$lte.toISOString()).toBe("2026-12-20T18:29:59.999Z");
    expect(dateCond.$or[1]["cancellationRequest.reviewedAt"].$gte.toISOString()).toBe("2026-12-19T18:30:00.000Z");
    expect(dateCond.$or[2].createdAt.$gte.toISOString()).toBe("2026-12-19T18:30:00.000Z");
    expect(Array.isArray(filter.$and[1].$or)).toBe(true);

    expect(() =>
      (OrderService as any).buildCancelledFailedCsvQuery({
        status: "failed",
        fromDate: "2026-12-25",
        toDate: "2026-12-20",
      })
    ).toThrow("From date cannot be later than To date");
  });

  it("formats cancelled & failed rows with formula-injection protection and accurate reason mapping", () => {
    const cancelledRow = OrderService.formatCancelledFailedCsvRow({
      orderNumber: "OD-CXL-1",
      status: "cancelled",
      createdAt: "2026-12-20T09:00:00.000Z",
      cancelledAt: "2026-12-20T10:00:00.000Z",
      cancelledBy: "admin",
      cancelReason: '=SUM(A1:A2),"Wrong size"',
      guestEmail: "rider@example.com",
      shippingAddress: { fullName: "Amit", phone: "+919876543210", city: "Pune", state: "Maharashtra", pincode: "411001" },
      paymentMethod: "payu",
      pricing: { total: 2499.5 },
      items: [{ name: "Gloves", quantity: 2 }],
      paymentId: "PAYU_123",
    });

    expect(cancelledRow).toContain("OD-CXL-1,cancelled,");
    expect(cancelledRow).toContain("2499.50");
    expect(cancelledRow).toContain("Gloves x 2");
    expect(cancelledRow).toContain(`"'=SUM(A1:A2),""Wrong size"""`);
    expect(cancelledRow).toContain("admin,PAYU_123");

    const failedRow = OrderService.formatCancelledFailedCsvRow(
      {
        orderNumber: "OD-FAIL-1",
        status: "failed",
        createdAt: "2026-12-21T09:00:00.000Z",
        failureReason: "Card declined",
        userId: { email: "user@example.com" },
        shippingAddress: { fullName: "Rohan", phone: "9876543211", city: "Mumbai", state: "Maharashtra", pincode: "400001" },
        paymentMethod: "ccavenue",
        pricing: { total: 1000 },
        items: [{ name: "Helmet", quantity: 1 }],
      },
      "failed"
    );

    expect(failedRow).toContain("OD-FAIL-1,failed,");
    expect(failedRow).toContain("user@example.com");
    expect(failedRow).toContain("Card declined");
    expect(failedRow).toContain("1000.00");
    // Failed-only CSV has 14 columns (no blank Cancelled Date / Cancelled By columns)
    expect(failedRow.split(",")).toHaveLength(14);

    // Cancelled fallback: reads cancellationRequest.reason & reviewedAt when top-level cancelReason is missing
    const legacyCancelledRow = OrderService.formatCancelledFailedCsvRow(
      {
        orderNumber: "OD-CXL-LEGACY",
        status: "cancelled",
        createdAt: "2026-12-19T09:00:00.000Z",
        cancellationRequest: {
          reason: "Ordered wrong size",
          reviewedAt: "2026-12-19T12:00:00.000Z",
        },
        shippingAddress: { fullName: "Vikram", phone: "9876543212", city: "Pune", state: "Maharashtra", pincode: "411001" },
        paymentMethod: "cod",
        pricing: { total: 1500 },
        items: [{ name: "Visor", quantity: 1 }],
      },
      "cancelled"
    );
    expect(legacyCancelledRow).toContain("Ordered wrong size");
    expect(legacyCancelledRow).toContain("19/12/2026");
  });
});
