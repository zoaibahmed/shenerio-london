import {Feedback} from "@/components/Feedback";
import {readableError} from "@/lib/notifications";
import { useAuth } from "./AuthContext";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { products as approved, type Product } from "@/data/products";
import { productDetails } from "@/data/productDetails";
import { countryPreference, useCountryPreference, type MarketCountry } from "@/lib/countries";
import { api, type ApiProduct } from "@/lib/api";
export interface CartLine {
  productId: string;
  qty: number;
  name?: string;
  pricePence?: number | null;
  available?: number;
  unavailable?: boolean;
}
type CatalogueProduct = Product & { availableStock?: number };
interface Value {
  lines: CartLine[];
  count: number;
  subtotal: number | null;
  currency: "GBP" | "BDT";
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  add: (id: string, qty?: number) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  setQty: (id: string, qty: number) => Promise<boolean>;
  clear: () => Promise<void>;
  productFor: (id: string) => CatalogueProduct | undefined;
  available: (id: string) => number | null;
  catalogue: CatalogueProduct[];
  error: string;
  loading: boolean;
  pending: boolean;
  refresh: () => Promise<void>;
}
const Context = createContext<Value | null>(null);
let creating: Promise<string> | null = null;
async function ensureToken() {
  const stored = localStorage.getItem("shenerio-api-cart");
  if (stored) return stored;
  if (!creating)
    creating = api<{ token: string }>("/carts", "POST", {})
      .then((result) => {
        localStorage.setItem("shenerio-api-cart", result.token);
        return result.token;
      })
      .finally(() => {
        creating = null;
      });
  return creating;
}
export function CartProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const customerSession = user?.role === 'CUSTOMER';
  const country = useCountryPreference(), currency: "GBP" | "BDT" = country === "BD" ? "BDT" : "GBP";
  const [loadedCountry, setLoadedCountry] = useState<MarketCountry | null>(null);
  const marketPath = (path: string) => path + "?country=" + country;
  const [lines, setLines] = useState<CartLine[]>([]),
    [catalogue, setCatalogue] = useState<CatalogueProduct[]>(approved),
    [isOpen, setOpen] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [pending, setPending] = useState(false),
    [revision, setRevision] = useState(0);
  const epoch = useRef(0),
    pendingMerge = useRef(false),
    locked = useRef(false),
    initial = useRef<{ country: MarketCountry; result: Promise<{ products: CatalogueProduct[]; lines: CartLine[]; warning?: string }> } | null>(null);
  const visibleCatalogue: CatalogueProduct[] = loadedCountry === country ? catalogue : approved.map(product => ({ ...product, price: country === "GB" ? product.price : null, currency }));
  const find = (id: string) =>
    visibleCatalogue.find(
      (p) =>
        p.id === id ||
        p.slug === id ||
        p.slug === approved.find((item) => item.id === id)?.slug,
    );
  async function refresh() {
    const token = await ensureToken();
    const cart = await api<{ lines: CartLine[] }>(marketPath("/cart"), "GET", undefined, {
      "x-cart-token": token,
    });
    if (countryPreference() === country) setLines(cart.lines);
  }
  useEffect(() => {
    if (status === "checking" || status === "error") return;
    let active = true;
    if (initial.current?.country !== country)
      initial.current = { country, result: (async () => {
        const result = await api<{ items: ApiProduct[] }>("/products?country=" + country);
        const products = result.items.map((p) => {
          const original = approved.find(
            (item) => item.id === p.legacyId || item.slug === p.slug,
          );
          return {
            ...(original || {
              descriptor: "",
              tagline: "",
              size: "",
              science: [],
              ingredients: [],
              benefits: [],
              howToUse: [],
              fullIngredients: "",
              rating: 0,
              reviewCount: 0,
              reviews: [],
            }),
            id: p._id,
            slug: p.slug,
            name: p.name,
            image: p.image || original?.image || "",
            lifestyleImage: original?.lifestyleImage || p.image || "",
            price: p.pricePence === null ? null : p.pricePence / 100,
            currency: p.currency ?? currency,
            availableStock: Math.max(0, p.stock - (p.reserved || 0)),
            shortDescription:
              p.description ||
              (original
                ? productDetails[original.id as "serum" | "cream"]
                    .description[0]
                : ""),
            description: p.description
              ? [p.description]
              : original?.description || [],
          };
        });
        let token = await ensureToken();
        let cart;
        try {
          cart = await api<{ lines: CartLine[] }>("/cart?country=" + country, "GET", undefined, {
            "x-cart-token": token,
          });
        } catch (e) {
          if (
            (e as { status?: number }).status !== 401 &&
            (e as { status?: number }).status !== 403
          )
            throw e;
          localStorage.removeItem("shenerio-api-cart");
          token = await ensureToken();
          cart = await api<{ lines: CartLine[] }>("/cart?country=" + country, "GET", undefined, {
            "x-cart-token": token,
          });
        }
        let warning = "";
        if (customerSession && sessionStorage.getItem("shenerio-session")) {
          try {
            cart = await api<{ lines: CartLine[] }>(
              "/cart/claim?country=" + country,
              "POST",
              {},
              { "x-cart-token": token },
            );
          } catch (e) {
            if ((e as { status?: number }).status !== 400) throw e;
            warning = (e as Error).message;
          }
        }
        return { products, lines: cart.lines, warning };
      })() };
    void initial.current.result
      .then((result) => {
        if (active) {
          setCatalogue(result.products);
          setLoadedCountry(country);
          setLines(result.lines);
          pendingMerge.current = Boolean(result.warning);
          setError(result.warning || "");
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active && e.name !== "AbortError") {
          setError(e.message);
          setLoading(false);
          initial.current = null;
        }
      });
    return () => {
      active = false;
    };
  }, [revision, status, country, currency, customerSession]);
  useEffect(() => {
    const session = () => {
      epoch.current++;
      initial.current = null;
      setLines([]);
      setOpen(false);
      setLoading(true);
      setRevision((n) => n + 1);
    };
    window.addEventListener("shenerio:session", session);
    return () => window.removeEventListener("shenerio:session", session);
  }, []);
  async function update(id: string, qty: number, mode = "set") {
    const version = epoch.current;
    if (locked.current) return false;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const product = find(id),
        productId =
          product?.id || (lines.some((l) => l.productId === id) ? id : "");
      if (!productId) throw Error("This product is currently unavailable.");
      const token = await ensureToken();
      let cart = await api<{ lines: CartLine[] }>(
        marketPath("/cart/items"),
        "POST",
        { productId, qty, mode },
        { "x-cart-token": token },
      );
      if (version !== epoch.current || countryPreference() !== country) return false;
      if (customerSession && pendingMerge.current && sessionStorage.getItem("shenerio-session")) {
        try {
          cart = await api<{ lines: CartLine[] }>(
            marketPath("/cart/claim"),
            "POST",
            {},
            { "x-cart-token": token },
          );
          pendingMerge.current = false;
        } catch (e) {
          setError(readableError(e));
        }
      }
      if (version !== epoch.current || countryPreference() !== country) return false;
      setLines(cart.lines);
      return true;
    } catch (e) {
      setError(readableError(e));
      return false;
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  const value: Value = {
    lines,
    catalogue: visibleCatalogue,
    currency,
    error,
    loading,
    pending,
    refresh,
    count: lines.reduce((n, l) => n + l.qty, 0),
    subtotal: loadedCountry !== country || lines.some(line => line.pricePence == null) ? null : lines.reduce((total, line) => total + (line.pricePence ?? 0) * line.qty / 100, 0),
    isOpen,
    openCart: () => setOpen(true),
    closeCart: () => setOpen(false),
    add: async (id, qty = 1) => {
      const success = await update(id, qty, "add");
      if (success) setOpen(true);
      return success;
    },
    remove: (id) => update(id, 0),
    setQty: (id, qty) => update(id, qty),
    clear: async () => {
      for (const line of lines) await update(line.productId, 0);
    },
    productFor: find,
    available: (id) => {
      if (loading || loadedCountry !== country) return null;
      const product = find(id);
      return product?.price == null ? 0 : product.availableStock ?? 0;
    },
  };
  return (
    <Context.Provider value={value}>
      {children}
      {error && <div className="shopping-feedback"><Feedback tone="error" title="Your bag needs attention" onDismiss={()=>setError("")} action={<button onClick={()=>{initial.current=null;setLoading(true);setRevision(n=>n+1);}}>Retry shopping service</button>}>{error}</Feedback></div>}

    </Context.Provider>
  );
}
export function useCart() {
  const value = useContext(Context);
  if (!value) throw Error("CartProvider required");
  return value;
}
