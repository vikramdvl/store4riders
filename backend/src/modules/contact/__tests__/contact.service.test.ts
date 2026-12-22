import { describe, it, expect, vi, beforeEach } from "vitest";
import { ContactService } from "../contact.service";
import { ContactRepository } from "../contact.repository";
import { NotFoundError, ValidationError } from "../../../core/errors/AppError";
import { createContactIssueSchema, isValidContactMobileNumber } from "@store4riders/shared-validation";

vi.mock("../contact.repository");
vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn().mockResolvedValue(true),
}));
vi.mock("../../settings/setting.repository", () => ({
  SettingRepository: {
    getSettings: vi.fn().mockResolvedValue({ supportEmail: "contact@store4riders.com" }),
  },
}));
vi.mock("../../order/order.model", () => ({
  OrderModel: {
    findOne: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue({ _id: "order_123" }),
        }),
      }),
    }),
  },
}));

describe("ContactService - Customer Support Inquiries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Contact Issue Schema & Mobile Validation", () => {
    it("validates legitimate Indian mobile numbers", () => {
      expect(isValidContactMobileNumber("9876543210")).toBe(true);
      expect(isValidContactMobileNumber("+91 9876543210")).toBe(true);
      expect(isValidContactMobileNumber("+91-9876543210")).toBe(true);
      expect(isValidContactMobileNumber("09876543210")).toBe(true);
      expect(isValidContactMobileNumber("")).toBe(true);
      expect(isValidContactMobileNumber(undefined)).toBe(true);
    });

    it("rejects invalid, short, and dummy mobile numbers", () => {
      expect(isValidContactMobileNumber("12345")).toBe(false);
      expect(isValidContactMobileNumber("1111111111")).toBe(false);
      expect(isValidContactMobileNumber("7777777777")).toBe(false);
      expect(isValidContactMobileNumber("1234567890")).toBe(false);
      expect(isValidContactMobileNumber("5555555555")).toBe(false); // Does not start with 6-9
    });

    it("validates createContactIssueSchema constraints", () => {
      const valid = createContactIssueSchema.safeParse({
        name: "Vikram Kumar",
        email: "rider@store4riders.com",
        phone: "9876543210",
        orderNumber: "ORD-9988",
        subject: "Helmet Visor Query",
        message: "Need help choosing the right smoke visor for MT Thunder 4.",
        captchaToken: "signed_token_payload_12345.signature",
        captchaAnswer: "13",
      });
      expect(valid.success).toBe(true);
    });

    it("generates and verifies server-signed math CAPTCHA and blocks tampering or replay", async () => {
      process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret_for_unit_tests";
      const challenge = ContactService.generateCaptchaChallenge();
      expect(challenge.question).toMatch(/^\d+ [+-] \d+ = \?$/);
      expect(challenge.captchaToken).toContain(".");

      const match = challenge.question.match(/^(\d+) ([+-]) (\d+) = \?$/);
      expect(match).not.toBeNull();
      const a = Number(match![1]);
      const op = match![2];
      const b = Number(match![3]);
      const answer = String(op === "+" ? a + b : a - b);

      await expect(
        ContactService.verifyCaptchaChallenge(challenge.captchaToken, "999")
      ).rejects.toThrow(ValidationError);

      await expect(
        ContactService.verifyCaptchaChallenge(`${challenge.captchaToken}tamper`, answer)
      ).rejects.toThrow(ValidationError);

      await expect(
        ContactService.verifyCaptchaChallenge(challenge.captchaToken, answer)
      ).resolves.toBeUndefined();

      await expect(
        ContactService.verifyCaptchaChallenge(challenge.captchaToken, answer)
      ).rejects.toThrow(ValidationError);
    });

    it("rejects invalid message and phone in createContactIssueSchema", () => {
      const invalidMessage = createContactIssueSchema.safeParse({
        name: "Vikram",
        email: "rider@store4riders.com",
        phone: "9876543210",
        subject: "Help",
        message: "Short", // < 10 characters
      });
      expect(invalidMessage.success).toBe(false);

      const invalidPhone = createContactIssueSchema.safeParse({
        name: "Vikram",
        email: "rider@store4riders.com",
        phone: "0000000000",
        subject: "Helmet Query",
        message: "Need help choosing the right helmet visor.",
      });
      expect(invalidPhone.success).toBe(false);
    });
  });

  describe("submitIssue", () => {
    it("successfully creates a new contact issue with generated ticketId", async () => {
      (ContactRepository.create as any).mockImplementation((data: any) => Promise.resolve({
        _id: "issue_001",
        ...data,
      }));

      const result = await ContactService.submitIssue({
        name: "Rahul Sharma",
        email: "rahul@example.com",
        phone: "9876543210",
        orderNumber: "#ORD-10023",
        category: "order_issue",
        subject: "Delivery status inquiry",
        message: "When will my helmet order be delivered?",
      });

      expect(ContactRepository.create).toHaveBeenCalled();
      expect(result.ticketId).toMatch(/^TKT-\d{8}-[A-F0-9]{6}$/);
      expect(result.name).toBe("Rahul Sharma");
      expect(result.email).toBe("rahul@example.com");
      expect(result.orderNumber).toBe("ORD-10023");
      expect(result.orderId).toBe("order_123");
      expect(result.status).toBe("open");
    });

    it("rejects ticket submission when provided orderNumber does not exist", async () => {
      const { OrderModel } = await import("../../order/order.model");
      (OrderModel.findOne as any).mockReturnValueOnce({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue(null),
          }),
        }),
      });

      await expect(
        ContactService.submitIssue({
          name: "Biswajit Adak",
          email: "biswajit@example.com",
          phone: "7356387857",
          orderNumber: "7356387857",
          category: "order_issue",
          subject: "Purba Medinipur",
          message: "West Bengal Ramnagar purba Medinipur depal",
          captchaToken: "token_1234567890",
          captchaAnswer: "7",
        })
      ).rejects.toThrow(ValidationError);

      expect(ContactRepository.create).not.toHaveBeenCalled();
    });

    it("verifies order existence returning only boolean", async () => {
      const { OrderModel } = await import("../../order/order.model");
      (OrderModel.findOne as any).mockReturnValueOnce({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue({ _id: "order_123", orderNumber: "OD-S4R-2612100094" }),
          }),
        }),
      });
      await expect(ContactService.verifyOrderExists("OD-S4R-2612100094")).resolves.toEqual({ exists: true });

      (OrderModel.findOne as any).mockReturnValueOnce({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue(null),
          }),
        }),
      });
      await expect(ContactService.verifyOrderExists("7356387857")).resolves.toEqual({ exists: false });
    });
  });

  describe("getAllIssues", () => {
    it("delegates query to repository with search and filters", async () => {
      (ContactRepository.findPaginated as any).mockResolvedValue({
        items: [
          {
            id: "issue_001",
            ticketId: "TKT-20261024-ABCDEF",
            name: "Rahul Sharma",
            email: "rahul@example.com",
            status: "open",
          },
        ],
        total: 1,
      });

      const res = await ContactService.getAllIssues(
        { status: "open", search: "Rahul" },
        1,
        20
      );

      expect(ContactRepository.findPaginated).toHaveBeenCalled();
      expect(res.total).toBe(1);
      expect(res.items[0].ticketId).toBe("TKT-20261024-ABCDEF");
    });
  });

  describe("getIssueById", () => {
    it("returns issue if exists", async () => {
      (ContactRepository.findById as any).mockResolvedValue({
        _id: "issue_001",
        ticketId: "TKT-20261024-ABCDEF",
        name: "Rahul",
      });

      const res = await ContactService.getIssueById("issue_001");
      expect(res.id).toBe("issue_001");
      expect(res.ticketId).toBe("TKT-20261024-ABCDEF");
    });

    it("throws NotFoundError if issue does not exist", async () => {
      (ContactRepository.findById as any).mockResolvedValue(null);

      await expect(ContactService.getIssueById("non_existent")).rejects.toThrow(NotFoundError);
    });
  });

  describe("updateStatus", () => {
    it("updates issue status and returns updated document", async () => {
      (ContactRepository.updateStatus as any).mockResolvedValue({
        id: "issue_001",
        status: "resolved",
      });

      const updated: any = await ContactService.updateStatus(
        "issue_001",
        { status: "resolved", note: "Resolved over phone" },
        "Agent Vikram"
      );

      expect(ContactRepository.updateStatus).toHaveBeenCalledWith(
        "issue_001",
        "resolved",
        "Resolved over phone",
        "Agent Vikram"
      );
      expect(updated.status).toBe("resolved");
    });
  });

  describe("addNote", () => {
    it("adds internal staff note", async () => {
      (ContactRepository.addNote as any).mockResolvedValue({
        id: "issue_001",
        notes: [{ text: "Called customer", author: "Staff" }],
      });

      const res = await ContactService.addNote("issue_001", "Called customer", "Staff");
      expect(ContactRepository.addNote).toHaveBeenCalledWith("issue_001", "Called customer", "Staff");
      expect(res.id).toBe("issue_001");
    });

    it("throws ValidationError if note text is empty", async () => {
      await expect(ContactService.addNote("issue_001", "   ", "Staff")).rejects.toThrow(ValidationError);
    });
  });

  describe("getStats", () => {
    it("returns summary counts", async () => {
      (ContactRepository.getStats as any).mockResolvedValue({
        total: 10,
        open: 4,
        inProgress: 3,
        resolved: 2,
        closed: 1,
      });

      const stats = await ContactService.getStats();
      expect(stats.total).toBe(10);
      expect(stats.open).toBe(4);
    });
  });

  describe("createContactIssueSchema shared validation", () => {
    it("validates optional orderNumber format even when category does not require it", async () => {
      const { createContactIssueSchema } = await import("@store4riders/shared-validation");
      const base = {
        name: "Rohan Sharma",
        email: "rohan@example.com",
        phone: "9876543210",
        category: "other" as const,
        subject: "Helmet sizing query",
        message: "Please advise whether M or L fits 58cm head circumference.",
        captchaToken: "token_1234567890",
        captchaAnswer: "7",
      };

      expect(createContactIssueSchema.safeParse({ ...base, orderNumber: "" }).success).toBe(true);
      expect(createContactIssueSchema.safeParse({ ...base, orderNumber: "#ORD-10023" }).success).toBe(true);
      expect(createContactIssueSchema.safeParse({ ...base, orderNumber: "ab" }).success).toBe(false);
      expect(createContactIssueSchema.safeParse({ ...base, orderNumber: "@@@" }).success).toBe(false);
      // Reject entering the same phone number as order number
      const sameAsPhone = createContactIssueSchema.safeParse({
        ...base,
        phone: "7356387857",
        orderNumber: "7356387857",
      });
      expect(sameAsPhone.success).toBe(false);
    });
  });
});
