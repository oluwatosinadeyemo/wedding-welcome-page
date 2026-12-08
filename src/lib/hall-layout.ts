// Shared floor-plan geometry for the dashboard editor and guests' access cards.
export interface HallConfig {
  tablesPerRow: number;
  rowsPerBlock: number;
  seatsPerTable: number;
  vipSeats: number;
  labels: Record<string, string>;
  // Set once existing table names have been moved onto numbered right-wing tables.
  renumberedAt?: string;
  // Set once the LW/RW table codes have been applied from Table Layout.
  codesAppliedAt?: string;
}

// The entrance arrows and every wing reference across the dashboard use these names.
export const WING_LABEL = { left: "Left Wing", right: "Right Wing" } as const;

export const DEFAULT_HALL_CONFIG: HallConfig = {
  tablesPerRow: 3,
  rowsPerBlock: 4,
  seatsPerTable: 10,
  vipSeats: 10,
  labels: {},
};

// Someone sharing a guest's table, as listed on their table card.
export interface Tablemate {
  full_name: string;
  party_size: number;
}

export const VIEW_W = 1000;
export const VIEW_H = 1250;
export const WALKWAY = { x1: 465, x2: 535, y1: 260, y2: 1075 };

export type Block = "left-top" | "left-bottom" | "right-top" | "right-bottom";
export interface Slot {
  id: string;
  kind: "round" | "vip";
  side: "left" | "right";
  number: number;
  label: string;
  x: number; y: number; // centre
  r: number;            // round radius
  w: number; h: number; // vip box
  seats: number;
  chairs: Chair[];
}

// a = direction (radians) from the table out to the chair, so chairs can be drawn facing the table.
export interface Chair { x: number; y: number; a: number }

