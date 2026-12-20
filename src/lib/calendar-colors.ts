/** Staff-chosen calendar colours. First entry is the default for normal bookings. */
export const CALENDAR_COLORS = [
  "#d9a441",
  "#b45309",
  "#dc2626",
  "#db2777",
  "#9333ea",
  "#4f46e5",
  "#0284c7",
  "#0891b2",
  "#059669",
  "#65a30d",
  "#ca8a04",
  "#ea580c",
  "#be123c",
  "#7c3aed",
  "#0f766e",
] as const;
export const DEFAULT_CALENDAR_COLOR: string = CALENDAR_COLORS[0];

/** Named meanings staff can assign a colour to, shown in the dropdown. */
export const CALENDAR_COLOR_MEANINGS = [
  { color: CALENDAR_COLORS[0], ar: "حجز عادي (افتراضي)", en: "Normal booking (default)" },
  { color: CALENDAR_COLORS[1], ar: "شركات", en: "Companies" },
  { color: CALENDAR_COLORS[2], ar: "مجموعات", en: "Groups" },
  { color: CALENDAR_COLORS[3], ar: "VIP", en: "VIP" },
  { color: CALENDAR_COLORS[4], ar: "حجز مؤقت", en: "Tentative" },
  { color: CALENDAR_COLORS[5], ar: "مناسبة خاصة", en: "Special occasion" },
  { color: CALENDAR_COLORS[6], ar: "عميل راجع", en: "Returning guest" },
  { color: CALENDAR_COLORS[7], ar: "دفع كامل", en: "Paid in full" },
  { color: CALENDAR_COLORS[8], ar: "مستني عربون", en: "Awaiting deposit" },
  { color: CALENDAR_COLORS[9], ar: "حجز طويل", en: "Long stay" },
  { color: CALENDAR_COLORS[10], ar: "لون 11", en: "Colour 11" },
  { color: CALENDAR_COLORS[11], ar: "لون 12", en: "Colour 12" },
  { color: CALENDAR_COLORS[12], ar: "لون 13", en: "Colour 13" },
  { color: CALENDAR_COLORS[13], ar: "لون 14", en: "Colour 14" },
  { color: CALENDAR_COLORS[14], ar: "لون 15", en: "Colour 15" },
] as const;
