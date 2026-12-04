import { logger } from "../utils/logger";
import { ENV } from "../config/env";
// import axios from "axios";

export interface PayoutRequest {
  transferId: string; // Unique ID from our DB (e.g., Return ID)
  amount: number;
  customerName: string;
  customerEmail?: string;
  upiId?: string;
  bankDetails?: {
    accountNumber: string;
    ifsc: string;
  };
  mode: "UPI" | "IMPS" | "NEFT";
  purpose: string; // "REFUND"
}

export interface PayoutResponse {
  success: boolean;
  payoutReference?: string;
  message: string;
}

export class PayuPayoutProvider {
  /**
   * Triggers a payout to the customer's UPI or Bank Account.
   * Note: This uses PayU Payouts API. Requires a funded virtual account.
   */
  static async triggerPayout(request: PayoutRequest): Promise<PayoutResponse> {
    logger.info(`[PAYU PAYOUT] Triggering payout of INR ${request.amount} via ${request.mode}`);

    const payoutToken = (ENV.PAYU_PAYOUT_TOKEN || process.env.PAYU_PAYOUT_TOKEN || "").trim();
    if (!payoutToken) {
      return {
        success: false,
        message: "PayU Payout API (PAYU_PAYOUT_TOKEN) is not configured. Process this COD return refund manually via bank/UPI.",
      };
    }

    try {
      const response = await fetch("https://payouts.payu.in/api/v1/payouts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${payoutToken}`,
        },
        body: JSON.stringify({
          batchId: request.transferId,
          amount: request.amount,
          beneficiary: {
            vpa: request.upiId,
            accountNumber: request.bankDetails?.accountNumber,
            ifsc: request.bankDetails?.ifsc,
            name: request.customerName,
          },
          paymentType: request.mode,
          purpose: request.purpose,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const data = await response.json();
      const succeeded = response.ok && String(data?.status || "").toUpperCase() === "SUCCESS";
      return {
        success: succeeded,
        payoutReference: data?.referenceId,
        message: data?.message || (succeeded ? "Payout initiated" : "PayU Payout request declined"),
      };
    } catch (error: any) {
      logger.error(`[PAYU PAYOUT ERROR] ${error.message}`);
      return { success: false, message: error.message || "PayU Payout network error" };
    }
  }
}
