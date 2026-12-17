export function discountAmount(
  subtotalPence: number,
  percent: number,
  fixedPence: number,
) {
  if (
    !Number.isSafeInteger(subtotalPence) ||
    subtotalPence < 0 ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    !Number.isSafeInteger(fixedPence) ||
    fixedPence < 0
  )
    throw new RangeError("Invalid monetary calculation");
  const amount =
    Number(
      (BigInt(subtotalPence) * BigInt(Math.round(percent * 100))) / 10000n,
    ) + fixedPence;
  return Math.min(subtotalPence, amount);
}
export function deliveryAmount(
  subtotalPence: number,
  amountPence: number,
  freeThresholdPence?: number,
) {
  if (
    !Number.isSafeInteger(subtotalPence) ||
    subtotalPence < 0 ||
    !Number.isSafeInteger(amountPence) ||
    amountPence < 0
  )
    throw new RangeError("Invalid delivery calculation");
  return freeThresholdPence !== undefined &&
    freeThresholdPence > 0 &&
    subtotalPence >= freeThresholdPence
    ? 0
    : amountPence;
}

export const netMerchandise = {
  $subtract: [
    {
      $subtract: [
        {
          $ifNull: [
            "$subtotalPence",
            {
              $subtract: [
                "$totalPence",
                { $ifNull: ["$shippingPence", 0] },
              ],
            },
          ],
        },
        { $ifNull: ["$discountPence", 0] },
      ],
    },
    {
      $cond: [
        { $eq: ["$refundVerified", true] },
        { $ifNull: ["$refundPence", 0] },
        0,
      ],
    },
  ],
};
