import { NextRequest } from "next/server";
import { UserService } from "./user.service";
import { UserValidator } from "./user.validator";
import { ApiResponse } from "../../core/response/ApiResponse";

/**
 * @class UserController
 * @description Minimal HTTP controller for User profiles and addresses.
 * Responsibilities:
 * 1. Extract and validate payloads via UserValidator.
 * 2. Delegate to UserService.
 * 3. Return standardized API responses.
 */
export class UserController {
  
  static async getProfile(req: NextRequest) {
    const userId = UserValidator.extractUserId(req);
    const user = await UserService.getProfile(userId);
    return ApiResponse.success(user, "Profile fetched successfully");
  }

  static async updateProfile(req: NextRequest) {
    const { userId, data } = await UserValidator.validateUpdateProfile(req);
    const user = await UserService.updateProfile(userId, data);
    return ApiResponse.success(user, "Profile updated successfully");
  }

  static async changePassword(req: NextRequest) {
    const { userId, currentPassword, newPassword } = await UserValidator.validateChangePassword(req);
    const { tokens, scope, sessionMaxAgeSeconds } = await UserService.changePassword(
      userId,
      currentPassword,
      newPassword
    );
    const res = ApiResponse.success(
      {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        scope,
      },
      "Password changed successfully"
    );
    const { setAuthCookies, applyNoStoreHeaders } = await import("../../lib/auth/cookies");
    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken, scope);
    return applyNoStoreHeaders(res);
  }

  static async requestEmailChangeOtp(req: NextRequest) {
    const { userId, newEmail, currentPassword } = await UserValidator.validateRequestEmailChangeOtp(req);
    await UserService.requestEmailChangeOtp(userId, newEmail, currentPassword);
    return ApiResponse.success(null, "Verification code sent to your new email address");
  }

  static async confirmEmailChange(req: NextRequest) {
    const { userId, newEmail, otp } = await UserValidator.validateConfirmEmailChange(req);
    const { user, tokens, scope, sessionMaxAgeSeconds } = await UserService.confirmEmailChange(
      userId,
      newEmail,
      otp
    );
    const res = ApiResponse.success(
      {
        user,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        scope,
      },
      "Email updated successfully"
    );
    const { setAuthCookies, applyNoStoreHeaders } = await import("../../lib/auth/cookies");
    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken, scope);
    return applyNoStoreHeaders(res);
  }

  static async getAddresses(req: NextRequest) {
    const userId = UserValidator.extractUserId(req);
    const addresses = await UserService.getAddresses(userId);
    return ApiResponse.success(addresses, "Addresses fetched successfully");
  }

  static async addAddress(req: NextRequest) {
    const { userId, data } = await UserValidator.validateAddAddress(req);
    const user = await UserService.addAddress(userId, data);
    return ApiResponse.success(user, "Address added successfully");
  }

  static async updateAddress(req: NextRequest, addressId: string) {
    const { userId, data } = await UserValidator.validateUpdateAddress(req);
    const user = await UserService.updateAddress(userId, addressId, data);
    return ApiResponse.success(user, "Address updated successfully");
  }

  static async deleteAddress(req: NextRequest, addressId: string) {
    const userId = UserValidator.extractUserId(req);
    const user = await UserService.removeAddress(userId, addressId);
    return ApiResponse.success(user, "Address removed successfully");
  }
}
