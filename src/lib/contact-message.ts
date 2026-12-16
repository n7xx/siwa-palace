import { z } from "zod";

export const contactMessageSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+\d\s().-]*$/),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(2000),
});
