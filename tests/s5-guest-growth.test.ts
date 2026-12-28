import test from "node:test";
import assert from "node:assert/strict";
import {
  answerFromGroundedKnowledgeBase,
  maskKycDocumentNumber,
  resolveLoyaltyTier,
} from "../lib/s5/guest-growth-service";

test("resolveLoyaltyTier promotes members accurately across silver, gold, and platinum thresholds", () => {
  const t = { silver: 1000, gold: 5000, platinum: 15000 };
  assert.equal(resolveLoyaltyTier(0, t), "member");
  assert.equal(resolveLoyaltyTier(1000, t), "silver");
  assert.equal(resolveLoyaltyTier(5000, t), "gold");
  assert.equal(resolveLoyaltyTier(15000, t), "platinum");
});

test("maskKycDocumentNumber never exposes full raw document identifiers", () => {
  const masked = maskKycDocumentNumber("AB12345678");
  assert.ok(!masked.includes("AB1234"));
  assert.ok(masked.endsWith("5678"));
  assert.equal(maskKycDocumentNumber("1234"), "****");
});

test("answerFromGroundedKnowledgeBase cites verified property FAQs and triggers mandatory human handoff for sensitive or unknown topics", () => {
  const entries = [
    {
      id: "kb-breakfast",
      topic: "Breakfast Hours",
      locale: "en",
      keywords: ["breakfast", "buffet", "dining"],
      answerText:
        "Complimentary breakfast is served daily from 07:30 to 10:30.",
    },
  ];

  const grounded = answerFromGroundedKnowledgeBase({
    question: "What time is breakfast served?",
    entries,
    propertyName: "Coorg Mist Retreat",
  });
  assert.equal(grounded.grounded, true);
  assert.equal(grounded.requiresHumanHandoff, false);
  assert.deepEqual(grounded.citedEntryIds, ["kb-breakfast"]);
  assert.ok(grounded.replyText.includes("07:30 to 10:30"));

  // Sensitive topic (refund) MUST escalate to human even if other words exist!
  const sensitive = answerFromGroundedKnowledgeBase({
    question: "Can I get a refund for breakfast?",
    entries,
    propertyName: "Coorg Mist Retreat",
  });
  assert.equal(sensitive.grounded, false);
  assert.equal(sensitive.requiresHumanHandoff, true);

  // Unknown topic MUST escalate rather than hallucinate!
  const unknown = answerFromGroundedKnowledgeBase({
    question: "Do you offer helicopter transfers?",
    entries,
    propertyName: "Coorg Mist Retreat",
  });
  assert.equal(unknown.grounded, false);
  assert.equal(unknown.requiresHumanHandoff, true);
});
