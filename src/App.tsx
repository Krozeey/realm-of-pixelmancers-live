import { useEffect, useRef, useState } from 'react';
import { AuctionHouseModal } from './components/AuctionHouseModal';
import { AuthScreen } from './components/AuthScreen';
import { DeathModal } from './components/DeathModal';
import { GameHUD } from './components/GameHUD';
import { HousingModal, HousingStationTab } from './components/HousingModal';
import { QuickSellModal } from './components/QuickSellModal';
import { SettingsModal } from './components/SettingsModal';
import { TitleOverlay } from './components/TitleOverlay';
import { VaultModal } from './components/VaultModal';
import {
  User,
  UserAccountProfile,
  adjustAccountGold,
  auth,
  claimPendingRefunds,
  createCloudCharacter,
  deleteCloudCharacter,
  ensureUserProfile,
  fetchUserCharacters,
  formatAccountLabel,
  onAuthStateChanged,
  saveAccountHousingChest,
  saveAccountVault,
  signOut,
  updateCloudCharacter,
  updateUserProfileStats,
} from './firebase';
import { retroAudio } from './game/audio';
import { GameEngine } from './game/engine';
import { getItem } from './game/items';
import { PeerMultiplayerClient } from './game/multiplayer';
import { MAX_CHARACTER_SLOTS } from './game/roster';
import { ClassId, DeathSummary, HudSnapshot, ItemDefinition, SavedCharacter } from './game/types';
import { NpcActionId } from './game/world';

