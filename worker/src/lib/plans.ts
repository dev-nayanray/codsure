// Plan limits by registered COD orders per calendar month (UTC).
export const PLANS = {
  free: { name: 'Free', monthlyOrders: 50, priceUsd: 0 },
  starter: { name: 'Starter', monthlyOrders: 500, priceUsd: 9 },
  growth: { name: 'Growth', monthlyOrders: 5000, priceUsd: 29 },
  pro: { name: 'Pro', monthlyOrders: Infinity, priceUsd: 59 },
} as const;

export type PlanId = keyof typeof PLANS;

export function planLimit(plan: string): number {
  return (PLANS as Record<string, { monthlyOrders: number }>)[plan]?.monthlyOrders ?? PLANS.free.monthlyOrders;
}

export function monthStart(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
