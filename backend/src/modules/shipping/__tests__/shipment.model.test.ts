import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { ShipmentModel, ensureShipmentPartialIndexes } from "../shipment.model";

describe("ShipmentModel indexes", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("uses partialFilterExpression instead of sparse on compound provider unique indexes", () => {
    const indexes = ShipmentModel.schema.indexes();

    const providerShipmentIdIdx = indexes.find(
      ([fields]) => fields.provider === 1 && fields.providerShipmentId === 1
    );
    expect(providerShipmentIdIdx).toBeDefined();
    expect(providerShipmentIdIdx?.[1]).toMatchObject({
      unique: true,
      partialFilterExpression: {
        providerShipmentId: { $type: "string", $gt: "" },
      },
    });
    expect(providerShipmentIdIdx?.[1]?.sparse).toBeUndefined();

    const providerAwbIdx = indexes.find(
      ([fields]) => fields.provider === 1 && fields.awb === 1
    );
    expect(providerAwbIdx).toBeDefined();
    expect(providerAwbIdx?.[1]).toMatchObject({
      unique: true,
      partialFilterExpression: {
        awb: { $type: "string", $gt: "" },
      },
    });
    expect(providerAwbIdx?.[1]?.sparse).toBeUndefined();
  });

  it("drops legacy sparse compound indexes and recreates partial indexes when connected", async () => {
    vi.spyOn(mongoose.connection, "readyState", "get").mockReturnValue(1);

    const dropIndexMock = vi.fn().mockResolvedValue(undefined);
    const indexesMock = vi.fn().mockResolvedValue([
      { name: "_id_" },
      { name: "provider_1_providerShipmentId_1", sparse: true },
      { name: "provider_1_awb_1", sparse: true },
      { name: "idempotencyKey_1", sparse: true },
    ]);
    const createIndexesMock = vi.spyOn(ShipmentModel, "createIndexes").mockResolvedValue([] as any);

    vi.spyOn(ShipmentModel, "collection", "get").mockReturnValue({
      indexes: indexesMock,
      dropIndex: dropIndexMock,
    } as any);

    await ensureShipmentPartialIndexes();

    expect(dropIndexMock).toHaveBeenCalledWith("provider_1_providerShipmentId_1");
    expect(dropIndexMock).toHaveBeenCalledWith("provider_1_awb_1");
    expect(dropIndexMock).not.toHaveBeenCalledWith("idempotencyKey_1");
    expect(createIndexesMock).toHaveBeenCalledTimes(1);
  });
});
