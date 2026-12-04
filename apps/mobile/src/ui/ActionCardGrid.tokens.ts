/**
 * The shortest an action card is, the size of its icon, and the height of its detail line (two lines of the caption type), so the
 * titles of the two cards in a row sit on one line whether the detail runs to one line or two. `well` is the round seat behind the
 * icon and `go` the small arrow in the top right, both drawn only where the theme asks (`recipes.card.well`).
 */
export const actionCard = { minHeight: 124, icon: 26, detailHeight: 36, well: 44, wellIcon: 22, go: 18 } as const;
