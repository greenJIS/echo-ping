import { generateProceduralSector, hashUtcDate, type ProceduralTierConfig } from './daily';
import type { SectorBadge, SectorDef } from './types';

export const TOTAL_CAMPAIGN_CHAPTERS = 20;
export const SECTORS_PER_CHAPTER = 20;
export const TOTAL_CAMPAIGN_SECTORS = TOTAL_CAMPAIGN_CHAPTERS * SECTORS_PER_CHAPTER;

const ROMAN_NUMERALS: ReadonlyArray<readonly [number, string]> = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

export function toRoman(num: number): string {
  let remaining = Math.floor(num);
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return '';
  }
  let result = '';
  for (const [value, symbol] of ROMAN_NUMERALS) {
    while (remaining >= value) {
      result += symbol;
      remaining -= value;
    }
  }
  return result;
}

export interface ChapterDef {
  index: number;
  roman: string;
  title: string;
  startSector: number;
  endSector: number;
  count: number;
}

const CHAPTER_TITLES: readonly string[] = [
  'Shallow Cavern',
  'Deep Resonance',
  'Glass Catacombs',
  'Mossy Vaults',
  'Whispering Seams',
  'Chalk Galleries',
  'Twin Corridors',
  'Shattered Arches',
  'Blind Crossing',
  'Silent Relays',
  'Crystal Cistern',
  'Velvet Hollows',
  'Listening Rift',
  'Fractured Choir',
  'Echoing Spire',
  'Obsidian Labyrinth',
  'Resonant Sanctum',
  'Phantom Bridges',
  'Hollow Nexus',
  'Abyssal Zenith',
];

export const CAMPAIGN_CHAPTERS: ChapterDef[] = CHAPTER_TITLES.map((title, i) => {
  const index = i + 1;
  return {
    index,
    roman: toRoman(index),
    title,
    startSector: (index - 1) * SECTORS_PER_CHAPTER + 1,
    endSector: index * SECTORS_PER_CHAPTER,
    count: SECTORS_PER_CHAPTER,
  };
});

export const TUTORIAL_SECTOR: SectorDef = {
  id: 'tutorial',
  index: 0,
  name: 'Acoustic Training',
  badge: 'TRAINING',
  grid: [
    '###########',
    '#S..#.....#',
    '#.#.#.....#',
    '#...#.....#',
    '#.#.mmm##.#',
    '#...#.....#',
    '###.#.#.###',
    '#.....#..E#',
    '###########',
  ],
  hunters: [
    {
      patrolPath: [
        [7, 6],
        [7, 5],
      ],
    },
  ],
  chimes: 2,
  par3: 24,
  par2: 32,
};

