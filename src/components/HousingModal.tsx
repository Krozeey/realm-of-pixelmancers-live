import React, { useMemo, useState } from 'react';
import { Archive, Coins, FlaskConical, Heart, Home, Lock, Sparkles, X } from 'lucide-react';
import { getItem, getItemGoldValue } from '../game/items';
import { getSpriteBank } from '../game/sprites';
import { ItemDefinition } from '../game/types';

export type HousingStationTab = 'housing_chest' | 'pet_home' | 'potion_station';

interface HousingModalProps {
  isOpen: boolean;
  initialTab: HousingStationTab;
  onClose: () => void;
  gold: number;
  housingTier: number;
  housingChest: (string | null)[];
  inventory: (ItemDefinition | null)[];
  hpPotions: number;
  mpPotions: number;
  onDepositChest: (invIdx: number, chestIdx: number) => Promise<void>;
  onWithdrawChest: (chestIdx: number, invIdx: number) => Promise<void>;
  onBrewPotion: (params: {
    outputItemId: string;
    goldCost: number;
    beltHpUsed: number;
    beltMpUsed: number;
    invIndicesUsed: number[];
  }) => Promise<void>;
}

function tierColor(tier: string): string {
  if (tier === 'UT') return 'text-cyan-300';
  if (tier === 'T4') return 'text-rose-300';
  if (tier === 'T3') return 'text-purple-300';
  if (tier === 'T2') return 'text-sky-300';
  if (tier === 'T1') return 'text-amber-300';
  return 'text-slate-300';
}

