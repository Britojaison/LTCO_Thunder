"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

type SectionGroups = readonly (readonly string[])[];

function paginate(source: HTMLElement, output: HTMLElement, groups: SectionGroups, fitToSheet: boolean, cover: boolean, footer?: string) {
  const sections = new Map(Array.from(source.querySelectorAll<HTMLElement>("[data-report-section]"))
    .map((section) => [section.dataset.reportSection, section]));
  output.replaceChildren();

  function createSheet(isCover: boolean) {
    const label = `Page ${output.childElementCount + 1}`;
    const sheet = document.createElement("section");
    sheet.className = isCover ? "brand-report-sheet brand-report-sheet-cover" : "brand-report-sheet";
    sheet.setAttribute("aria-label", label);
    const caption = document.createElement("span");
    if (!footer) caption.className = "brand-report-sheet-caption";
    caption.setAttribute("aria-hidden", "true");
    caption.textContent = label;
    const body = document.createElement("div");
    body.className = "brand-report-sheet-body";
    if (footer) {
      const footerBar = document.createElement("footer");
      footerBar.className = "brand-report-sheet-footer";
      const name = document.createElement("span");
      name.className = "brand-report-sheet-footer-name";
      name.textContent = footer;
      footerBar.append(name, caption);
      sheet.append(body, footerBar);
    } else {
      sheet.append(caption, body);
    }
    output.append(sheet);
    return body;
  }

  const fitsSheet = (body: HTMLElement) =>
    body.scrollHeight <= body.clientHeight && body.scrollWidth <= body.clientWidth;

  function fits(body: HTMLElement, block: HTMLElement) {
    body.append(block);
    if (fitsSheet(body)) return true;
    block.remove();
    return false;
  }

  for (const [index, group] of groups.entries()) {
    if (!group.some((id) => sections.has(id))) continue;
    const isCover = cover && index === 0;
    let body = createSheet(isCover);
    const advance = () => { body = createSheet(isCover); };
    const blocks = group.flatMap((id) => {
      const section = sections.get(id);
      return section ? [section.cloneNode(true) as HTMLElement] : [];
    });
    body.append(...blocks);
    if (fitsSheet(body)) continue;
    // Keep the four main sheets when mild scaling is enough. For long
    // campaigns, keep the original type size on continuation sheets.
    const scaleToOneSheet = fitToSheet && ["0.95", "0.90", "0.85"].some((zoom) => {
      blocks.forEach((block) => { block.style.zoom = zoom; });
      return fitsSheet(body);
    });
    if (scaleToOneSheet) continue;
    body.replaceChildren();

    for (const id of group) {
      const original = sections.get(id);
      if (!original) continue;
      if (body.parentElement!.classList.contains("brand-report-sheet-overflow")) advance();
      const block = original.cloneNode(true) as HTMLElement;
      if (fits(body, block)) continue;

      const flow = block.querySelector<HTMLElement>("[data-report-flow]");
      if (!flow?.children.length) {
        if (body.childElementCount) advance();
        if (!fits(body, block)) {
          // Preserve unusually long indivisible content. The print engine can
          // fragment it instead of clipping it at the sheet boundary.
          body.parentElement!.classList.add("brand-report-sheet-overflow");
          body.append(block);
        }
        continue;
      }

      const items = Array.from(flow.children);
      flow.replaceChildren();
      const slice = (start: number, size: number) => {
        const part = block.cloneNode(true) as HTMLElement;
        const container = part.querySelector<HTMLElement>("[data-report-flow]")!;
        container.append(...items.slice(start, start + size).map((item) => item.cloneNode(true)));
        if (container.tagName === "OL" && start) container.setAttribute("start", String(start + 1));
        if (start + size < items.length) part.querySelectorAll("[data-report-final]").forEach((element) => element.remove());
        return part;
      };

      for (let start = 0; start < items.length;) {
        let low = 1;
        let high = items.length - start;
        let count = 0;
        while (low <= high) {
          const size = Math.floor((low + high) / 2);
          const part = slice(start, size);
          if (fits(body, part)) {
            part.remove();
            count = size;
            low = size + 1;
          } else {
            high = size - 1;
          }
        }
        if (!count && body.childElementCount) {
          advance();
          continue;
        }
        if (!count) {
          body.parentElement!.classList.add("brand-report-sheet-overflow");
          count = 1;
        }
        body.append(slice(start, count));
        start += count;
        if (start < items.length) advance();
      }
    }
  }
}

/** Measure and render the same A4 sheets used for printing. The source is
 * React-owned so thumbnail fallbacks and later edits are reflected in the sheets. */
export function ReportSheets({ groups, footer, fitToSheet = true, cover = false, children }: {
  groups: SectionGroups; footer?: string; fitToSheet?: boolean; cover?: boolean; children: ReactNode;
}) {
  const source = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const content = source.current;
    const output = preview.current;
    if (!content || !output) return;
    let frame = 0;
    let active = true;
    const update = () => paginate(content, output, groups, fitToSheet, cover, footer);
    function schedule() {
      if (!active) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    update();
    const observer = new MutationObserver(schedule);
    observer.observe(content, { childList: true, subtree: true, attributes: true, characterData: true });
    document.fonts.ready.then(schedule);
    document.fonts.addEventListener("loadingdone", schedule);
    window.addEventListener("beforeprint", update);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", schedule);
      window.removeEventListener("beforeprint", update);
    };
  }, [children, groups, fitToSheet, cover, footer]);

  return (
    <>
      <div ref={source} aria-hidden="true" inert className="brand-report-source no-print">{children}</div>
      <div className="brand-report-viewport"><div ref={preview} className="brand-report-sheets" /></div>
    </>
  );
}
