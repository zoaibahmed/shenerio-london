import AccountAccessForm from "@/components/AccountAccessForm";
import {Feedback} from "@/components/Feedback";
import EmailVerification from "@/components/EmailVerification";
import {
  useAuth,
  isStaff,
  SessionStatus,
  type AccountProfile,
} from "@/context/AuthContext";
import { Link, Navigate, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Package,
  MapPin,
  UserRound,
  Camera,
  LogOut,
  ArrowLeft,
  RotateCcw,
  LifeBuoy,
  Truck,
  CircleCheck,
  ShoppingBag,
  MessageCircle,
} from "lucide-react";
import { orderHeadline } from "@/lib/orderStatus";
import { api } from "@/lib/api";
import type { OrderRequestSummary } from "@/components/OrderRequest";
import AccountReturns from "@/components/account/AccountReturns";
import AccountSupport from "@/components/account/AccountSupport";
import CustomerOrderDetails, {type CustomerOrder} from "@/components/CustomerOrderDetails";
import BankTransferReport from "@/components/BankTransferReport";
import type {CustomerBankTransfer} from "@/lib/checkout";
import "./CustomerAccount.css";
type Profile = AccountProfile;
type Order = CustomerOrder & {
  _id: string;
  reference: string;
  totalPence: number;
  currency?: string;
  status: string;
  sandbox: boolean;
  trackingReference?: string;
  marketCode?:string;
  courierName?:string;
  bankTransfer?:CustomerBankTransfer;
  trackingUrl?: string;
  lines?: {productId:string;name:string;qty:number}[];
  requests?:OrderRequestSummary[];
};
export default function Account() {
  const auth = useAuth(),
    user = auth.user,
    setUser = auth.updateProfile;
  const [params] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]),
    [ordersOwner, setOrdersOwner] = useState(""),
    [section, setSection] = useState(({orders:'Your orders',returns:'Returns & refunds',support:'Support'} as Record<string,string>)[params.get('section')??'']??'Overview'),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [editingAddress,setEditingAddress]=useState<number|null>(null);
  const [openOrder,setOpenOrder]=useState(params.get('order')??'');
  const addressBeingEdited=editingAddress===null?undefined:user?.addresses?.[editingAddress];
  useEffect(() => {
    if (!user?._id || user?.role !== "CUSTOMER") return;
    let active = true;
    void api<Order[]>("/orders")
      .then((history) => {
        if (active) {
          setOrders(history);
          setOrdersOwner(user._id);
        }
      })
      .catch((e) => {
        if (active && e.name !== "AbortError") setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [user?._id, user?.role]);
  async function signOut() {
    try {
      await auth.signOut();
      setError("");
      setOrders([]);
      setSection("Overview");
      setNotice("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (auth.status === "checking" || auth.status === "error")
    return <SessionStatus />;
  if (user && isStaff(user.role)) return <Navigate to="/admin" replace />;
  if (user && params.get("next") === "checkout")
    return <Navigate to="/checkout" replace />;
  if (user && params.get("next") === "share")
    return <Navigate to="/account/share" replace />;
  const visibleOrders = ordersOwner === user?._id ? orders : [];
  const orderList = (
    <div className="account-order-list">
      {visibleOrders.length ? (
        (section==="Overview"?visibleOrders.slice(0,3):visibleOrders).map((order) => (
          <article key={order._id} className="account-order">
            <div className="account-order-icon">
              <Package size={23} strokeWidth={1.2} />
            </div>
            <div className="account-order-main">
              <div className="account-order-head">
                <div>
                  <h3>{order.reference}</h3>
                  <p>{orderSummary(order)}</p>
                </div>
                <strong className="account-order-total">{new Intl.NumberFormat("en-GB", {style:"currency", currency:order.currency || "GBP"}).format(order.totalPence / 100)}</strong>
              </div>
              <div className="account-order-overview-row">
                <span className={'account-status account-status-'+orderHeadline(order).tone}>{orderHeadline(order).text}</span>
                <button type="button" className="account-view-order" onClick={()=>{setOpenOrder(order.reference);setSection('Your orders');window.scrollTo({top:0,behavior:'smooth'});}}>View order <ArrowUpRight size={14}/></button>
              </div>
            </div>
          </article>
        ))
      ) : (
        <div className="account-empty">
          <Package size={30} strokeWidth={1} />
          <h3>Your ritual starts here.</h3>
          <p>Your orders will be kept here once you place them.</p>
          <Link to="/shop">
            Explore LUMICLEAR <ArrowUpRight size={15} />
          </Link>
        </div>
      )}
    </div>
  );
  const selectedOrder = section==="Your orders" ? visibleOrders.find(order=>order.reference===openOrder) : undefined;
  return (
    <div className="account-experience">
      <div className="account-shell">
        {auth.message && <Feedback title="Your account">{auth.message}</Feedback>}
        {error && <Feedback tone="error" title="We couldn’t complete that change">{error}</Feedback>}
        {notice && <Feedback tone="success" title="Your account is up to date" onDismiss={()=>setNotice("")}>{notice}</Feedback>}
        {!user ? (
          <div className="account-auth">
            <div className="account-auth-photo">
              <img
                src="/assets/newsletter-care-detail.webp"
                alt="Cream being applied to skin"
              />
              <div>
                <span>Your everyday, elevated</span>
                <h2>
                  A considered ritual.
                  <br />A place of your own.
                </h2>
              </div>
            </div>
            <div className="account-auth-form">
              {auth.challenge ? <EmailVerification /> : <AccountAccessForm />}
            </div>
          </div>
        ) : (
          <>
            <header className="account-welcome">
              <div>
                <p className="account-kicker">Your SHENERIO account</p>
                <h1>
                  Hello{user.name ? ", " + user.name.split(" ")[0] : ""}
                </h1>
                <p>
                  Track your orders, manage your details and get help, all in one place.
                </p>
              </div>
              <button className="account-signout" onClick={signOut}>
                <LogOut size={15} />
                Sign out
              </button>
            </header>
            <div className="account-workspace">
              <nav aria-label="Your account sections">
                {[
                  ["Overview", UserRound],
                  ["Your orders", Package],
                  ["Returns & refunds", RotateCcw],
                  ["Support", LifeBuoy],
                  ["Profile & addresses", MapPin],
                ].map(([label, Icon]) => {
                  const Symbol = Icon as typeof UserRound;
                  return (
                    <button
                      key={String(label)}
                      aria-pressed={section === label}
                      onClick={() => {
                        setSection(String(label));
                        setOpenOrder("");
                        setError("");
                        setNotice("");
                      }}
                    >
                      <Symbol size={18} strokeWidth={1.3} />
                      {String(label)}
                    </button>
                  );
                })}
                <Link to="/account/share">
                  <Camera size={18} strokeWidth={1.3} />
                  Share your ritual
                  <ArrowUpRight size={14} />
                </Link>
                <div className="account-nav-note">
                  <p>Need help with an order?</p>
                  <button type="button" className="account-text-button" onClick={()=>setSection("Support")}>
                    Open a support ticket <ArrowUpRight size={13} />
                  </button>
                </div>
              </nav>
              <section className="account-content">
                {section === "Overview" ? (
                  <>
                    <div className="account-stats" aria-label="Your account at a glance">
                      <div><ShoppingBag size={18} strokeWidth={1.4}/><strong>{visibleOrders.length}</strong><span>{visibleOrders.length===1?'Order':'Orders'}</span></div>
                      <div><Truck size={18} strokeWidth={1.4}/><strong>{visibleOrders.filter(order=>orderHeadline(order).tone==='active'||orderHeadline(order).tone==='problem').length}</strong><span>In progress</span></div>
                      <div><CircleCheck size={18} strokeWidth={1.4}/><strong>{visibleOrders.filter(order=>orderHeadline(order).tone==='done').length}</strong><span>Delivered</span></div>
                      <div><MapPin size={18} strokeWidth={1.4}/><strong>{user.addresses?.length??0}</strong><span>Saved {user.addresses?.length===1?'address':'addresses'}</span></div>
                    </div>
                    {visibleOrders[0]&&(()=>{const latest=visibleOrders[0],headline=orderHeadline(latest);return <div className={'account-latest account-latest-'+headline.tone}>
                      <div>
                        <p className="account-kicker">Latest order · {latest.reference}</p>
                        <h2>{headline.text}</h2>
                        <p>{orderSummary(latest)}{latest.trackingReference?' · Tracking '+latest.trackingReference:''}</p>
                      </div>
                      <button type="button" className="account-primary" onClick={()=>{setOpenOrder(latest.reference);setSection('Your orders');}}>Track this order</button>
                    </div>;})()}
                    <div className="account-quick">
                      <Link to="/shop"><ShoppingBag size={18} strokeWidth={1.4}/><span><strong>Shop</strong><small>Serum and cream</small></span></Link>
                      <button type="button" onClick={() => setSection("Profile & addresses")}><UserRound size={18} strokeWidth={1.4}/><span><strong>Your details</strong><small>{user.email}</small></span></button>
                      <button type="button" onClick={() => setSection("Returns & refunds")}><RotateCcw size={18} strokeWidth={1.4}/><span><strong>Returns &amp; refunds</strong><small>Return a delivered item</small></span></button>
                      <button type="button" onClick={() => setSection("Support")}><MessageCircle size={18} strokeWidth={1.4}/><span><strong>Support</strong><small>Chat with our team</small></span></button>
                    </div>
                    <div className="account-section-heading">
                      <h2>Recent orders</h2>
                      <button onClick={() => setSection("Your orders")}>
                        View all <ArrowUpRight size={14} />
                      </button>
                    </div>
                    {orderList}
                  </>
                ) : section === "Your orders" && selectedOrder ? (
                  <div className="account-order-page">
                    <button type="button" className="support-back account-back" onClick={()=>setOpenOrder("")}><ArrowLeft size={16}/> All your orders</button>
                    <header className="account-order-page-head">
                      <div><p className="account-kicker">Order</p><h2>{selectedOrder.reference}</h2><p>{orderSummary(selectedOrder)}</p></div>
                      <strong>{new Intl.NumberFormat("en-GB", {style:"currency", currency:selectedOrder.currency || "GBP"}).format(selectedOrder.totalPence / 100)}</strong>
                    </header>
                    <CustomerOrderDetails order={selectedOrder}/>
                    {selectedOrder.bankTransfer&&<BankTransferReport reference={selectedOrder.reference} transfer={selectedOrder.bankTransfer}/>}
                    <div className="account-order-help">
                      {['delivered','fulfilled'].includes(selectedOrder.status)&&<button type="button" onClick={()=>{setOpenOrder("");setSection("Returns & refunds");}}><RotateCcw size={18} strokeWidth={1.4}/><span><strong>Return an item</strong><small>See our policy and start a return</small></span></button>}
                      <button type="button" onClick={()=>{setOpenOrder("");setSection("Support");}}><LifeBuoy size={18} strokeWidth={1.4}/><span><strong>Get help with this order</strong><small>Open a support ticket</small></span></button>
                    </div>
                  </div>
                ) : section === "Your orders" ? (
                  <>
                    <h2>Your orders</h2>
                    <p className="account-section-copy">
                      Choose an order to see where it is and its delivery details.
                    </p>
                    {orderList}
                  </>
                ) : section === "Returns & refunds" ? (
                  <AccountReturns/>
                ) : section === "Support" ? (
                  <AccountSupport orders={visibleOrders}/>
                ) : (
                  <>
                    <p className="account-kicker">Your details</p>
                    <h2>Profile &amp; addresses</h2>
                    <p className="account-section-copy">
                      Keep the details you return to up to date.
                    </p>
                    <form
                      id="account-profile-form" key={editingAddress??"new"}
                      onSubmit={async (event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        try {
                          const address = {
                            name: String(form.get("addressName") || ""),
                            line1: String(form.get("line1") || ""),
                            city: String(form.get("city") || ""),
                            postcode: String(form.get("postcode") || ""),
                            country: String(form.get("country") || ""),
                          };
                          const result = await api<Profile>(
                            "/users/me",
                            "PATCH",
                            {
                              name: String(form.get("name") || ""),
                              addresses: address.line1 ? editingAddress===null
                                ? [...(user.addresses || []), address]
                                : (user.addresses || []).map((saved,index)=>index===editingAddress?address:saved)
                                : user.addresses || [],
                            },
                          );
                          setUser(result);
                          setEditingAddress(null);
                          if(editingAddress===null && event.target instanceof HTMLFormElement)event.target.reset();
                          setNotice("Your details have been saved.");
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      <label>
                        Your name
                        <input
                          name="name"
                          defaultValue={user.name}
                          maxLength={120}
                        />
                      </label>
                      <h3 className="account-form-title">
                        {editingAddress===null?"Add a saved address":"Edit saved address"}
                      </h3>
                      <div className="account-form-grid">
                        {[
                          ["addressName", "Address label"],
                          ["line1", "Street address"],
                          ["city", "City"],
                          ["postcode", "Postcode"],
                          ["country", "Country"],
                        ].map(([name, label]) => (
                          <label key={name}>
                            {label}
                            <input name={name} maxLength={200} defaultValue={addressBeingEdited?.[name==="addressName"?"name":name as "line1"|"city"|"postcode"|"country"]}/>
                          </label>
                        ))}
                      </div>
                      <button className="account-primary">
                        Save details <ArrowUpRight size={15} />
                      </button>
                      {editingAddress!==null&&<button type="button" className="account-text-button" onClick={()=>setEditingAddress(null)}>Cancel address edit</button>}
                    </form>
                    <div className="account-addresses">
                      {user.addresses?.map((address, i) => (
                        <article key={i}>
                          <MapPin size={20} strokeWidth={1.2} />
                          <h3>{address.name || "Saved address"}</h3>
                          {i===0&&<p>Default address</p>}
                          <p>
                            {address.line1}
                            <br />
                            {address.city} {address.postcode}
                            <br />
                            {address.country}
                          </p>
                          <button className="account-text-button" onClick={()=>{setEditingAddress(i);requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('#account-profile-form [name="line1"]')?.focus());}}>Edit address</button>
                          {i>0&&<button className="account-text-button" onClick={async()=>{
                            try{setUser(await api<Profile>("/users/me","PATCH",{addresses:[address,...(user.addresses||[]).filter((_,n)=>n!==i)]}));setEditingAddress(null);setNotice("Default address updated.")}
                            catch(e){setError((e as Error).message);}
                          }}>Set as default</button>}
                          <button
                            className="account-text-button"
                            onClick={async () => {
                              try {
                                setUser(
                                  await api<Profile>("/users/me", "PATCH", {
                                    addresses: user.addresses?.filter(
                                      (_, n) => n !== i,
                                    ),
                                  }),
                                );
                                setEditingAddress(null);
                                setNotice("Address removed.");
                              } catch (e) {
                                setError((e as Error).message);
                              }
                            }}
                          >
                            Remove address
                          </button>
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
function orderSummary(order:{createdAt?:string;lines?:{qty:number}[];sandbox?:boolean;marketCode?:string}){
  const items=order.lines?.reduce((sum,line)=>sum+line.qty,0)??0;
  const date=order.createdAt?new Date(order.createdAt):undefined;
  return [date&&Number.isFinite(+date)?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London'}).format(date):'',
    items?items+(items===1?' item':' items'):'',order.sandbox?'Test order':''].filter(Boolean).join(' · ');
}
