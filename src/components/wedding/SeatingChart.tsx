import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Users, MapPin, Loader2, X, Pencil, Check, Download, Search, LayoutGrid, Printer, Map as MapIcon, UserPlus, Crown,
} from "lucide-react";
import { buildSlots, compareTableNames, findSlot } from "@/lib/hall-layout";
import { useHallLayout } from "@/hooks/use-hall-layout";
import { canonicalTableName, renameTable, tableKey } from "@/lib/table-names";
import { useSeatingGuests, type SeatingGuest } from "@/hooks/use-seating-guests";
import { buildTableListsPdf } from "@/lib/table-lists-pdf";
import { deliverFile } from "@/lib/download-file";
import { downloadSeatingList, useLogoDataUrl } from "@/lib/seating-list";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import FloorPlanEditor from "./FloorPlanEditor";


type GuestEntry = SeatingGuest;

const SideBadge = ({ side }: { side: string | null }) => {
  if (!side) return null;
  const lower = side.toLowerCase();
  const style = lower.includes("bride")
    ? { background: "rgba(250,204,21,0.15)", color: "#fcd34d", border: "1px solid rgba(250,204,21,0.3)" }
    : lower.includes("groom")
    ? { background: "rgba(59,130,246,0.15)", color: "#93c5fd", border: "1px solid rgba(59,130,246,0.3)" }
    : { background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.5)", border: "1px solid rgba(255,255,255,0.1)" };
  return (
    <span style={{ ...style, fontSize: 9, padding: "2px 7px", borderRadius: 9999, fontWeight: 600, flexShrink: 0 }}>
      {side}
    </span>
  );
};

