import { z } from "zod";
import { LEGACY_MIN_PASSWORD_LENGTH } from "./auth-navigation";

export {
  AUTH_RETURN_KEY,
  explicitReturnPath,
  INDEPENDENT_MIN_PASSWORD_LENGTH,
  LEGACY_MIN_PASSWORD_LENGTH,
  journeyStep,
  minPasswordLength,
  postSignInPath,
  safeReturnPath,
} from "./auth-navigation";

export const profileSchema = z.object({
  full_name: z.string().trim().max(120),
  phone: z.string().trim().max(30),
  country: z.string().trim().max(80),
});
export const passwordSchema = z.string().min(LEGACY_MIN_PASSWORD_LENGTH).max(128);
