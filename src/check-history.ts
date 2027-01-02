export type Result = { at: number; status: "ok" | "warn" | "fail"; summary: string; suggestion?: string };
export type Check = { requiresApproval?: boolean; id: string; at: number; source: string; interval: number; condition: string;
  failures: number; next: number; history: Result[] };

export function afterCheck(check: Check, result: Result): Check {
  const failures = result.status === "fail" ? check.failures + 1 : 0;
  return { ...check, failures, next: result.at + check.interval * 60000, interval: failures >= 3 ? 0 : check.interval,
    history: [result, ...check.history].slice(0, 20) };
}
