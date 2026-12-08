import { useEffect, useState } from "react";
import tpLogo from "@/assets/tp-logo.png";
import type { SeatingGuest } from "@/hooks/use-seating-guests";
import { buildSlots, compareTableNames, HallConfig, legendFor, Slot, WING_LABEL } from "./hall-layout";
import { buildSeatingPlanPdf, type SeatingPlanWing, type SeatingSummaryTable } from "./table-lists-pdf";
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

// Downloads the seating list laid out like the floor plan: one wing on a portrait page, or
// both wings side by side on a landscape page. Every plan table is listed, empty ones too;
// seated tables whose names aren't on the plan go in a band at the bottom of the full list.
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
  const tableAt = (slot: Slot): SeatingSummaryTable => ({
    name: slot.label,
    guests: (byTable.get(slot.label.trim().toLowerCase()) ?? []).slice().sort(byName),
    capacity: slot.seats,
  });

  // Each wing's round tables in plan order: rows from the dance floor down, columns left to right.
  const wingOf = (s: "left" | "right"): SeatingPlanWing => {
    const rows: (SeatingSummaryTable | null)[][] = [];
    for (const half of ["top", "bottom"]) {
      for (let r = 0; r < config.rowsPerBlock; r++) {
        rows.push(Array.from({ length: config.tablesPerRow }, (_, c) => {
          const slot = slots.find(x => x.id === `${s}-${half}-${r}-${c}`);
          return slot ? tableAt(slot) : null;
        }));
      }
    }
    const vip = slots.find(x => x.kind === "vip" && x.side === s);
    return { label: WING_LABEL[s], vip: vip ? tableAt(vip) : null, rows, aisleAfter: config.rowsPerBlock };
  };
  const wings = side ? [wingOf(side)] : [wingOf("left"), wingOf("right")];

  const placed = new Set(slots.map(s => s.label.trim().toLowerCase()));
  const offPlan = side ? [] : Array.from(byTable.entries())
    .filter(([key]) => !placed.has(key))
    .map(([, gs]) => ({ name: gs[0].table_assignment!.trim(), guests: gs.slice().sort(byName) }))
    .sort((a, b) => compareTableNames(a.name, b.name));

  const wing = side ? WING_LABEL[side] : null;
  const file = wing ? `tosin-pelumi-seating-list-${wing.toLowerCase().replace(/\s+/g, "-")}.pdf` : "tosin-pelumi-seating-list.pdf";
  const title = wing ? `Seating List · ${wing}` : "Seating List";
  void deliverFile(buildSeatingPlanPdf(wings, offPlan, logo, title, legendFor(side)), file);
}