const INITIAL_HUD: HudSnapshot = {
  phase: 'TITLE',
  zone: 'TUTORIAL',
  mapId: 'TUTORIAL',
  roomLabel: 'TUTORIAL',
  activeCharacterId: null,
  username: 'PixelHero',
  gold: 0,
  classId: 'wizard',
  className: 'Wizard',
  level: 1,
  xp: 0,
  xpToNext: 127,
  fame: 0,
  bestFame: 0,
  hp: 120,
  mp: 100,
  baseStats: { maxHp: 120, maxMp: 100, att: 12, def: 0, spd: 15, dex: 16, vit: 12, wis: 14 },
  totalStats: { maxHp: 120, maxMp: 110, att: 12, def: 3, spd: 15, dex: 16, vit: 12, wis: 14 },
  equipment: {
    weapon: getItem('staff_t0'),
    ability: getItem('spell_t0'),
    armor: getItem('robe_t0'),
    ring: null,
  },
  inventory: new Array(8).fill(null),
  hpPotions: 3,
  mpPotions: 2,
  maxPotions: 6,
  nearbyBag: null,
  nearPortal: false,
  nearbyInteractable: null,
  kills: 0,
  godKills: 0,
  cameraAngleDeg: 0,
  offCenterCamera: false,
  autoFire: false,
  muted: false,
  highestZone: 'TUTORIAL',
  tutorialCleared: false,
  tutorialHint: '',
  cloaked: false,
};

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const multiplayerRef = useRef<PeerMultiplayerClient | null>(null);
  const currentUserRef = useRef<User | null>(null);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accountProfile, setAccountProfile] = useState<UserAccountProfile | null>(null);
  const [activeNpcModal, setActiveNpcModal] = useState<NpcActionId | null>(null);
  const activeNpcModalRef = useRef<NpcActionId | null>(null);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [roster, setRoster] = useState<SavedCharacter[]>([]);
  const [deathSummary, setDeathSummary] = useState<DeathSummary | null>(null);
  const [minimapZoom, setMinimapZoom] = useState<number>(1.6);
  const minimapZoomRef = useRef<number>(1.6);

  useEffect(() => {
    minimapZoomRef.current = minimapZoom;
  }, [minimapZoom]);

  useEffect(() => {
    activeNpcModalRef.current = activeNpcModal;
    if (activeNpcModal) {
      engineRef.current?.clearInputs();
    }
  }, [activeNpcModal]);

  // Settings & Optimisations with localStorage persistence
  const [fpsLimit, setFpsLimit] = useState<number>(() => {
    try {
      const v = localStorage.getItem('rop_fps_limit');
      return v ? Number(v) : 60;
    } catch {
      return 60;
    }
  });
  const [vsync, setVsync] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('rop_vsync');
      return v !== null ? v === 'true' : true;
    } catch {
      return true;
    }
  });
  const [brightness, setBrightness] = useState<number>(() => {
    try {
      const v = localStorage.getItem('rop_brightness');
      return v ? Number(v) : 100;
    } catch {
      return 100;
    }
  });
  const [showShadows, setShowShadows] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('rop_shadows');
      return v !== null ? v === 'true' : true;
    } catch {
      return true;
    }
  });
  const [autoFireKey, setAutoFireKey] = useState<string>(() => {
    try {
      return localStorage.getItem('rop_key_autofire') || 'T';
    } catch {
      return 'T';
    }
  });
  const [abilityKey, setAbilityKey] = useState<string>(() => {
    try {
      return localStorage.getItem('rop_key_ability') || 'Space';
    } catch {
      return 'Space';
    }
  });
  const [nexusKey, setNexusKey] = useState<string>(() => {
    try {
      return localStorage.getItem('rop_key_nexus') || 'R';
    } catch {
      return 'R';
    }
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const isSettingsOpenRef = useRef(false);

  useEffect(() => {
    isSettingsOpenRef.current = isSettingsOpen;
    if (isSettingsOpen) {
      engineRef.current?.clearInputs();
    }
  }, [isSettingsOpen]);

  const fpsLimitRef = useRef(fpsLimit);
  const autoFireKeyRef = useRef(autoFireKey);
  const abilityKeyRef = useRef(abilityKey);
  const nexusKeyRef = useRef(nexusKey);
  const showShadowsRef = useRef(showShadows);

  useEffect(() => {
    fpsLimitRef.current = fpsLimit;
    try {
      localStorage.setItem('rop_fps_limit', String(fpsLimit));
    } catch {}
  }, [fpsLimit]);

  useEffect(() => {
    try {
      localStorage.setItem('rop_vsync', String(vsync));
    } catch {}
  }, [vsync]);

  useEffect(() => {
    try {
      localStorage.setItem('rop_brightness', String(brightness));
    } catch {}
  }, [brightness]);

  useEffect(() => {
    showShadowsRef.current = showShadows;
    try {
      localStorage.setItem('rop_shadows', String(showShadows));
    } catch {}
    engineRef.current?.setShowShadows(showShadows);
  }, [showShadows]);

  useEffect(() => {
    autoFireKeyRef.current = autoFireKey;
    abilityKeyRef.current = abilityKey;
    nexusKeyRef.current = nexusKey;
    try {
      localStorage.setItem('rop_key_autofire', autoFireKey);
      localStorage.setItem('rop_key_ability', abilityKey);
      localStorage.setItem('rop_key_nexus', nexusKey);
    } catch {}
    engineRef.current?.setKeybinds({
      autoFire: autoFireKey,
      ability: abilityKey,
      nexus: nexusKey,
    });
  }, [autoFireKey, abilityKey, nexusKey]);

  const updateGoldState = (nextGold: number) => {
    setAccountProfile((prev) => (prev ? { ...prev, gold: nextGold } : prev));
    engineRef.current?.setGold(nextGold);
  };

  // Listen to Firebase Auth state and load player's Firestore profile & characters
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      currentUserRef.current = nextUser;
      setUser(nextUser);
      setAuthReady(true);
      setDeathSummary(null);
      setCloudError(null);

      if (!nextUser) {
        setAccountProfile(null);
        setActiveNpcModal(null);
        setRoster([]);
        setLoadingRoster(false);
        engineRef.current?.resetToTitle();
        return;
      }

      setLoadingRoster(true);
      try {
        const [profile, chars] = await Promise.all([
          ensureUserProfile(nextUser),
          fetchUserCharacters(nextUser.uid),
        ]);
        if (currentUserRef.current?.uid !== nextUser.uid) return;
        setAccountProfile(profile);
        setRoster(chars);
        engineRef.current?.setAccountContext(profile.bestFame, profile.lastUsername, profile.gold);

        // Claim any outbid auction refunds accrued while away
        void claimPendingRefunds(nextUser.uid)
          .then((res) => {
            if (currentUserRef.current?.uid === nextUser.uid && res.totalGold > 0) {
              setAccountProfile((prev) => (prev ? { ...prev, gold: res.newGold } : prev));
              engineRef.current?.setGold(res.newGold);
            }
          })
          .catch(() => {});
      } catch (err) {
        console.error('Failed loading player cloud profile:', err);
        setCloudError('Could not load saved characters from Firestore. Check your connection.');
      } finally {
        if (currentUserRef.current?.uid === nextUser.uid) {
          setLoadingRoster(false);
        }
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    const engine = new GameEngine(
      (snapshot) => setHud(snapshot),
      (summary) => {
        setDeathSummary(summary);
      },
      {
        onCharacterCreated: (char) => {
          const uid = currentUserRef.current?.uid;
          setRoster((prev) => [...prev, char].slice(0, MAX_CHARACTER_SLOTS));
          if (uid) {
            void createCloudCharacter(uid, char).catch((err) => {
              console.error('Cloud character creation failed:', err);
            });
          }
        },
        onCharacterUpdated: (char) => {
          const uid = currentUserRef.current?.uid;
          setRoster((prev) => {
            const idx = prev.findIndex((c) => c.id === char.id);
            if (idx < 0) return prev;
            const next = [...prev];
            next[idx] = char;
            return next;
          });
          if (uid) {
            void updateCloudCharacter(uid, char).catch((err) => {
              console.error('Cloud character save failed:', err);
            });
          }
        },
        onCharacterDeleted: (id) => {
          const uid = currentUserRef.current?.uid;
          setRoster((prev) => prev.filter((c) => c.id !== id));
          if (uid) {
            void deleteCloudCharacter(uid, id).catch((err) => {
              console.error('Cloud character delete failed:', err);
            });
          }
        },
        onBestFameChanged: (bestFame) => {
          const uid = currentUserRef.current?.uid;
          if (uid) {
            void updateUserProfileStats(uid, { bestFame }).catch((err) => {
              console.error('Best fame update failed:', err);
            });
          }
        },
        onUsernameChanged: (lastUsername) => {
          const uid = currentUserRef.current?.uid;
          if (uid) {
            void updateUserProfileStats(uid, { lastUsername }).catch((err) => {
              console.error('Username update failed:', err);
            });
          }
        },
        onNpcInteract: (actionId) => {
          setActiveNpcModal(actionId);
        },
      }
    );
    engineRef.current = engine;
    engine.setKeybinds({
      autoFire: autoFireKeyRef.current,
      ability: abilityKeyRef.current,
      nexus: nexusKeyRef.current,
    });
    engine.setShowShadows(showShadowsRef.current);

    const resizeCanvas = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      engine.setCanvasSize(w, h);
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resizeCanvas()) : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentUserRef.current) return;
      if (e.key === 'Escape') {
        if (activeNpcModalRef.current) {
          setActiveNpcModal(null);
          return;
        }
        if (isSettingsOpenRef.current) {
          setIsSettingsOpen(false);
          return;
        }
      }
      if (activeNpcModalRef.current || isSettingsOpenRef.current) return;
      if (isTypingTarget(e.target)) return;
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      engine.handleKeyDown(e.key === ' ' ? 'Space' : e.key);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!currentUserRef.current) return;
      if (activeNpcModalRef.current || isSettingsOpenRef.current) return;
      if (isTypingTarget(e.target)) return;
      engine.handleKeyUp(e.key === ' ' ? 'Space' : e.key);
    };

    const onBlur = () => engine.clearInputs();

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let rafId = 0;
    let lastTime = performance.now();
    let lastRenderTime = performance.now();

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);

      const targetFps = fpsLimitRef.current;
      if (targetFps > 0 && targetFps < 240) {
        const interval = 1000 / targetFps;
        if (now - lastRenderTime < interval - 1.5) {
          return;
        }
        lastRenderTime = now - ((now - lastRenderTime) % interval);
      } else {
        lastRenderTime = now;
      }

      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      engine.update(dt);

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        engine.render(ctx);
      }

      const mm = minimapRef.current;
      const mmCtx = mm?.getContext('2d');
      if (mm && mmCtx) {
        engine.renderMinimap(mmCtx, mm.width, mm.height, minimapZoomRef.current);
      }
    };

    rafId = requestAnimationFrame(frame);

    // Initialize PeerJS multiplayer bridge attached to the active GameEngine
    const mpClient = new PeerMultiplayerClient({
      getLocalState: () => engine.getLocalNetworkState(),
      onRemoteState: (peerId, payload) => engine.upsertRemotePlayer(peerId, payload),
      onRemoteLeave: (peerId) => engine.removeRemotePlayer(peerId),
      onClearAllRemotes: () => engine.clearRemotePlayers(),
    });
    multiplayerRef.current = mpClient;

    const onBeforeUnload = () => {
      mpClient.destroy();
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      mpClient.destroy();
      multiplayerRef.current = null;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Join rooms/nexus & connect to WebRTC peers whenever player enters a playable zone
  useEffect(() => {
    const client = multiplayerRef.current;
    if (!client) return;

    if (authReady && user && hud.phase === 'PLAYING') {
      void client.enterZone(hud.mapId, user.uid, hud.username);
    } else {
      void client.leave();
    }
  }, [authReady, user?.uid, hud.phase, hud.mapId]);

  const handlePlayCharacter = (character: SavedCharacter) => {
    setDeathSummary(null);
    engineRef.current?.loadSavedCharacter(character);
  };

  const handleDeleteCharacter = (id: string) => {
    const uid = currentUserRef.current?.uid;
    setRoster((prev) => prev.filter((c) => c.id !== id));
    if (uid) {
      void deleteCloudCharacter(uid, id).catch((err) => {
        console.error('Failed deleting character:', err);
      });
    }
  };

  const handleStartNewCharacter = (
    classId: ClassId,
    username: string,
    skipTutorial: boolean
  ) => {
    if (roster.length >= MAX_CHARACTER_SLOTS) return;
    setDeathSummary(null);
    engineRef.current?.startGame(skipTutorial, classId, username);
  };

  const handlePlayAgain = () => {
    setDeathSummary(null);
    engineRef.current?.initNewRun(true, false);
  };

  const handleChangeCharacter = () => {
    setDeathSummary(null);
    engineRef.current?.returnToCharacterSelect();
  };

  const handleSignOut = async () => {
    setDeathSummary(null);
    engineRef.current?.resetToTitle();
    await signOut(auth);
  };

  return (
    <div className="w-screen h-screen bg-[#0b0d12] flex overflow-hidden">
      {/* Main Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 h-full overflow-hidden">
        <canvas
          ref={canvasRef}
          style={brightness !== 100 ? { filter: `brightness(${brightness}%)` } : undefined}
          className="block w-full h-full cursor-crosshair pixelated"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            engineRef.current?.handleMouseMove(e.clientX - rect.left, e.clientY - rect.top);
          }}
          onMouseDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            engineRef.current?.handleMouseDown(
              e.button,
              e.clientX - rect.left,
              e.clientY - rect.top
            );
          }}
          onMouseUp={(e) => engineRef.current?.handleMouseUp(e.button)}
          onMouseLeave={() => engineRef.current?.handleMouseUp(0)}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Interactive Portal or NPC Prompt */}
        {user && hud.phase === 'PLAYING' && hud.nearbyInteractable && !activeNpcModal && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10">
            <button
              type="button"
              onClick={() => engineRef.current?.interact()}
              className={`px-5 py-2.5 bg-[#121622]/95 border-2 text-sm font-semibold shadow-xl transition-colors cursor-pointer whitespace-nowrap ${
                hud.nearbyInteractable.kind === 'npc'
                  ? 'border-amber-400 text-amber-100 hover:bg-amber-900/60'
                  : 'border-sky-400 text-sky-100 hover:bg-sky-900/80'
              }`}
            >
              {hud.nearbyInteractable.prompt}
            </button>
          </div>
        )}

        {/* Tutorial Objective Banner */}
        {user && hud.phase === 'PLAYING' && hud.zone === 'TUTORIAL' && !hud.nearbyInteractable && hud.tutorialHint && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-[#0d1018]/90 border border-amber-500/50 px-4 py-1.5 text-xs font-mono text-amber-200 whitespace-nowrap">
            {hud.tutorialHint}
          </div>
        )}

        {/* Helpful Nexus Hint Banner */}
        {user && hud.phase === 'PLAYING' && hud.mapId === 'NEXUS' && !hud.nearbyInteractable && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-[#0d1018]/85 border border-[#2d3448] px-4 py-1.5 text-xs font-mono text-slate-300 whitespace-nowrap">
            Portals: N (Realm) · NW (Vault) · NE (Auction House) · SW (Housing) · Quick-Sell NPC by spawn
          </div>
        )}

        {/* Helpful Sub-Room Hint Banner */}
        {user &&
          hud.phase === 'PLAYING' &&
          (hud.mapId === 'VAULT' || hud.mapId === 'AUCTION' || hud.mapId === 'HOUSING') &&
          !hud.nearbyInteractable && (
            <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-[#0d1018]/85 border border-[#2d3448] px-4 py-1.5 text-xs font-mono text-slate-300 whitespace-nowrap">
              {hud.mapId === 'VAULT'
                ? 'Walk to Keeper Aldric to open your Vault · South Portal or [R] returns to Nexus'
                : hud.mapId === 'AUCTION'
                ? 'Walk to Auctioneer Vance to browse or post auctions · South Portal or [R] returns to Nexus'
                : 'Interact with Small Chest, Pet Home, or Potion Station · South Portal or [R] returns to Nexus'}
            </div>
          )}

        {cloudError && user && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-red-950/90 border border-red-500 px-4 py-2 text-xs font-mono text-red-100">
            {cloudError}
          </div>
        )}

        {user && hud.phase === 'TITLE' && (
          <TitleOverlay
            userEmail={formatAccountLabel(user)}
            gold={accountProfile?.gold ?? hud.gold}
            loadingRoster={loadingRoster}
            bestFame={hud.bestFame}
            roster={roster}
            initialClassId={hud.classId}
            initialUsername={hud.username}
            onPlayCharacter={handlePlayCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onStartNewCharacter={handleStartNewCharacter}
            onSignOut={handleSignOut}
          />
        )}

        {user && hud.phase === 'DEAD' && deathSummary && (
          <DeathModal
            summary={deathSummary}
            onPlayAgain={handlePlayAgain}
            onChangeCharacter={handleChangeCharacter}
          />
        )}
        {/* Full Auth Gate over live slowly moving Realm backdrop */}
        {!authReady && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#090b10]/70 backdrop-blur-[2px] text-sm font-mono text-slate-300">
            Connecting to Realm of Pixelmancers...
          </div>
        )}
        {authReady && !user && <AuthScreen />}
      </div>

      {/* Classic RotMG Right-Side HUD Panel (shown once signed in) */}
      {authReady && user && (
        <GameHUD
          hud={hud}
          minimapRef={minimapRef}
          minimapZoom={minimapZoom}
          onZoomChange={(delta) =>
            setMinimapZoom((z) => Math.max(0.4, Math.min(5.0, Number((z + delta).toFixed(2)))))
          }
          onUseHpPot={() => engineRef.current?.useHpPotion()}
          onUseMpPot={() => engineRef.current?.useMpPotion()}
          onClickInventory={(idx) => engineRef.current?.clickInventorySlot(idx)}
          onDropInventory={(idx) => engineRef.current?.dropInventorySlot(idx)}
          onUnequip={(slot) => engineRef.current?.unequipSlot(slot)}
          onPickupBagItem={(idx) => engineRef.current?.pickupFromNearbyBag(idx)}
          onTakeAllBag={() => engineRef.current?.takeAllFromNearbyBag()}
          onTeleportNexus={() => engineRef.current?.teleportToNexus()}
          onToggleOffCenter={() => engineRef.current?.toggleOffCenterCamera()}
          onResetCamera={() => engineRef.current?.resetCameraAngle()}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onReturnToCharacters={handleChangeCharacter}
          autoFireKey={autoFireKey}
          abilityKey={abilityKey}
        />
      )}

      {/* Quick-Sell Merchant Modal */}
      {user && accountProfile && (
        <QuickSellModal
          isOpen={activeNpcModal === 'quick_sell'}
          onClose={() => setActiveNpcModal(null)}
          gold={accountProfile.gold}
          inventory={hud.inventory}
          hpPotions={hud.hpPotions}
          mpPotions={hud.mpPotions}
          onSellItems={async ({ inventoryIndices, beltHpCount, beltMpCount, totalGold }) => {
            const nextGold = await adjustAccountGold(user.uid, totalGold);
            updateGoldState(nextGold);
            if (inventoryIndices.length > 0) {
              engineRef.current?.removeInventoryItems(inventoryIndices);
            }
            if (beltHpCount > 0 || beltMpCount > 0) {
              engineRef.current?.spendBeltPotions(beltHpCount, beltMpCount);
            }
            retroAudio.playPotion();
            engineRef.current?.notifyAction(`+${totalGold}g`, '#fbbf24');
          }}
        />
      )}

      {/* Account Vault Modal (6 unlocked + 4 paywall-locked) */}
      {user && accountProfile && (
        <VaultModal
          isOpen={activeNpcModal === 'vault'}
          onClose={() => setActiveNpcModal(null)}
          vaultSlotsUnlocked={accountProfile.vaultSlotsUnlocked}
          vaultItems={accountProfile.vaultItems}
          inventory={hud.inventory}
          onDepositFromInventory={async (invIdx, vaultIdx) => {
            const item = hud.inventory[invIdx];
            if (!item) return;
            const nextVault = [...accountProfile.vaultItems];
            nextVault[vaultIdx] = item.id;
            const saved = await saveAccountVault(
              user.uid,
              nextVault,
              accountProfile.vaultSlotsUnlocked
            );
            setAccountProfile((prev) => (prev ? { ...prev, vaultItems: saved } : prev));
            engineRef.current?.setInventorySlot(invIdx, null);
            retroAudio.playPotion();
          }}
          onWithdrawToInventory={async (vaultIdx, invIdx) => {
            const id = accountProfile.vaultItems[vaultIdx];
            if (!id) return;
            const item = getItem(id);
            if (!item) return;
            const nextVault = [...accountProfile.vaultItems];
            nextVault[vaultIdx] = null;
            const saved = await saveAccountVault(
              user.uid,
              nextVault,
              accountProfile.vaultSlotsUnlocked
            );
            setAccountProfile((prev) => (prev ? { ...prev, vaultItems: saved } : prev));
            engineRef.current?.setInventorySlot(invIdx, item);
            retroAudio.playPotion();
          }}
        />
      )}

      {/* WoW-Style Grand Auction House Modal */}
      {user && accountProfile && (
        <AuctionHouseModal
          isOpen={activeNpcModal === 'auction'}
          onClose={() => setActiveNpcModal(null)}
          uid={user.uid}
          username={hud.username}
          gold={accountProfile.gold}
          inventory={hud.inventory}
          vaultSlotsUnlocked={accountProfile.vaultSlotsUnlocked}
          vaultItems={accountProfile.vaultItems}
          onGoldChange={(nextGold) => updateGoldState(nextGold)}
          onRemoveInventorySlot={(idx) => engineRef.current?.setInventorySlot(idx, null)}
          onRemoveVaultSlot={async (vaultIdx) => {
            const nextVault = [...accountProfile.vaultItems];
            nextVault[vaultIdx] = null;
            const saved = await saveAccountVault(
              user.uid,
              nextVault,
              accountProfile.vaultSlotsUnlocked
            );
            setAccountProfile((prev) => (prev ? { ...prev, vaultItems: saved } : prev));
          }}
          onDepositItemToVaultOrInventory={async (item: ItemDefinition) => {
            if (engineRef.current?.addItemToInventory(item)) {
              return 'inventory';
            }
            const unlocked = Math.min(10, Math.max(6, accountProfile.vaultSlotsUnlocked));
            const openVaultIdx = accountProfile.vaultItems.findIndex(
              (v, i) => i < unlocked && !v
            );
            if (openVaultIdx !== -1) {
              const nextVault = [...accountProfile.vaultItems];
              nextVault[openVaultIdx] = item.id;
              const saved = await saveAccountVault(user.uid, nextVault, unlocked);
              setAccountProfile((prev) => (prev ? { ...prev, vaultItems: saved } : prev));
              return 'vault';
            }
            throw new Error('Inventory and Vault are both full!');
          }}
        />
      )}

      {/* Personal Housing Modal (4-Slot Starter Chest, Pet Home & Potion Station) */}
      {user && accountProfile && (
        <HousingModal
          isOpen={
            activeNpcModal === 'housing_chest' ||
            activeNpcModal === 'pet_home' ||
            activeNpcModal === 'potion_station'
          }
          initialTab={
            (activeNpcModal === 'pet_home' || activeNpcModal === 'potion_station'
              ? activeNpcModal
              : 'housing_chest') as HousingStationTab
          }
          onClose={() => setActiveNpcModal(null)}
          gold={accountProfile.gold}
          housingTier={accountProfile.housingTier}
          housingChest={accountProfile.housingChest}
          inventory={hud.inventory}
          hpPotions={hud.hpPotions}
          mpPotions={hud.mpPotions}
          onDepositChest={async (invIdx, chestIdx) => {
            const item = hud.inventory[invIdx];
            if (!item) return;
            const nextChest = [...accountProfile.housingChest];
            nextChest[chestIdx] = item.id;
            const saved = await saveAccountHousingChest(user.uid, nextChest);
            setAccountProfile((prev) => (prev ? { ...prev, housingChest: saved } : prev));
            engineRef.current?.setInventorySlot(invIdx, null);
            retroAudio.playPotion();
          }}
          onWithdrawChest={async (chestIdx, invIdx) => {
            const id = accountProfile.housingChest[chestIdx];
            if (!id) return;
            const item = getItem(id);
            if (!item) return;
            const nextChest = [...accountProfile.housingChest];
            nextChest[chestIdx] = null;
            const saved = await saveAccountHousingChest(user.uid, nextChest);
            setAccountProfile((prev) => (prev ? { ...prev, housingChest: saved } : prev));
            engineRef.current?.setInventorySlot(invIdx, item);
            retroAudio.playPotion();
          }}
          onBrewPotion={async ({
            outputItemId,
            goldCost,
            beltHpUsed,
            beltMpUsed,
            invIndicesUsed,
          }) => {
            const brewed = getItem(outputItemId);
            if (!brewed) throw new Error('Unknown potion recipe.');
            const nextGold = await adjustAccountGold(user.uid, -goldCost);
            updateGoldState(nextGold);
            if (beltHpUsed > 0 || beltMpUsed > 0) {
              engineRef.current?.spendBeltPotions(beltHpUsed, beltMpUsed);
            }
            if (invIndicesUsed.length > 0) {
              engineRef.current?.removeInventoryItems(invIndicesUsed);
            }
            engineRef.current?.addItemToInventory(brewed);
            retroAudio.playPotion();
            engineRef.current?.notifyAction(`Brewed ${brewed.name}!`, '#34d399');
          }}
        />
      )}

      {/* In-Game Settings & Optimisations Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        fpsLimit={fpsLimit}
        onFpsLimitChange={setFpsLimit}
        vsync={vsync}
        onVsyncChange={setVsync}
        brightness={brightness}
        onBrightnessChange={setBrightness}
        showShadows={showShadows}
        onShowShadowsChange={setShowShadows}
        autoFireKey={autoFireKey}
        onAutoFireKeyChange={setAutoFireKey}
        abilityKey={abilityKey}
        onAbilityKeyChange={setAbilityKey}
        nexusKey={nexusKey}
        onNexusKeyChange={setNexusKey}
      />
    </div>
  );
}
