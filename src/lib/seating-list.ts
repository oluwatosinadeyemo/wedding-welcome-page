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

// Downloads every occupied table and its guests as a single A4 page,
// or just one wing's tables (its VIP table included) when a side is given.
export function downloadSeatingList(guests: SeatingGuest[], config: HallConfig, logo: string | null, side?: "left" | "right") {
  const slots = buildSlots(config);
  const byTable = new Map<string, SeatingGuest[]>();
  for (const g of guests) {
    const name = g.table_assignment?.trim();
    if (!name) continue;
    if (!byTable.has(name)) byTable.set(name, []);
    byTable.get(name)!.push(g);
  }
  const names = Array.from(byTable.keys())
    .filter(name => !side || findSlot(slots, name)?.side === side)
    .sort(compareTableNames);
  const tables = names.map(name => {
    const slot = findSlot(slots, name);
    return {
      name,
      guests: byTable.get(name)!.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)),
      // A one-wing list already says the wing in its title.
      wing: slot && !side ? WING_LABEL[slot.side] : null,
      capacity: slot?.seats,
    };
  });
  const wing = side ? WING_LABEL[side] : null;
  const file = wing ? `tosin-pelumi-seating-list-${wing.toLowerCase().replace(/\s+/g, "-")}.pdf` : "tosin-pelumi-seating-list.pdf";
  void deliverFile(buildSeatingSummaryPdf(tables, logo, wing), file);
}
