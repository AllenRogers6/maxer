export type OfferAnnualizationPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface OfferPriorityInput {
  rating: number | null;
  importance: number;
}

export function calculateAnnualizedBasePay(
  amount: number | null,
  period: OfferAnnualizationPeriod,
  hoursPerWeek: number
): number | null {
  if (amount === null || !Number.isFinite(amount) || amount < 0) return null;
  const safeHours = Number.isFinite(hoursPerWeek) ? Math.max(1, Math.min(100, hoursPerWeek)) : 40;
  const multiplier: Record<OfferAnnualizationPeriod, number> = {
    hour: safeHours * 52,
    day: 5 * 52,
    week: 52,
    month: 12,
    year: 1
  };
  return Math.round(amount * multiplier[period] * 100) / 100;
}

export function calculateOfferPriorityScore(
  ratings: Record<string, OfferPriorityInput>
): { score: number | null; ratedFactors: number } {
  const rated = Object.values(ratings).filter((item) =>
    item && typeof item.rating === 'number' && Number.isInteger(item.rating) &&
    item.rating >= 1 && item.rating <= 5 &&
    Number.isInteger(item.importance) && item.importance >= 1 && item.importance <= 5
  );
  const totalWeight = rated.reduce((sum, item) => sum + item.importance, 0);
  return {
    score: totalWeight
      ? Math.round(rated.reduce((sum, item) => sum + (item.rating ?? 0) * item.importance, 0) / totalWeight * 20)
      : null,
    ratedFactors: rated.length
  };
}
