import { describe, expect, it } from "vitest";
import {
  ObligationCreateSchema, ObligationDetailsPatchSchema, ObligationMutationSchema,
} from "../src/domain/obligation-actions.js";

/** ADR-011 D6: an omitted PATCH field must never reset a saved fact. */
describe("obligation merge PATCH preserves omitted facts", () => {
  const saved = {
    title: "Claim reimbursement", kind: "claim", direction: "owed_to_household",
    due_at: "2027-02-01T12:00:00.000Z", priority: 1,
    item_id: "11111111-1111-4111-8111-111111111111",
    member_id: "22222222-2222-4222-8222-222222222222",
    amount_cents: 12500, currency: "USD",
  };

  it("retains creation defaults when creating a new obligation", () => {
    expect(ObligationCreateSchema.parse({ title: "Renew", due_at: saved.due_at })).toEqual({
      title: "Renew", due_at: saved.due_at, kind: "custom", direction: "owed_by_household",
      priority: 2, item_id: null, member_id: null, amount_cents: null, currency: null,
    });
  });

  it("keeps an empty PATCH empty, including through the mutation union", () => {
    expect(ObligationDetailsPatchSchema.parse({})).toEqual({});
    expect(ObligationMutationSchema.parse({})).toEqual({});
    expect(ObligationCreateSchema.parse({ ...saved, ...ObligationMutationSchema.parse({}) })).toEqual(saved);
  });

  it("changes only a submitted title, preserving money, associations, priority, kind and direction", () => {
    const patch = ObligationMutationSchema.parse({ title: "  Follow up reimbursement  " });
    expect(patch).toEqual({ title: "Follow up reimbursement" });
    expect(ObligationCreateSchema.parse({ ...saved, ...patch })).toEqual({
      ...saved, title: "Follow up reimbursement",
    });
  });

  it("clears nullable associations only when null is explicitly supplied", () => {
    const patch = ObligationDetailsPatchSchema.parse({ item_id: null, member_id: null });
    expect(patch).toEqual({ item_id: null, member_id: null });
    expect(ObligationCreateSchema.parse({ ...saved, ...patch })).toEqual({
      ...saved, item_id: null, member_id: null,
    });
  });

  it("preserves paired amount/currency validation after merging a partial update", () => {
    const amountOnly = ObligationDetailsPatchSchema.parse({ amount_cents: 9900 });
    expect(ObligationCreateSchema.parse({ ...saved, ...amountOnly })).toEqual({ ...saved, amount_cents: 9900 });
    const clearAmount = ObligationDetailsPatchSchema.parse({ amount_cents: null });
    expect(ObligationCreateSchema.safeParse({ ...saved, ...clearAmount }).success).toBe(false);
    const clearBoth = ObligationDetailsPatchSchema.parse({ amount_cents: null, currency: null });
    expect(ObligationCreateSchema.parse({ ...saved, ...clearBoth })).toEqual({
      ...saved, amount_cents: null, currency: null,
    });
  });

  it.each(["title", "due_at", "kind", "direction", "priority"])("rejects null for non-nullable %s", (key) => {
    expect(ObligationDetailsPatchSchema.safeParse({ [key]: null }).success).toBe(false);
  });

  it.each(["household_id", "source", "source_document_id", "ai_confidence", "unexpected"])("rejects server-owned or unknown %s", (key) => {
    expect(ObligationMutationSchema.safeParse({ title: "Updated", [key]: saved.item_id }).success).toBe(false);
  });

  it("rejects fractional and unsafe integer money", () => {
    for (const amount_cents of [0.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(ObligationDetailsPatchSchema.safeParse({ amount_cents }).success).toBe(false);
    }
  });

  it("keeps status mutations closed and does not add detail defaults", () => {
    expect(ObligationMutationSchema.parse({ status: "in_progress" })).toEqual({ status: "in_progress" });
    expect(ObligationMutationSchema.safeParse({ status: "in_progress", title: "mixed" }).success).toBe(false);
    expect(ObligationMutationSchema.safeParse({ status: "in_progress", outcome: {} }).success).toBe(false);
  });
});
