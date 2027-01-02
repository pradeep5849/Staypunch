import type { PlanId } from "./entitlements";

export type BillingCycle = "monthly" | "quarterly" | "half_yearly" | "annual";

export const BILLING_CYCLE_MONTHS: Readonly<Record<BillingCycle, number>> =
  Object.freeze({
    monthly: 1,
    quarterly: 3,
    half_yearly: 6,
    annual: 12,
  });

export interface RoomSlabDefinition {
  slabKey: string;
  label: string;
  minRooms: number;
  maxRooms: number;
  monthlyPriceMinor: bigint;
  currency: string;
}

/**
 * Approved monthly INR prices (excl. GST) stored as integer paise.
 * Used as fallback ONLY when DB migration 20270102160000 is not yet applied.
 * Once migrated, Super Admin database configuration is the single source of truth.
 */
export const APPROVED_ROOM_SLABS: Readonly<
  Record<Exclude<PlanId, "enterprise">, readonly RoomSlabDefinition[]>
> = Object.freeze({
  starter: [
    {
      slabKey: "1-10",
      label: "1–10 rooms",
      minRooms: 1,
      maxRooms: 10,
      monthlyPriceMinor: BigInt(49900),
      currency: "INR",
    },
    {
      slabKey: "11-20",
      label: "11–20 rooms",
      minRooms: 11,
      maxRooms: 20,
      monthlyPriceMinor: BigInt(74900),
      currency: "INR",
    },
    {
      slabKey: "21-50",
      label: "21–50 rooms",
      minRooms: 21,
      maxRooms: 50,
      monthlyPriceMinor: BigInt(99900),
      currency: "INR",
    },
    {
      slabKey: "51-100",
      label: "51–100 rooms",
      minRooms: 51,
      maxRooms: 100,
      monthlyPriceMinor: BigInt(179900),
      currency: "INR",
    },
  ],
  professional: [
    {
      slabKey: "1-10",
      label: "1–10 rooms",
      minRooms: 1,
      maxRooms: 10,
      monthlyPriceMinor: BigInt(119900),
      currency: "INR",
    },
    {
      slabKey: "11-20",
      label: "11–20 rooms",
      minRooms: 11,
      maxRooms: 20,
      monthlyPriceMinor: BigInt(189900),
      currency: "INR",
    },
    {
      slabKey: "21-50",
      label: "21–50 rooms",
      minRooms: 21,
      maxRooms: 50,
      monthlyPriceMinor: BigInt(299900),
      currency: "INR",
    },
    {
      slabKey: "51-100",
      label: "51–100 rooms",
      minRooms: 51,
      maxRooms: 100,
      monthlyPriceMinor: BigInt(479900),
      currency: "INR",
    },
  ],
  premium: [
    {
      slabKey: "1-10",
      label: "1–10 rooms",
      minRooms: 1,
      maxRooms: 10,
      monthlyPriceMinor: BigInt(199900),
      currency: "INR",
    },
    {
      slabKey: "11-20",
      label: "11–20 rooms",
      minRooms: 11,
      maxRooms: 20,
      monthlyPriceMinor: BigInt(319900),
      currency: "INR",
    },
    {
      slabKey: "21-50",
      label: "21–50 rooms",
      minRooms: 21,
      maxRooms: 50,
      monthlyPriceMinor: BigInt(499900),
      currency: "INR",
    },
    {
      slabKey: "51-100",
      label: "51–100 rooms",
      minRooms: 51,
      maxRooms: 100,
      monthlyPriceMinor: BigInt(799900),
      currency: "INR",
    },
  ],
});

export function resolveRoomSlabKey(roomCount: number): string | null {
  if (!Number.isInteger(roomCount) || roomCount < 1) return null;
  if (roomCount <= 10) return "1-10";
  if (roomCount <= 20) return "11-20";
  if (roomCount <= 50) return "21-50";
  if (roomCount <= 100) return "51-100";
  return null; // >100 rooms requires Enterprise custom quotation
}

/**
 * Exact integer minor-unit half-up basis-points multiplication:
 * roundHalfUp(amountMinor * bps / 10000)
 */
export function mulBpsHalfUp(amountMinor: bigint, bps: number): bigint {
  if (amountMinor <= BigInt(0) || bps <= 0) return BigInt(0);
  const numerator = amountMinor * BigInt(bps);
  return (numerator + BigInt(5000)) / BigInt(10000);
}

