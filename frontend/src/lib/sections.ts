/** The ten dashboard sections, in sidebar order. */
export const SECTIONS = ["overview", "live", "map", "forecasting", "historical", "pollution", "weather", "anomalies", "quality", "methodology"] as const;
export type Section = (typeof SECTIONS)[number];
