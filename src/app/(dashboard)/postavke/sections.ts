/**
 * The settings sections, apart from the client component that draws them, so
 * the page can check `?odjeljak=` on the server.
 */
export const SECTION_IDS = [
  "znacajke", "veza", "ai", "trgovina", "instagram",
  "poruke", "prepoznavanje", "artikli", "objave", "asistent",
] as const;

export type Section = (typeof SECTION_IDS)[number];

export function isSettingsSection(value: string): value is Section {
  return (SECTION_IDS as readonly string[]).includes(value);
}
