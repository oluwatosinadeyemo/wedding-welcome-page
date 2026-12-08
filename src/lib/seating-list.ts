import { useEffect, useState } from "react";
import tpLogo from "@/assets/tp-logo.png";
import type { SeatingGuest } from "@/hooks/use-seating-guests";
import { buildSlots, compareTableNames, HallConfig, legendFor, WING_LABEL } from "./hall-layout";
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

// Downloads every table on the floor plan (empty ones too) with its guests as a single
// A4 page, or just one wing's tables (its VIP table included) when a side is given.
// Seated tables whose names aren't on the plan are added to the full list.
export function downloadSeatingList(guests: SeatingGuest[], config: HallConfig, logo: string | null, side?: "left" | "right") {
  const slots = buildSlots(config);
  const byTable = new Map<string, SeatingGuest[]>();
  for (const g of guests) {
    const name = g.table_assignment?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!byTable.has(key)) byTable.set(key, []);
    byTable.get(key)!.push(g);
  }
  const byName = (a: SeatingGuest, b: SeatingGuest) => a.full_name.localeCompare(b.full_name);
  const onPlan = slots
    .filter(s => !side || s.side === side)
    .map(s => ({
      name: s.label,
      guests: (byTable.get(s.label.trim().toLowerCase()) ?? []).slice().sort(byName),
      // A one-wing list already says the wing in its title.
      wing: side ? null : WING_LABEL[s.side],
      capacity: s.seats,
    }));
  const placed = new Set(slots.map(s => s.label.trim().toLowerCase()));
  const offPlan = side ? [] : Array.from(byTable.entries())
    .filter(([key]) => !placed.has(key))
    .map(([, gs]) => ({ name: gs[0].table_assignment!.trim(), guests: gs.slice().sort(byName), wing: "Not on plan" }));
  const tables = [...onPlan, ...offPlan].sort((a, b) => compareTableNames(a.name, b.name));
  const wing = side ? WING_LABEL[side] : null;
  const file = wing ? `tosin-pelumi-seating-list-${wing.toLowerCase().replace(/\s+/g, "-")}.pdf` : "tosin-pelumi-seating-list.pdf";
  void deliverFile(buildSeatingSummaryPdf(tables, logo, wing, legendFor(side)), file);
}
