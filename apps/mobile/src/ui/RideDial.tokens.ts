/**
 * The hold-to-choose dial on the tab bar's Ride button: how long a press must last before it opens; how far each option's centre sits from
 * the button's (`radius`) and where they fan out (degrees, 0 is to the right, -90 straight up); each option's pill; how far the finger must
 * move before one is picked (`dead`); the scale of a pill at rest and pointed at; and the fade over the page behind it (`backdrop`, from
 * clear at its top to `veil` of the page colour at the bar). `pressGrace` (ms): how soon after the dial closes the button's own press
 * still counts as the hold's release and is ignored.
 */
export const rideDial = { holdMs: 350, pressGrace: 400, radius: 132, angles: [-150, -90, -30], pill: { width: 150, height: 52, icon: 20 }, dead: 36, rest: 0.94, grow: 1.08, backdrop: 480, veil: 0.98 } as const;
