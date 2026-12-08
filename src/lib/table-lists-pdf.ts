import { jsPDF } from "jspdf";
import { TABLE_CODE_LEGEND } from "./hall-layout";

export interface TableListGuest { full_name: string; seats: number }

// Builds a printable PDF: one page per table, logo header, bold table name, guest names.
export function buildTableListsPdf(
  tables: { name: string; guests: TableListGuest[] }[],
  logoDataUrl: string | null
): Blob {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  tables.forEach((table, i) => {
    if (i > 0) doc.addPage();
    doc.setFillColor(16, 24, 48);
    doc.rect(0, 0, W, 62, "F");
    if (logoDataUrl) doc.addImage(logoDataUrl, "PNG", W / 2 - 18, 6, 36, 36);
    doc.setTextColor(220, 226, 240);
    doc.setFont("times", "normal");
    doc.setFontSize(11);
    doc.text("TOSIN & PELUMI  ·  12 DECEMBER 2026  ·  #T&P2026", W / 2, 52, { align: "center" });

    doc.setTextColor(16, 16, 24);
    doc.setFont("times", "bold");
    doc.setFontSize(34);
    doc.text(table.name, W / 2, 84, { align: "center" });
    doc.setDrawColor(16, 24, 48);
    doc.setLineWidth(0.6);
    doc.line(60, 90, 150, 90);

    let y = 104;
    doc.setFontSize(16);
    table.guests.forEach((g, n) => {
      if (y > 270) { doc.addPage(); y = 25; }
      doc.setFont("times", "normal");
      doc.setTextColor(16, 16, 24);
      doc.text(`${n + 1}.  ${g.full_name}`, 30, y);
      if (g.seats > 1) {
        doc.setFontSize(11);
        doc.setTextColor(110, 110, 125);
        const extra = g.seats - 1;
        doc.text(`+${extra} guest${extra !== 1 ? "s" : ""}`, 180, y, { align: "right" });
        doc.setFontSize(16);
      }
      doc.setDrawColor(225, 225, 232);
      doc.setLineWidth(0.2);
      doc.line(30, y + 3.5, 180, y + 3.5);
      y += 11;
    });
    const seats = table.guests.reduce((s, g) => s + Math.max(1, g.seats), 0);
    doc.setFontSize(11);
    doc.setTextColor(110, 110, 125);
    doc.text(`${table.guests.length} guest${table.guests.length !== 1 ? "s" : ""}  ·  ${seats} seats`, W / 2, 287, { align: "center" });
  });
  return doc.output("blob");
}

export interface SeatingSummaryTable {
  name: string;
  guests: TableListGuest[];
  /** e.g. "Right Wing"; shown beside the table name. */
  wing?: string | null;
  /** Chairs at the table, for the "7/10" count. */
  capacity?: number;
}

export interface SeatingPlanWing {
  /** e.g. "Right Wing"; printed above the wing when both wings share the page. */
  label: string;
  /** The wing's VIP long table, shown as a band above its round tables. */
  vip?: SeatingSummaryTable | null;
  /** Round tables exactly as on the floor plan: rows from the dance floor down, columns left to right. */
  rows: (SeatingSummaryTable | null)[][];
  /** The cross-aisle on the plan falls after this many rows. */
  aisleAfter?: number;
}

const seatsOf = (t: SeatingSummaryTable) => t.guests.reduce((s, g) => s + Math.max(1, g.seats), 0);

