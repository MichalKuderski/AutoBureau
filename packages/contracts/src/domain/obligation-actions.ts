import { z } from "zod";
import { CentsSchema, CurrencySchema, IsoDateTimeSchema, ObligationDirectionSchema, ObligationKindSchema, ObligationStatusSchema, PrioritySchema, UuidSchema } from "./common.js";
import { ObligationOutcomeSchema } from "./entities.js";

/** A user supplies an exact deadline; AI provenance and lifecycle fields are server-owned. */
const fields = z.object({
  title: z.string().trim().min(1, "Enter a deadline title.").max(300),
  kind: ObligationKindSchema, direction: ObligationDirectionSchema,
  due_at: IsoDateTimeSchema, priority: PrioritySchema,
  item_id: UuidSchema.nullable(), member_id: UuidSchema.nullable(),
  amount_cents: CentsSchema.nonnegative().nullable(), currency: CurrencySchema.nullable(),
}).strict();
// Defaults belong to creation only. In Zod 4, .partial() over defaulted fields
// applies those defaults to omitted keys and silently resets an existing row.
const createFields = fields.extend({
  kind: fields.shape.kind.default("custom"), direction: fields.shape.direction.default("owed_by_household"),
  priority: fields.shape.priority.default(2),
  item_id: fields.shape.item_id.default(null), member_id: fields.shape.member_id.default(null),
  amount_cents: fields.shape.amount_cents.default(null), currency: fields.shape.currency.default(null),
});
export const ObligationCreateSchema = createFields.superRefine((value, ctx) => {
  if ((value.amount_cents === null) !== (value.currency === null)) ctx.addIssue({ code: "custom", path: ["amount_cents"], message: "Enter both an amount and its currency, or leave both empty." });
});
export const ObligationDetailsPatchSchema = fields.partial();
export type ObligationDetailsPatch = z.infer<typeof ObligationDetailsPatchSchema>;
export type ObligationCreate = z.infer<typeof ObligationCreateSchema>;

/** The outcome records what the user reports, including an automatic renewal. */
export const ObligationStatusPatchSchema = z.object({
  status: ObligationStatusSchema,
  outcome: ObligationOutcomeSchema.strict().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.outcome !== undefined && value.status !== "done") ctx.addIssue({
    code: z.ZodIssueCode.custom, path: ["outcome"], message: "Capture an outcome when marking this obligation done.",
  });
});
export const ObligationMutationSchema = z.union([ObligationStatusPatchSchema, ObligationDetailsPatchSchema]);