export const HANDCRAFTED_SECTORS: SectorDef[] = [
  {
    id: 'sector-01',
    index: 1,
    name: 'First Echo',
    badge: 'STONE',
    grid: [
      '###########',
      '#S..#.....#',
      '#.#...###.#',
      '#...#.....#',
      '###.#.###.#',
      '#.....#...#',
      '#.#.#.#.#.#',
      '#...#....E#',
      '###########',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 3],
          [9, 3],
          [9, 5],
          [7, 5],
        ],
      },
    ],
    chimes: 0,
    par3: 18,
    par2: 24,
  },
  {
    id: 'sector-02',
    index: 2,
    name: 'Soft Step',
    badge: 'MOSS',
    grid: [
      '###########',
      '#S..#.....#',
      '#.#.#.....#',
      '#..mmmm...#',
      '#.#.......#',
      '#...#.#...#',
      '###.#.#.#.#',
      '#.....#..E#',
      '###########',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 4],
          [4, 4],
          [8, 4],
        ],
      },
    ],
    chimes: 0,
    par3: 18,
    par2: 24,
  },
  {
    id: 'sector-03',
    index: 3,
    name: 'Thin Ice',
    badge: 'GLASS',
    grid: [
      '############',
      '#S...#.....#',
      '#.##.#.###.#',
      '#..ggg.....#',
      '##.#.#.#.#.#',
      '#..m.m#....#',
      '#.##.#.###.#',
      '#....m....E#',
      '############',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 3],
          [9, 3],
          [9, 5],
          [7, 5],
        ],
      },
    ],
    chimes: 0,
    par3: 20,
    par2: 26,
  },
  {
    id: 'sector-04',
    index: 4,
    name: 'Ricochet',
    badge: 'CHIME',
    grid: [
      '############',
      '#S..#......#',
      '#.#.#.####.#',
      '#...m......#',
      '###.#.###..#',
      '#...#..mmm.#',
      '#.###.##.###',
      '#......#..E#',
      '############',
    ],
    hunters: [
      {
        patrolPath: [
          [8, 6],
          [8, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 20,
    par2: 28,
  },
  {
    id: 'sector-05',
    index: 5,
    name: 'Chalk Drift',
    badge: 'ERASE',
    grid: [
      '#############',
      '#S..#.......#',
      '#.#.#.#####.#',
      '#...m.....#.#',
      '###.#.###.#.#',
      '#...#.......#',
      '#.#.###.###.#',
      '#.........#E#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 3],
          [9, 3],
          [9, 5],
          [7, 5],
        ],
      },
    ],
    chimes: 2,
    par3: 22,
    par2: 30,
  },
  {
    id: 'sector-06',
    index: 6,
    name: 'Twin Sweep',
    badge: 'HUNTERS',
    grid: [
      '#############',
      '#S..#.......#',
      '#.#.#.#####.#',
      '#..mm.....#.#',
      '##.#.######.#',
      '#..#........#',
      '#.##.#.#.##.#',
      '#....m...#..#',
      '#.##.###.#.E#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 3],
          [9, 3],
        ],
      },
      {
        patrolPath: [
          [5, 7],
          [8, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 24,
    par2: 32,
  },
  {
    id: 'sector-07',
    index: 7,
    name: 'Glass Gallery',
    badge: 'GLASS',
    grid: [
      '#############',
      '#S..#.......#',
      '#.#.#.#####.#',
      '#..ggggggg..#',
      '##.#.#####.E#',
      '#..m.#####..#',
      '#.##.#####.##',
      '#..mmmmmmm..#',
      '#.#.#####.#.#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [6, 1],
          [10, 1],
        ],
      },
      {
        patrolPath: [
          [8, 7],
          [10, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 18,
    par2: 26,
  },
  {
    id: 'sector-08',
    index: 8,
    name: 'Crossfire',
    badge: 'CHIME',
    grid: [
      '##############',
      '#S...#.......#',
      '#.##.#.#####.#',
      '#..m.........#',
      '###.##.#.#####',
      '#...#..mm....#',
      '#.#.####.###.#',
      '#..m...#.mm..#',
      '#.##.###.###E#',
      '##############',
    ],
    hunters: [
      {
        patrolPath: [
          [8, 5],
          [8, 7],
        ],
      },
      {
        patrolPath: [
          [10, 7],
          [12, 7],
        ],
      },
    ],
    chimes: 3,
    par3: 22,
    par2: 32,
  },
  {
    id: 'sector-09',
    index: 9,
    name: 'Blind Vault',
    badge: 'VAULT',
    grid: [
      '###############',
      '#S..#.........#',
      '#.#.#.#######.#',
      '#..m....#...m.#',
      '###.###.#.###.#',
      '#...#.......#.#',
      '#.#.#.#####.#.#',
      '#.#...g...#...#',
      '#.###.###.#.###',
      '#.....#......E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 3],
          [7, 3],
          [7, 5],
          [5, 5],
        ],
      },
      {
        patrolPath: [
          [7, 7],
          [9, 7],
          [9, 9],
          [12, 9],
        ],
      },
    ],
    chimes: 2,
    par3: 26,
    par2: 36,
  },
  {
    id: 'sector-10',
    index: 10,
    name: 'The Listening Heart',
    badge: 'GAUNTLET',
    grid: [
      '###############',
      '#S..#.........#',
      '#.#.#.#######.#',
      '#..mm.g.....g.#',
      '###.#.#.###.#.#',
      '#...#...#...#.#',
      '#.#.###.#.#####',
      '#..m..g.#.m...#',
      '#.###.#.#.#.#.#',
      '#.....#......E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [6, 3],
          [12, 3],
        ],
      },
      {
        patrolPath: [
          [7, 5],
          [7, 7],
          [5, 7],
          [5, 5],
        ],
      },
      {
        patrolPath: [
          [9, 7],
          [11, 7],
          [11, 9],
          [9, 9],
        ],
      },
    ],
    chimes: 3,
    par3: 28,
    par2: 38,
  },
  {
    id: 'sector-11',
    index: 11,
    name: 'Hollow Vault',
    badge: 'MOSS',
    grid: [
      '#############',
      '#S..#..mmm..#',
      '#.#.#.#...#.#',
      '#..mm..g.g..#',
      '#.#.#.#.#.#.#',
      '#..m..#mmm#.#',
      '#.##.##.#.#.#',
      '#...g......E#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 2],
          [9, 2],
          [9, 3],
          [7, 3],
        ],
      },
      {
        patrolPath: [
          [7, 5],
          [9, 5],
          [9, 7],
          [7, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 24,
    par2: 34,
  },
  {
    id: 'sector-12',
    index: 12,
    name: 'Shard Alley',
    badge: 'GLASS',
    grid: [
      '#############',
      '#S..#..g.g..#',
      '#.#.#.#.#.#.#',
      '#..gggg.mm..#',
      '###.#.###.#.#',
      '#...g..g.g..#',
      '#.#.###.#.###',
      '#..m...m...E#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [11, 1],
        ],
      },
      {
        patrolPath: [
          [5, 5],
          [9, 5],
          [9, 3],
          [5, 3],
        ],
      },
    ],
    chimes: 2,
    par3: 24,
    par2: 34,
  },
  {
    id: 'sector-13',
    index: 13,
    name: 'Echo Chamber',
    badge: 'ERASE',
    grid: [
      '#############',
      '#S..#.......#',
      '#.#.#.#...#.#',
      '#..m..g...g.#',
      '###.#...#.#.#',
      '#...#.#...#.#',
      '#.#...g...#.#',
      '#..mm.#...#.#',
      '#.#...#....E#',
      '#############',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 2],
          [9, 2],
          [9, 3],
          [7, 3],
        ],
      },
      {
        patrolPath: [
          [7, 6],
          [9, 6],
          [9, 7],
          [7, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 24,
    par2: 34,
  },
  {
    id: 'sector-14',
    index: 14,
    name: 'Twin Bridges',
    badge: 'MOSS',
    grid: [
      '##############',
      '#S..#....#...#',
      '#..mm..m..mm.#',
      '#.#.#.##.#.#.#',
      '#...gggggg...#',
      '#.#.#.##.#.#.#',
      '#..mm..m..mm.#',
      '#...#....#..E#',
      '##############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [8, 1],
          [8, 2],
          [5, 2],
        ],
      },
      {
        patrolPath: [
          [5, 6],
          [8, 6],
          [8, 7],
          [5, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 24,
    par2: 34,
  },
  {
    id: 'sector-15',
    index: 15,
    name: 'Decoy Relay',
    badge: 'CHIME',
    grid: [
      '##############',
      '#S..#........#',
      '#.#.#.######.#',
      '#..m..g....#.#',
      '###.#.####.#.#',
      '#...#...mm...#',
      '#.#.#####.##.#',
      '#..m..g...#..#',
      '#.#.#.#.###.E#',
      '##############',
    ],
    hunters: [
      {
        patrolPath: [
          [6, 3],
          [10, 3],
          [10, 5],
          [7, 5],
        ],
      },
      {
        patrolPath: [
          [5, 7],
          [9, 7],
        ],
      },
    ],
    chimes: 3,
    par3: 26,
    par2: 36,
  },
  {
    id: 'sector-16',
    index: 16,
    name: 'Crystal Maze',
    badge: 'GLASS',
    grid: [
      '##############',
      '#S..#...g....#',
      '#.#.#.#.#.##.#',
      '#..gg.m.#..g.#',
      '##.#.##.##.#.#',
      '#..m...g...m.#',
      '#.##.#.##.##.#',
      '#..g.#..mm.g.#',
      '#.##.#.##...E#',
      '##############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [9, 1],
        ],
      },
      {
        patrolPath: [
          [5, 5],
          [10, 5],
        ],
      },
      {
        patrolPath: [
          [6, 7],
          [10, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 26,
    par2: 36,
  },
  {
    id: 'sector-17',
    index: 17,
    name: 'Silent Choir',
    badge: 'HUNTERS',
    grid: [
      '###############',
      '#S..#..mmm....#',
      '#.#.#.#####.#.#',
      '#..m....g...#.#',
      '###.#####.###.#',
      '#...#..m..#...#',
      '#.#.#####.#.#.#',
      '#..m..g...#m..#',
      '#.#...#...#..E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [11, 1],
        ],
      },
      {
        patrolPath: [
          [5, 5],
          [9, 5],
        ],
      },
      {
        patrolPath: [
          [3, 7],
          [8, 7],
        ],
      },
    ],
    chimes: 2,
    par3: 28,
    par2: 38,
  },
  {
    id: 'sector-18',
    index: 18,
    name: 'Shattered Hall',
    badge: 'GLASS',
    grid: [
      '###############',
      '#S..#..g.g....#',
      '#.#.#.#####.#.#',
      '#..gggg...g.#.#',
      '###.#####.#.#.#',
      '#...m...#..m..#',
      '#.#.#####.#.###',
      '#..g..g.#.g...#',
      '#.#####.#.###.#',
      '#..m....#....E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [7, 1],
          [12, 1],
        ],
      },
      {
        patrolPath: [
          [5, 3],
          [10, 3],
        ],
      },
      {
        patrolPath: [
          [9, 5],
          [13, 5],
        ],
      },
    ],
    chimes: 3,
    par3: 26,
    par2: 36,
  },
  {
    id: 'sector-19',
    index: 19,
    name: 'Blind Labyrinth',
    badge: 'ERASE',
    grid: [
      '###############',
      '#S..#..m..#...#',
      '#.#.#.###.#.#.#',
      '#..m..g...#g..#',
      '###.#####.###.#',
      '#...#..mm...#.#',
      '#.#.#.#####.#.#',
      '#..g#...#..m..#',
      '#.#.#####.###.#',
      '#..m......#..E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [9, 1],
        ],
      },
      {
        patrolPath: [
          [5, 5],
          [11, 5],
        ],
      },
      {
        patrolPath: [
          [4, 9],
          [9, 9],
        ],
      },
    ],
    chimes: 3,
    par3: 26,
    par2: 36,
  },
  {
    id: 'sector-20',
    index: 20,
    name: 'Abyssal Core',
    badge: 'GAUNTLET',
    grid: [
      '###############',
      '#S..#..mmm..#.#',
      '#.#.#.#####.#.#',
      '#..g..g...g...#',
      '###.#.#.###.#.#',
      '#..m#.#mmm#..g#',
      '#.#.#.#####.#.#',
      '#..g..g...g...#',
      '#.#####.#####.#',
      '#..m..#......E#',
      '###############',
    ],
    hunters: [
      {
        patrolPath: [
          [5, 1],
          [11, 1],
        ],
      },
      {
        patrolPath: [
          [6, 3],
          [12, 3],
        ],
      },
      {
        patrolPath: [
          [7, 7],
          [11, 7],
        ],
      },
    ],
    chimes: 3,
    par3: 28,
    par2: 38,
  },
];

