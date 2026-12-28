import "server-only";
import { z } from "zod";
import { THUNDER_FIELD_MAP, type ThunderFieldKey } from "@/lib/import/fields";
import { isCampaignFinancialTarget, type ColumnMappingTarget } from "@/lib/import/mapper";
import type { Db } from "@/lib/supabase/server";
import { fromDb, ServiceError } from "./errors";

export type ImportContext = "general" | "campaign" | "rate_card";

export type MappingKnowledgeRow = {
  id: string;
  workspace_id: string;
  source_column: string;
  normalized_source_column: string;
  destination_field: string;
  import_context: ImportContext;
  data_type: string;
  mapping_source: "manual" | "ai_confirmed" | "template";
  confirmation_count: number;
  last_used_at: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export function normalizeKnowledgeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[%₹$]/g, (m) => (m === "%" ? " percent " : " "))
    .replace(/[_\-./\\|()[\]{}:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function inferImportContext(headers: string[]): ImportContext {
  const joined = headers.map((h) => h.toLowerCase()).join(" ");
  if (/(campaign|cost to client|client price|payout|deal|invoice|payment status|profit)/.test(joined)) {
    return "campaign";
  }
  if (/(rate card|reel rate|story rate|carousel rate|barter|gst)/.test(joined)) {
    return "rate_card";
  }
  return "general";
}

const SENSITIVE_FINANCIAL_FIELDS = new Set<ThunderFieldKey>([
  "rate_reel",
  "rate_story",
  "rate_carousel",
  "rate_youtube_video",
  "rate_collab",
]);

export function isSensitiveFinancialMapping(sourceColumn: string, destinationField: string): boolean {
  const norm = normalizeKnowledgeHeader(sourceColumn);
  if (/^(cost|fee|payout|budget|price|charges|rate|profit|amount)$/.test(norm)) {
    return true;
  }
  return SENSITIVE_FINANCIAL_FIELDS.has(destinationField as ThunderFieldKey);
}

export async function loadWorkspaceMappingKnowledge(
  db: Db,
  workspaceId: string,
  importContext: ImportContext,
): Promise<{
  customSynonyms: Record<string, ColumnMappingTarget>;
  conflictingHeaders: Set<string>;
}> {
  const { data, error } = await db
    .from("import_mapping_knowledge_thunder")
    .select("normalized_source_column, destination_field, import_context, confirmation_count")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .limit(500);

  if (error) {
    // Graceful fallback if migration has not been applied yet
    if (/schema cache|does not exist|import_mapping_knowledge_thunder/i.test(error.message)) {
      return { customSynonyms: {}, conflictingHeaders: new Set() };
    }
    fromDb(error, "Loading learned column mappings");
  }

  const byNorm = new Map<string, Set<ColumnMappingTarget>>();
  const bestByNorm = new Map<string, { field: ColumnMappingTarget; count: number; exactContext: boolean }>();

  for (const row of (data ?? []) as Array<{
    normalized_source_column: string;
    destination_field: string;
    import_context: ImportContext;
    confirmation_count: number;
  }>) {
    const isValidTarget =
      THUNDER_FIELD_MAP.has(row.destination_field as ThunderFieldKey) ||
      isCampaignFinancialTarget(row.destination_field);
    if (!isValidTarget) continue;
    const field = row.destination_field as ColumnMappingTarget;

    // Never reuse ambiguous financial mappings across different contexts
    const sensitive = isSensitiveFinancialMapping(row.normalized_source_column, String(field));
    if (sensitive && row.import_context !== importContext) continue;
    if (!sensitive && row.import_context !== "general" && row.import_context !== importContext) continue;

    const set = byNorm.get(row.normalized_source_column) ?? new Set<ColumnMappingTarget>();
    set.add(field);
    byNorm.set(row.normalized_source_column, set);

    const exactCtx = row.import_context === importContext;
    const prev = bestByNorm.get(row.normalized_source_column);
    if (
      !prev ||
      (exactCtx && !prev.exactContext) ||
      (exactCtx === prev.exactContext && row.confirmation_count > prev.count)
    ) {
      bestByNorm.set(row.normalized_source_column, {
        field,
        count: row.confirmation_count,
        exactContext: exactCtx,
      });
    }
  }

  const customSynonyms: Record<string, ColumnMappingTarget> = {};
  const conflictingHeaders = new Set<string>();

  for (const [norm, fields] of byNorm.entries()) {
    if (fields.size > 1) {
      conflictingHeaders.add(norm);
    } else {
      const winner = bestByNorm.get(norm);
      if (winner) customSynonyms[norm] = winner.field;
    }
  }

  return { customSynonyms, conflictingHeaders };
}

export const saveKnowledgeEntrySchema = z.object({
  sourceColumn: z.string().trim().min(1).max(120),
  destinationField: z.string().trim().min(1).max(80),
  importContext: z.enum(["general", "campaign", "rate_card"]).default("general"),
  dataType: z.string().trim().max(40).default("text"),
  mappingSource: z.enum(["manual", "ai_confirmed", "template"]).default("manual"),
});

export async function saveMappingKnowledge(
  db: Db,
  workspaceId: string,
  userId: string,
  entries: z.infer<typeof saveKnowledgeEntrySchema>[],
): Promise<{ saved: number }> {
  const valid = entries.filter(
    (e) =>
      THUNDER_FIELD_MAP.has(e.destinationField as ThunderFieldKey) ||
      isCampaignFinancialTarget(e.destinationField),
  );
  if (valid.length === 0) return { saved: 0 };

  let saved = 0;
  const nowIso = new Date().toISOString();

  for (const entry of valid) {
    const norm = normalizeKnowledgeHeader(entry.sourceColumn);
    if (!norm) continue;

    // Never store ambiguous financial mappings under 'general' if context is campaign/rate_card
    const ctx: ImportContext =
      isSensitiveFinancialMapping(entry.sourceColumn, entry.destinationField) && entry.importContext === "general"
        ? "rate_card"
        : entry.importContext;

    const { data: existing, error: selErr } = await db
      .from("import_mapping_knowledge_thunder")
      .select("id, confirmation_count")
      .eq("workspace_id", workspaceId)
      .eq("normalized_source_column", norm)
      .eq("import_context", ctx)
      .eq("destination_field", entry.destinationField)
      .is("deleted_at", null)
      .maybeSingle();

    if (selErr && /schema cache|does not exist|import_mapping_knowledge_thunder/i.test(selErr.message)) {
      return { saved: 0 };
    }
    fromDb(selErr, "Checking learned column mapping");

    if (existing?.id) {
      const { error: updErr } = await db
        .from("import_mapping_knowledge_thunder")
        .update({
          confirmation_count: (existing.confirmation_count ?? 1) + 1,
          mapping_source: entry.mappingSource,
          last_used_at: nowIso,
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("id", existing.id);
      fromDb(updErr, "Updating learned column mapping");
      saved += 1;
    } else {
      const { error: insErr } = await db.from("import_mapping_knowledge_thunder").insert({
        workspace_id: workspaceId,
        source_column: entry.sourceColumn.trim(),
        normalized_source_column: norm,
        destination_field: entry.destinationField,
        import_context: ctx,
        data_type: entry.dataType,
        mapping_source: entry.mappingSource,
        confirmation_count: 1,
        last_used_at: nowIso,
        created_by: userId,
        updated_at: nowIso,
      });
      fromDb(insErr, "Saving learned column mapping");
      saved += 1;
    }
  }

  return { saved };
}

export async function listMappingKnowledge(
  db: Db,
  workspaceId: string,
): Promise<MappingKnowledgeRow[]> {
  const { data, error } = await db
    .from("import_mapping_knowledge_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .order("confirmation_count", { ascending: false })
    .limit(200);

  if (error && /schema cache|does not exist|import_mapping_knowledge_thunder/i.test(error.message)) {
    return [];
  }
  fromDb(error, "Listing learned column mappings");
  return (data ?? []) as MappingKnowledgeRow[];
}

export async function forgetMappingKnowledge(
  db: Db,
  workspaceId: string,
  id: string,
): Promise<void> {
  if (!z.uuid().safeParse(id).success) {
    throw new ServiceError("Invalid mapping knowledge ID.", "validation");
  }
  const { error } = await db
    .from("import_mapping_knowledge_thunder")
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", id);
  fromDb(error, "Removing learned column mapping");
}
