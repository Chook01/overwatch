/**
 * The parts of GEMA that can be switched off.
 *
 * Nalozi, Novi nalog and Postavke are not here: they are the app. Everything
 * else is a tool a workshop may not use — no Instagram account connected, no
 * shop — and a menu full of pages that only say "not configured" is noise.
 *
 * Switching one off hides it from the menu and replaces its page with a note
 * saying where to switch it back on. Nothing is deleted: settings, saved
 * posts and proposals stay where they are and come back with it.
 *
 * Pure and dependency-free, so the sidebar, the settings form and the tests
 * can all read the same list.
 */

export const FEATURES = [
  { id: "poruke", label: "Poruke", href: "/poruke", description: "Instagram pretinac; iz razgovora nastaje nalog." },
  { id: "trgovina", label: "Web Shop", href: "/trgovina", description: "Preuzimanje narudžbi iz trgovine u naloge." },
  { id: "objave", label: "Objave", href: "/objave", description: "Slike i opisi za Instagram iz fotografija radova." },
  { id: "artikli", label: "Artikli", href: "/artikli", description: "Novi artikl u trgovini iz fotografije i cijene." },
  { id: "galerija", label: "Galerija", href: "/galerija", description: "Sve fotografije s naloga na jednom mjestu." },
  { id: "asistent", label: "Asistent", href: "/asistent", description: "Razgovor s modelom koji čita trgovinu i naloge i predlaže promjene." },
  { id: "kerf", label: "Kerf", href: "/kerf", description: "Natpis u pisanim slovima kao jedan spojeni SVG za rezanje." },
  { id: "prepoznavanje", label: "Prepoznavanje", href: "/prepoznavanje", description: "Čitanje cijene i kupca iz starih opisa naloga." },
  { id: "statistika", label: "Statistika", href: "/statistika", description: "Brojke po statusu, izvoru i razdoblju." },
] as const;

export type FeatureId = (typeof FEATURES)[number]["id"];

export const FEATURE_IDS = FEATURES.map((f) => f.id) as FeatureId[];

export function isFeatureId(value: string): value is FeatureId {
  return (FEATURE_IDS as string[]).includes(value);
}

export function featureLabel(id: FeatureId): string {
  return FEATURES.find((f) => f.id === id)?.label ?? id;
}

/** The feature a menu link belongs to, if it can be switched off at all. */
export function featureForHref(href: string): FeatureId | null {
  return FEATURES.find((f) => f.href === href)?.id ?? null;
}
