import React, { useMemo, useState } from 'react';
import { Coins, Compass, Heart, Package, Shield, Sparkles, X } from 'lucide-react';
import { getAllLootForTier, getItem, getItemGoldValue, ITEMS } from '../game/items';
import { getSpriteBank } from '../game/sprites';
import { BagTier, FortressInfo, ItemCategory, ItemDefinition, MapId } from '../game/types';

type AdminTab = 'items' | 'teleport' | 'gold';

interface AdminToolPanelProps {
  isOpen: boolean;
  onClose: () => void;
  gold: number;
  currentMapId: MapId;
  playerTile: { tx: number; ty: number };
  fortresses: FortressInfo[];
  godMode: boolean;
  onToggleGodMode: (enabled: boolean) => void;
  onGiveItem: (item: ItemDefinition) => void;
  onSpawnBag: (tier: BagTier, items: ItemDefinition[]) => void;
  onTeleport: (opts: {
    mapId: MapId;
    tileX?: number;
    tileY?: number;
    realmZone?: 'BEACH' | 'LOWLANDS' | 'HIGHLANDS' | 'GODLANDS';
    fortressIndex?: number;
  }) => void;
  onAdjustGold: (delta: number) => Promise<void>;
  onRefillAll: () => void;
  onLevelUp: (levels: number) => void;
  onResetLevel: () => void;
}

const ALL_ITEMS = Object.values(ITEMS);

function tierBadgeClass(tier: string): string {
  if (tier === 'UT') return 'text-cyan-300 border-cyan-500/50 bg-cyan-950/50';
  if (tier === 'T4') return 'text-rose-300 border-rose-500/50 bg-rose-950/50';
  if (tier === 'T3') return 'text-purple-300 border-purple-500/50 bg-purple-950/50';
  if (tier === 'T2') return 'text-sky-300 border-sky-500/50 bg-sky-950/50';
  if (tier === 'T1') return 'text-amber-300 border-amber-500/50 bg-amber-950/50';
  if (tier === 'POT') return 'text-emerald-300 border-emerald-500/50 bg-emerald-950/50';
  return 'text-slate-300 border-slate-600 bg-slate-900/60';
}