export interface CouponRule {
  code: string;
  discountType: "percentage" | "fixed_minor";
  discountValue: bigint; // percentage in bps (e.g. 1000 = 10%) OR fixed INR paise
  applicablePlanIds: string[];
  applicableSlabKeys: string[];
  applicableAddonCodes: string[];
  applicableBillingCycles: string[];
  firstPurchaseOnly: boolean;
  renewalOnly: boolean;
  targetPropertyId: string | null;
  minPurchaseMinor: bigint;
  maxDiscountMinor: bigint | null;
  validFrom: Date | null;
  validUntil: Date | null;
  totalRedemptionLimit: number | null;
  perCustomerLimit: number;
  redeemedCount: number;
  isActive: boolean;
}

export interface CouponValidationResult {
  valid: boolean;
  reason?: string;
  discountMinor: bigint;
}

export function validateCouponForOrder(input: {
  coupon: CouponRule;
  planId: string;
  slabKey: string;
  billingCycle: BillingCycle;
  addonCodes: string[];
  subtotalMinor: bigint;
  eligibleBaseMinor: bigint;
  propertyId?: string;
  isFirstPurchase?: boolean;
  isRenewal?: boolean;
  customerRedemptions?: number;
  now?: Date;
}): CouponValidationResult {
  const c = input.coupon;
  const now = input.now ?? new Date();

  if (!c.isActive) {
    return {
      valid: false,
      reason: "This coupon is no longer active.",
      discountMinor: BigInt(0),
    };
  }
  if (c.validFrom && now < c.validFrom) {
    return {
      valid: false,
      reason: "This coupon is not valid yet.",
      discountMinor: BigInt(0),
    };
  }
  if (c.validUntil && now > c.validUntil) {
    return {
      valid: false,
      reason: "This coupon has expired.",
      discountMinor: BigInt(0),
    };
  }
  if (
    c.totalRedemptionLimit !== null &&
    c.redeemedCount >= c.totalRedemptionLimit
  ) {
    return {
      valid: false,
      reason: "This coupon has reached its total redemption limit.",
      discountMinor: BigInt(0),
    };
  }
  if ((input.customerRedemptions ?? 0) >= c.perCustomerLimit) {
    return {
      valid: false,
      reason: "You have already reached the usage limit for this coupon.",
      discountMinor: BigInt(0),
    };
  }
  if (c.targetPropertyId && input.propertyId !== c.targetPropertyId) {
    return {
      valid: false,
      reason: "This coupon is not eligible for this property.",
      discountMinor: BigInt(0),
    };
  }
  if (c.firstPurchaseOnly && input.isFirstPurchase === false) {
    return {
      valid: false,
      reason: "This coupon is valid for first-time purchases only.",
      discountMinor: BigInt(0),
    };
  }
  if (c.renewalOnly && !input.isRenewal) {
    return {
      valid: false,
      reason: "This coupon is valid for renewals only.",
      discountMinor: BigInt(0),
    };
  }
  if (
    c.applicablePlanIds.length > 0 &&
    !c.applicablePlanIds.includes(input.planId)
  ) {
    return {
      valid: false,
      reason: "This coupon does not apply to the selected plan.",
      discountMinor: BigInt(0),
    };
  }
  if (
    c.applicableSlabKeys.length > 0 &&
    !c.applicableSlabKeys.includes(input.slabKey)
  ) {
    return {
      valid: false,
      reason: "This coupon does not apply to the selected room capacity.",
      discountMinor: BigInt(0),
    };
  }
  if (
    c.applicableBillingCycles.length > 0 &&
    !c.applicableBillingCycles.includes(input.billingCycle)
  ) {
    return {
      valid: false,
      reason: "This coupon does not apply to the selected billing cycle.",
      discountMinor: BigInt(0),
    };
  }
  if (
    c.applicableAddonCodes.length > 0 &&
    !input.addonCodes.some((code) => c.applicableAddonCodes.includes(code))
  ) {
    return {
      valid: false,
      reason: "This coupon requires an eligible add-on in the order.",
      discountMinor: BigInt(0),
    };
  }
  if (input.subtotalMinor < c.minPurchaseMinor) {
    return {
      valid: false,
      reason: `Minimum order value of ${formatInrMinor(c.minPurchaseMinor)} is required for this coupon.`,
      discountMinor: BigInt(0),
    };
  }

  let discountMinor =
    c.discountType === "percentage"
      ? mulBpsHalfUp(input.eligibleBaseMinor, Number(c.discountValue))
      : c.discountValue;

  if (c.maxDiscountMinor !== null && discountMinor > c.maxDiscountMinor) {
    discountMinor = c.maxDiscountMinor;
  }
  if (discountMinor > input.subtotalMinor) {
    discountMinor = input.subtotalMinor;
  }
  return { valid: true, discountMinor };
}

