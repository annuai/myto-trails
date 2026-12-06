/**
 * Sizes for the ride card ideas (dev page): the route drawing's height on each card, the ticket's perforation, the dial's size and
 * sweep, and the line widths of the drawn route.
 */
export const rideCards = {
  ticketRoute: 96, perfDot: 10, perfGap: 8,
  sheetHeight: 190, sheetRoute: 4, sheetDot: 6,
  dial: 148, dialStroke: 6, dialTick: 10, dialMaxKmh: 140, dialSweep: 240, needle: 3,
  postcardHeight: 240, postcardRoute: 5,
  ticketMap: 120, clusterMap: 132, postcardTint: 0.35, postcardFade: 90,
  routeLine: 2.5, inset: 18, leader: 2,
} as const;
