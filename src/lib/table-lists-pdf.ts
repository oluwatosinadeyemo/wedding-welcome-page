import { jsPDF } from "jspdf";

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

// Every table and its guests on one A4 page: tables flow down columns, and the
// text shrinks until everything fits.
export function buildSeatingSummaryPdf(tables: SeatingSummaryTable[], logoDataUrl: string | null): Blob {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const left = 12;
  const right = W - 12;
  const top = 44;
  const bottom = 284;
  const gutter = 6;

  doc.setFillColor(16, 24, 48);
  doc.rect(0, 0, W, 30, "F");
  if (logoDataUrl) doc.addImage(logoDataUrl, "PNG", 14, 4, 22, 22);
  doc.setTextColor(255, 255, 255);
  doc.setFont("times", "bold");
  doc.setFontSize(20);
  doc.text("Seating List", W / 2, 15, { align: "center" });
  doc.setTextColor(220, 226, 240);
  doc.setFont("times", "normal");
  doc.setFontSize(10);
  doc.text("TOSIN & PELUMI  ·  12 DECEMBER 2026  ·  #T&P2026", W / 2, 23, { align: "center" });

  const seatsOf = (t: SeatingSummaryTable) => t.guests.reduce((s, g) => s + Math.max(1, g.seats), 0);

  // Largest text size (and fewest columns) at which every table fits.
  const lineHeight = (size: number) => size * 0.3528 * 1.35;
  const blockHeight = (t: SeatingSummaryTable, size: number) => lineHeight(size) * (1.35 + t.guests.length) + lineHeight(size) * 0.7;
  const fits = (size: number, cols: number) => {
    let col = 0;
    let y = top;
    for (const t of tables) {
      const h = blockHeight(t, size);
      if (y + h > bottom && y > top) { col++; y = top; }
      if (col >= cols || y + h > bottom) return false;
      y += h;
    }
    return true;
  };
  let size = 5;
  let cols = 4;
  search: for (let s = 12; s >= 5; s -= 0.5) {
    for (const c of [2, 3, 4]) {
      if (fits(s, c)) { size = s; cols = c; break search; }
    }
  }

  const colWidth = (right - left - gutter * (cols - 1)) / cols;
  const lh = lineHeight(size);
  const clip = (text: string, width: number) => {
    if (doc.getTextWidth(text) <= width) return text;
    let cut = text;
    while (cut.length > 1 && doc.getTextWidth(cut + "…") > width) cut = cut.slice(0, -1);
    return cut.trimEnd() + "…";
  };

  let col = 0;
  let y = top;
  for (const t of tables) {
    const h = blockHeight(t, size);
    if (y + h > bottom && y > top) { col++; y = top; }
    const x = left + col * (colWidth + gutter);

    // Table name, with wing and seat count on the right.
    const meta = [t.wing, t.capacity ? `${seatsOf(t)}/${t.capacity}` : `${seatsOf(t)} seats`].filter(Boolean).join("  ·  ");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size * 0.78);
    // Over-full tables stand out in red.
    if (t.capacity && seatsOf(t) > t.capacity) doc.setTextColor(200, 40, 40);
    else doc.setTextColor(110, 110, 125);
    const metaWidth = doc.getTextWidth(meta);
    doc.text(meta, x + colWidth, y + lh * 0.9, { align: "right" });
    doc.setFont("times", "bold");
    doc.setFontSize(size * 1.1);
    doc.setTextColor(16, 24, 48);
    doc.text(clip(t.name, colWidth - metaWidth - 2), x, y + lh * 0.9);
    doc.setDrawColor(16, 24, 48);
    doc.setLineWidth(0.3);
    doc.line(x, y + lh * 1.15, x + colWidth, y + lh * 1.15);

    doc.setFont("times", "normal");
    doc.setFontSize(size);
    doc.setTextColor(16, 16, 24);
    t.guests.forEach((g, i) => {
      const extra = g.seats > 1 ? `  (+${g.seats - 1})` : "";
      doc.text(clip(`${g.full_name}${extra}`, colWidth), x, y + lh * (1.35 + i + 0.85));
    });
    y += h;
  }

  const guestCount = tables.reduce((n, t) => n + t.guests.length, 0);
  const seatCount = tables.reduce((n, t) => n + seatsOf(t), 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 125);
  doc.text(
    `${tables.length} table${tables.length !== 1 ? "s" : ""}  ·  ${guestCount} guests  ·  ${seatCount} seats`,
    W / 2, 292, { align: "center" }
  );
  return doc.output("blob");
}