export interface OrderAddonItem {
  code: string;
  name: string;
  chargeType: "recurring" | "one_time" | "usage";
  unitPriceMinor: bigint;
  quantity: number;
}

export interface SubscriptionQuoteResult {
  baseSubscriptionMinor: bigint;
  cycleDiscountMinor: bigint;
  recurringAddonsMinor: bigint;
  oneTimeChargesMinor: bigint;
  usageChargesMinor: bigint;
  prorationCreditMinor: bigint;
  subtotalMinor: bigint;
  couponDiscountMinor: bigint;
  taxableMinor: bigint;
  gstRateBps: number;
  taxMinor: bigint;
  totalPayableMinor: bigint;
  currency: "INR";
  couponStatus: CouponValidationResult | null;
  lineItems: Array<{
    type: string;
    label: string;
    chargeType: "recurring" | "one_time" | "usage" | "discount" | "tax";
    amountMinor: string;
  }>;
}

/**
 * Authoritative server-side subscription quote calculation in integer paise.
 * Formula: Base + Recurring Add-ons + One-time + Usage − Proration Credit − Coupon Discount + GST = Total Payable
 */
export function calculateSubscriptionQuote(input: {
  planId: string;
  planName: string;
  slabKey: string;
  monthlyPriceMinor: bigint;
  billingCycle: BillingCycle;
  cycleDiscountBps?: number;
  addons?: OrderAddonItem[];
  usageChargesMinor?: bigint;
  prorationCreditMinor?: bigint;
  gstRateBps?: number;
  coupon?: CouponRule | null;
  propertyId?: string;
  isFirstPurchase?: boolean;
  isRenewal?: boolean;
  customerRedemptions?: number;
  now?: Date;
}): SubscriptionQuoteResult {
  const months = BILLING_CYCLE_MONTHS[input.billingCycle];
  const rawBaseMinor = input.monthlyPriceMinor * BigInt(months);
  const cycleDiscountMinor = mulBpsHalfUp(
    rawBaseMinor,
    input.cycleDiscountBps ?? 0,
  );
  const baseSubscriptionMinor = rawBaseMinor - cycleDiscountMinor;

  let recurringAddonsMinor = BigInt(0);
  let oneTimeChargesMinor = BigInt(0);
  const lineItems: SubscriptionQuoteResult["lineItems"] = [
    {
      type: "base_subscription",
      label: `${input.planName} (${input.slabKey} rooms · ${input.billingCycle})`,
      chargeType: "recurring",
      amountMinor: baseSubscriptionMinor.toString(),
    },
  ];

  for (const addon of input.addons ?? []) {
    const qty = Math.max(1, Math.floor(addon.quantity));
    const lineTotal =
      addon.chargeType === "recurring"
        ? addon.unitPriceMinor * BigInt(months) * BigInt(qty)
        : addon.unitPriceMinor * BigInt(qty);
    if (addon.chargeType === "recurring") {
      recurringAddonsMinor += lineTotal;
    } else {
      oneTimeChargesMinor += lineTotal;
    }
    lineItems.push({
      type: `addon:${addon.code}`,
      label: `${addon.name}${qty > 1 ? ` × ${qty}` : ""}`,
      chargeType: addon.chargeType,
      amountMinor: lineTotal.toString(),
    });
  }

  const usageChargesMinor = input.usageChargesMinor ?? BigInt(0);
  if (usageChargesMinor > BigInt(0)) {
    lineItems.push({
      type: "usage",
      label: "Additional usage charges",
      chargeType: "usage",
      amountMinor: usageChargesMinor.toString(),
    });
  }

  const grossSubtotalMinor =
    baseSubscriptionMinor +
    recurringAddonsMinor +
    oneTimeChargesMinor +
    usageChargesMinor;

  const prorationCreditMinor =
    input.prorationCreditMinor && input.prorationCreditMinor > BigInt(0)
      ? input.prorationCreditMinor > grossSubtotalMinor
        ? grossSubtotalMinor
        : input.prorationCreditMinor
      : BigInt(0);

  if (prorationCreditMinor > BigInt(0)) {
    lineItems.push({
      type: "proration_credit",
      label: "Unused period proration credit",
      chargeType: "discount",
      amountMinor: (-prorationCreditMinor).toString(),
    });
  }

  const subtotalMinor = grossSubtotalMinor - prorationCreditMinor;

  let couponStatus: CouponValidationResult | null = null;
  let couponDiscountMinor = BigInt(0);
  if (input.coupon) {
    couponStatus = validateCouponForOrder({
      coupon: input.coupon,
      planId: input.planId,
      slabKey: input.slabKey,
      billingCycle: input.billingCycle,
      addonCodes: (input.addons ?? []).map((a) => a.code),
      subtotalMinor,
      eligibleBaseMinor: subtotalMinor,
      propertyId: input.propertyId,
      isFirstPurchase: input.isFirstPurchase,
      isRenewal: input.isRenewal,
      customerRedemptions: input.customerRedemptions,
      now: input.now,
    });
    if (couponStatus.valid) {
      couponDiscountMinor = couponStatus.discountMinor;
      if (couponDiscountMinor > BigInt(0)) {
        lineItems.push({
          type: "coupon_discount",
          label: `Coupon ${input.coupon.code}`,
          chargeType: "discount",
          amountMinor: (-couponDiscountMinor).toString(),
        });
      }
    }
  }

  const taxableMinor =
    subtotalMinor > couponDiscountMinor
      ? subtotalMinor - couponDiscountMinor
      : BigInt(0);
  const gstRateBps = input.gstRateBps ?? 1800;
  const taxMinor = mulBpsHalfUp(taxableMinor, gstRateBps);
  const totalPayableMinor = taxableMinor + taxMinor;

  lineItems.push({
    type: "gst",
    label: `GST (${(gstRateBps / 100).toFixed(gstRateBps % 100 === 0 ? 0 : 2)}%)`,
    chargeType: "tax",
    amountMinor: taxMinor.toString(),
  });

  return {
    baseSubscriptionMinor,
    cycleDiscountMinor,
    recurringAddonsMinor,
    oneTimeChargesMinor,
    usageChargesMinor,
    prorationCreditMinor,
    subtotalMinor,
    couponDiscountMinor,
    taxableMinor,
    gstRateBps,
    taxMinor,
    totalPayableMinor,
    currency: "INR",
    couponStatus,
    lineItems,
  };
}

