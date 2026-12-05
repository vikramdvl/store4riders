import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import { PayUGateway } from '../PayUGateway';
import { AppError } from '../../errors/AppError';

// Mock the environment variables
vi.mock('../../config/env', () => ({
  ENV: {
    PAYU_MERCHANT_KEY: 'test_key',
    PAYU_SALT: 'test_salt',
    PAYU_MODE: 'live',
    NEXT_PUBLIC_API_URL: 'http://localhost:3000'
  }
}));

describe('PayUGateway - Edge Cases & Security (Step 12)', () => {
  let gateway: PayUGateway;

  beforeEach(() => {
    gateway = new PayUGateway();
    vi.clearAllMocks();
  });

  describe('Amount Tampering & Signature Spoofing', () => {
    it('should reject payment if the signature hash is invalid (Spoofing Attack)', async () => {
      const mockPayment: any = { amount: 5000 };
      const verificationData = {
        status: 'success',
        txnid: 'txn_123',
        amount: '5000.00',
        productinfo: 'Helmet',
        firstname: 'Test',
        email: 'test@example.com',
        hash: 'invalid_fake_hash', // Hacker sends a fake hash
        mihpayid: 'payu_999'
      };

      const result = await gateway.verifyPayment(mockPayment, verificationData);
      
      expect(result.success).toBe(false);
      expect(result.message).toContain('Invalid PayU signature');
    });

    it('should reject payment if the paid amount is less than the database amount (Amount Tampering)', async () => {
      const dbPaymentAmount = 50000; // Original amount Rs 50,000
      const mockPayment: any = { amount: dbPaymentAmount };
      
      // Hacker manipulated frontend to charge Rs 10 instead
      const verificationData = {
        status: 'success',
        txnid: 'txn_123',
        amount: '10.00', 
        productinfo: 'Helmet',
        firstname: 'Test',
        email: 'test@example.com',
        hash: '', // We will generate the CORRECT hash for Rs 10 to simulate a real PayU response for the tampered amount
        mihpayid: 'payu_999'
      };

      // Generate valid hash for the tampered amount
      const salt = 'test_salt';
      const key = 'test_key';
      const hashString = `${salt}|success|||||||||||test@example.com|Test|Helmet|10.00|txn_123|${key}`;
      verificationData.hash = crypto.createHash("sha512").update(hashString).digest("hex");

      const result = await gateway.verifyPayment(mockPayment, verificationData);
      
      // The hash is technically valid, BUT our backend should catch the amount mismatch!
      expect(result.success).toBe(false);
      expect(result.message).toBe('Amount mismatch detected');
    });

    it('should accept payment if signature is valid and amount matches exactly', async () => {
      const mockPayment: any = { amount: 5000 };
      
      const verificationData = {
        status: 'success',
        txnid: 'txn_123',
        amount: '5000', 
        productinfo: 'Helmet',
        firstname: 'Test',
        email: 'test@example.com',
        hash: '', 
        mihpayid: 'payu_999'
      };

      const hashString = `test_salt|success|||||||||||test@example.com|Test|Helmet|5000|txn_123|test_key`;
      verificationData.hash = crypto.createHash("sha512").update(hashString).digest("hex");

      const result = await gateway.verifyPayment(mockPayment, verificationData);
      
      expect(result.success).toBe(true);
      expect(result.gatewayPaymentId).toBe('payu_999');
    });

    it('should verify valid webhook signature and emit payment.captured event', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const hashString = `${salt}|success|||||||||||test@example.com|Test|Helmet|5000|txn_123|${key}`;
      const validHash = crypto.createHash("sha512").update(hashString).digest("hex");

      const rawBody = `status=success&txnid=txn_123&amount=5000&productinfo=Helmet&firstname=Test&email=test@example.com&hash=${validHash}&mihpayid=mih_999&key=test_key`;
      
      const result = await gateway.handleWebhook({}, rawBody);
      expect(result.event).toBe('payment.captured');
      expect(result.gatewayOrderId).toBe('txn_123');
      expect(result.payload.id).toBe('mih_999');
      expect(result.payload.amount).toBe(5000);
    });

    it('should throw AppError on invalid webhook signature in live mode', async () => {
      const rawBody = `status=success&txnid=txn_123&amount=5000&productinfo=Helmet&firstname=Test&email=test@example.com&hash=fake_invalid_hash&mihpayid=mih_999&key=test_key`;
      
      await expect(gateway.handleWebhook({}, rawBody)).rejects.toThrow('Invalid PayU webhook signature');
    });

    it('should map pending or in-progress PayU responses to payment.pending with distinct deduplication ID', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const hashString = `${salt}|pending|||||||||||test@example.com|Test|Helmet|5000|txn_pending|${key}`;
      const validHash = crypto.createHash("sha512").update(hashString).digest("hex");

      const rawBody = `status=pending&unmappedstatus=in+progress&txnid=txn_pending&amount=5000&productinfo=Helmet&firstname=Test&email=test@example.com&hash=${validHash}&mihpayid=mih_pending_1&key=test_key`;

      const pendingResult = await gateway.handleWebhook({}, rawBody);
      expect(pendingResult.event).toBe('payment.pending');
      expect(pendingResult.gatewayOrderId).toBe('txn_pending');
      expect(pendingResult.id).toBe('mih_pending_1:payment.pending');

      const capHashString = `${salt}|success|||||||||||test@example.com|Test|Helmet|5000|txn_pending|${key}`;
      const capHash = crypto.createHash("sha512").update(capHashString).digest("hex");
      const capBody = JSON.stringify({
        status: 'success',
        txnid: 'txn_pending',
        amount: '5000',
        productinfo: 'Helmet',
        firstname: 'Test',
        email: 'test@example.com',
        hash: capHash,
        mihpayid: 'mih_pending_1',
        key: 'test_key',
      });

      const capturedResult = await gateway.handleWebhook({}, capBody);
      expect(capturedResult.event).toBe('payment.captured');
      expect(capturedResult.id).toBe('mih_pending_1');
      expect(capturedResult.id).not.toBe(pendingResult.id);
    });

    it('should include surl, furl, and curl in PayU createOrder payload', async () => {
      const order: any = {
        orderNumber: 'OD-S4R-1001',
        guestEmail: 'rider@store4riders.com',
        shippingAddress: { fullName: 'Vikram Kumar', phone: '9876543210' },
      };

      const res = await gateway.createOrder(order, 2499);
      expect(res.gatewayResponse.surl).toBe('http://localhost:3000/api/v1/orders/webhook/payu/success');
      expect(res.gatewayResponse.furl).toBe('http://localhost:3000/api/v1/orders/webhook/payu/failure');
      expect(res.gatewayResponse.curl).toBe('http://localhost:3000/api/v1/orders/webhook/payu/cancel');
      expect(res.gatewayResponse.amount).toBe('2499.00');
    });

    it('should reject webhooks with mismatched merchant key in live mode (key-spoofing defense)', async () => {
      const attackerKey = 'attacker_key';
      const salt = 'test_salt';
      const hashString = `${salt}|success|||||||||||a@b.com|Hack|Helmet|1.00|txn_spoof|${attackerKey}`;
      const hash = crypto.createHash('sha512').update(hashString).digest('hex');

      const rawBody = `status=success&txnid=txn_spoof&amount=1.00&productinfo=Helmet&firstname=Hack&email=a@b.com&hash=${hash}&mihpayid=mih_spoof&key=${attackerKey}`;
      await expect(gateway.handleWebhook({}, rawBody)).rejects.toThrow('Invalid PayU webhook signature');
    });

    it('should validate reverse hash when additionalCharges convenience fee is included', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const additionalCharges = '50.00';
      const hashString = `${additionalCharges}|${salt}|success|||||||||||a@b.com|User|Helmet|1000.00|txn_fee|${key}`;
      const hash = crypto.createHash('sha512').update(hashString).digest('hex').toUpperCase();

      const rawBody = `status=success&txnid=txn_fee&amount=1000.00&additionalCharges=${additionalCharges}&productinfo=Helmet&firstname=User&email=a@b.com&hash=${hash}&mihpayid=mih_fee&key=${key}`;
      const res = await gateway.handleWebhook({}, rawBody);

      expect(res.event).toBe('payment.captured');
      expect(res.payload.id).toBe('mih_fee');
    });

    it('should flag userCancelled PayU webhook with isCancelled=true', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const hashString = `${salt}|failure|||||||||||a@b.com|User|Helmet|1000.00|txn_can|${key}`;
      const hash = crypto.createHash('sha512').update(hashString).digest('hex');

      const rawBody = `status=failure&unmappedstatus=userCancelled&txnid=txn_can&amount=1000.00&productinfo=Helmet&firstname=User&email=a@b.com&hash=${hash}&mihpayid=mih_can&key=${key}`;
      const res = await gateway.handleWebhook({}, rawBody);

      expect(res.event).toBe('payment.failed');
      expect(res.payload.isCancelled).toBe(true);
      expect(res.id).toBe('mih_can:payment.failed');
    });

    it('should throw 400 AppError for malformed JSON webhook body', async () => {
      await expect(gateway.handleWebhook({}, '{not-valid-json')).rejects.toThrow('Malformed PayU webhook payload');
    });

    it('should wrap getPaymentStatus network failures cleanly as AppError', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockRejectedValue(new Error('ETIMEDOUT'));
      await expect(gateway.getPaymentStatus('txn_timeout')).rejects.toThrow('Failed to fetch PayU payment status');
      fetchSpy.mockRestore();
    });

    it('should emit refund.processed for PayU refund webhook notifications with valid hash', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const hashString = `${salt}|success|||||||||||a@b.com|User|Helmet|1500.00|txn_ref1|${key}`;
      const hash = crypto.createHash('sha512').update(hashString).digest('hex');

      const rawBody = `action=refund&status=success&txnid=txn_ref1&amount=1500.00&productinfo=Helmet&firstname=User&email=a@b.com&hash=${hash}&mihpayid=mih_ref1&bank_arn=ARN9988&key=${key}`;
      const res = await gateway.handleWebhook({}, rawBody);

      expect(res.event).toBe('refund.processed');
      expect(res.gatewayOrderId).toBe('txn_ref1');
      expect(res.payload.bankArn).toBe('ARN9988');
      expect(res.id).toContain('refund:');
    });

    it('handles PayU Refund Status Callback JSON (merchantTxnId + amt + no hash) for both success and failure', async () => {
      const successBody = JSON.stringify({
        key: 'test_key',
        action: 'refund',
        status: 'success',
        amt: '149.00',
        token: 'ref_1700000000000_ab12',
        mihpayid: '17025521702',
        request_id: '11865427756',
        merchantTxnId: 'T_ORD_REF_OK',
        bank_arn: 308239782136,
      });

      const okRes = await gateway.handleWebhook({}, successBody);
      expect(okRes.event).toBe('refund.processed');
      expect(okRes.gatewayOrderId).toBe('T_ORD_REF_OK');
      expect(okRes.payload.amount).toBe(149);
      expect(okRes.payload.refundId).toBe('11865427756');

      const failureBody = JSON.stringify({
        key: 'test_key',
        action: 'refund',
        status: 'failure',
        amt: '72.00',
        token: 'ref_1700000000001_cd34',
        mihpayid: '23907365951',
        request_id: '17265314530',
        merchantTxnId: 'T_ORD_REF_FAIL',
      });

      const failRes = await gateway.handleWebhook({}, failureBody);
      expect(failRes.event).toBe('refund.failed');
      expect(failRes.gatewayOrderId).toBe('T_ORD_REF_FAIL');
      expect(failRes.payload.amount).toBe(72);
    });

    it('parses PayU Refund ARN bulk callback map cleanly', async () => {
      const arnBody = JSON.stringify({
        '4e5c7c09c5978c5b1b84': [
          {
            PayuID: '7043873219',
            RequestID: '6582898821',
            RefundToken: 'R003242NFE2AHF',
            Amount: '1.02',
            Status: 'success',
            bank_ref_no: 'F003126447',
            bank_arn: '0077525212',
          },
        ],
      });

      const res = await gateway.handleWebhook({}, arnBody);
      expect(res.event).toBe('refund.processed');
      expect(res.gatewayOrderId).toBe('4e5c7c09c5978c5b1b84');
      expect(res.payload.id).toBe('7043873219');
      expect(res.payload.refundId).toBe('6582898821');
      expect(res.payload.bankArn).toBe('0077525212');
      expect(res.payload.amount).toBe(1.02);
    });

    it('should emit payment.disputed for PayU chargeback/dispute webhooks', async () => {
      const rawBody = JSON.stringify({
        event: 'dispute',
        cb_id: 987654,
        txn_id: 'txn_cb_1',
        cb_status: 'Bank Comm Sent',
        cb_amount: '2499.00',
        reason_code: 'Services Not Rendered',
        due_date: '2026-12-10',
      });

      const res = await gateway.handleWebhook({}, rawBody);
      expect(res.event).toBe('payment.disputed');
      expect(res.gatewayOrderId).toBe('txn_cb_1');
      expect(res.id).toBe('dispute:987654:bank_comm_sent');
      expect(res.payload.dueDate).toBe('2026-12-10');
    });

    it('treats PayU dropped and bounced webhooks as cancelled exits', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      for (const unmappedstatus of ['dropped', 'bounced']) {
        const txnid = `TXN_${unmappedstatus}`;
        const hashString = `${salt}|failure|||||||||||rider@example.com|Rider|Helmet|1499.00|${txnid}|${key}`;
        const hash = crypto.createHash('sha512').update(hashString).digest('hex');
        const rawBody = `status=failure&unmappedstatus=${unmappedstatus}&txnid=${txnid}&amount=1499.00&productinfo=Helmet&firstname=Rider&email=rider@example.com&hash=${hash}&mihpayid=MP_${unmappedstatus}&key=${key}`;
        const res = await gateway.handleWebhook({}, rawBody);

        expect(res.event).toBe('payment.failed');
        expect(res.payload.isCancelled).toBe(true);
        expect(res.payload.unmappedStatus).toBe(unmappedstatus);
      }

      // Even if status arrives as pending, unmappedstatus=dropped must resolve to payment.failed (isCancelled=true)
      const droppedPendingHash = crypto
        .createHash('sha512')
        .update(`${salt}|pending|||||||||||rider@example.com|Rider|Helmet|1499.00|TXN_DROP_PEND|${key}`)
        .digest('hex');
      const droppedPendingRes = await gateway.handleWebhook(
        {},
        `status=pending&unmappedstatus=dropped&txnid=TXN_DROP_PEND&amount=1499.00&productinfo=Helmet&firstname=Rider&email=rider@example.com&hash=${droppedPendingHash}&mihpayid=MP_DP&key=${key}`
      );
      expect(droppedPendingRes.event).toBe('payment.failed');
      expect(droppedPendingRes.payload.isCancelled).toBe(true);
    });

    it('sends unique token in var2 and refund amount in var3 for PayU cancel_refund_transaction', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        json: async () => ({ status: 1, request_id: 'PAYU_REQ_99', msg: 'Refund Request Queued' }),
      } as any);

      try {
        const res = await gateway.initiateRefund(
          { gatewayOrderId: 'TXN_ORDER_1', gatewayPaymentId: '4039937155', amount: 2499 } as any,
          500
        );

        expect(res.success).toBe(true);
        expect(res.refundId).toBe('PAYU_REQ_99');

        const callBody = String((fetchSpy.mock.calls[0]?.[1] as any)?.body || '');
        const sent = new URLSearchParams(callBody);
        expect(sent.get('command')).toBe('cancel_refund_transaction');
        expect(sent.get('var1')).toBe('4039937155');
        expect(sent.get('var2')).toMatch(/^ref_/);
        expect((sent.get('var2') || '').length).toBeLessThanOrEqual(23);
        expect(sent.get('var3')).toBe('500.00');
        expect(sent.get('var5')).toBe('http://localhost:3000/api/v1/orders/webhook/payu/s2s');
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it('accepts error_code=102 and txn_update_id in cancel_refund_transaction, and rejects non-102 error codes', async () => {
      const okSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        json: async () => ({ status: 1, error_code: 102, txn_update_id: 'TXN_UPD_102', msg: 'Cancel Request Queued' }),
      } as any);
      try {
        const okRes = await gateway.initiateRefund(
          { gatewayOrderId: 'TXN_ORDER_2', gatewayPaymentId: '4039937156', amount: 1500 } as any,
          1500
        );
        expect(okRes.success).toBe(true);
        expect(okRes.refundId).toBe('TXN_UPD_102');
      } finally {
        okSpy.mockRestore();
      }

      const failSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        json: async () => ({ status: 0, error_code: 105, msg: 'Refund request failed' }),
      } as any);
      try {
        const failRes = await gateway.initiateRefund(
          { gatewayOrderId: 'TXN_ORDER_3', gatewayPaymentId: '4039937157', amount: 1500 } as any,
          500
        );
        expect(failRes.success).toBe(false);
        expect(failRes.message).toContain('105');
      } finally {
        failSpy.mockRestore();
      }
    });

    it('verifies X-PayU-Dispute-Webhook-Signature-V1 and rejects forged dispute headers in live mode', async () => {
      const payload = {
        event: 'dispute',
        txn_id: 'TXN_DISP_1',
        cb_amount: '2499.00',
        cb_id: 'CB12345',
        cb_type: 'RBI/BO',
        cb_status: 'Open',
      };
      const rawBody = JSON.stringify(payload);
      const validSig = crypto
        .createHash('sha512')
        .update('test_key|TXN_DISP_1|2499.00|CB12345|RBI/BO|Open|test_salt', 'utf8')
        .digest('hex');

      const validRes = await gateway.handleWebhook(
        { 'X-PayU-Dispute-Webhook-Signature-V1': validSig },
        rawBody
      );
      expect(validRes.event).toBe('payment.disputed');
      expect(validRes.gatewayOrderId).toBe('TXN_DISP_1');

      await expect(
        gateway.handleWebhook({ 'X-PayU-Dispute-Webhook-Signature-V1': 'bad_sig' }, rawBody)
      ).rejects.toThrow('Invalid PayU webhook signature');
    });

    it('supports snake_case additional_charges and splitInfo reverse-hash variants', async () => {
      const salt = 'test_salt';
      const key = 'test_key';
      const addCharges = '25.00';
      const addHash = crypto
        .createHash('sha512')
        .update(`${addCharges}|${salt}|success|||||||||||a@b.com|User|Helmet|1000.00|txn_sc|${key}`)
        .digest('hex');

      const addRes = await gateway.handleWebhook(
        {},
        `status=success&txnid=txn_sc&amount=1000.00&additional_charges=${addCharges}&productinfo=Helmet&firstname=User&email=a@b.com&hash=${addHash}&mihpayid=mih_sc&key=${key}`
      );
      expect(addRes.event).toBe('payment.captured');

      const splitJson = JSON.stringify({ splitStatus: 'splitNotReceived', splitSegments: [] });
      const splitHash = crypto
        .createHash('sha512')
        .update(`${salt}|success|${splitJson}|||||||||||a@b.com|User|Helmet|1000.00|txn_sp|${key}`)
        .digest('hex');

      const splitRes = await gateway.handleWebhook(
        {},
        `status=success&txnid=txn_sp&amount=1000.00&splitInfo=${encodeURIComponent(splitJson)}&productinfo=Helmet&firstname=User&email=a@b.com&hash=${splitHash}&mihpayid=mih_sp&key=${key}`
      );
      expect(splitRes.event).toBe('payment.captured');

      const combinedHash = crypto
        .createHash('sha512')
        .update(`${addCharges}|${salt}|success|${splitJson}|||||||||||a@b.com|User|Helmet|1000.00|txn_comb|${key}`)
        .digest('hex');
      const combinedRes = await gateway.handleWebhook(
        {},
        `status=success&txnid=txn_comb&amount=1000.00&additional_charges=${addCharges}&splitInfo=${encodeURIComponent(splitJson)}&productinfo=Helmet&firstname=User&email=a@b.com&hash=${combinedHash}&mihpayid=mih_comb&key=${key}`
      );
      expect(combinedRes.event).toBe('payment.captured');
    });

    it('rejects verifyPayment when txnid does not match payment.gatewayOrderId', async () => {
      const hash = crypto
        .createHash('sha512')
        .update('test_salt|success|||||||||||a@b.com|User|Helmet|1000.00|txn_other|test_key')
        .digest('hex');

      const res = await gateway.verifyPayment(
        { amount: 1000, gatewayOrderId: 'txn_expected' } as any,
        {
          status: 'success',
          txnid: 'txn_other',
          amount: '1000.00',
          productinfo: 'Helmet',
          firstname: 'User',
          email: 'a@b.com',
          hash,
          mihpayid: 'mih_other',
        }
      );
      expect(res.success).toBe(false);
      expect(res.message).toBe('Transaction ID mismatch detected');
    });
  });
});
