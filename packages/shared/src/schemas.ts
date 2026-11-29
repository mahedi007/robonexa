import { z } from 'zod';
import { REGISTRATION_MODES } from './constants';

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const AccessRequestInput = z.object({
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  company: z.string().trim().max(160).optional().default(''),
  website: z.string().trim().url().max(300).optional().or(z.literal('')).default(''),
  useCase: z.string().trim().max(2000).optional().default(''),
});
export type AccessRequestInput = z.infer<typeof AccessRequestInput>;

export const CreateInvitationInput = z.object({
  email: emailSchema,
  orgName: z.string().trim().min(1).max(120).optional(),
  planCode: z.string().trim().min(1).max(40).default('beta'),
  expiresInDays: z.number().int().min(1).max(30).default(7),
  note: z.string().trim().max(500).optional(),
  accessRequestId: z.string().uuid().optional(),
});
export type CreateInvitationInput = z.infer<typeof CreateInvitationInput>;

export const RegistrationSettings = z.object({
  mode: z.enum(REGISTRATION_MODES),
  team_invites_require_admin_approval: z.boolean(),
});
export type RegistrationSettings = z.infer<typeof RegistrationSettings>;
