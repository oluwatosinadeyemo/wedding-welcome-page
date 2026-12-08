import { useEffect, useState } from "react";
import tpLogo from "@/assets/tp-logo.png";
import type { SeatingGuest } from "@/hooks/use-seating-guests";
import { buildSlots, compareTableNames, findSlot, HallConfig, WING_LABEL } from "./hall-layout";
import { buildSeatingSummaryPdf } from "./table-lists-pdf";
import { deliverFile } from "./download-file";

// The logo as a data URL, loaded ahead of time so PDFs can be built inside the click
// (phones only allow the download/share while the tap is still being handled).
export function useLogoDataUrl() {
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      // A small copy is plenty for the PDF header and keeps files light.
      const c = document.createElement("canvas");
      c.width = 300;
      c.height = Math.round(300 * (img.naturalHeight / img.naturalWidth));
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      setLogo(c.toDataURL("image/png"));
    };
    img.src = tpLogo;
  }, []);
  return logo;
}

// Downloads every occupied table and its guests as a single A4 page.
export function downloadSeatingList(guests: SeatingGuest[], config: HallConfig, logo: string | null) {
  const slots = buildSlots(config);
  const byTable = new Map<string, SeatingGuest[]>();
  for (const g of guests) {
    const name = g.table_assignment?.trim();
    if (!name) continue;
    if (!byTable.has(name)) byTable.set(name, []);
    byTable.get(name)!.push(g);
  }
  const tables = Array.from(byTable.keys()).sort(compareTableNames).map(name => {
    const slot = findSlot(slots, name);
    return {
      name,
      guests: byTable.get(name)!.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)),
      wing: slot ? WING_LABEL[slot.side] : null,
      capacity: slot?.seats,
    };
  });
  void deliverFile(buildSeatingSummaryPdf(tables, logo), "tosin-pelumi-seating-list.pdf");
}