/**
 * Mid-cycle proration calculator (exact integer minor units, no floating point).
 */
export function calculateMidCycleProration(input: {
  oldPeriodAmountMinor: bigint;
  newPeriodAmountMinor: bigint;
  totalDaysInPeriod: number;
  remainingDays: number;
}): {
  unusedOldCreditMinor: bigint;
  newRemainingChargeMinor: bigint;
  netAdjustmentMinor: bigint;
} {
  const total = Math.max(1, Math.floor(input.totalDaysInPeriod));
  const rem = Math.max(0, Math.min(total, Math.floor(input.remainingDays)));
  const unusedOldCreditMinor =
    (input.oldPeriodAmountMinor * BigInt(rem) + BigInt(Math.floor(total / 2))) /
    BigInt(total);
  const newRemainingChargeMinor =
    (input.newPeriodAmountMinor * BigInt(rem) + BigInt(Math.floor(total / 2))) /
    BigInt(total);
  return {
    unusedOldCreditMinor,
    newRemainingChargeMinor,
    netAdjustmentMinor: newRemainingChargeMinor - unusedOldCreditMinor,
  };
}

export function formatInrMinor(amountMinor: bigint | number | string): string {
  const minor =
    typeof amountMinor === "bigint"
      ? amountMinor
      : BigInt(Math.round(Number(amountMinor ?? 0)));
  const rupees = Number(minor) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: minor % BigInt(100) === BigInt(0) ? 0 : 2,
  }).format(rupees);
}
