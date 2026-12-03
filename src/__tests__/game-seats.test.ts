import { describe, expect, it } from 'vitest';
import {
  createInitialSeats,
  reconcileSeats,
  toggleSeatAssignment,
  type SeatSlotCandidate,
} from '../game/index.js';

const PS5: SeatSlotCandidate = { id: 'gp-0', brand: 'sony' };
const PS5_HID: SeatSlotCandidate = { id: 'hid-0', brand: 'sony' };
const SWITCH: SeatSlotCandidate = { id: 'gp-1', brand: 'nintendo' };
const XBOX: SeatSlotCandidate = { id: 'gp-2', brand: 'xbox' };

describe('multiplayer seat assignment (playerSeats)', () => {
  it('assigns initial P1/P2 seats in slot order and leaves extra controllers unassigned', () => {
    expect(createInitialSeats([PS5, SWITCH, XBOX], 2)).toEqual(['gp-0', 'gp-1']);
    expect(createInitialSeats([PS5], 2)).toEqual(['gp-0', null]);
  });

  it('cancels a seat on click and fills it with the next clicked controller', () => {
    let seats = createInitialSeats([PS5, SWITCH, XBOX], 2);
    // Cancel P2 (Switch Pro)
    seats = toggleSeatAssignment(seats, SWITCH.id, 2);
    expect(seats).toEqual(['gp-0', null]);
    // Click Xbox -> fills P2
    seats = toggleSeatAssignment(seats, XBOX.id, 2);
    expect(seats).toEqual(['gp-0', 'gp-2']);
  });

  it('reassigns P1 and P2 in click order after canceling all seats (including 2-pad swap)', () => {
    let seats = createInitialSeats([PS5, SWITCH], 2);
    // Cancel both P1 and P2
    seats = toggleSeatAssignment(seats, PS5.id, 2);
    expect(seats).toEqual([null, 'gp-1']);
    seats = toggleSeatAssignment(seats, SWITCH.id, 2);
    expect(seats).toEqual([null, null]);
    // Click Switch first (becomes P1), then PS5 (becomes P2)
    seats = toggleSeatAssignment(seats, SWITCH.id, 2);
    expect(seats).toEqual(['gp-1', null]);
    seats = toggleSeatAssignment(seats, PS5.id, 2);
    expect(seats).toEqual(['gp-1', 'gp-0']);
  });

  it('rotates FIFO when clicking an unassigned controller while all seats are full', () => {
    let seats = createInitialSeats([PS5, SWITCH, XBOX], 2);
    // Directly click standby Xbox -> shifts [Switch, Xbox]
    seats = toggleSeatAssignment(seats, XBOX.id, 2);
    expect(seats).toEqual(['gp-1', 'gp-2']);
    // Immediately click PS5 -> shifts [Xbox, PS5] (exact click order P1=Xbox, P2=PS5)
    seats = toggleSeatAssignment(seats, PS5.id, 2);
    expect(seats).toEqual(['gp-2', 'gp-0']);
  });

  it('preserves user unassignments across updates and migrates seats in-place on WebHID upgrade', () => {
    const prevSlots = [PS5, SWITCH, XBOX];
    // User explicitly unassigned P2
    const afterUnassign = toggleSeatAssignment(['gp-0', 'gp-1'], SWITCH.id, 2);
    expect(afterUnassign).toEqual(['gp-0', null]);

    // Same controllers stay connected -> do NOT auto-refill unassigned seat
    expect(reconcileSeats(afterUnassign, prevSlots, prevSlots, 2)).toEqual(['gp-0', null]);

    // User authorizes WebHID on P1 DualSense (gp-0 -> hid-0) -> stays P1!
    const nextSlots = [PS5_HID, SWITCH, XBOX];
    expect(reconcileSeats(afterUnassign, prevSlots, nextSlots, 2)).toEqual(['hid-0', null]);

    // A brand-new 4th controller plugs in while P2 is empty -> fills P2
    const FOURTH: SeatSlotCandidate = { id: 'gp-3', brand: 'xbox' };
    expect(reconcileSeats(['hid-0', null], nextSlots, [...nextSlots, FOURTH], 2)).toEqual([
      'hid-0',
      'gp-3',
    ]);
  });
});
