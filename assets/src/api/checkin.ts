export type CheckInRules = { enabled: boolean; min_points: number; max_points: number };
export type CheckInStatus = { rules: CheckInRules; points: number; awarded: boolean; reset_in_ms: number };
