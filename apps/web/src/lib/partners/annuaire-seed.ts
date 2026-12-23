import type {
  AnnuaireEntrySeedInput,
  EditorialAnnuaireEntry,
} from "@/lib/partners/annuaire-types";
import { ASSOCIATIONS_ENTRIES } from "./annuaire-seed-associations";
import { ENTREPRISES_ENTRIES } from "./annuaire-seed-entreprises";
import { EVENEMENTS_ENTRIES } from "./annuaire-seed-evenements";
import { SCHOOL_ENTRIES } from "./annuaire-seed-schools";

function validateUniqueIds(entries: AnnuaireEntrySeedInput[]): void {
  const ids = new Set<string>();
  const duplicates: string[] = [];

  for (const entry of entries) {
    if (ids.has(entry.id)) {
      duplicates.push(entry.id);
    }
    ids.add(entry.id);
  }

  if (duplicates.length > 0) {
    throw new Error(
      `Duplicate IDs found in annuaire entries: ${duplicates.join(", ")}`
    );
  }
}

const allEntries: AnnuaireEntrySeedInput[] = [
  ...ASSOCIATIONS_ENTRIES,
  ...ENTREPRISES_ENTRIES,
  ...EVENEMENTS_ENTRIES,
  ...SCHOOL_ENTRIES,
];

validateUniqueIds(allEntries);

function toEditorialAnnuaireEntry(
  entry: AnnuaireEntrySeedInput,
): EditorialAnnuaireEntry {
  // Keep the browser projection public-safe even if a future seed source is
  // widened with an administrative field by mistake.
  const { internalAdminContact: _internalAdminContact, ...publicEntry } = entry as AnnuaireEntrySeedInput & {
    internalAdminContact?: unknown;
  };
  void _internalAdminContact;
  return {
    ...publicEntry,
    engagementTypesSource: "editorial_seed",
    provenance: "editorial_seed",
    verificationStatus: "en_cours",
    qualificationStatus: "contact_non_qualifie",
  };
}

export const INITIAL_ANNUAIRE_ENTRIES: EditorialAnnuaireEntry[] =
  allEntries.map(toEditorialAnnuaireEntry);