// ─── CapacityBar ─────────────────────────────────────────────────────────────
const CapacityBar = ({ seats, capacity }: { seats: number; capacity: number }) => {
  const pct = Math.min(100, (seats / capacity) * 100);
  const isOver = seats > capacity;
  const isFull = seats === capacity;
  const barColor = isOver ? "bg-destructive" : seats >= capacity * 0.8 ? "bg-yellow-500" : "bg-primary";
  return (
    <div className="mt-2 mb-3">
      <div className="flex items-center justify-between text-xs mb-1">
        <span className={isOver ? "text-destructive font-medium" : isFull ? "text-yellow-500 font-medium" : "text-muted-foreground"}>
          {seats} / {capacity} seats{isOver ? " · over capacity" : isFull ? " · full" : ""}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

// ─── SeatingChart ─────────────────────────────────────────────────────────────
const SeatingChart = () => {
  // Shared with Table Layout: declined guests drop out and RSVP changes show up live.
  const { guests, setGuests, loading, refresh: fetchGuests } = useSeatingGuests();
  const [viewMode, setViewMode] = useState<"list" | "plan">("list");
  const [selectedGuest, setSelectedGuest] = useState<GuestEntry | null>(null);
  const [assignInput, setAssignInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [renamingTable, setRenamingTable] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [selectedUnassigned, setSelectedUnassigned] = useState<Set<string>>(new Set());
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkAssignInput, setBulkAssignInput] = useState("");
  const { toast } = useToast();
  const [printTables, setPrintTables] = useState<string[] | null>(null);
  // Table names, chair counts and VIP tables come from the floor plan, shared live with
  // Floor Plan and Table Layout, so a table named on the plan appears here and vice versa.
  const { config: hall } = useHallLayout();
  const slots = useMemo(() => buildSlots(hall), [hall]);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [addSearch, setAddSearch] = useState("");
  const [addSelected, setAddSelected] = useState<Set<string>>(new Set());


  const logoDataUrl = useLogoDataUrl();

  // Generate the PDF synchronously inside the click so phones keep the download/share permission.
  useEffect(() => {
    if (!printTables) return;
    const blob = buildTableListsPdf(
      printTables.map(name => ({ name, guests: guestsAtTable(name) })),
      logoDataUrl
    );
    setPrintTables(null);
    const file = printTables.length === 1 ? `table-list-${printTables[0].replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.pdf` : "tosin-pelumi-table-lists.pdf";
    void deliverFile(blob, file);
  }, [printTables]); // eslint-disable-line react-hooks/exhaustive-deps



  // Guests grouped under each table's name, matched like every other screen (ignoring
  // capitals and stray spaces) and spelled as on the floor plan when the table is there.
  const planNameByKey = useMemo(() => new Map(slots.map(s => [tableKey(s.label), s.label])), [slots]);
  const tableMap = useMemo(() => {
    const map = new Map<string, GuestEntry[]>();
    const nameByKey = new Map(planNameByKey);
    for (const g of guests) {
      const key = tableKey(g.table_assignment);
      if (!key) continue;
      if (!nameByKey.has(key)) nameByKey.set(key, g.table_assignment!.trim());
      const name = nameByKey.get(key)!;
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(g);
    }
    return map;
  }, [guests, planNameByKey]);
  const guestsAtTable = (name: string) => tableMap.get(name) ?? [];
  const onPlan = (name: string) => planNameByKey.has(tableKey(name));

  const unassigned = useMemo(() => guests.filter((g) => !g.table_assignment), [guests]);

  // Every table: all floor plan tables (empty ones too) plus any name only guests use.
  const allTableNames = useMemo(
    () => Array.from(new Set([...slots.map(s => s.label), ...tableMap.keys()])).sort(compareTableNames),
    [slots, tableMap]
  );
  const occupiedTableNames = useMemo(() => allTableNames.filter(n => guestsAtTable(n).length > 0), [allTableNames, tableMap]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalSeats = (gs: GuestEntry[]) => gs.reduce((s, g) => s + g.seats, 0);
  const searchLower = globalSearch.toLowerCase();
  const filteredTableNames = allTableNames.filter(name =>
    (!hideEmpty || guestsAtTable(name).length > 0) &&
    (!globalSearch || name.toLowerCase().includes(searchLower) || guestsAtTable(name).some(g => g.full_name.toLowerCase().includes(searchLower)))
  );
  const getVisibleGuests = (gs: GuestEntry[]) =>
    globalSearch ? gs.filter((g) => g.full_name.toLowerCase().includes(searchLower)) : gs;

  const filteredUnassigned = globalSearch
    ? unassigned.filter((g) => g.full_name.toLowerCase().includes(searchLower))
    : unassigned;

  const brideCount = useMemo(
    () => guests.filter((g) => g.side?.toLowerCase().includes("bride")).length,
    [guests]
  );
  const groomCount = useMemo(
    () => guests.filter((g) => g.side?.toLowerCase().includes("groom")).length,
    [guests]
  );

  const openAssign = (guest: GuestEntry) => {
    setSelectedGuest(guest);
    setAssignInput(guest.table_assignment || "");
  };

  const handleAssign = async (tableValue?: string | null) => {
    if (!selectedGuest) return;
    setIsSaving(true);
    // Typed names take the floor plan's spelling when they match a plan table.
    const typed = tableValue !== undefined ? tableValue : assignInput.trim() || null;
    const newTable = typed ? canonicalTableName(typed, hall) : null;
    try {
      const { error } = await (supabase.from("guests" as any) as any)
        .update({ table_assignment: newTable }).eq("id", selectedGuest.id);
      if (error) throw error;
      setGuests(prev => prev.map(g => g.id === selectedGuest.id ? { ...g, table_assignment: newTable } : g));
      toast({ title: newTable ? `Assigned to ${newTable}` : "Removed from table" });
      setSelectedGuest(null);
    } catch (err: any) {
      toast({ title: "Failed to save", description: err.message, variant: "destructive" });
    } finally { setIsSaving(false); }
  };

  const handleRemoveInline = async (guest: GuestEntry) => {
    try {
      await (supabase.from("guests" as any) as any).update({ table_assignment: null }).eq("id", guest.id);
      setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, table_assignment: null } : g));
    } catch (err: any) {
      toast({ title: "Failed", description: err.message, variant: "destructive" });
    }
  };

  // Renames the table everywhere: its guests and, if it's on the floor plan, its name tag.
  const handleRenameTable = async () => {
    const newName = renameInput.trim();
    if (!renamingTable || !newName || newName === renamingTable) { setRenamingTable(null); return; }
    // Renaming onto another existing table would quietly merge two groups.
    const other = allTableNames.find(n => n !== renamingTable && tableKey(n) === tableKey(newName));
    if (other) {
      toast({ title: `${other} already exists`, description: "Use Add guests to move people between tables.", variant: "destructive" });
      return;
    }
    try {
      await renameTable(hall, guests, renamingTable, newName);
      setGuests(prev => prev.map(g => tableKey(g.table_assignment) === tableKey(renamingTable) ? { ...g, table_assignment: newName } : g));
      toast({ title: `Renamed to "${newName}"`, description: onPlan(renamingTable) ? "Updated on the floor plan too." : undefined });
    } catch (err: any) {
      toast({ title: "Failed to rename", description: err.message, variant: "destructive" });
    }
    setRenamingTable(null);
  };

  const toggleSelectGuest = (id: string) => {
    setSelectedUnassigned(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkAssign = async () => {
    const tableName = canonicalTableName(bulkAssignInput, hall);
    if (!tableName) return;
    setIsSaving(true);
    try {
      const ids = Array.from(selectedUnassigned);
      const { error } = await (supabase.from("guests" as any) as any)
        .update({ table_assignment: tableName }).in("id", ids);
      if (error) throw error;
      setGuests(prev => prev.map(g => selectedUnassigned.has(g.id) ? { ...g, table_assignment: tableName } : g));
      toast({ title: `${ids.length} guest${ids.length !== 1 ? "s" : ""} assigned to ${tableName}` });
      setSelectedUnassigned(new Set());
      setBulkAssignOpen(false);
      setBulkAssignInput("");
    } catch (err: any) {
      toast({ title: "Failed", description: err.message, variant: "destructive" });
    } finally { setIsSaving(false); }
  };

  const handleExportCSV = () => {
    const rows = [["Name", "Table", "Seats", "Side", "Checked In"]];
    const sorted = [...guests].sort((a, b) =>
      (a.table_assignment ?? "").localeCompare(b.table_assignment ?? "")
    );
    for (const g of sorted) {
      rows.push([
        g.full_name,
        g.table_assignment || "Unassigned",
        String(g.seats),
        g.side || "",
        g.checked_in ? "Yes" : "No",
      ]);
    }
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "seating-chart.csv"; a.click();
    URL.revokeObjectURL(url);
  };


  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 text-primary animate-spin" /></div>;
  }
  if (guests.length === 0) {
    return <div className="text-center py-16 text-muted-foreground">No guests found. Add guests via invite codes first.</div>;
  }

  const showUnassignedPool = unassigned.length > 0 && (!globalSearch || filteredUnassigned.length > 0);
  const noResults = globalSearch && filteredTableNames.length === 0 && filteredUnassigned.length === 0;

  // Cards follow the same order as the plan's seating list; chairs come from the plan.
  const slotOf = (name: string) => findSlot(slots, name);
  const isVip = (name: string) => slotOf(name)?.kind === "vip";
  const capacityOf = (name: string) => slotOf(name)?.seats ?? hall.seatsPerTable;
  const listTableNames = filteredTableNames;

  const openAddGuests = (tableName: string) => {
    setAddingTo(tableName);
    setAddSearch("");
    setAddSelected(new Set());
  };

  // Everyone not already at this table, unassigned guests first.
  const addQuery = addSearch.trim().toLowerCase();
  const addCandidates = !addingTo ? [] : guests
    .filter(g => g.table_assignment !== addingTo && (!addQuery || g.full_name.toLowerCase().includes(addQuery)))
    .sort((a, b) => Number(!!a.table_assignment) - Number(!!b.table_assignment) || a.full_name.localeCompare(b.full_name));

  const handleAddGuests = async () => {
    if (!addingTo || addSelected.size === 0) return;
    setIsSaving(true);
    const ids = Array.from(addSelected);
    try {
      const { error } = await (supabase.from("guests" as any) as any).update({ table_assignment: addingTo }).in("id", ids);
      if (error) throw error;
      setGuests(prev => prev.map(g => addSelected.has(g.id) ? { ...g, table_assignment: addingTo } : g));
      toast({ title: `Added ${ids.length} guest${ids.length !== 1 ? "s" : ""} to ${addingTo}` });
      setAddingTo(null);
    } catch (err: any) {
      toast({ title: "Failed to add guests", description: err.message, variant: "destructive" });
    } finally { setIsSaving(false); }
  };

  const renameInlineUI = (tableName: string) =>
    renamingTable === tableName ? (
      <div className="flex items-center gap-1.5 flex-1 min-w-0">
        <Input
          value={renameInput}
          onChange={(e) => setRenameInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleRenameTable();
            if (e.key === "Escape") setRenamingTable(null);
          }}
          className="h-7 text-sm bg-background/50 border-border/50 rounded-lg px-2"
          autoFocus
        />
        <button onClick={handleRenameTable} className="text-primary hover:text-primary/80 flex-shrink-0" aria-label="Confirm rename">
          <Check className="w-4 h-4" />
        </button>
        <button onClick={() => setRenamingTable(null)} className="text-muted-foreground hover:text-foreground flex-shrink-0" aria-label="Cancel rename">
          <X className="w-4 h-4" />
        </button>
      </div>
    ) : null;

  return (
    <div>
      {/* Summary bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-primary" />
          {allTableNames.length} table{allTableNames.length !== 1 ? "s" : ""}
        </span>
        <span className="flex items-center gap-1.5">
          <Users className="w-4 h-4 text-primary" />
          {guests.length - unassigned.length} / {guests.length} guests assigned
        </span>
        {brideCount > 0 && <span className="text-purple-400 font-medium">{brideCount} bride's side</span>}
        {groomCount > 0 && <span className="text-blue-400 font-medium">{groomCount} groom's side</span>}
        {unassigned.length > 0 && <span className="text-yellow-500 font-medium">{unassigned.length} unassigned</span>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              disabled={allTableNames.length === 0}
              className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors border border-border/50 rounded-lg px-3 py-1.5 disabled:opacity-40"
            >
              <Printer className="w-3.5 h-3.5" />
              Download Table Lists (PDF)
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => downloadSeatingList(guests, hall, logoDataUrl)}>All tables on one page</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => downloadSeatingList(guests, hall, logoDataUrl, "right")}>Right Wing only, one page</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => downloadSeatingList(guests, hall, logoDataUrl, "left")}>Left Wing only, one page</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPrintTables(occupiedTableNames)}>One page per table</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          onClick={handleExportCSV}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors border border-border/50 rounded-lg px-3 py-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      {/* Controls row: search + view toggle */}
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder="Search all guests..."
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            className="pl-9 pr-9 bg-background/50 border-border/50 rounded-xl"
          />
          {globalSearch && (
            <button
              onClick={() => setGlobalSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {viewMode === "list" && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground whitespace-nowrap cursor-pointer">
            <input type="checkbox" className="accent-primary" checked={hideEmpty} onChange={e => setHideEmpty(e.target.checked)} />
            Hide empty tables
          </label>
        )}

        {/* View toggle */}
        <div className="flex items-center rounded-lg border border-border/50 overflow-hidden">
          <button
            onClick={() => setViewMode("list")}
            aria-label="List view"
            className={`px-3 py-2 flex items-center gap-1.5 text-xs transition-colors ${
              viewMode === "list"
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            List
          </button>
          <button
            onClick={() => setViewMode("plan")}
            aria-label="Floor plan view"
            className={`px-3 py-2 flex items-center gap-1.5 text-xs transition-colors border-l border-border/50 ${
              viewMode === "plan"
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Floor Plan
          </button>
        </div>
      </div>

      {/* Bulk assign bar */}
      {selectedUnassigned.size > 0 && (
        <div className="flex items-center gap-3 mb-4 px-4 py-3 rounded-xl bg-primary/10 border border-primary/20">
          <span className="text-sm text-foreground font-medium">
            {selectedUnassigned.size} guest{selectedUnassigned.size !== 1 ? "s" : ""} selected
          </span>
          <Button size="sm" onClick={() => setBulkAssignOpen(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground ml-auto">
            Assign to table
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectedUnassigned(new Set())} className="text-muted-foreground">
            Clear
          </Button>
        </div>
      )}

      {/* ── LIST VIEW ── */}
      {viewMode === "list" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
          {listTableNames.map((tableName) => {
            const tableGuests = guestsAtTable(tableName);
            const vip = isVip(tableName);
            const visibleGuests = getVisibleGuests(tableGuests);
            const seats = totalSeats(tableGuests);
            const isRenaming = renamingTable === tableName;

            return (
              <div key={tableName} className={`glass-card p-4 group ${vip ? "border-primary/30" : ""}`}>
                <div className="flex items-center justify-between mb-1 gap-2">
                  {isRenaming ? (
                    renameInlineUI(tableName)
                  ) : (
                    <div className="flex items-center gap-1.5 min-w-0">
                      {vip && <Crown className="w-3.5 h-3.5 text-primary flex-shrink-0" aria-label="VIP table" />}
                      <h3 className="font-serif text-base text-foreground truncate">{tableName}</h3>
                      {!onPlan(tableName) && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-yellow-500/15 text-yellow-400 flex-shrink-0" title="Give a table on the floor plan this name (Table Layout › Rename) to place it">
                          Not on floor plan
                        </span>
                      )}
                      <button
                        onClick={() => { setRenamingTable(tableName); setRenameInput(tableName); }}
                        className="text-muted-foreground/0 group-hover:text-muted-foreground/50 hover:!text-muted-foreground flex-shrink-0 transition-colors"
                        aria-label={`Rename ${tableName}`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => setPrintTables([tableName])}
                        className="text-muted-foreground/50 hover:text-foreground flex-shrink-0 transition-colors"
                        aria-label={`Print the ${tableName} list`}
                        title={`Print the ${tableName} list`}
                      >
                        <Printer className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <span className="text-xs text-muted-foreground flex-shrink-0">
                    {tableGuests.length} guest{tableGuests.length !== 1 ? "s" : ""}
                  </span>
                </div>

                <CapacityBar seats={seats} capacity={capacityOf(tableName)} />

                <div className="space-y-1.5">
                  {visibleGuests.map((g) => (
                    <div key={g.id} className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg bg-background/40 group/row">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm text-foreground truncate">{g.full_name}</p>
                          <SideBadge side={g.side} />
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {g.seats > 1 ? `Party of ${g.seats}` : "1 seat"}
                          {g.checked_in ? " · ✓ checked in" : ""}
                        </p>
                      </div>
                      <div className="flex gap-1.5 flex-shrink-0 opacity-0 group-hover/row:opacity-100 transition-opacity">
                        <button onClick={() => openAssign(g)} className="text-xs text-primary hover:underline">Move</button>
                        <button onClick={() => handleRemoveInline(g)} className="text-destructive hover:text-destructive/70" aria-label="Remove from table">
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {globalSearch && tableGuests.length > 0 && visibleGuests.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-1 italic">No match in this table</p>
                  )}
                  {tableGuests.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-2 italic">Nobody seated here yet</p>
                  )}
                </div>
                <button
                  onClick={() => openAddGuests(tableName)}
                  className="mt-3 w-full flex items-center justify-center gap-1.5 text-xs py-1.5 rounded-lg border border-dashed border-border/60 text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />Add guests
                </button>
              </div>
            );
          })}

          {/* Unassigned pool — list view */}
          {showUnassignedPool && <UnassignedPool
            unassigned={unassigned}
            filteredUnassigned={filteredUnassigned}
            globalSearch={globalSearch}
            selectedUnassigned={selectedUnassigned}
            toggleSelectGuest={toggleSelectGuest}
            openAssign={openAssign}
          />}

          {noResults && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              No guests found for &ldquo;{globalSearch}&rdquo;
            </div>
          )}
        </div>
      )}

      {viewMode === "plan" && (
        <FloorPlanEditor guests={guests} onGuestsChanged={fetchGuests} />
      )}


      {/* Single assign dialog */}
      <Dialog open={!!selectedGuest} onOpenChange={() => setSelectedGuest(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Assign Table</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">
              Assigning{" "}
              <span className="text-foreground font-medium">{selectedGuest?.full_name}</span>
              {selectedGuest && selectedGuest.seats > 1 ? ` (party of ${selectedGuest.seats})` : ""}
            </p>
            <div>
              <Input
                placeholder="Table name or number (e.g. Table 1)"
                value={assignInput}
                onChange={(e) => setAssignInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && assignInput.trim()) handleAssign(); }}
                className="bg-background/50 border-border/50 rounded-xl"
                autoFocus
              />
              {allTableNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-3 max-h-36 overflow-y-auto pr-1">
                  {allTableNames.map(t => (
                    <button key={t} onClick={() => setAssignInput(t)}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${assignInput === t ? "bg-primary/10 border-primary/40 text-primary" : "border-border/50 text-muted-foreground hover:border-primary/30"}`}
                    >{t}</button>
                  ))}
                </div>
              )}
              {assignInput.trim() && !allTableNames.some(t => tableKey(t) === tableKey(assignInput)) && (
                <p className="text-xs text-yellow-400 mt-2">
                  “{assignInput.trim()}” isn't a table on the floor plan yet. It'll show as “Not on floor plan” until a plan table is given this name in Table Layout.
                </p>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2 pt-2">
            {selectedGuest?.table_assignment && (
              <Button variant="ghost" size="sm" onClick={() => handleAssign(null)} disabled={isSaving} className="text-muted-foreground mr-auto">
                Remove from table
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setSelectedGuest(null)} className="border-border/50">Cancel</Button>
            <Button onClick={() => handleAssign()} disabled={isSaving || !assignInput.trim()} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk assign dialog */}
      <Dialog open={bulkAssignOpen} onOpenChange={setBulkAssignOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign {selectedUnassigned.size} Guest{selectedUnassigned.size !== 1 ? "s" : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <Input
              placeholder="Table name or number (e.g. Table 1)"
              value={bulkAssignInput}
              onChange={(e) => setBulkAssignInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && bulkAssignInput.trim()) handleBulkAssign(); }}
              className="bg-background/50 border-border/50 rounded-xl"
              autoFocus
            />
            {allTableNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-3 max-h-36 overflow-y-auto pr-1">
                  {allTableNames.map(t => (
                    <button key={t} onClick={() => setBulkAssignInput(t)}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${bulkAssignInput === t ? "bg-primary/10 border-primary/40 text-primary" : "border-border/50 text-muted-foreground hover:border-primary/30"}`}
                    >{t}</button>
                  ))}
                </div>
              )}
              {bulkAssignInput.trim() && !allTableNames.some(t => tableKey(t) === tableKey(bulkAssignInput)) && (
                <p className="text-xs text-yellow-400 mt-2">
                  “{bulkAssignInput.trim()}” isn't a table on the floor plan yet. It'll show as “Not on floor plan” until a plan table is given this name in Table Layout.
                </p>
              )}
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setBulkAssignOpen(false)} className="border-border/50">Cancel</Button>
            <Button onClick={handleBulkAssign} disabled={isSaving || !bulkAssignInput.trim()} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add guests to a table */}
      <Dialog open={!!addingTo} onOpenChange={o => !o && setAddingTo(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add guests to {addingTo}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <Input
              placeholder="Search guests"
              value={addSearch}
              onChange={e => setAddSearch(e.target.value)}
              className="bg-background/50 border-border/50 rounded-xl"
              autoFocus
            />
            {addingTo && (
              <p className="text-xs text-muted-foreground">
                {totalSeats(guestsAtTable(addingTo)) + guests.filter(g => addSelected.has(g.id)).reduce((n, g) => n + g.seats, 0)} / {capacityOf(addingTo)} seats after adding
              </p>
            )}
            <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
              {addCandidates.length === 0 && <p className="text-sm text-muted-foreground italic py-4 text-center">No guests found</p>}
              {addCandidates.map(g => {
                const checked = addSelected.has(g.id);
                return (
                  <label key={g.id} className={`flex items-center gap-3 px-2 py-2 rounded-lg cursor-pointer transition-colors ${checked ? "bg-primary/10" : "hover:bg-background/40"}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setAddSelected(prev => { const next = new Set(prev); if (next.has(g.id)) next.delete(g.id); else next.add(g.id); return next; })}
                      className="accent-primary"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-foreground truncate">{g.full_name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {g.seats > 1 ? `Party of ${g.seats}` : "1 seat"} · {g.table_assignment ? `moves from ${g.table_assignment}` : "Unassigned"}
                      </span>
                    </span>
                    <SideBadge side={g.side} />
                  </label>
                );
              })}
            </div>
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setAddingTo(null)} className="border-border/50">Cancel</Button>
            <Button onClick={handleAddGuests} disabled={isSaving || addSelected.size === 0} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : `Add ${addSelected.size || ""}`.trim()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
};

// Extracted to avoid repetition between list and hall views
const UnassignedPool = ({
  unassigned,
  filteredUnassigned,
  globalSearch,
  selectedUnassigned,
  toggleSelectGuest,
  openAssign,
}: {
  unassigned: GuestEntry[];
  filteredUnassigned: GuestEntry[];
  globalSearch: string;
  selectedUnassigned: Set<string>;
  toggleSelectGuest: (id: string) => void;
  openAssign: (g: GuestEntry) => void;
}) => (
  <div className="glass-card p-4 border-yellow-500/20">
    <div className="flex items-center justify-between mb-3">
      <h3 className="font-serif text-base text-yellow-500">Unassigned</h3>
      <span className="text-xs text-muted-foreground">
        {unassigned.length} guest{unassigned.length !== 1 ? "s" : ""}
      </span>
    </div>
    <div className="space-y-1.5">
      {filteredUnassigned.map((g) => (
        <div key={g.id} className="flex items-center gap-2 py-1.5 px-2 rounded-lg bg-background/40">
          <input
            type="checkbox"
            checked={selectedUnassigned.has(g.id)}
            onChange={() => toggleSelectGuest(g.id)}
            className="w-4 h-4 rounded accent-primary flex-shrink-0 cursor-pointer"
            aria-label={`Select ${g.full_name}`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-sm text-foreground">{g.full_name}</p>
              <SideBadge side={g.side} />
            </div>
            <p className="text-xs text-muted-foreground">
              {g.seats > 1 ? `Party of ${g.seats}` : "1 seat"}
            </p>
          </div>
          <button
            onClick={() => openAssign(g)}
            className="flex-shrink-0 text-xs px-2.5 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
          >
            Assign
          </button>
        </div>
      ))}
      {filteredUnassigned.length === 0 && globalSearch && (
        <p className="text-xs text-muted-foreground text-center py-2">No match</p>
      )}
    </div>
  </div>
);

export default SeatingChart;
