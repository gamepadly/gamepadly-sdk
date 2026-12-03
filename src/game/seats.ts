export interface SeatSlotCandidate {
  id: string;
  brand: string;
}

/**
 * Builds the default seat assignment `[slot0, slot1, ...]` of length `maxPlayers`.
 */
export function createInitialSeats(
  slots: ReadonlyArray<SeatSlotCandidate>,
  maxPlayers: number
): Array<string | null> {
  const count = Math.max(1, maxPlayers);
  return Array.from({ length: count }, (_, idx) => slots[idx]?.id ?? null);
}

/**
 * Reconciles existing seat assignments when the connected controller list changes:
 * - Preserves existing seats whose slot IDs are still connected.
 * - Migrates a seat in-place when a controller upgrades/downgrades between Gamepad API and WebHID
 *   (old ID disappears while a brand-new ID of the same brand appears).
 * - Clears seats whose controller was physically unplugged.
 * - Auto-fills empty seats ONLY for newly plugged-in controllers (never re-filling controllers
 *   that the user intentionally unassigned by clicking).
 */
export function reconcileSeats(
  prevSeats: ReadonlyArray<string | null>,
  prevSlots: ReadonlyArray<SeatSlotCandidate>,
  nextSlots: ReadonlyArray<SeatSlotCandidate>,
  maxPlayers: number
): Array<string | null> {
  const count = Math.max(1, maxPlayers);
  if (prevSlots.length === 0) {
    return createInitialSeats(nextSlots, count);
  }

  const nextById = new Map(nextSlots.map((s) => [s.id, s]));
  const prevById = new Map(prevSlots.map((s) => [s.id, s]));
  const prevIds = new Set(prevSlots.map((s) => s.id));

  const seats: Array<string | null> = Array.from({ length: count }, (_, idx) => prevSeats[idx] ?? null);
  const usedIds = new Set<string>();
  const vanishedIndices: number[] = [];

  for (let i = 0; i < count; i++) {
    const id = seats[i];
    if (!id) continue;
    if (nextById.has(id) && !usedIds.has(id)) {
      usedIds.add(id);
    } else {
      vanishedIndices.push(i);
    }
  }

  // Brand-new IDs that were not present in prevSlots
  const newCandidates = nextSlots.filter((s) => !prevIds.has(s.id) && !usedIds.has(s.id));

  // First try in-place same-brand migration (e.g. DualSense gp-0 -> hid-0 upon WebHID authorization)
  for (const seatIdx of vanishedIndices) {
    const oldId = seats[seatIdx];
    const oldBrand = oldId ? prevById.get(oldId)?.brand : undefined;
    const matchIdx = oldBrand
      ? newCandidates.findIndex((c) => c.brand === oldBrand && !usedIds.has(c.id))
      : -1;
    if (matchIdx >= 0) {
      const migrated = newCandidates.splice(matchIdx, 1)[0];
      seats[seatIdx] = migrated.id;
      usedIds.add(migrated.id);
    } else {
      seats[seatIdx] = null;
    }
  }

  // Auto-fill any empty seat with truly newly connected controllers
  for (const candidate of newCandidates) {
    const emptyIdx = seats.indexOf(null);
    if (emptyIdx === -1) break;
    seats[emptyIdx] = candidate.id;
    usedIds.add(candidate.id);
  }

  return seats;
}

/**
 * Handles a player clicking a controller pill in a local multiplayer game:
 * 1. If the clicked controller is currently assigned to a seat (P1/P2/...), cancel that seat (`null`).
 * 2. If unassigned and an empty seat exists, assign it to the lowest empty seat (P1, then P2, ...).
 * 3. If unassigned and all seats are already full, shift seats FIFO so clicking controllers in sequence
 *    naturally reassigns P1, P2 in click order.
 */
export function toggleSeatAssignment(
  prevSeats: ReadonlyArray<string | null>,
  slotId: string,
  maxPlayers: number
): Array<string | null> {
  const count = Math.max(1, maxPlayers);
  const seats: Array<string | null> = Array.from({ length: count }, (_, idx) => prevSeats[idx] ?? null);

  const existingIdx = seats.indexOf(slotId);
  if (existingIdx >= 0) {
    seats[existingIdx] = null;
    return seats;
  }

  const emptyIdx = seats.indexOf(null);
  if (emptyIdx >= 0) {
    seats[emptyIdx] = slotId;
    return seats;
  }

  // All seats full -> FIFO rotate so consecutive clicks reassign P1, P2 in click order
  return [...seats.slice(1), slotId];
}