export const HousingModal: React.FC<HousingModalProps> = ({
  isOpen,
  initialTab,
  onClose,
  gold,
  housingTier,
  housingChest,
  inventory,
  hpPotions,
  mpPotions,
  onDepositChest,
  onWithdrawChest,
  onBrewPotion,
}) => {
  const sprites = useMemo(() => getSpriteBank(), []);
  const [tab, setTab] = useState<HousingStationTab>(initialTab);
  const [hoveredItem, setHoveredItem] = useState<ItemDefinition | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setNotice(null);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  // Count total HP & MP potions across Belt + Inventory
  const invHpIndices = inventory
    .map((item, i) => (item?.id === 'hp_potion' ? i : -1))
    .filter((i) => i >= 0);
  const invMpIndices = inventory
    .map((item, i) => (item?.id === 'mp_potion' ? i : -1))
    .filter((i) => i >= 0);
  const gearLootIndices = inventory
    .map((item, i) =>
      item && item.category !== 'consumable' && item.tier !== 'T0' ? i : -1
    )
    .filter((i) => i >= 0);

  const totalHpPots = hpPotions + invHpIndices.length;
  const totalMpPots = mpPotions + invMpIndices.length;
  const hasFreeInvAfterBrew = (freedSlotsCount: number) =>
    inventory.some((x) => x === null) || freedSlotsCount > 0;

  const consumePotionsHelper = (hpNeed: number, mpNeed: number) => {
    let beltHp = Math.min(hpPotions, hpNeed);
    const invHpLeft = hpNeed - beltHp;
    const invHpPicked = invHpIndices.slice(0, invHpLeft);

    let beltMp = Math.min(mpPotions, mpNeed);
    const invMpLeft = mpNeed - beltMp;
    const invMpPicked = invMpIndices.slice(0, invMpLeft);

    return {
      beltHpUsed: beltHp,
      beltMpUsed: beltMp,
      invIndices: [...invHpPicked, ...invMpPicked],
    };
  };

  const handleDepositChest = async (invIdx: number) => {
    if (busy || !inventory[invIdx]) return;
    const openIdx = housingChest.findIndex((x) => !x);
    if (openIdx === -1) {
      setNotice({ kind: 'err', text: 'Your 4-slot Starter Chest is full!' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await onDepositChest(invIdx, openIdx);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to store item.' });
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawChest = async (chestIdx: number) => {
    if (busy || !housingChest[chestIdx]) return;
    const openInv = inventory.findIndex((x) => x === null);
    if (openInv === -1) {
      setNotice({ kind: 'err', text: 'Your character inventory is full!' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await onWithdrawChest(chestIdx, openInv);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to withdraw item.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCraftGreaterHp = async () => {
    if (busy || totalHpPots < 2 || gold < 10) return;
    const plan = consumePotionsHelper(2, 0);
    if (!hasFreeInvAfterBrew(plan.invIndices.length)) {
      setNotice({ kind: 'err', text: 'Free 1 inventory slot to hold the brewed potion.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await onBrewPotion({
        outputItemId: 'greater_hp_potion',
        goldCost: 10,
        beltHpUsed: plan.beltHpUsed,
        beltMpUsed: 0,
        invIndicesUsed: plan.invIndices,
      });
      setNotice({ kind: 'ok', text: 'Brewed Greater Health Potion (+220 HP)!' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Alchemy failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCraftGreaterMp = async () => {
    if (busy || totalMpPots < 2 || gold < 10) return;
    const plan = consumePotionsHelper(0, 2);
    if (!hasFreeInvAfterBrew(plan.invIndices.length)) {
      setNotice({ kind: 'err', text: 'Free 1 inventory slot to hold the brewed potion.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await onBrewPotion({
        outputItemId: 'greater_mp_potion',
        goldCost: 10,
        beltHpUsed: 0,
        beltMpUsed: plan.beltMpUsed,
        invIndicesUsed: plan.invIndices,
      });
      setNotice({ kind: 'ok', text: 'Brewed Greater Magic Potion (+220 MP)!' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Alchemy failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCraftElixir = async () => {
    if (busy || totalHpPots < 1 || totalMpPots < 1 || gearLootIndices.length < 1 || gold < 10) {
      return;
    }
    const plan = consumePotionsHelper(1, 1);
    const invIndicesUsed = [...plan.invIndices, gearLootIndices[0]];
    if (!hasFreeInvAfterBrew(invIndicesUsed.length)) {
      setNotice({ kind: 'err', text: 'Free 1 inventory slot to hold the brewed elixir.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await onBrewPotion({
        outputItemId: 'elixir_renewal',
        goldCost: 10,
        beltHpUsed: plan.beltHpUsed,
        beltMpUsed: plan.beltMpUsed,
        invIndicesUsed,
      });
      setNotice({ kind: 'ok', text: 'Brewed Elixir of Renewal (+160 HP & +160 MP)!' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Alchemy failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-3xl bg-[#141722] border border-[#363d54] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#0e1018] border-b border-[#262c3f]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#171b29] border border-emerald-500/40 flex items-center justify-center">
              <Home className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">
                Personal Homestead · Tier {housingTier} Cottage
              </h2>
              <p className="text-[11px] font-mono text-slate-400">
                Your private sanctuary · Upgradable chest, pet home &amp; potion station
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="px-2.5 py-1 bg-[#181c2a] border border-amber-500/40 flex items-center gap-1.5 text-xs font-mono font-bold text-amber-300 tabular-nums">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              {gold.toLocaleString()}g
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white bg-[#1a1e2c] border border-[#2d3348] hover:border-slate-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Station Switcher */}
        <div className="px-5 pt-3 bg-[#10131c] border-b border-[#23283a] flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTab('housing_chest');
              setNotice(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 border-t border-x cursor-pointer ${
              tab === 'housing_chest'
                ? 'bg-[#141722] border-[#363d54] text-amber-300'
                : 'bg-[#0b0d14] border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            Small Chest (4 Slots)
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('pet_home');
              setNotice(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 border-t border-x cursor-pointer ${
              tab === 'pet_home'
                ? 'bg-[#141722] border-[#363d54] text-pink-300'
                : 'bg-[#0b0d14] border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            Pet Home
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('potion_station');
              setNotice(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 border-t border-x cursor-pointer ${
              tab === 'potion_station'
                ? 'bg-[#141722] border-[#363d54] text-emerald-300'
                : 'bg-[#0b0d14] border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Potion Station
          </button>
        </div>

        {notice && (
          <div
            className={`mx-5 mt-3 px-3 py-1.5 text-xs font-mono border ${
              notice.kind === 'ok'
                ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                : 'bg-red-950/60 border-red-700/60 text-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="p-5">
          {/* SMALL CHEST */}
          {tab === 'housing_chest' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0d1018] border border-[#252b3d] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                      Small Homestead Chest (4 Slots)
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Click to withdraw
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {Array.from({ length: 4 }, (_, idx) => {
                      const itemId = housingChest[idx];
                      const item = itemId ? getItem(itemId) ?? null : null;
                      return (
                        <button
                          key={`chest_${idx}`}
                          type="button"
                          disabled={!item || busy}
                          onClick={() => void handleWithdrawChest(idx)}
                          onMouseEnter={() => setHoveredItem(item)}
                          onMouseLeave={() => setHoveredItem(null)}
                          className={`relative aspect-square border flex items-center justify-center ${
                            item
                              ? 'bg-[#121622] border-amber-500/60 hover:border-sky-400 cursor-pointer'
                              : 'bg-[#090b10] border-[#262d40] cursor-default'
                          }`}
                        >
                          {item ? (
                            <>
                              <img
                                src={sprites.dataUrls[item.spriteId]}
                                alt={item.name}
                                className="w-7 h-7 pixelated"
                              />
                              <span className={`absolute bottom-0.5 right-1 text-[8px] font-mono font-bold ${tierColor(item.tier)}`}>
                                {item.tier}
                              </span>
                            </>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-700">{idx + 1}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-1 opacity-60">
                    {Array.from({ length: 4 }, (_, idx) => (
                      <div
                        key={`chest_locked_${idx}`}
                        className="aspect-square bg-[#080a0f] border border-[#1f2434] flex flex-col items-center justify-center"
                      >
                        <Lock className="w-3.5 h-3.5 text-slate-500" />
                        <span className="text-[8px] font-mono text-slate-500 mt-0.5">Tier 2</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#0d1018] border border-[#252b3d] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Character Inventory
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Click to store
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {inventory.map((item, idx) => (
                      <button
                        key={`hc_inv_${idx}`}
                        type="button"
                        disabled={!item || busy}
                        onClick={() => void handleDepositChest(idx)}
                        onMouseEnter={() => setHoveredItem(item)}
                        onMouseLeave={() => setHoveredItem(null)}
                        className={`relative aspect-square border flex items-center justify-center ${
                          item
                            ? 'bg-[#121622] border-[#2e354a] hover:border-amber-400 cursor-pointer'
                            : 'bg-[#090b10] border-[#1f2434] cursor-default'
                        }`}
                      >
                        {item ? (
                          <>
                            <img
                              src={sprites.dataUrls[item.spriteId]}
                              alt={item.name}
                              className="w-7 h-7 pixelated"
                            />
                            <span className={`absolute bottom-0.5 right-1 text-[8px] font-mono font-bold ${tierColor(item.tier)}`}>
                              {item.tier}
                            </span>
                          </>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-700">{idx + 1}</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="h-[52px] overflow-hidden bg-[#0b0d14] border border-[#23293c] px-3 py-2 flex items-center justify-between text-xs">
                {hoveredItem ? (
                  <>
                    <span className={`font-semibold truncate ${tierColor(hoveredItem.tier)}`}>
                      {hoveredItem.name} ({hoveredItem.tier}) —{' '}
                      <span className="font-normal text-slate-300">{hoveredItem.description}</span>
                    </span>
                    <span className="font-mono text-amber-300 font-bold shrink-0 ml-2">
                      {getItemGoldValue(hoveredItem)}g
                    </span>
                  </>
                ) : (
                  <span className="font-mono text-slate-500">
                    Your 4 starter chest slots persist across runs. Housing upgrades will unlock extra storage rows later.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* PET HOME */}
          {tab === 'pet_home' && (
            <div className="space-y-4">
              <div className="bg-[#0d1018] border border-[#252b3d] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-pink-300">
                      Pet Sanctuary &amp; Egg Incubator
                    </h3>
                    <p className="text-xs text-slate-400">
                      Dedicated home for hatching upcoming Pet Eggs dropped by Realm bosses.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 text-[11px] font-mono bg-[#181c2a] border border-pink-500/30 text-pink-200">
                    0 / 2 Incubators Active
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[1, 2].map((slot) => (
                    <div
                      key={slot}
                      className="bg-[#090b10] border border-dashed border-[#343c54] p-4 flex items-center gap-3"
                    >
                      <div className="w-11 h-11 bg-[#121622] border border-[#2a3147] flex items-center justify-center">
                        <Sparkles className="w-5 h-5 text-pink-400/60" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-slate-200">
                          Pet Egg Incubator #{slot}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Empty · Pet Eggs update coming soon
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#0d1018] border border-[#252b3d] p-4 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Homestead Upgrade Roadmap
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-3 bg-emerald-950/35 border border-emerald-500/60">
                    <div className="font-bold text-emerald-300">Tier 1 · Starter Cottage</div>
                    <div className="text-[11px] text-slate-300 mt-1">
                      4-Slot Chest, Starter Pet Home &amp; Basic Potion Station.
                    </div>
                    <div className="text-[10px] font-mono text-emerald-400 mt-2">ACTIVE</div>
                  </div>
                  <div className="p-3 bg-[#090b10] border border-[#242a3d] opacity-80">
                    <div className="font-bold text-slate-200 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      Tier 2 · Timber Manor
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      8-Slot Chest, Dual Pet Nest &amp; Stat Potion Brewing.
                    </div>
                    <div className="text-[10px] font-mono text-amber-400 mt-2">UPCOMING UPGRADE</div>
                  </div>
                  <div className="p-3 bg-[#090b10] border border-[#242a3d] opacity-80">
                    <div className="font-bold text-slate-200 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      Tier 3 · Arcane Estate
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      12-Slot Chest, Rare Egg Hatchery &amp; Mythic Alchemist.
                    </div>
                    <div className="text-[10px] font-mono text-amber-400 mt-2">UPCOMING UPGRADE</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* POTION STATION */}
          {tab === 'potion_station' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400 bg-[#0d1018] border border-[#252b3d] px-3.5 py-2">
                <span>
                  Available Materials: <strong className="text-red-300">{totalHpPots} HP Pots</strong> ·{' '}
                  <strong className="text-blue-300">{totalMpPots} MP Pots</strong> ·{' '}
                  <strong className="text-amber-300">{gearLootIndices.length} T1+ Gear</strong>
                </span>
                <span>Outputs go to Character Inventory</span>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {/* Recipe 1: Greater HP Potion */}
                <div className="bg-[#0d1018] border border-[#252b3d] p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={sprites.dataUrls['item_greater_hp_pot']}
                      alt="Greater Health Potion"
                      className="w-9 h-9 pixelated bg-[#090b10] border border-[#2c334a] p-1"
                    />
                    <div>
                      <div className="text-sm font-bold text-red-300">Greater Health Potion</div>
                      <div className="text-xs text-slate-300">Restores 220 HP instantly from inventory.</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        Requires: 2x Health Potion ({Math.min(2, totalHpPots)}/2) + 10g
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || totalHpPots < 2 || gold < 10}
                    onClick={() => void handleCraftGreaterHp()}
                    className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-[#1e2332] disabled:text-slate-500 text-white cursor-pointer disabled:cursor-not-allowed"
                  >
                    Brew (10g)
                  </button>
                </div>

                {/* Recipe 2: Greater MP Potion */}
                <div className="bg-[#0d1018] border border-[#252b3d] p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={sprites.dataUrls['item_greater_mp_pot']}
                      alt="Greater Magic Potion"
                      className="w-9 h-9 pixelated bg-[#090b10] border border-[#2c334a] p-1"
                    />
                    <div>
                      <div className="text-sm font-bold text-sky-300">Greater Magic Potion</div>
                      <div className="text-xs text-slate-300">Restores 220 MP instantly from inventory.</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        Requires: 2x Magic Potion ({Math.min(2, totalMpPots)}/2) + 10g
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || totalMpPots < 2 || gold < 10}
                    onClick={() => void handleCraftGreaterMp()}
                    className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-[#1e2332] disabled:text-slate-500 text-white cursor-pointer disabled:cursor-not-allowed"
                  >
                    Brew (10g)
                  </button>
                </div>

                {/* Recipe 3: Elixir of Renewal */}
                <div className="bg-[#0d1018] border border-[#252b3d] p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={sprites.dataUrls['item_elixir_renewal']}
                      alt="Elixir of Renewal"
                      className="w-9 h-9 pixelated bg-[#090b10] border border-[#2c334a] p-1"
                    />
                    <div>
                      <div className="text-sm font-bold text-purple-300">Elixir of Renewal</div>
                      <div className="text-xs text-slate-300">Dual-brew restoring 160 HP and 160 MP.</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        Requires: 1x HP Pot + 1x MP Pot + 1x T1+ Loot ({Math.min(1, gearLootIndices.length)}/1) + 10g
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      busy || totalHpPots < 1 || totalMpPots < 1 || gearLootIndices.length < 1 || gold < 10
                    }
                    onClick={() => void handleCraftElixir()}
                    className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-[#1e2332] disabled:text-slate-500 text-white cursor-pointer disabled:cursor-not-allowed"
                  >
                    Brew (10g)
                  </button>
                </div>

                {/* Locked Tier 2 preview */}
                <div className="bg-[#090b10] border border-[#22273a] px-3 py-2.5 flex items-center justify-between gap-3 opacity-75">
                  <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      Tier 2 Homestead Upgrade unlocks Stat Potion Transmutation (ATT / DEF / SPD / DEX brews)
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-amber-400 shrink-0">TIER 2</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