export function normaliseConfig(raw: unknown): HallConfig {
  const c = { ...DEFAULT_HALL_CONFIG, ...(raw && typeof raw === "object" ? raw : {}) } as HallConfig;
  const clamp = (n: unknown, lo: number, hi: number, d: number) => {
    const v = Math.round(Number(n));
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  return {
    ...c,
    tablesPerRow: clamp(c.tablesPerRow, 1, 5, 3),
    rowsPerBlock: clamp(c.rowsPerBlock, 1, 6, 4),
    seatsPerTable: clamp(c.seatsPerTable, 2, 14, 10),
    vipSeats: clamp(c.vipSeats, 2, 16, 10),
    labels: c.labels && typeof c.labels === "object" ? c.labels : {},
  };
}

// Numbering starts on the right wing (tables 1–24), then carries on across the left wing (25–48).
const BLOCKS: { block: Block; x0: number; x1: number; y0: number; y1: number; side: "left" | "right" }[] = [
  { block: "right-top", x0: 615, x1: 970, y0: 280, y1: 650, side: "right" },
  { block: "right-bottom", x0: 615, x1: 970, y0: 700, y1: 1070, side: "right" },
  { block: "left-top", x0: 30, x1: 385, y0: 280, y1: 650, side: "left" },
  { block: "left-bottom", x0: 30, x1: 385, y0: 700, y1: 1070, side: "left" },
];

export function buildSlots(config: HallConfig): Slot[] {
  const slots: Slot[] = [];
  let n = 0;
  for (const b of BLOCKS) {
    const cw = (b.x1 - b.x0) / config.tablesPerRow;
    const ch = (b.y1 - b.y0) / config.rowsPerBlock;
    const r = Math.min(cw, ch) * 0.27;
    for (let row = 0; row < config.rowsPerBlock; row++) {
      for (let col = 0; col < config.tablesPerRow; col++) {
        n++;
        const id = `${b.block}-${row}-${col}`;
        const x = b.x0 + cw * (col + 0.5);
        const y = b.y0 + ch * (row + 0.5);
        const orbit = r * 1.42;
        const chairs = Array.from({ length: config.seatsPerTable }, (_, i) => {
          const a = (i / config.seatsPerTable) * Math.PI * 2 - Math.PI / 2;
          return { x: x + Math.cos(a) * orbit, y: y + Math.sin(a) * orbit, a };
        });
        slots.push({ id, kind: "round", side: b.side, number: n, label: config.labels[id] ?? `Table ${n}`, x, y, r, w: 0, h: 0, seats: config.seatsPerTable, chairs });
      }
    }
  }
  // Long VIP tables beside the walkway, every chair on the outer side facing the walkway.
  (["left", "right"] as const).forEach((side, i) => {
    const id = `vip-${side}`;
    const w = 34, h = 420;
    const x = side === "left" ? 428 : 572;
    const y = 290 + h / 2;
    const out = side === "left" ? -1 : 1;
    const chairs: Chair[] = Array.from({ length: config.vipSeats }, (_, k) => ({
      x: x + out * (w / 2 + 13),
      y: y - h / 2 + (h / config.vipSeats) * (k + 0.5),
      a: side === "left" ? Math.PI : 0,
    }));
    slots.push({ id, kind: "vip", side, number: i + 1, label: config.labels[id] ?? `VIP ${i + 1}`, x, y, r: 0, w, h, seats: config.vipSeats, chairs });
  });
  return slots;
}

// The number in a table's name ("Table 7" → 7). Tables keep their name when moved,
// so this, not the spot's original number, is the table number guests see.
export const tableNumber = (slot: Pick<Slot, "label">): number | null => {
  const m = /^table\s+(\d+)$/i.exec(slot.label.trim());
  return m ? Number(m[1]) : null;
};

export const findSlot = (slots: Slot[], tableName: string | null | undefined) =>
  tableName ? slots.find(s => s.label.trim().toLowerCase() === tableName.trim().toLowerCase()) ?? null : null;

// Orders table names the way people number them: "Table 2" before "Table 10", coded
// tables grouped by code in legend order (GF, GM, BF, RW, LW), then anything else A–Z.
export const compareTableNames = (a: string, b: string) => {
  const ca = tableCode(a);
  const cb = tableCode(b);
  if (ca && cb) {
    const rank = (p: string) => {
      const i = TABLE_CODE_LEGEND.findIndex(([code]) => code === p);
      return i === -1 ? (p === "TABLE" ? -1 : TABLE_CODE_LEGEND.length) : i;
    };
    return rank(ca.prefix) - rank(cb.prefix) || ca.prefix.localeCompare(cb.prefix) || ca.num - cb.num;
  }
  if (!!ca !== !!cb) return ca ? -1 : 1;
  return a.localeCompare(b);
};

// One-off move of the tables already in use onto the right wing, in order, as numbered tables.
// Guests stay together; only the table they share is renamed.
export function planRightWingRenumber(existingNames: string[], slots: Slot[]) {
  const right = slots.filter(s => s.kind === "round" && s.side === "right").sort((a, b) => a.number - b.number);
  const names = Array.from(new Set(existingNames.map(n => n.trim()).filter(Boolean))).sort(compareTableNames);
  const moves = names.slice(0, right.length).map((from, i) => ({ from, to: `Table ${right[i].number}` }));
  return { moves, overflow: names.slice(right.length) };
}

// Where a table sits, in words: "Right Wing, row 4". Rows count down from the
// dance floor through both halves of a wing; VIP tables sit beside the walkway.
export function slotPosition(slot: Slot, config: HallConfig): string {
  const wing = WING_LABEL[slot.side];
  if (slot.kind === "vip") return `${wing}, beside the walkway`;
  const [, half, row] = /^(?:left|right)-(top|bottom)-(\d+)-\d+$/.exec(slot.id) ?? [];
  const n = Number(row) + 1 + (half === "bottom" ? config.rowsPerBlock : 0);
  return Number.isFinite(n) ? `${wing}, row ${n}` : wing;
}

// Moves a table (its name tag, and so its guests) to another spot on the plan.
// The table already there takes the moved table's old spot; both keep their names.
export function moveTableLabels(config: HallConfig, slots: Slot[], fromId: string, toId: string) {
  const from = slots.find(s => s.id === fromId);
  const to = slots.find(s => s.id === toId);
  if (!from || !to || from.id === to.id) return config.labels;
  return { ...config.labels, [to.id]: from.label, [from.id]: to.label };
}

// Short codes used in table names; spelled out on the printed seating lists. The order here
// is also the order tables are listed in: right-wing codes first, then left-wing ones.
export const TABLE_CODE_LEGEND: [string, string][] = [
  ["GF", "Groom's Family"],
  ["GM", "Groomsmen"],
  ["BF", "Bride's Friends"],
  ["RW", "Right Wing"],
  ["EF", "Erinfolami Family"],
  ["SF", "Soaga Family"],
  ["LW", "Left Wing"],
];

// Which codes each wing's seating list explains.
const WING_CODES: Record<"left" | "right", string[]> = {
  right: ["GF", "GM", "BF", "RW"],
  left: ["EF", "SF", "LW"],
};

export const legendFor = (side?: "left" | "right") =>
  side ? TABLE_CODE_LEGEND.filter(([code]) => WING_CODES[side].includes(code)) : TABLE_CODE_LEGEND;

export const formatTableCode = (prefix: string, n: number) => `${prefix} - ${String(n).padStart(2, "0")}`;

// Splits a table name into its prefix and number: "Table 7" → TABLE 7, "LW - 01" → LW 1.
export function tableCode(label: string): { prefix: string; num: number } | null {
  const m = /^([A-Za-z]{1,6})\s*-?\s*(\d{1,3})$/.exec(label.trim());
  return m ? { prefix: m[1].toUpperCase(), num: Number(m[2]) } : null;
}

export interface BulkRenameOptions {
  side: "left" | "right";
  prefix: string;
  start: number;
  /** Only rename tables currently called "Table <from>" to "Table <to>"; omit to rename the whole wing. */
  range?: { from: number; to: number };
}

// Works out new names for a wing's round tables: the whole wing in plan order,
// or just a run of "Table N" tables in number order. Flags names already in use.
export function planBulkRename(slots: Slot[], { side, prefix, start, range }: BulkRenameOptions) {
  const wing = slots.filter(s => s.kind === "round" && s.side === side);
  const chosen = range
    ? wing
        .filter(s => { const n = tableNumber(s); return n !== null && n >= range.from && n <= range.to; })
        .sort((a, b) => (tableNumber(a) ?? 0) - (tableNumber(b) ?? 0))
    : wing.sort((a, b) => a.number - b.number);
  const code = prefix.trim().toUpperCase();
  const moves = chosen.map((s, i) => ({ slotId: s.id, from: s.label, to: formatTableCode(code, start + i) }));
  const renamed = new Set(moves.map(m => m.slotId));
  const taken = new Set(slots.filter(s => !renamed.has(s.id)).map(s => s.label.trim().toLowerCase()));
  const conflicts = moves.filter(m => taken.has(m.to.toLowerCase())).map(m => m.to);
  return { moves, conflicts };
}
