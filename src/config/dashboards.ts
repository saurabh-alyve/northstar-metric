/* A dashboard is configuration: which queries feed it, which filters it offers
   and what it calls things. D2C and Alliances share one page component
   (pages/Dashboard.tsx); adding a dashboard means adding an entry here and its
   queries to src/queries. */

export type FilterOptions =
  | { kind: 'static'; values: string[] }
  | { kind: 'query'; key: string };

export interface FilterDef {
  id: string;
  label: string;
  /** The query parameter this filter feeds. */
  param: string;
  options: FilterOptions;
  searchable: boolean;
}

export interface ListDef {
  id: string;
  title: string;
  tip: string;
  key: string;
  /** The filter this list narrows when a bar is clicked (and ignores itself). */
  filterId: string;
}

export interface DashboardConfig {
  id: string;
  title: string;
  subtitle: string;
  /** What a row of the dimension query is: "category", "channel". */
  dim: { singular: string; plural: string; title: string };
  /** The names of the two measures. `money` is gwp, `count` is orders. */
  words: {
    money: string; moneyChip: string; count: string; unit: string; ticket: string; perDay: string;
    moneyTip: string; countTip: string;
  };
  keys: { byDim: string; trend: string; monthly: string; dow: string; quality?: string };
  /** The first filter is the one that is also the dimension. */
  filters: FilterDef[];
  lists: ListDef[];
  /** Fixed colours by name, or ranked colours assigned from the filter's options. */
  colors: Record<string, string> | null;
  extras: { bubble: boolean; activeChannels: boolean; concentration: boolean; ftd?: string; today?: boolean };
  /* extras.ftd names the query that reports the day's figures and data freshness. */
  /** Business lines: named groups of the dimension's rows, shown as tiles. */
  lines?: { name: string; color: string; members: string[] }[];
  topN: number;
  heatRows: number;
  minForTicket: number;
}

export const PALETTE = ['#f3a5c3', '#a9b7f4', '#8fd3c7', '#f6d08a', '#c9aae9', '#a0d6a8', '#8ec6f0', '#f5b392', '#e7b6e0', '#b5c9a0'];
export const GREY = '#c4cbd8';

const D2C_CATEGORIES = ['Cult', 'Cult Pro + OnePass', 'BAJAJ HPR', 'BAJAJ MHCP', 'Voluntary Flex', 'Alumni Program', 'KLI', 'AHC', 'Lenskart', 'Fitpass', 'Medicine', 'Alyve Store', 'At Home / At Centre', 'Wellness', 'Finance Buddha'];

const D2C_COLORS: Record<string, string> = {
  'Cult': '#f3a5c3', 'Cult Pro + OnePass': '#e8b4d8', 'BAJAJ HPR': '#9ec5e8', 'BAJAJ MHCP': '#7fa8d6', 'Voluntary Flex': '#b5c9a0', 'Alumni Program': '#d4c08a', 'Finance Buddha': '#c7a98f', 'KLI': '#a9b7f4', 'AHC': '#8fd3c7', 'Lenskart': '#f6d08a', 'Fitpass': '#c9aae9',
  'Medicine': '#a0d6a8', 'Alyve Store': '#8ec6f0', 'At Home / At Centre': '#f5b392', 'Wellness': GREY,
};

const D2C_LINES = [
  { name: 'Plans and programs', color: '#7f77dd', members: ['Voluntary Flex', 'Alumni Program', 'Finance Buddha'] },
  { name: 'Insurance partners', color: '#378add', members: ['BAJAJ HPR', 'BAJAJ MHCP'] },
  { name: 'Fitness', color: '#1d9e75', members: ['Cult', 'Cult Pro + OnePass', 'Fitpass', 'KLI'] },
  { name: 'Health and retail', color: '#d88a30', members: ['AHC', 'At Home / At Centre', 'Medicine', 'Alyve Store', 'Lenskart', 'Wellness'] },
];

export const DASHBOARDS: Record<string, DashboardConfig> = {
  d2c: {
    id: 'd2c',
    title: 'D2C dashboard',
    subtitle: 'Orders and revenue by product category',
    dim: { singular: 'category', plural: 'categories', title: 'Category' },
    words: {
      money: 'Revenue', moneyChip: 'Revenue', count: 'Orders', unit: 'order', ticket: 'Average order value', perDay: 'Average per day',
      moneyTip: 'Total money collected from paid orders in the selected period.',
      countTip: 'Number of paid orders in the selected period.',
    },
    keys: {
      byDim: 'northstar_d2c_by_category', trend: 'northstar_d2c_trend',
      monthly: 'northstar_d2c_monthly', dow: 'northstar_d2c_dow', quality: 'northstar_d2c_quality',
    },
    filters: [
      { id: 'categories', label: 'Category', param: 'categories', options: { kind: 'static', values: D2C_CATEGORIES }, searchable: false },
    ],
    lists: [],
    colors: D2C_COLORS,
    lines: D2C_LINES,
    extras: { bubble: false, activeChannels: false, concentration: false },
    topN: 10,
    heatRows: 12,
    minForTicket: 1,
  },

  alliances: {
    id: 'alliances',
    title: 'Channel Performance',
    subtitle: 'Policies and premium by sales channel',
    dim: { singular: 'channel', plural: 'channels', title: 'Channel' },
    words: {
      money: 'Premium', moneyChip: 'Premium (GWP)', count: 'Policies', unit: 'policy', ticket: 'Avg ticket size', perDay: 'Average per day',
      moneyTip: 'Total premium of the policies sold in the selected period.',
      countTip: 'Number of policies sold in the selected period.',
    },
    keys: {
      byDim: 'northstar_alliances_by_channel', trend: 'northstar_alliances_trend',
      monthly: 'northstar_alliances_monthly', dow: 'northstar_alliances_dow', quality: 'northstar_alliances_quality',
    },
    filters: [
      { id: 'channels', label: 'Channel', param: 'channels', options: { kind: 'query', key: 'northstar_alliances_options_channels' }, searchable: true },
    ],
    lists: [],
    colors: null,
    extras: { bubble: true, activeChannels: true, concentration: true, ftd: 'northstar_alliances_ftd', today: true },
    topN: 10,
    heatRows: 12,
    minForTicket: 20,
  },
};