export const CAMPAIGN_SECTORS: SectorDef[] = HANDCRAFTED_SECTORS;

interface CampaignTierSpec extends ProceduralTierConfig {
  par3Slack: number;
}

const CAMPAIGN_TIER_SPECS: readonly CampaignTierSpec[] = [
  { width: 11, height: 9, hunters: 1, chimes: 1, badge: 'STONE', mossRatio: 0.14, glassRatio: 0.08, par3Slack: 8 },
  { width: 12, height: 9, hunters: 1, chimes: 2, badge: 'MOSS', mossRatio: 0.18, glassRatio: 0.10, par3Slack: 10 },
  { width: 13, height: 10, hunters: 2, chimes: 2, badge: 'GLASS', mossRatio: 0.16, glassRatio: 0.15, par3Slack: 12 },
  { width: 14, height: 10, hunters: 2, chimes: 3, badge: 'HUNTERS', mossRatio: 0.18, glassRatio: 0.15, par3Slack: 14 },
  { width: 15, height: 11, hunters: 3, chimes: 3, badge: 'GAUNTLET', mossRatio: 0.20, glassRatio: 0.17, par3Slack: 16 },
];

const PROCEDURAL_BADGES: readonly SectorBadge[] = [
  'STONE',
  'MOSS',
  'GLASS',
  'CHIME',
  'ERASE',
  'HUNTERS',
  'VAULT',
  'GAUNTLET',
];

