// The block catalogue. Every id in the world points at one entry here: the atlas cell each of its
// three faces samples, the colour its break chips and hotbar swatch use, and the two quirks the
// renderer cares about (alpha-cut leaves, self-lit crystal).
//
// The numeric ids are part of the save/none format and the mesher's hot loop, so they stay small
// and stable: 0 is air, 1 through 6 are the six blocks the player can hold.

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const WOOD = 4;
export const LEAVES = 5;
export const CRYSTAL = 6;

// Atlas cells, in the order textures.js paints them into its 4 x 4 sheet.
export const TILE = {
  grassTop: 0,
  grassSide: 1,
  dirt: 2,
  stone: 3,
  woodSide: 4,
  woodTop: 5,
  leaves: 6,
  crystal: 7,
};

/**
 * One catalogue row. `faces` says which tile the top, side and bottom of the block read; most
 * blocks use a single tile on all three, which is why `uniform` exists.
 */
function row(name, color, faces, flags = {}) {
  return { name, color, top: faces.top, side: faces.side, bottom: faces.bottom, ...flags };
}

const uniform = (tile) => ({ top: tile, side: tile, bottom: tile });

export const BLOCKS = Object.freeze({
  [GRASS]: row('Grass', '#6fbf4a', { top: TILE.grassTop, side: TILE.grassSide, bottom: TILE.dirt }),
  [DIRT]: row('Dirt', '#8b5a3b', uniform(TILE.dirt)),
  [STONE]: row('Stone', '#8a9099', uniform(TILE.stone)),
  [WOOD]: row('Wood', '#7c5533', { top: TILE.woodTop, side: TILE.woodSide, bottom: TILE.woodTop }),
  [LEAVES]: row('Leaves', '#4f9e3f', uniform(TILE.leaves), { cutout: true }),
  [CRYSTAL]: row('Crystal', '#7fe6ff', uniform(TILE.crystal), { glow: true }),
});

/** The six blocks the hotbar offers, in key order 1 through 6. */
export const HOTBAR = Object.freeze([GRASS, DIRT, STONE, WOOD, LEAVES, CRYSTAL]);

/** Natural crystal blocks needed to finish a run. */
export const SHARD_GOAL = 12;

/** Human-readable name, or the empty string for air and unknown ids. */
export function blockName(id) {
  return BLOCKS[id]?.name ?? '';
}

/** Atlas cell for one face of a block ('top', 'side' or 'bottom'). */
export function tileFor(id, face) {
  const spec = BLOCKS[id];
  if (spec === undefined) return 0;
  if (face === 'top') return spec.top;
  if (face === 'bottom') return spec.bottom;
  return spec.side;
}

/** Whether a block id occupies space. Air is the only thing that does not. */
export function isSolidId(id) {
  return id !== AIR;
}
