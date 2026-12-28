import { describe, expect, it, vi } from "vitest";
import { signedUrls } from "@/lib/services/storage";
import { updateDealInvoiceLink } from "@/lib/services/deals";
import { ServiceError } from "@/lib/services/errors";
import type { Db } from "@/lib/supabase/server";

describe("Deal invoice link service & URL resolution", () => {
  it("passes through external http(s) invoice links in signedUrls while signing storage paths", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [{ path: "ws-1/deals/d-1/invoice-1.pdf", signedUrl: "https://storage.example/signed.pdf" }],
    });
    const db = {
      storage: {
        from: () => ({ createSignedUrls }),
      },
    } as unknown as Db;

    const urls = await signedUrls(db, [
      "https://drive.google.com/file/d/abc123/view",
      "ws-1/deals/d-1/invoice-1.pdf",
      null,
    ]);

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls).toHaveBeenCalledWith(["ws-1/deals/d-1/invoice-1.pdf"], 3600);
    expect(urls["https://drive.google.com/file/d/abc123/view"]).toBe(
      "https://drive.google.com/file/d/abc123/view",
    );
    expect(urls["ws-1/deals/d-1/invoice-1.pdf"]).toBe("https://storage.example/signed.pdf");
  });

  it("validates invoice URLs before saving and supports adding, editing, and removing on deals_thunder", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const eqDeal = vi.fn().mockResolvedValue({ error: null });
    const eqWs = vi.fn(() => ({ eq: eqDeal }));
    const update = vi.fn((payload: Record<string, unknown>) => {
      updates.push(payload);
      return { eq: eqWs };
    });
    const db = {
      from: () => ({ update }),
    } as unknown as Db;

    await expect(updateDealInvoiceLink(db, "ws-1", "deal-1", "not-a-url")).rejects.toThrow(
      ServiceError,
    );
    expect(updates).toHaveLength(0);

    const saved = await updateDealInvoiceLink(
      db,
      "ws-1",
      "deal-1",
      "  https://invoices.example.com/inv-42.pdf  ",
    );
    expect(saved).toBe("https://invoices.example.com/inv-42.pdf");
    expect(updates[0]).toEqual({ invoice_path: "https://invoices.example.com/inv-42.pdf" });

    const cleared = await updateDealInvoiceLink(db, "ws-1", "deal-1", "");
    expect(cleared).toBeNull();
    expect(updates[1]).toEqual({ invoice_path: null });
  });
});
