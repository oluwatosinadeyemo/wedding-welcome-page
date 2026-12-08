import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Search, PanelRightClose, PanelRightOpen, Ticket, ExternalLink, Users, ArrowRight, Pencil, ArrowLeftRight, Move, Replace, Tags } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { buildSlots, DEFAULT_HALL_CONFIG, HallConfig, moveTableLabels, normaliseConfig, planBulkRename, tableCode, tableNumber, planRightWingRenumber, Slot, slotPosition, WING_LABEL } from "@/lib/hall-layout";
import FloorPlanSvg, { readFloorPlanTheme } from "./FloorPlanSvg";
import DownloadPlanButton from "./DownloadPlanButton";
import { downloadSeatingList, useLogoDataUrl } from "@/lib/seating-list";
import { useSeatingGuests, type SeatingGuest } from "@/hooks/use-seating-guests";

type GuestEntry = SeatingGuest;

type View = "all" | "left" | "right" | "vip";

const seatsFor = (g: GuestEntry) => g.seats;
const passLink = (name: string) => `/pass?name=${encodeURIComponent(name)}`;

// Read-only master view of the hall: the same floor plan as the Seating tab, with guests overlaid.
const TableLayout = () => {
  const [config, setConfig] = useState<HallConfig>(DEFAULT_HALL_CONFIG);
  const [layoutLoading, setLayoutLoading] = useState(true);
  // Shared with Seating: declined guests drop out and RSVP changes show up live.
  const { guests, loading: guestsLoading, refresh: fetchGuests } = useSeatingGuests();
  const loading = layoutLoading || guestsLoading;
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const [renumbering, setRenumbering] = useState(false);
  const [editMode, setEditMode] = useState<"rename" | "swap" | "swapNames" | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [swapWithId, setSwapWithId] = useState("");
  const [saving, setSaving] = useState(false);
  // Rename Tables: give a wing's tables coded names such as "LW - 01".
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkSide, setBulkSide] = useState<"left" | "right">("left");
  const [bulkScope, setBulkScope] = useState<"all" | "range">("all");
  const [bulkFrom, setBulkFrom] = useState(13);
  const [bulkTo, setBulkTo] = useState(20);
  const [bulkPrefix, setBulkPrefix] = useState("LW");
  const [bulkStart, setBulkStart] = useState(1);
  // Table being moved: the next tap on the plan picks its new spot.
  const [moving, setMoving] = useState<Slot | null>(null);
  const planRef = useRef<HTMLDivElement>(null);
  const logoDataUrl = useLogoDataUrl();
  const { toast } = useToast();
  const theme = useMemo(() => readFloorPlanTheme(), []);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("hall_layout").select("config").eq("id", "main").maybeSingle();
      if (data?.config) setConfig(normaliseConfig(data.config));
      setLayoutLoading(false);
    })();
  }, []);

  const slots = useMemo(() => buildSlots(config), [config]);

  const tableMap = useMemo(() => {
    const map = new Map<string, GuestEntry[]>();
    for (const g of guests) {
      const key = g.table_assignment?.trim().toLowerCase();
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(g);
    }
    return map;
  }, [guests]);

  const guestsAt = useCallback((s: Slot) => tableMap.get(s.label.trim().toLowerCase()) ?? [], [tableMap]);

  const occupancy = useMemo(() => {
    const o: Record<string, number> = {};
    tableMap.forEach((gs, key) => { o[key] = gs.reduce((n, g) => n + seatsFor(g), 0); });
    return o;
  }, [tableMap]);

  const rounds = slots.filter(s => s.kind === "round");
  const vips = slots.filter(s => s.kind === "vip");
  const roundSeats = rounds.length * config.seatsPerTable;
  const vipSeats = vips.length * config.vipSeats;
  const totalSeats = roundSeats + vipSeats + 2;
  const seatedOnPlan = slots.reduce((n, s) => n + (occupancy[s.label.trim().toLowerCase()] ?? 0), 0);

  const placed = new Set(slots.map(s => s.label.trim().toLowerCase()));
  const unplaced = Array.from(new Set(guests.map(g => g.table_assignment?.trim()).filter((n): n is string => !!n && !placed.has(n.toLowerCase()))));

  // "1–24" while a wing's numbers run unbroken; after tables move between wings, a count instead.
  const wingRange = (side: "left" | "right") => {
    const wing = rounds.filter(s => s.side === side);
    const nums = wing.map(tableNumber).filter((n): n is number => n !== null).sort((a, b) => a - b);
    const unbroken = nums.length === wing.length && nums.length > 0 && nums[nums.length - 1] - nums[0] === nums.length - 1;
    return unbroken ? `${nums[0]}–${nums[nums.length - 1]}` : `${wing.length} tables`;
  };

  // Tables that match the current view and search; everything else is dimmed on the plan.
  const visibleIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return new Set(slots.filter(s => {
      if (view === "left" && s.side !== "left") return false;
      if (view === "right" && s.side !== "right") return false;
      if (view === "vip" && s.kind !== "vip") return false;
      if (!q) return true;
      if (/^\d+$/.test(q)) return tableCode(s.label)?.num === Number(q);
      return s.label.toLowerCase().includes(q) || guestsAt(s).some(g => g.full_name.toLowerCase().includes(q));
    }).map(s => s.id));
  }, [slots, view, query, guestsAt]);

  // While moving, only spots the table can go to stay bright (round tables trade with round, VIP with VIP).
  const dimmedIds = useMemo(
    () => new Set(slots.filter(s => (moving ? s.kind !== moving.kind : !visibleIds.has(s.id))).map(s => s.id)),
    [slots, visibleIds, moving]
  );

  useEffect(() => {
    if (!moving) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoving(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moving]);

  // Jump to the first match when searching so the inspector follows the search.
  useEffect(() => {
    if (!query.trim()) return;
    const first = slots.find(s => visibleIds.has(s.id));
    if (first) { setSelectedId(first.id); setSelectedGuestId(null); }
  }, [query, slots, visibleIds]);

  const selected = slots.find(s => s.id === selectedId) ?? null;
  const seated = useMemo(() => (selected ? guestsAt(selected) : []), [selected, guestsAt]);
  const seatedCount = seated.reduce((n, g) => n + seatsFor(g), 0);

  // Seat numbers run around the table in name order; a party takes consecutive chairs.
  const seatRows = useMemo(() => {
    let next = 1;
    return seated.map(g => {
      const from = next;
      next += seatsFor(g);
      return { guest: g, seat: seatsFor(g) > 1 ? `${from}–${next - 1}` : `${from}` };
    });
  }, [seated]);

  const passGuest = seatRows.find(r => r.guest.id === selectedGuestId) ?? seatRows[0] ?? null;
  const wingName = (s: Slot) => WING_LABEL[s.side];

  // Tables seated before the floor plan existed move onto the right wing once, keeping each group together.
  const renumber = useMemo(
    () => planRightWingRenumber(guests.map(g => g.table_assignment ?? ""), slots),
    [guests, slots]
  );
  const showRenumber = !config.renumberedAt && renumber.moves.length > 0;

  const applyRenumber = async () => {
    setRenumbering(true);
    // Work from guest ids captured now, so a table renamed earlier in the loop is never merged into another.
    const groups = renumber.moves.map(m => ({
      ...m,
      ids: guests.filter(g => g.table_assignment?.trim() === m.from).map(g => g.id),
    }));
    for (const g of groups) {
      if (g.from === g.to || g.ids.length === 0) continue;
      const { error } = await supabase.from("guests").update({ table_assignment: g.to }).in("id", g.ids);
      if (error) {
        setRenumbering(false);
        toast({ title: `Could not move ${g.from}`, description: error.message, variant: "destructive" });
        await fetchGuests();
        return;
      }
    }
    const labels = Object.fromEntries(Object.entries(config.labels).filter(([id]) => id.startsWith("vip-")));
    const next = normaliseConfig({ ...config, labels, renumberedAt: new Date().toISOString() });
    const { error } = await supabase.from("hall_layout").upsert({ id: "main", config: next as any });
    setRenumbering(false);
    if (error) { toast({ title: "Tables moved, but the floor plan didn't save", description: error.message, variant: "destructive" }); }
    else { setConfig(next); toast({ title: `${groups.length} tables moved to the ${WING_LABEL.right}` }); }
    await fetchGuests();
  };

  const saveLayout = async (next: HallConfig) => {
    const { error } = await supabase.from("hall_layout").upsert({ id: "main", config: next as any });
    if (error) throw error;
    setConfig(next);
  };

  // Moves a captured set of guests (by id) to a table name, so two moves never mix groups.
  const moveGuests = async (ids: string[], to: string) => {
    if (ids.length === 0) return;
    const { error } = await supabase.from("guests").update({ table_assignment: to }).in("id", ids);
    if (error) throw error;
  };

  // New name tag for the selected table; its guests follow it.
  const renameTable = async () => {
    if (!selected) return;
    const name = nameInput.trim();
    if (!name || name === selected.label) { setEditMode(null); return; }
    if (slots.some(s => s.id !== selected.id && s.label.trim().toLowerCase() === name.toLowerCase())) {
      toast({ title: "Another table already has that name", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await moveGuests(seated.map(g => g.id), name);
      await saveLayout(normaliseConfig({ ...config, labels: { ...config.labels, [selected.id]: name } }));
      toast({ title: `${selected.label} is now ${name}` });
      setEditMode(null);
    } catch (err: any) {
      toast({ title: "Could not rename the table", description: err.message, variant: "destructive" });
    }
    setSaving(false);
    await fetchGuests();
  };

  // Swaps everyone at the selected table with everyone at another table (either can be empty).
  // Two tables trade names; everyone stays in their chair, so their passes show the other number.
  const bulkPlan = planBulkRename(slots, {
    side: bulkSide,
    prefix: bulkPrefix,
    start: Math.max(1, bulkStart || 1),
    range: bulkScope === "range" ? { from: bulkFrom, to: bulkTo } : undefined,
  });

  const openBulk = (side: "left" | "right") => {
    setBulkSide(side);
    setBulkScope(side === "left" ? "all" : "range");
    setBulkPrefix(side === "left" ? "LW" : "RW");
    setBulkStart(1);
    setBulkOpen(true);
  };

  // Renames tables in one go; each table's guests move with its name. `extra` lets a caller
  // save a flag alongside the new names.
  const renameTables = async (moves: { slotId: string; from: string; to: string }[], extra: Partial<HallConfig> = {}) => {
    setSaving(true);
    try {
      // Capture each table's guests before renaming anything, so groups never mix.
      const groups = moves.map(m => ({ ...m, ids: guestsAt(slots.find(s => s.id === m.slotId)!).map(g => g.id) }));
      for (const g of groups) await moveGuests(g.ids, g.to);
      const labels = { ...config.labels };
      moves.forEach(m => { labels[m.slotId] = m.to; });
      await saveLayout(normaliseConfig({ ...config, ...extra, labels }));
      toast({ title: `${moves.length} table${moves.length !== 1 ? "s" : ""} renamed`, description: "Everyone stays at their table; passes show the new names." });
      return true;
    } catch (err: any) {
      toast({ title: "Could not rename the tables", description: err.message, variant: "destructive" });
      return false;
    } finally {
      setSaving(false);
      await fetchGuests();
    }
  };

  const applyBulkRename = async () => {
    const { moves, conflicts } = bulkPlan;
    if (moves.length === 0 || conflicts.length > 0 || !bulkPrefix.trim()) return;
    if (await renameTables(moves)) setBulkOpen(false);
  };

  // The agreed naming, ready to apply in one click: every Left Wing table becomes
  // LW - 01 to LW - 24, and Right Wing Tables 13 to 20 become RW - 01 to RW - 08.
  const codePlan = useMemo(() => {
    const left = planBulkRename(slots, { side: "left", prefix: "LW", start: 1 });
    const right = planBulkRename(slots, { side: "right", prefix: "RW", start: 1, range: { from: 13, to: 20 } });
    return {
      left: left.moves.filter(m => m.from !== m.to),
      right: right.moves.filter(m => m.from !== m.to),
      conflicts: [...left.conflicts, ...right.conflicts],
    };
  }, [slots]);
  const codeMoves = [...codePlan.left, ...codePlan.right];
  const showCodes = !config.codesAppliedAt && codeMoves.length > 0;
  const applyCodes = () => renameTables(codeMoves, { codesAppliedAt: new Date().toISOString() });

  const swapNames = async () => {
    const other = slots.find(s => s.id === swapWithId);
    if (!selected || !other) return;
    setSaving(true);
    try {
      const here = seated.map(g => g.id);
      const there = guestsAt(other).map(g => g.id);
      await moveGuests(here, other.label);
      await moveGuests(there, selected.label);
      await saveLayout(normaliseConfig({
        ...config,
        labels: { ...config.labels, [selected.id]: other.label, [other.id]: selected.label },
      }));
      toast({ title: `${selected.label} and ${other.label} swapped names`, description: "Everyone stays where they're sitting." });
      setEditMode(null);
    } catch (err: any) {
      toast({ title: "Could not swap the names", description: err.message, variant: "destructive" });
    }
    setSaving(false);
    await fetchGuests();
  };

  const swapTables = async () => {
    const other = slots.find(s => s.id === swapWithId);
    if (!selected || !other) return;
    setSaving(true);
    try {
      const here = seated.map(g => g.id);
      const there = guestsAt(other).map(g => g.id);
      await moveGuests(here, other.label);
      await moveGuests(there, selected.label);
      toast({ title: `Swapped ${selected.label} and ${other.label}` });
      setEditMode(null);
    } catch (err: any) {
      toast({ title: "Could not swap the tables", description: err.message, variant: "destructive" });
    }
    setSaving(false);
    await fetchGuests();
  };

  const startMove = () => {
    if (!selected) return;
    setMoving(selected);
    planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Puts the table being moved at the tapped spot; the table there takes its old spot.
  const placeTable = async (dest: Slot) => {
    const from = moving;
    if (!from) return;
    if (dest.id === from.id) { setMoving(null); return; }
    if (dest.kind !== from.kind) {
      toast({ title: from.kind === "vip" ? "A VIP table can only trade places with the other VIP table" : "Pick a round table's spot", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await saveLayout(normaliseConfig({ ...config, labels: moveTableLabels(config, slots, from.id, dest.id) }));
      toast({ title: `${from.label} moved to ${slotPosition(dest, config)}`, description: `${dest.label} now sits where ${from.label} was.` });
      setSelectedId(dest.id);
      setSelectedGuestId(null);
      setMoving(null);
    } catch (err: any) {
      toast({ title: "Could not move the table", description: err.message, variant: "destructive" });
    }
    setSaving(false);
  };

  if (loading) return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const views: { id: View; label: string }[] = [
    { id: "all", label: `All ${rounds.length} Tables + VIPs` },
    { id: "right", label: `${WING_LABEL.right} (${wingRange("right")})` },
    { id: "left", label: `${WING_LABEL.left} (${wingRange("left")})` },
    { id: "vip", label: "VIP Walkway Only" },
  ];

  return (
    <div className="space-y-4">
      {showCodes && (
        <div className="glass-card p-5 border-primary/30">
          <p className="text-sm text-foreground font-medium">Apply the new table names</p>
          <p className="text-xs text-muted-foreground mt-1">
            One click renames these tables. Everyone stays at their table, and their passes show the new names.
          </p>
          <div className="mt-3 grid md:grid-cols-2 gap-4 text-xs">
            {([["left", codePlan.left], ["right", codePlan.right]] as const).map(([side, moves]) => (
              <div key={side}>
                <p className="font-semibold text-foreground mb-1">{WING_LABEL[side]} · {moves.length} table{moves.length !== 1 ? "s" : ""}</p>
                {moves.length === 0 ? (
                  <p className="text-muted-foreground italic">Nothing to rename.</p>
                ) : (
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 max-h-40 overflow-y-auto pr-1">
                    {moves.map(m => (
                      <li key={m.slotId} className="flex items-center gap-1.5 text-muted-foreground">
                        <span className="truncate">{m.from}</span>
                        <ArrowRight className="w-3 h-3 flex-shrink-0" />
                        <span className={codePlan.conflicts.includes(m.to) ? "text-red-400" : "text-primary"}>{m.to}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          {codePlan.conflicts.length > 0 && (
            <p className="text-xs text-red-400 mt-3">
              Already used by another table: {codePlan.conflicts.join(", ")}. Rename that table first, then apply.
            </p>
          )}
          <Button size="sm" className="mt-4" onClick={applyCodes} disabled={saving || codePlan.conflicts.length > 0}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Apply New Names
          </Button>
        </div>
      )}
      {showRenumber && (
        <div className="glass-card p-5 border-primary/30">
          <p className="text-sm text-foreground font-medium">Move your existing tables onto the {WING_LABEL.right}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Each table becomes a numbered table on the {WING_LABEL.right}. Everyone stays with the people they're already seated with.
          </p>
          <ul className="mt-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 text-xs">
            {renumber.moves.map(m => (
              <li key={m.from} className="flex items-center gap-2 text-muted-foreground">
                <span className="truncate text-foreground">{m.from}</span>
                <ArrowRight className="w-3 h-3 flex-shrink-0" />
                <span className="text-primary">{m.to}</span>
                <span>({guests.filter(g => g.table_assignment?.trim() === m.from).reduce((n, g) => n + seatsFor(g), 0)})</span>
              </li>
            ))}
          </ul>
          {renumber.overflow.length > 0 && (
            <p className="text-xs text-red-400 mt-3">
              The {WING_LABEL.right} only has {renumber.moves.length} tables, so these won't fit: {renumber.overflow.join(", ")}.
            </p>
          )}
          <Button size="sm" className="mt-4" onClick={applyRenumber} disabled={renumbering || renumber.overflow.length > 0}>
            {renumbering && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Apply
          </Button>
        </div>
      )}
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search a table (7, LW - 01), VIP or guest…"
            className="pl-9 bg-background/50"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <DownloadPlanButton
            config={config}
            slots={slots}
            occupancy={occupancy}
            onSeatingList={side => downloadSeatingList(guests, config, logoDataUrl, side)}
          />
          <Button variant="outline" size="sm" className="border-border/50" onClick={() => openBulk("left")}>
            <Tags className="w-4 h-4 mr-1" />Rename Tables
          </Button>
          <Link to="/pass" target="_blank">
            <Button variant="outline" size="sm" className="border-primary/30 text-primary hover:bg-primary/10">
              <Ticket className="w-4 h-4 mr-1" />Digital Pass
            </Button>
          </Link>
          <Button variant="outline" size="sm" className="border-border/50" onClick={() => setShowInspector(v => !v)}>
            {showInspector ? <PanelRightClose className="w-4 h-4 mr-1" /> : <PanelRightOpen className="w-4 h-4 mr-1" />}
            {showInspector ? "Hide Inspector" : "Show Inspector"}
          </Button>
        </div>
      </div>

      {/* Views and capacity */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3 justify-between">
        <div className="flex flex-wrap gap-2">
          {views.map(v => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                view === v.id ? "bg-primary/10 border-primary/40 text-primary" : "border-border/50 text-muted-foreground hover:text-foreground"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span><span className="text-foreground font-medium">{rounds.length}</span> banquet tables · {roundSeats} seats</span>
          <span><span className="text-foreground font-medium">{vips.length}</span> VIP tables · {vipSeats} seats</span>
          <span>Couple · 2</span>
          <span>Total <span className="text-foreground font-medium">{totalSeats}</span></span>
          <span>Seated <span className="text-foreground font-medium">{seatedOnPlan}</span></span>
        </div>
      </div>

      <div className={`grid gap-6 ${showInspector ? "lg:grid-cols-[1fr_320px]" : ""}`}>
        <div className="space-y-3">
          {moving && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm">
              <Move className="w-4 h-4 text-primary flex-shrink-0" />
              <span className="flex-1 min-w-[200px] text-foreground">
                Tap the spot where <strong>{moving.label}</strong> should go. The table there will take its current spot ({slotPosition(moving, config)}).
              </span>
              {saving ? <Loader2 className="w-4 h-4 animate-spin text-primary" /> : (
                <Button variant="outline" size="sm" className="border-border/50 h-8" onClick={() => setMoving(null)}>Cancel</Button>
              )}
            </div>
          )}
          <div ref={planRef} className={`scroll-mt-24 rounded-xl overflow-hidden border w-full ${moving ? "border-primary/50" : "border-border/50"} ${showInspector ? "" : "max-w-4xl mx-auto"}`}>
            <div className="[&>svg]:w-full [&>svg]:h-auto">
              <FloorPlanSvg
                config={config}
                slots={slots}
                colors={theme.colors}
                serif={theme.serif}
                sans={theme.sans}
                occupancy={occupancy}
                highlightId={moving ? moving.id : selectedId}
                dimmedIds={dimmedIds}
                onSelect={s => {
                  if (moving) { if (!saving) void placeTable(s); return; }
                  setSelectedId(s.id); setSelectedGuestId(null); setShowInspector(true);
                }}
              />
            </div>
          </div>
          {unplaced.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Seated at tables not on the floor plan: {unplaced.join(", ")}. Give a table one of these names in Seating › Floor Plan.
            </p>
          )}
        </div>

        {showInspector && (
          <div className="space-y-4">
            {/* Table inspector */}
            <div className="glass-card p-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground mb-3">Table Inspector</p>
              {!selected ? (
                <p className="text-sm text-muted-foreground">Tap a table on the plan, or search for a guest, to see who's sitting there.</p>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xl font-serif text-foreground">{selected.label}</h3>
                      <p className="text-xs text-muted-foreground">
                        {selected.kind === "vip" ? "VIP long table" : "Round table"} · {slotPosition(selected, config)}
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${
                      seatedCount > selected.seats ? "bg-red-500/20 text-red-400" : seatedCount === selected.seats ? "bg-green-500/20 text-green-400" : "bg-muted text-muted-foreground"
                    }`}>
                      {seatedCount}/{selected.seats} seated
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <Button variant="outline" size="sm" className="border-border/50 h-8" onClick={() => { setNameInput(selected.label); setEditMode("rename"); }}>
                      <Pencil className="w-3.5 h-3.5 mr-1" />Rename
                    </Button>
                    <Button variant="outline" size="sm" className="border-border/50 h-8" onClick={() => { setSwapWithId(""); setEditMode("swap"); }}>
                      <ArrowLeftRight className="w-3.5 h-3.5 mr-1" />Swap Guests
                    </Button>
                    <Button variant="outline" size="sm" className="border-border/50 h-8" onClick={() => { setSwapWithId(""); setEditMode("swapNames"); }}>
                      <Replace className="w-3.5 h-3.5 mr-1" />Swap Names
                    </Button>
                    <Button variant="outline" size="sm" className={`h-8 ${moving?.id === selected.id ? "border-primary/50 text-primary" : "border-border/50"}`} onClick={startMove}>
                      <Move className="w-3.5 h-3.5 mr-1" />Move Table
                    </Button>
                  </div>
                  <div className="mt-4">
                    {seatRows.length === 0 ? (
                      <p className="text-sm text-muted-foreground italic">Nobody seated here yet. Assign guests to “{selected.label}” in the Seating tab.</p>
                    ) : (
                      <ul className="divide-y divide-border/30 max-h-72 overflow-y-auto">
                        {seatRows.map(({ guest, seat }) => (
                          <li key={guest.id}>
                            <button
                              onClick={() => setSelectedGuestId(guest.id)}
                              className={`w-full flex items-center gap-3 py-2 text-left text-sm transition-colors ${
                                passGuest?.guest.id === guest.id ? "text-primary" : "text-foreground hover:text-primary"
                              }`}
                            >
                              <span className="w-10 text-xs text-muted-foreground tabular-nums">#{seat}</span>
                              <span className="flex-1 truncate">
                                {guest.full_name}
                                {guest.seats > 1 && <span className="text-muted-foreground"> (+{guest.seats - 1})</span>}
                              </span>
                              {guest.checked_in && <span className="text-[10px] text-green-400">In</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Guest access pass preview */}
            {selected && passGuest && (
              <div className="rounded-2xl p-5 border border-border/50" style={{ background: theme.colors.bg, color: theme.colors.ink }}>
                <div className="flex justify-between text-[10px] uppercase tracking-wider" style={{ color: theme.colors.muted }}>
                  <span>Guest Access Pass</span>
                  <span>#T&amp;P2026</span>
                </div>
                <p className="font-serif text-lg mt-2 leading-tight">{passGuest.guest.full_name}</p>
                <p className="text-xs" style={{ color: theme.colors.muted }}>
                  {passGuest.guest.seats > 1 ? `Party of ${passGuest.guest.seats}` : "Admits one"}
                </p>
                <div className="grid grid-cols-3 text-center mt-4 rounded-lg py-2" style={{ border: `1px solid ${theme.colors.rule}` }}>
                  {[
                    { k: "Wing", v: wingName(selected), c: selected.side === "left" ? theme.colors.red : theme.colors.green },
                    { k: "Table", v: tableNumber(selected) !== null ? String(tableNumber(selected)).padStart(2, "0") : selected.label },
                    { k: "Seat", v: `#${passGuest.seat}` },
                  ].map(x => (
                    <div key={x.k}>
                      <p className="text-[10px] uppercase tracking-wider" style={{ color: theme.colors.muted }}>{x.k}</p>
                      <p className="font-semibold text-sm" style={x.c ? { color: x.c } : undefined}>{x.v}</p>
                    </div>
                  ))}
                </div>
                <a
                  href={passLink(passGuest.guest.full_name)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg py-2"
                  style={{ border: `1px solid ${theme.colors.rule}` }}
                >
                  View Full Pass <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            {/* Legend */}
            <div className="glass-card p-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground mb-3">Legend</p>
              <ul className="space-y-2 text-xs text-muted-foreground">
                {[
                  { c: theme.colors.feature, t: "Green areas: DJ, Couple's Seat, Dance Floor and Band" },
                  { c: theme.colors.table, t: `Tables 1–${rounds.length}: ${config.seatsPerTable} chairs each (${roundSeats} seats)` },
                  { c: theme.colors.vip, t: `VIP long tables beside the walkway: ${config.vipSeats} chairs each (${vipSeats} seats)` },
                  { c: theme.colors.ink, t: "Filled chair: seat taken" },
                  { c: theme.colors.red, t: `Red arrow: ${WING_LABEL.left}, ${wingRange("left").includes("tables") ? wingRange("left") : `tables ${wingRange("left")}`}` },
                  { c: theme.colors.green, t: `Green arrow: ${WING_LABEL.right}, ${wingRange("right").includes("tables") ? wingRange("right") : `tables ${wingRange("right")}`}` },
                ].map(x => (
                  <li key={x.t} className="flex items-start gap-2">
                    <span className="w-3 h-3 rounded-sm mt-0.5 flex-shrink-0" style={{ background: x.c }} />
                    <span>{x.t}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-muted-foreground mt-3 flex items-center gap-1.5">
                <Users className="w-3 h-3" />Table names and chair counts are set in Seating › Floor Plan.
              </p>
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!editMode && !!selected} onOpenChange={o => !o && setEditMode(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-serif">{editMode === "rename" ? `Rename ${selected?.label}` : editMode === "swapNames" ? `Swap the name ${selected?.label}` : `Swap guests at ${selected?.label}`}</DialogTitle>
          </DialogHeader>
          {editMode === "rename" ? (
            <div className="space-y-2">
              <Input value={nameInput} maxLength={40} onChange={e => setNameInput(e.target.value)} onKeyDown={e => e.key === "Enter" && renameTable()} autoFocus />
              <p className="text-xs text-muted-foreground">
                Everyone at this table moves with it, and their table card shows the new name.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Select value={swapWithId} onValueChange={setSwapWithId}>
                <SelectTrigger><SelectValue placeholder="Choose a table" /></SelectTrigger>
                <SelectContent>
                  {slots.filter(s => s.id !== selected?.id).map(s => {
                    const n = guestsAt(s).reduce((t, g) => t + seatsFor(g), 0);
                    return <SelectItem key={s.id} value={s.id}>{s.label} · {WING_LABEL[s.side]} · {n ? `${n} seated` : "empty"}</SelectItem>;
                  })}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {editMode === "swapNames"
                  ? "The two tables trade names and numbers. Nobody moves; their passes show the new table number."
                  : "The two groups trade places. Pick an empty table to move this group there."}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditMode(null)}>Cancel</Button>
            <Button onClick={editMode === "rename" ? renameTable : editMode === "swapNames" ? swapNames : swapTables} disabled={saving || (editMode === "rename" ? !nameInput.trim() : !swapWithId)}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}{editMode === "rename" ? "Save Name" : editMode === "swapNames" ? "Swap Names" : "Swap Guests"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif">Rename Tables</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(["left", "right"] as const).map(side => (
                <Button key={side} variant={bulkSide === side ? "default" : "outline"} size="sm" onClick={() => openBulk(side)}>
                  {WING_LABEL[side]}
                </Button>
              ))}
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input type="radio" className="accent-primary" checked={bulkScope === "all"} onChange={() => setBulkScope("all")} />
                Every table in the {WING_LABEL[bulkSide]}, in plan order
              </label>
              <label className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <input type="radio" className="accent-primary" checked={bulkScope === "range"} onChange={() => setBulkScope("range")} />
                Only Table
                <Input type="number" min={1} value={bulkFrom} onChange={e => { setBulkFrom(Number(e.target.value)); setBulkScope("range"); }} className="w-16 h-8 bg-background/50" />
                to Table
                <Input type="number" min={1} value={bulkTo} onChange={e => { setBulkTo(Number(e.target.value)); setBulkScope("range"); }} className="w-16 h-8 bg-background/50" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-muted-foreground space-y-1">
                <span>Code</span>
                <Input value={bulkPrefix} maxLength={6} onChange={e => setBulkPrefix(e.target.value.replace(/[^A-Za-z]/g, "").toUpperCase())} className="bg-background/50" />
              </label>
              <label className="text-xs text-muted-foreground space-y-1">
                <span>Start numbering at</span>
                <Input type="number" min={1} value={bulkStart} onChange={e => setBulkStart(Number(e.target.value))} className="bg-background/50" />
              </label>
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground mb-1">
                {bulkPlan.moves.length === 0 ? "No tables match" : `${bulkPlan.moves.length} table${bulkPlan.moves.length !== 1 ? "s" : ""} will be renamed`}
              </p>
              <ul className="max-h-56 overflow-y-auto rounded-lg border border-border/50 divide-y divide-border/30 text-xs">
                {bulkPlan.moves.map(m => {
                  const n = guestsAt(slots.find(s => s.id === m.slotId)!).reduce((t, g) => t + seatsFor(g), 0);
                  return (
                    <li key={m.slotId} className="flex items-center gap-2 px-3 py-1.5">
                      <span className="text-muted-foreground w-20 truncate">{m.from}</span>
                      <ArrowRight className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                      <span className={bulkPlan.conflicts.includes(m.to) ? "text-red-400" : "text-primary"}>{m.to}</span>
                      <span className="ml-auto text-muted-foreground">{n ? `${n} seated` : "empty"}</span>
                    </li>
                  );
                })}
              </ul>
              {bulkPlan.conflicts.length > 0 && (
                <p className="text-xs text-red-400 mt-2">Already used by another table: {bulkPlan.conflicts.join(", ")}. Change the code or starting number.</p>
              )}
              <p className="text-xs text-muted-foreground mt-2">Guests stay at their tables; their passes show the new names.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button onClick={applyBulkRename} disabled={saving || bulkPlan.moves.length === 0 || bulkPlan.conflicts.length > 0 || !bulkPrefix.trim()}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Rename {bulkPlan.moves.length || ""} Tables
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TableLayout;