const SECTOR_ADJECTIVES: readonly string[] = [
  'Silent',
  'Hollow',
  'Shattered',
  'Velvet',
  'Whispering',
  'Blind',
  'Deep',
  'Crystal',
  'Fractured',
  'Listening',
  'Echoing',
  'Submerged',
  'Obsidian',
  'Resonant',
  'Phantom',
  'Distant',
  'Muffled',
  'Glimmering',
  'Sunken',
  'Abyssal',
];

const SECTOR_NOUNS: readonly string[] = [
  'Cavern',
  'Seam',
  'Drift',
  'Vigil',
  'Vault',
  'Vein',
  'Crossing',
  'Spire',
  'Rift',
  'Gallery',
  'Relay',
  'Choir',
  'Cistern',
  'Bridge',
  'Arch',
  'Labyrinth',
  'Sanctum',
  'Nexus',
  'Passage',
];

const proceduralSectorCache = new Map<number, SectorDef>();

function formatSectorId(index: number): string {
  return `sector-${index < 10 ? `0${index}` : String(index)}`;
}

function buildCampaignTierSpec(chapter: number, posInChapter: number): {
  tier: ProceduralTierConfig;
  badge: SectorBadge;
  par3Slack: number;
} {
  // Smoothly blend chapter progression (II..XX) and local position (1..20) across tiers 0..4
  const chapterProgress = (chapter - 2) / (TOTAL_CAMPAIGN_CHAPTERS - 2);
  const localProgress = (posInChapter - 1) / (SECTORS_PER_CHAPTER - 1);
  const tierScore = chapterProgress * 2.5 + localProgress * 1.5;
  const tierIdx = Math.min(CAMPAIGN_TIER_SPECS.length - 1, Math.max(0, Math.round(tierScore)));
  const base = CAMPAIGN_TIER_SPECS[tierIdx];

  const eligibleBadges = PROCEDURAL_BADGES.filter((b) => {
    if (b === 'HUNTERS') return base.hunters >= 2;
    if (b === 'GAUNTLET') return base.hunters >= 3;
    return true;
  });

  const badge =
    posInChapter === SECTORS_PER_CHAPTER && base.hunters >= 2
      ? 'GAUNTLET'
      : eligibleBadges[(chapter * 3 + posInChapter - 1) % eligibleBadges.length];

  const mossRatio = badge === 'MOSS' ? Math.min(0.24, base.mossRatio + 0.04) : base.mossRatio;
  const glassRatio = badge === 'GLASS' ? Math.min(0.22, base.glassRatio + 0.04) : base.glassRatio;

  return {
    tier: {
      width: base.width,
      height: base.height,
      hunters: base.hunters,
      chimes: base.chimes,
      badge,
      mossRatio,
      glassRatio,
    },
    badge,
    par3Slack: base.par3Slack,
  };
}

