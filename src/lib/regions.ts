export const LICENSED_REGIONS = {
  NG: { label: "Nigeria", minAge: 18 },
} as const;

export type LicensedCountryCode = keyof typeof LICENSED_REGIONS;

export const COUNTRY_OPTIONS = [
  { code: "NG", label: "Nigeria" },
  { code: "GH", label: "Ghana" },
  { code: "GB", label: "United Kingdom" },
] as const;

export type CountryCode = (typeof COUNTRY_OPTIONS)[number]["code"];

export function isLicensedCountry(code: string): code is LicensedCountryCode {
  return Object.prototype.hasOwnProperty.call(LICENSED_REGIONS, code);
}

const MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

export function parseDateOfBirth(value: string): Date | null {
  const match = value.trim().match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = MONTHS[match[2].toLowerCase()];
  const year = Number(match[3]);
  if (month === undefined || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return null;
  }
  return date;
}

export function ageInYears(born: Date, today = new Date()): number {
  let age = today.getFullYear() - born.getFullYear();
  const monthDelta = today.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < born.getDate())) {
    age -= 1;
  }
  return age;
}
