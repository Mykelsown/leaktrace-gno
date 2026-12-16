import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ai, chainState, type ChainState, type Health, type VaultDataset } from "./api";

type Store = {
  address: string | null;
  setAddress: (a: string | null) => void;
  state: ChainState | null;
  chainError: string | null;
  vault: VaultDataset[] | null;
  health: Health | null;
  refresh: () => Promise<void>;
};

export const StoreContext = createContext<Store>(null!);
export const useStore = () => useContext(StoreContext);

// Chain state comes straight from the realm; the vault from the owner's AI
// service. Both are polled every 10 s and refreshed after every action.
export function useStoreValue(): Store {
  const [address, setAddress] = useState<string | null>(null);
  const [state, setState] = useState<ChainState | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultDataset[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);

  const refresh = useCallback(async () => {
    await Promise.all([
      chainState().then(
        (s) => (setState(s), setChainError(null)),
        (e) => setChainError((e as Error).message),
      ),
      ai<VaultDataset[]>("GET", "/api/datasets").then(setVault, () => setVault(null)),
      // re-checked on every refresh, so a service that was asleep at page
      // load shows as online once it wakes
      ai<Health>("GET", "/api/health").then(setHealth, () => setHealth(null)),
    ]);
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  return { address, setAddress, state, chainError, vault, health, refresh };
}