export const AdminToolPanel: React.FC<AdminToolPanelProps> = ({
  isOpen,
  onClose,
  gold,
  currentMapId,
  playerTile,
  fortresses,
  godMode,
  onToggleGodMode,
  onGiveItem,
  onSpawnBag,
  onTeleport,
  onAdjustGold,
  onRefillAll,
  onLevelUp,
  onResetLevel,
}) => {
  const sprites = useMemo(() => getSpriteBank(), []);
  const [tab, setTab] = useState<AdminTab>('items');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | ItemCategory>('all');
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [bagTier, setBagTier] = useState<BagTier>('white');
  const [stagedBagItems, setStagedBagItems] = useState<ItemDefinition[]>([]);

  const [tpX, setTpX] = useState<string>('320');
  const [tpY, setTpY] = useState<string>('320');
  const [customGold, setCustomGold] = useState<string>('5000');
  const [busyGold, setBusyGold] = useState(false);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ALL_ITEMS.filter((item) => {
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      if (tierFilter !== 'all' && item.tier !== tierFilter) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [search, catFilter, tierFilter]);

  if (!isOpen) return null;

  const stageForBag = (item: ItemDefinition) => {
    setStagedBagItems((prev) => (prev.length >= 8 ? prev : [...prev, item]));
  };

  const handleGrantGold = async (delta: number) => {
    if (busyGold || !Number.isFinite(delta) || delta === 0) return;
    setBusyGold(true);
    try {
      await onAdjustGold(delta);
    } finally {
      setBusyGold(false);
    }
  };

  const spawnPresetWhiteBag = () => {
    const uts = [...getAllLootForTier('UT'), getItem('ring_ut')].filter(Boolean);
    const chosen: ItemDefinition[] = [];
    for (let i = 0; i < 8 && uts.length > 0; i++) {
      chosen.push(uts[Math.floor(Math.random() * uts.length)]);
    }
    onSpawnBag('white', chosen);
  };

  const spawnPresetT4Bag = () => {
    const pool = [...getAllLootForTier('T4'), getItem('ring_t4_exalted')].filter(Boolean);
    const chosen: ItemDefinition[] = [];
    for (let i = 0; i < 8 && pool.length > 0; i++) {
      chosen.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    onSpawnBag('blue', chosen);
  };

  const spawnPresetPotBag = () => {
    const pots = [
      getItem('stat_pot_att'),
      getItem('stat_pot_def'),
      getItem('stat_pot_spd'),
      getItem('stat_pot_dex'),
      getItem('greater_hp_potion'),
      getItem('greater_mp_potion'),
      getItem('elixir_renewal'),
      getItem('hp_potion'),
    ].filter(Boolean);
    onSpawnBag('blue', pots);
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed top-3 left-3 z-40 w-[390px] max-w-[calc(100vw-324px)] max-h-[calc(100vh-24px)] flex flex-col bg-[#0c0f18]/96 border border-amber-500/70 shadow-2xl text-slate-100 select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#141826] border-b border-amber-500/35">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-400" />
          <span className="text-xs font-bold tracking-wide text-amber-300 uppercase">
            Krozeey Admin Inspector
          </span>
          <span className="text-[10px] font-mono text-slate-400">[F9]</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close Admin Panel [F9]"
          className="p-1 text-slate-400 hover:text-white bg-[#1b2032] border border-[#2d344c] hover:border-slate-400 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-[#22283a] bg-[#101420] text-xs font-semibold">
        <button
          type="button"
          onClick={() => setTab('items')}
          className={`py-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            tab === 'items'
              ? 'border-amber-400 text-amber-300 bg-[#151a2a]'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          Items & Bags
        </button>
        <button
          type="button"
          onClick={() => setTab('teleport')}
          className={`py-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            tab === 'teleport'
              ? 'border-sky-400 text-sky-300 bg-[#151a2a]'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          Teleport
        </button>
        <button
          type="button"
          onClick={() => setTab('gold')}
          className={`py-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            tab === 'gold'
              ? 'border-emerald-400 text-emerald-300 bg-[#151a2a]'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Coins className="w-3.5 h-3.5" />
          Gold & Hero
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5">
        {tab === 'items' && (
          <>
            {/* One-Click Preset Bag Spawners */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={spawnPresetWhiteBag}
                className="px-2 py-1.5 text-[11px] font-semibold bg-slate-100/10 hover:bg-slate-100/20 border border-slate-300/60 text-white cursor-pointer"
              >
                White Bag (UT)
              </button>
              <button
                type="button"
                onClick={spawnPresetT4Bag}
                className="px-2 py-1.5 text-[11px] font-semibold bg-sky-950/60 hover:bg-sky-900/70 border border-sky-500/60 text-sky-200 cursor-pointer"
              >
                Blue Bag (T4)
              </button>
              <button
                type="button"
                onClick={spawnPresetPotBag}
                className="px-2 py-1.5 text-[11px] font-semibold bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/60 text-emerald-200 cursor-pointer"
              >
                Potions Bag
              </button>
            </div>

            {/* Search & Filters */}
            <div className="space-y-1.5">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item name or ID..."
                className="w-full px-2.5 py-1.5 text-xs bg-[#090b12] border border-[#2a3044] focus:border-amber-400 outline-none text-slate-100"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as 'all' | ItemCategory)}
                  className="px-2 py-1 text-xs bg-[#090b12] border border-[#2a3044] text-slate-200 outline-none"
                >
                  <option value="all">All Categories</option>
                  <option value="weapon">Weapons</option>
                  <option value="ability">Abilities</option>
                  <option value="armor">Armor</option>
                  <option value="ring">Rings</option>
                  <option value="consumable">Consumables</option>
                </select>
                <select
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value)}
                  className="px-2 py-1 text-xs bg-[#090b12] border border-[#2a3044] text-slate-200 outline-none"
                >
                  <option value="all">All Tiers</option>
                  <option value="T0">T0</option>
                  <option value="T1">T1</option>
                  <option value="T2">T2</option>
                  <option value="T3">T3</option>
                  <option value="T4">T4</option>
                  <option value="UT">UT</option>
                  <option value="POT">POT</option>
                </select>
              </div>
            </div>

            {/* Item Catalog List */}
            <div className="max-h-[230px] overflow-y-auto border border-[#22283a] bg-[#080a10] divide-y divide-[#171b29]">
              {filteredItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 hover:bg-[#121623]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={sprites.dataUrls[item.spriteId]}
                      alt={item.name}
                      className="w-6 h-6 pixelated shrink-0 bg-[#101420] border border-[#262d42] p-0.5"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {item.name}
                        </span>
                        <span
                          className={`text-[9px] font-mono px-1 border shrink-0 ${tierBadgeClass(
                            item.tier
                          )}`}
                        >
                          {item.tier}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        {item.id} · {getItemGoldValue(item)}g
                        {item.minDmg !== undefined ? ` · ${item.minDmg}-${item.maxDmg} dmg` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onGiveItem(item)}
                      className="px-2 py-1 text-[10px] font-semibold bg-amber-600/80 hover:bg-amber-500 text-slate-950 cursor-pointer"
                    >
                      +Inv
                    </button>
                    <button
                      type="button"
                      onClick={() => stageForBag(item)}
                      className="px-2 py-1 text-[10px] font-semibold bg-[#1a2033] hover:bg-[#252d46] border border-[#323b57] text-slate-200 cursor-pointer"
                    >
                      +Bag
                    </button>
                  </div>
                </div>
              ))}
              {filteredItems.length === 0 && (
                <div className="py-6 text-center text-xs font-mono text-slate-500">
                  No matching items.
                </div>
              )}
            </div>

            {/* Custom Bag Builder */}
            <div className="border border-[#242b3f] bg-[#101420] p-2 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-300">
                  Custom Bag Tray ({stagedBagItems.length}/8)
                </span>
                <div className="flex items-center gap-1">
                  {(['brown', 'purple', 'blue', 'white'] as BagTier[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBagTier(t)}
                      className={`px-1.5 py-0.5 text-[10px] font-mono uppercase border cursor-pointer ${
                        bagTier === t
                          ? 'border-amber-400 text-amber-200 bg-amber-950/40'
                          : 'border-[#2c334a] text-slate-400 bg-[#0b0e16]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-8 gap-1">
                {Array.from({ length: 8 }).map((_, i) => {
                  const it = stagedBagItems[i];
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        if (!it) return;
                        setStagedBagItems((prev) => prev.filter((_, idx) => idx !== i));
                      }}
                      title={it ? `Remove ${it.name}` : 'Empty bag slot'}
                      className="aspect-square bg-[#080a10] border border-[#262d42] hover:border-red-400 flex items-center justify-center cursor-pointer"
                    >
                      {it && (
                        <img
                          src={sprites.dataUrls[it.spriteId]}
                          alt={it.name}
                          className="w-5 h-5 pixelated"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={stagedBagItems.length === 0}
                  onClick={() => {
                    onSpawnBag(bagTier, stagedBagItems);
                    setStagedBagItems([]);
                  }}
                  className="flex-1 py-1.5 text-xs font-bold bg-sky-600 hover:bg-sky-500 disabled:bg-[#1a2030] disabled:text-slate-500 text-white cursor-pointer disabled:cursor-not-allowed"
                >
                  Drop {bagTier.toUpperCase()} Bag at Feet
                </button>
                <button
                  type="button"
                  onClick={() => setStagedBagItems([])}
                  className="px-2.5 py-1.5 text-xs bg-[#191e2e] hover:bg-[#232a40] border border-[#2e364f] text-slate-300 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'teleport' && (
          <div className="space-y-3">
            <div className="text-[11px] font-mono text-slate-400 bg-[#080a10] border border-[#202638] px-2.5 py-1.5 flex items-center justify-between">
              <span>Map: {currentMapId}</span>
              <span className="tabular-nums">
                Tile ({playerTile.tx}, {playerTile.ty})
              </span>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">Rooms & Hub</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['NEXUS', 'Nexus Hub'],
                    ['VAULT', 'Vault'],
                    ['AUCTION', 'Auction Hall'],
                    ['HOUSING', 'Housing'],
                    ['TUTORIAL', 'Tutorial'],
                  ] as [MapId, string][]
                ).map(([mapId, label]) => (
                  <button
                    key={mapId}
                    type="button"
                    onClick={() => onTeleport({ mapId })}
                    className="px-2 py-1.5 text-xs font-medium bg-[#131827] hover:bg-[#1c2338] border border-[#2c344d] hover:border-sky-400 text-slate-100 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">Realm Biomes</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['BEACH', 'Beach Spawn'],
                    ['LOWLANDS', 'Lowlands'],
                    ['HIGHLANDS', 'Highlands'],
                    ['GODLANDS', 'Godlands Core'],
                  ] as ['BEACH' | 'LOWLANDS' | 'HIGHLANDS' | 'GODLANDS', string][]
                ).map(([z, label]) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => onTeleport({ mapId: 'REALM', realmZone: z })}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[#131827] hover:bg-[#1c2338] border border-[#2c344d] hover:border-amber-400 text-slate-100 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {fortresses.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                  Godlands Fortresses
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {fortresses.map((f, idx) => (
                    <button
                      key={f.name}
                      type="button"
                      onClick={() => onTeleport({ mapId: 'REALM', fortressIndex: idx })}
                      className="px-2 py-1.5 text-[11px] font-medium bg-rose-950/35 hover:bg-rose-900/50 border border-rose-700/50 hover:border-rose-400 text-rose-100 text-left truncate cursor-pointer"
                    >
                      {f.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#202638] pt-2.5">
              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                Custom Coordinates ({currentMapId})
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={tpX}
                  onChange={(e) => setTpX(e.target.value)}
                  placeholder="Tile X"
                  className="w-24 px-2 py-1 text-xs font-mono bg-[#090b12] border border-[#2a3044] text-slate-100"
                />
                <input
                  type="number"
                  value={tpY}
                  onChange={(e) => setTpY(e.target.value)}
                  placeholder="Tile Y"
                  className="w-24 px-2 py-1 text-xs font-mono bg-[#090b12] border border-[#2a3044] text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    onTeleport({
                      mapId: currentMapId,
                      tileX: Number(tpX) || 0,
                      tileY: Number(tpY) || 0,
                    })
                  }
                  className="flex-1 py-1 text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                >
                  Teleport
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'gold' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-[#080a10] border border-[#22283a] px-3 py-2">
              <span className="text-xs text-slate-400">Account Gold</span>
              <span className="text-sm font-mono font-bold text-amber-300 tabular-nums">
                {gold.toLocaleString()}g
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[100, 1000, 10000, 100000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={busyGold}
                  onClick={() => void handleGrantGold(amt)}
                  className="py-1.5 text-xs font-mono font-bold bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/60 text-amber-200 cursor-pointer disabled:opacity-50"
                >
                  +{amt >= 1000 ? `${amt / 1000}k` : amt}g
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                value={customGold}
                onChange={(e) => setCustomGold(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-[#090b12] border border-[#2a3044] text-slate-100"
                placeholder="Custom Gold"
              />
              <button
                type="button"
                disabled={busyGold}
                onClick={() => void handleGrantGold(Math.round(Number(customGold) || 0))}
                className="px-3 py-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer disabled:opacity-50"
              >
                Give Gold
              </button>
              <button
                type="button"
                disabled={busyGold || gold <= 0}
                onClick={() => void handleGrantGold(-gold)}
                className="px-2.5 py-1.5 text-xs font-semibold bg-red-950/60 hover:bg-red-900/70 border border-red-700/60 text-red-200 cursor-pointer disabled:opacity-50"
              >
                Reset 0
              </button>
            </div>

            <div className="border-t border-[#202638] pt-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-slate-300">Testing Cheats</div>

              <button
                type="button"
                onClick={() => onToggleGodMode(!godMode)}
                className={`w-full py-2 px-3 flex items-center justify-between text-xs font-semibold border cursor-pointer ${
                  godMode
                    ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200'
                    : 'bg-[#121624] border-[#2c344d] text-slate-300 hover:border-slate-400'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Heart className="w-3.5 h-3.5" />
                  Godmode (Invulnerable)
                </span>
                <span className="font-mono">{godMode ? 'ON' : 'OFF'}</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onRefillAll}
                  className="py-1.5 text-xs font-semibold bg-[#131827] hover:bg-[#1c2338] border border-[#2c344d] hover:border-emerald-400 text-emerald-200 cursor-pointer"
                >
                  Full HP/MP/Pots
                </button>
                <button
                  type="button"
                  onClick={() => onLevelUp(1)}
                  className="py-1.5 text-xs font-semibold bg-[#131827] hover:bg-[#1c2338] border border-[#2c344d] hover:border-amber-400 text-amber-200 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  +1 Level
                </button>
                <button
                  type="button"
                  onClick={() => onLevelUp(20)}
                  className="py-1.5 text-xs font-semibold bg-[#131827] hover:bg-[#1c2338] border border-[#2c344d] hover:border-amber-400 text-amber-200 cursor-pointer"
                >
                  Max Lv 20
                </button>
                <button
                  type="button"
                  onClick={onResetLevel}
                  className="py-1.5 text-xs font-semibold bg-red-950/60 hover:bg-red-900/70 border border-red-700/60 hover:border-red-400 text-red-200 cursor-pointer"
                >
                  Reset Lv 1
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
