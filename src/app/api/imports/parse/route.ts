import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { fetchGoogleSheetCsv, isGoogleSheetsApiConfigured } from "@/lib/import/google-sheets";
import { suggestColumnMappings } from "@/lib/import/mapper";
import {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_ROWS,
  parseCsvText,
  parseUploadedBytes,
} from "@/lib/import/parser";
import { extractReelLinksFromText } from "@/lib/import/reel-extractor";
import { listMappingTemplates, requireImportPermission } from "@/lib/services/imports";
import { inferImportContext, loadWorkspaceMappingKnowledge } from "@/lib/services/mapping-knowledge";

export async function POST(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    await requireImportPermission(db, workspace.id, user.id);

    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Please attach a CSV or Excel file." }, { status: 400 });
      }
      const sheetNameRaw = form.get("sheetName");
      const headerRowRaw = form.get("headerRow");
      const sheetName = typeof sheetNameRaw === "string" && sheetNameRaw ? sheetNameRaw : undefined;
      const headerRow =
        typeof headerRowRaw === "string" && headerRowRaw !== "" && !Number.isNaN(Number(headerRowRaw))
          ? Number(headerRowRaw)
          : undefined;

      const bytes = new Uint8Array(await file.arrayBuffer());
      const isTextFile = /\.txt$/i.test(file.name) || file.type === "text/plain";
      if (isTextFile) {
        const text = new TextDecoder().decode(bytes);
        const extractedReels = extractReelLinksFromText(text);
        const parsed =
          extractedReels.length > 0 && !text.includes(",") && !text.includes("\t")
            ? {
                fileType: "text" as const,
                headers: ["Reel URL"],
                rows: extractedReels.slice(0, DEFAULT_MAX_ROWS).map((r) => ({ "Reel URL": r.url })),
                totalRows: extractedReels.length,
                truncated: extractedReels.length > DEFAULT_MAX_ROWS,
                warnings: [],
              }
            : parseCsvText(text, {
                headerRow: typeof headerRow === "number" ? headerRow : undefined,
                maxRows: DEFAULT_MAX_ROWS,
              });
        const importContext = inferImportContext(parsed.headers);
        const [{ customSynonyms, conflictingHeaders }, templates] = await Promise.all([
          loadWorkspaceMappingKnowledge(db, workspace.id, importContext),
          listMappingTemplates(db, workspace.id),
        ]);
        const suggestions = suggestColumnMappings(parsed.headers, parsed.rows, customSynonyms, conflictingHeaders);
        return NextResponse.json({
          sourceType: "text",
          fileName: file.name,
          fileSize: bytes.byteLength,
          parsed,
          suggestions,
          templates,
          limits: { maxBytes: DEFAULT_MAX_FILE_BYTES, maxRows: DEFAULT_MAX_ROWS },
        });
      }

      const parsed = parseUploadedBytes(file.name, bytes, {
        sheetName,
        headerRow,
        maxBytes: DEFAULT_MAX_FILE_BYTES,
        maxRows: DEFAULT_MAX_ROWS,
      });

      const importContext = inferImportContext(parsed.headers);
      const [{ customSynonyms, conflictingHeaders }, templates] = await Promise.all([
        loadWorkspaceMappingKnowledge(db, workspace.id, importContext),
        listMappingTemplates(db, workspace.id),
      ]);
      const suggestions = suggestColumnMappings(parsed.headers, parsed.rows, customSynonyms, conflictingHeaders);
      return NextResponse.json({
        sourceType: parsed.fileType,
        fileName: file.name,
        fileSize: bytes.byteLength,
        parsed,
        suggestions,
        templates,
        limits: { maxBytes: DEFAULT_MAX_FILE_BYTES, maxRows: DEFAULT_MAX_ROWS },
      });
    }

    // JSON body: Google Sheets URL or Pasted Text
    const body = (await request.json().catch(() => ({}))) as {
      googleSheetUrl?: string;
      pastedText?: string;
      headerRow?: number;
    };

    if (body.pastedText && typeof body.pastedText === "string") {
      const extractedReels = extractReelLinksFromText(body.pastedText);
      const parsed =
        extractedReels.length > 0 && !body.pastedText.includes(",") && !body.pastedText.includes("\t")
          ? {
              fileType: "text" as const,
              headers: ["Reel URL"],
              rows: extractedReels.slice(0, DEFAULT_MAX_ROWS).map((r) => ({ "Reel URL": r.url })),
              totalRows: extractedReels.length,
              truncated: extractedReels.length > DEFAULT_MAX_ROWS,
              warnings: [],
            }
          : parseCsvText(body.pastedText, {
              headerRow: typeof body.headerRow === "number" ? body.headerRow : undefined,
              maxRows: DEFAULT_MAX_ROWS,
            });
      const importContext = inferImportContext(parsed.headers);
      const [{ customSynonyms, conflictingHeaders }, templates] = await Promise.all([
        loadWorkspaceMappingKnowledge(db, workspace.id, importContext),
        listMappingTemplates(db, workspace.id),
      ]);
      const suggestions = suggestColumnMappings(parsed.headers, parsed.rows, customSynonyms, conflictingHeaders);
      return NextResponse.json({
        sourceType: "pasted_text",
        fileName: "pasted-reels.txt",
        parsed,
        suggestions,
        templates,
        limits: { maxBytes: DEFAULT_MAX_FILE_BYTES, maxRows: DEFAULT_MAX_ROWS },
      });
    }

    if (!body.googleSheetUrl) {
      return NextResponse.json({ error: "Provide a file upload, pasted text, or a Google Sheets URL." }, { status: 400 });
    }

    const { csvText, ref } = await fetchGoogleSheetCsv(body.googleSheetUrl, DEFAULT_MAX_FILE_BYTES);
    const parsed = parseCsvText(csvText, {
      headerRow: typeof body.headerRow === "number" ? body.headerRow : undefined,
      maxRows: DEFAULT_MAX_ROWS,
    });
    const importContext = inferImportContext(parsed.headers);
    const [{ customSynonyms, conflictingHeaders }, templates] = await Promise.all([
      loadWorkspaceMappingKnowledge(db, workspace.id, importContext),
      listMappingTemplates(db, workspace.id),
    ]);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows, customSynonyms, conflictingHeaders);

    return NextResponse.json({
      sourceType: "google_sheets",
      fileName: `google-sheet-${ref.spreadsheetId.slice(0, 8)}.csv`,
      sourceUrl: body.googleSheetUrl,
      googleApiConfigured: isGoogleSheetsApiConfigured(),
      parsed,
      suggestions,
      templates,
      limits: { maxBytes: DEFAULT_MAX_FILE_BYTES, maxRows: DEFAULT_MAX_ROWS },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