// The seating list laid out like the floor plan, on one A4 page: a single wing in portrait,
// or both wings side by side in landscape (Left Wing on the left, as you face the dance floor).
// Text shrinks until everything fits. Tables not on the plan go in a band at the bottom.
export function buildSeatingPlanPdf(
  wings: SeatingPlanWing[],
  offPlan: SeatingSummaryTable[],
  logoDataUrl: string | null,
  title: string,
  legend: [string, string][] = TABLE_CODE_LEGEND
): Blob {
  const landscape = wings.length > 1;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: landscape ? "landscape" : "portrait" });
  const W = landscape ? 297 : 210;
  const H = landscape ? 210 : 297;
  const left = 12;
  const right = W - 12;
  const top = 48;
  const bottom = H - 11;
  const walkway = 12;
  const colGap = 4;

  doc.setFillColor(16, 24, 48);
  doc.rect(0, 0, W, 30, "F");
  if (logoDataUrl) doc.addImage(logoDataUrl, "PNG", 14, 4, 22, 22);
  doc.setTextColor(255, 255, 255);
  doc.setFont("times", "bold");
  doc.setFontSize(20);
  doc.text(title, W / 2, 15, { align: "center" });
  doc.setTextColor(220, 226, 240);
  doc.setFont("times", "normal");
  doc.setFontSize(10);
  doc.text("TOSIN & PELUMI  ·  12 DECEMBER 2026  ·  #T&P2026", W / 2, 23, { align: "center" });

  // Legend: what the codes in table names stand for.
  doc.setFillColor(240, 242, 248);
  doc.roundedRect(left, 33, right - left, 9, 1.5, 1.5, "F");
  const legendParts = legend.map(([code, meaning]) => ({ code, meaning: ` ${meaning}` }));
  const sep = "     ";
  let legendSize = 9;
  const measureLegend = () => {
    doc.setFontSize(legendSize);
    doc.setFont("helvetica", "bold");
    const codes = legendParts.reduce((w, p) => w + doc.getTextWidth(p.code), 0);
    doc.setFont("helvetica", "normal");
    return codes + legendParts.reduce((w, p) => w + doc.getTextWidth(p.meaning), 0) + doc.getTextWidth(sep) * (legendParts.length - 1);
  };
  while (legendSize > 6 && measureLegend() > right - left - 6) legendSize -= 0.5;
  let lx = W / 2 - measureLegend() / 2;
  doc.setFontSize(legendSize);
  legendParts.forEach((p, i) => {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(16, 24, 48);
    doc.text(p.code, lx, 38.8);
    lx += doc.getTextWidth(p.code);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(90, 90, 105);
    doc.text(p.meaning, lx, 38.8);
    lx += doc.getTextWidth(p.meaning) + (i < legendParts.length - 1 ? doc.getTextWidth(sep) : 0);
  });

  const lineHeight = (size: number) => size * 0.3528 * 1.35;
  const cols = Math.max(1, ...wings.flatMap(w => w.rows.map(r => r.length)));
  const wingWidth = (right - left - walkway * (wings.length - 1)) / wings.length;
  const cellWidth = (wingWidth - colGap * (cols - 1)) / cols;
  // Name line, details line, then guests (spread over `guestCols` columns in a VIP band).
  const blockHeight = (t: SeatingSummaryTable | null, size: number, guestCols = 1) => {
    if (!t) return 0;
    const lines = Math.ceil(t.guests.length / guestCols);
    return lineHeight(size) * (lines ? 2.15 + lines : 2.05) + lineHeight(size) * 0.7;
  };
  const rowHeight = (row: (SeatingSummaryTable | null)[], size: number) => Math.max(0, ...row.map(t => blockHeight(t, size)));
  const offPlanRows: SeatingSummaryTable[][] = [];
  const offCols = landscape ? cols * 2 : cols;
  for (let i = 0; i < offPlan.length; i += offCols) offPlanRows.push(offPlan.slice(i, i + offCols));
  const wingHeight = (w: SeatingPlanWing, size: number) =>
    (landscape ? lineHeight(size) * 1.6 : 0) +
    blockHeight(w.vip ?? null, size, cols) +
    w.rows.reduce((h, r) => h + rowHeight(r, size), 0) +
    (w.aisleAfter ? lineHeight(size) * 0.9 : 0);
  const offPlanHeight = (size: number) =>
    offPlanRows.length ? lineHeight(size) * 1.6 + offPlanRows.reduce((h, r) => h + rowHeight(r, size), 0) : 0;
  let size = 4.5;
  for (let s = 11; s >= 4.5; s -= 0.25) {
    if (Math.max(...wings.map(w => wingHeight(w, s))) + offPlanHeight(s) <= bottom - top) { size = s; break; }
  }
  const lh = lineHeight(size);

  const clip = (text: string, width: number) => {
    if (doc.getTextWidth(text) <= width) return text;
    let cut = text;
    while (cut.length > 1 && doc.getTextWidth(cut + "…") > width) cut = cut.slice(0, -1);
    return cut.trimEnd() + "…";
  };

  // One table: name, a details line (wing if needed, seats taken, seats free), then its guests.
  const drawTable = (t: SeatingSummaryTable, x: number, y: number, width: number, guestCols = 1) => {
    const code = /^(LW|RW)\b/i.test(t.name.trim());
    const free = t.capacity ? t.capacity - seatsOf(t) : 0;
    const meta = [
      code ? null : t.wing,
      t.guests.length === 0
        ? (t.capacity ? `Empty, ${t.capacity} seats free` : "Empty")
        : t.capacity ? `${seatsOf(t)}/${t.capacity} seated` : `${seatsOf(t)} seated`,
      t.guests.length > 0 && free > 0 ? `${free} free` : null,
    ].filter(Boolean).join("  ·  ");
    doc.setFont("times", "bold");
    doc.setFontSize(size * 1.1);
    doc.setTextColor(16, 24, 48);
    doc.text(clip(t.name, width), x, y + lh * 0.9);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size * 0.72);
    if (t.capacity && seatsOf(t) > t.capacity) doc.setTextColor(200, 40, 40);
    else doc.setTextColor(110, 110, 125);
    doc.text(clip(meta, width), x, y + lh * 1.7);
    doc.setDrawColor(16, 24, 48);
    doc.setLineWidth(0.3);
    doc.line(x, y + lh * 1.95, x + width, y + lh * 1.95);
    doc.setFont("times", "normal");
    doc.setFontSize(size);
    doc.setTextColor(16, 16, 24);
    const perCol = Math.ceil(t.guests.length / guestCols);
    const guestWidth = (width - colGap * (guestCols - 1)) / guestCols;
    t.guests.forEach((g, i) => {
      const extra = g.seats > 1 ? `  (+${g.seats - 1})` : "";
      const gx = x + Math.floor(i / perCol) * (guestWidth + colGap);
      doc.text(clip(`${g.full_name}${extra}`, guestWidth), gx, y + lh * (2.15 + (i % perCol) + 0.85));
    });
  };

  const drawRows = (rows: (SeatingSummaryTable | null)[][], x0: number, y0: number, aisleAfter?: number) => {
    let y = y0;
    rows.forEach((row, r) => {
      row.forEach((t, c) => { if (t) drawTable(t, x0 + c * (cellWidth + colGap), y, cellWidth); });
      y += rowHeight(row, size);
      if (aisleAfter && r === aisleAfter - 1) {
        // The cross-aisle between the front and back halves of the wing.
        doc.setDrawColor(200, 204, 215);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1, 1], 0);
        doc.line(x0, y + lh * 0.35, x0 + wingWidth, y + lh * 0.35);
        doc.setLineDashPattern([], 0);
        y += lh * 0.9;
      }
    });
    return y;
  };

  let lowest = top;
  wings.forEach((w, i) => {
    const x0 = left + i * (wingWidth + walkway);
    let y = top;
    if (landscape) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(size * 0.95);
      doc.setTextColor(16, 24, 48);
      doc.text(w.label.toUpperCase(), x0, y + lh * 0.95);
      y += lh * 1.6;
    }
    if (w.vip) {
      drawTable(w.vip, x0, y, wingWidth, cols);
      y += blockHeight(w.vip, size, cols);
    }
    lowest = Math.max(lowest, drawRows(w.rows, x0, y, w.aisleAfter));
  });
  if (landscape) {
    // The walkway between the wings, as on the plan.
    doc.setDrawColor(200, 204, 215);
    doc.setLineWidth(0.3);
    const mid = left + wingWidth + walkway / 2;
    doc.line(mid, top, mid, lowest);
  }
  if (offPlanRows.length) {
    let y = lowest + lh * 0.4;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size * 0.95);
    doc.setTextColor(150, 110, 20);
    doc.text("NOT ON THE FLOOR PLAN", left, y + lh * 0.95);
    y += lh * 1.6;
    const offWidth = (right - left - colGap * (offCols - 1)) / offCols;
    for (const row of offPlanRows) {
      row.forEach((t, c) => drawTable(t, left + c * (offWidth + colGap), y, offWidth));
      y += rowHeight(row, size);
    }
  }

  const tables = [...wings.flatMap(w => [w.vip, ...w.rows.flat()]), ...offPlan].filter((t): t is SeatingSummaryTable => !!t);
  const guestCount = tables.reduce((n, t) => n + t.guests.length, 0);
  const seatCount = tables.reduce((n, t) => n + seatsOf(t), 0);
  const capacity = tables.reduce((n, t) => n + (t.capacity ?? 0), 0);
  const emptyCount = tables.filter(t => t.guests.length === 0).length;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 125);
  doc.text(
    [
      `${tables.length} table${tables.length !== 1 ? "s" : ""}${emptyCount ? ` (${emptyCount} empty)` : ""}`,
      `${guestCount} guests`,
      capacity ? `${seatCount} of ${capacity} seats taken` : `${seatCount} seats`,
    ].join("  ·  "),
    W / 2, H - 5, { align: "center" }
  );
  return doc.output("blob");
}