function generateCampaignSector(index: number): SectorDef {
  const cached = proceduralSectorCache.get(index);
  if (cached) {
    return cached;
  }

  const chapter = Math.ceil(index / SECTORS_PER_CHAPTER);
  const posInChapter = ((index - 1) % SECTORS_PER_CHAPTER) + 1;
  const seed = hashUtcDate(`campaign-ch${chapter}-s${index}`);
  const { tier, badge, par3Slack } = buildCampaignTierSpec(chapter, posInChapter);

  const offset = index - (SECTORS_PER_CHAPTER + 1);
  const adj = SECTOR_ADJECTIVES[(offset * 7 + 3) % SECTOR_ADJECTIVES.length];
  const noun = SECTOR_NOUNS[(offset * 11 + 5) % SECTOR_NOUNS.length];

  const sector = generateProceduralSector(seed, tier, {
    id: formatSectorId(index),
    index,
    name: `${adj} ${noun}`,
    badge,
    par3Slack,
  });

  proceduralSectorCache.set(index, sector);
  return sector;
}

export function getChapterForSector(sectorIndex: number): ChapterDef {
  const safeIndex = Number.isFinite(sectorIndex) ? Math.floor(sectorIndex) : 1;
  const clamped = Math.max(1, Math.min(TOTAL_CAMPAIGN_SECTORS, safeIndex));
  const chapterIdx = Math.ceil(clamped / SECTORS_PER_CHAPTER) - 1;
  return CAMPAIGN_CHAPTERS[chapterIdx];
}

export function getCampaignSectorByIndex(index: number): SectorDef | undefined {
  if (!Number.isInteger(index) || index < 1 || index > TOTAL_CAMPAIGN_SECTORS) {
    return undefined;
  }
  if (index <= HANDCRAFTED_SECTORS.length) {
    return HANDCRAFTED_SECTORS[index - 1];
  }
  return generateCampaignSector(index);
}

export function getChapterSectors(chapterIndex: number): SectorDef[] {
  if (!Number.isInteger(chapterIndex) || chapterIndex < 1 || chapterIndex > TOTAL_CAMPAIGN_CHAPTERS) {
    return [];
  }
  const chapter = CAMPAIGN_CHAPTERS[chapterIndex - 1];
  const sectors: SectorDef[] = [];
  for (let i = chapter.startSector; i <= chapter.endSector; i++) {
    const sector = getCampaignSectorByIndex(i);
    if (sector) {
      sectors.push(sector);
    }
  }
  return sectors;
}

export function getCampaignSector(id: string): SectorDef | undefined {
  const match = /^sector-(\d+)$/.exec(id);
  if (!match) {
    return undefined;
  }
  const index = Number(match[1]);
  const sector = getCampaignSectorByIndex(index);
  return sector?.id === id ? sector : undefined;
}
