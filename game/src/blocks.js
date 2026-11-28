// What a block is: its name, the atlas tiles its three faces read, and how the mesher and HUD should
// treat it. Crystal is the one that glows at night; leaves are alpha-cut.
export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const WOOD = 4;
export const LEAVES = 5;
export const CRYSTAL = 6;

// Atlas tile numbers, laid out by textures.js in a 4 x 4 grid.
export const TILE = { grassTop: 0, grassSide: 1, dirt: 2, stone: 3, woodSide: 4, woodTop: 5, leaves: 6, crystal: 7 };

export const BLOCKS = {
  [GRASS]: { name: 'Grass', top: TILE.grassTop, side: TILE.grassSide, bottom: TILE.dirt, color: '#6fbf4a' },
  [DIRT]: { name: 'Dirt', top: TILE.dirt, side: TILE.dirt, bottom: TILE.dirt, color: '#8b5a3b' },
  [STONE]: { name: 'Stone', top: TILE.stone, side: TILE.stone, bottom: TILE.stone, color: '#8a9099' },
  [WOOD]: { name: 'Wood', top: TILE.woodTop, side: TILE.woodSide, bottom: TILE.woodTop, color: '#7c5533' },
  [LEAVES]: { name: 'Leaves', top: TILE.leaves, side: TILE.leaves, bottom: TILE.leaves, color: '#4f9e3f', cutout: true },
  [CRYSTAL]: { name: 'Crystal', top: TILE.crystal, side: TILE.crystal, bottom: TILE.crystal, color: '#7fe6ff', glow: true },
};

export const HOTBAR = [GRASS, DIRT, STONE, WOOD, LEAVES, CRYSTAL];
export const SHARD_GOAL = 12;

/** Display name for a block id, safe for ids that are not in the table (such as AIR). */
export function blockName(id) {
  return BLOCKS[id]?.name ?? '';
}

export function tileFor(id, face) {
  const block = BLOCKS[id];
  if (!block) return 0;
  return face === 'top' ? block.top : face === 'bottom' ? block.bottom : block.side;
}

export function isSolidId(id) {
  return id !== AIR;
}
