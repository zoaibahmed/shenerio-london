import { useEffect, useRef } from "react";
import { Link } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Minus, Plus, X } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { formatPrice } from "@/data/products";
import "./StoreDialogs.css";

export default function CartDrawer() {
  const {
      isOpen,
      closeCart,
      lines,
      setQty,
      remove,
      subtotal,
      currency,
      productFor,
      pending,
    loading,
    } = useCart(),
    launcher = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const leave = () => closeCart();
    window.addEventListener("hashchange", leave);
    return () => window.removeEventListener("hashchange", leave);
  }, [closeCart]);
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeCart();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="store-flow-backdrop" />
        <Dialog.Content
          aria-modal="true"
          className="store-bag-panel"
          aria-label="Shopping bag"
          onOpenAutoFocus={() => {
            launcher.current = document.activeElement as HTMLElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (launcher.current?.isConnected)
              launcher.current.focus({ preventScroll: true });
          }}
        >
          <div className="store-bag-heading">
            <div>
              <p className="store-flow-kicker">LUMICLEAR / Your selection</p>
              <Dialog.Title>Your bag.</Dialog.Title>
            </div>
            <Dialog.Close className="store-flow-close" aria-label="Close bag">
              <X size={21} strokeWidth={1.2} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="store-bag-description">
            Your bag is saved securely. Availability and pricing are checked by
            the shopping service. Checkout currently supports sandbox tests
            only.
          </Dialog.Description>
          <div className="store-bag-lines">
            {loading ? <p role="status">Opening your saved bag…</p> : !lines.length ? (
              <div className="store-bag-empty">
                <h3>Your bag is empty.</h3>
                <p>Discover two complementary skincare essentials.</p>
                <Link
                  className="store-flow-button"
                  to="/shop"
                  onClick={closeCart}
                >
                  Discover the collection <span aria-hidden="true">↗</span>
                </Link>
              </div>
            ) : (
              <ul>
                {lines.map((line) => {
                  const product = productFor(line.productId);
                  if (!product)
                    return (
                      <li key={line.productId}>
                        <div>
                          <p>{line.name || "Unavailable product"}</p>
                          <p>Please remove this item to continue.</p>
                          <button
                            onClick={() => void remove(line.productId)}
                            disabled={pending}
                          >
                            Remove unavailable item
                          </button>
                        </div>
                      </li>
                    );
                  return (
                    <li key={line.productId}>
                      <Link to={`/product/${product.slug}`} onClick={closeCart}>
                        <img
                          src={product.image}
                          alt={product.name}
                          width="160"
                          height="200"
                        />
                      </Link>
                      <div>
                        <Link
                          className="store-bag-product-name"
                          to={`/product/${product.slug}`}
                          onClick={closeCart}
                        >
                          {product.name}
                        </Link>
                        <p>{formatPrice(product.price, currency)}</p>
                        <div className="store-bag-quantity">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${product.name}`}
                            disabled={pending}
                            onClick={() => setQty(product.id, line.qty - 1)}
                          >
                            <Minus size={14} strokeWidth={1.2} />
                          </button>
                          <output
                            aria-label={`Quantity of ${product.name}`}
                            aria-live="polite"
                          >
                            {line.qty}
                          </output>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${product.name}`}
                            disabled={
                              pending ||
                              line.qty >=
                                Math.min(99, product.availableStock ?? 99)
                            }
                            onClick={() => setQty(product.id, line.qty + 1)}
                          >
                            <Plus size={14} strokeWidth={1.2} />
                          </button>
                        </div>
                      </div>
                      <div className="store-bag-line-total">
                        <button
                          type="button"
                          aria-label={`Remove ${product.name} from bag`}
                          disabled={pending}
                          onClick={() => remove(product.id)}
                        >
                          <X size={16} strokeWidth={1.2} />
                        </button>
                        <span>{formatPrice(product.price === null ? null : product.price * line.qty, currency)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {lines.length > 0 && (
            <div className="store-bag-total">
              <div>
                <span>Subtotal</span>
                <strong>{formatPrice(subtotal, currency)}</strong>
              </div>
              <p>
                Final delivery terms await approval. Sandbox checkout takes no
                payment.
              </p>
              <Link
                className="store-flow-button"
                to="/checkout"
                onClick={closeCart}
              >
                Continue to checkout <span aria-hidden="true">↗</span>
              </Link>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
