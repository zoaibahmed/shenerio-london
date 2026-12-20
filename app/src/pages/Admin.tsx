import ChangePassword from '@/components/admin/ChangePassword';
import AdminProductCatalog from "@/components/admin/AdminProductCatalog";
import {Link} from "react-router";
import { useAuth } from "@/context/AuthContext";
import { canOpenAdminPage } from "@/lib/adminAccess";
import { api as sharedApi } from "@/lib/api";
import { AdminNotice } from "@/components/admin/AdminUI";
import './AdminFinalReview.css';
import {
  Globe2,
  CreditCard,
  Menu,
  Search,
  X,
  LogOut,
  ArrowUpRight,
  LayoutDashboard,
  ChartNoAxesCombined,
  Package,
  Boxes,
  ShoppingBag,
  Users,
  Tag,
  MessagesSquare,
  LifeBuoy,
  Mail,
  Image,
  Settings,
  Shield,
  Truck,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import AdminMarkets from "./AdminMarkets";
import AdminSettings, { SettingsForm, SettingsIntegrations, type SettingsPanel } from './AdminSettings';
import { settingsDestinations } from '@/lib/settingsNavigation';
import { marketNames, type MarketAccess, type MarketCode, type MarketRecordFocus, type MarketSelection } from "@/lib/adminMarkets";
import { SensitiveAccess } from "@/components/admin/SensitiveAccess";
import "./Admin.css";
import "./AdminRefinements.css";
import "./AdminOverview.css";
import "./AdminWorkspace.css";
import "./AdminSoftWorkspace.css";
import "./AdminPremium.css";
import "./AdminFriendly.css";
import "./AdminModal.css";
import { useState, useEffect, lazy, Suspense } from "react";
const EditorialAdmin = lazy(() => import("./EditorialAdmin"));
const AdminReturns = lazy(() => import("./AdminReturns"));
const AdminSupportTickets = lazy(() => import("./AdminSupportTickets"));
const AdminBankTransfer = lazy(() => import("./AdminBankTransfer"));
const AdminProductEditor = lazy(() => import("./AdminProductEditor"));
const AdminLaunchReadiness = lazy(() => import("./AdminLaunchReadiness"));
const AdminMarketAnalytics = lazy(() => import("./AdminMarketAnalytics"));
const AdminCommerceDashboard = lazy(() => import("./AdminCommerceDashboard"));
const AdminTransactions = lazy(() => import("./AdminTransactions"));
const ManagementPanel = lazy(() => import("./ManagementPanel"));
const MarketRecords = lazy(() => import("./MarketRecords"));
const MarketOrderWorkspace = lazy(() => import("./MarketOrderWorkspace"));
const StaffPanel = lazy(() => import("./StaffPanel"));
const StaffAudit = lazy(() => import("./StaffPanel").then(module=>({default:module.StaffAudit})));
type Product = {
  _id: string;
  name: string;
  sku: string;
  slug: string;
  pricePence: number;
  stock: number;
  reserved?: number;
  status: string;
  image?: string;
  description?: string;
};
const navigationIcons: Record<string, typeof Package> = {
  Overview: LayoutDashboard,
  Reports: ChartNoAxesCombined,
  Products: Package,
  Inventory: Boxes,
  Orders: ShoppingBag,
  "Returns & refunds": ShoppingBag,
  Customers: Users,
  Promotions: Tag,
  "Contact enquiries": Mail,
  "Live chat": MessagesSquare,
  "Support tickets": LifeBuoy,
  Newsletter: Mail,
  Reviews: MessagesSquare,
  "Customer media": Image,
  "Before & After": Image,
  Announcements: FileText,
  "Editorial content": FileText,
  Shipping: Truck,
  "Payment methods": CreditCard,
  Payments: CreditCard,
  "Market pricing": Tag,
  Warehouses: Boxes,
  "Courier management": Truck,
  "Shipments & tracking": Truck,
  "Checkout settings": ShoppingBag,
  "System settings": Settings,
  "Staff & permissions": Shield,
  "Audit logs": FileText,
};
const navigationGroups = [
  { title: 'Home', pages: ['Overview', 'Reports', 'Launch readiness'] },
  { title: 'Orders & delivery', pages: ['Orders', 'Shipments & tracking', 'Returns & refunds', 'Payments'] },
  { title: 'Products & stock', pages: ['Products', 'Inventory', 'Market pricing'] },
  { title: 'Customers', pages: ['Support tickets', 'Contact enquiries', 'Customers', 'Live chat'] },
  { title: 'Website', pages: ['Promotions', 'Newsletter', 'Announcements', 'Editorial content', 'Customer media', 'Reviews', 'Before & After'] },
  { title: 'Settings', pages: ['Settings Overview',...settingsDestinations] },
]
const primaryPages=['Overview','Products','Orders','Payments','Returns & refunds','Support tickets','Payment methods','Editorial content','Settings Overview','Staff & permissions'];
const businessLabels:Record<string,string> = {Overview:'Dashboard','Launch readiness':'Store Readiness','Market pricing':'Selling Prices','Market configuration':'Country Settings','Courier management':'Couriers','Shipments & tracking':'Deliveries','Contact enquiries':'Customer Inbox',Customers:'Customer Records',Payments:'Payment Transactions','Returns & refunds':'Returns & Refunds','Payment methods':'Payment Setup','Taxes & currency':'Tax Setup',Shipping:'Delivery Setup','Business information':'Business Details','Staff & permissions':'Team & Access',Policies:'Store Policies','Editorial content':'Website Content','Settings Overview':'Store Settings','Customer media':'Photos & Media',Promotions:'Discounts',Notifications:'Order Emails','Audit logs':'Activity History'};
const pageTitle = (page:string) => businessLabels[page] ?? page;
const sharedRecords:Record<string,string> = {
  'Live chat':'conversations',Newsletter:'subscribers',Reviews:'reviews','Customer media':'media','Before & After':'comparisons',Announcements:'announcements',
};
const settingsPages:Record<string,SettingsPanel> = {
  'Business information':'company', 'Support contact':'support', 'Checkout settings':'checkout',
  'Notifications':'sender', 'Notification preferences':'notifications', 'Policies':'returns', Terms:'terms', Privacy:'privacy', 'Shipping policy':'shipping',
};
const marketPagePermissions:Record<string,string[]> = {
  Reports:['finance.read'],Orders:['orders.read'],'Shipments & tracking':['orders.read'],
  Products:['catalog.read'],'Market pricing':['prices.write'],Inventory:['stock.read'],Warehouses:['shipping.read'],
  Shipping:['shipping.read'],'Courier management':['shipping.read'],'Market configuration':['shipping.read'],'Taxes & currency':['finance.read'],
  'Payment methods':['payments.read'],Payments:['finance.read','transaction.returns'],'Returns & refunds':['returns.manage','refund.approve'],
  'Cash on delivery':['payments.read'],
  'Contact enquiries':['support.read'],Customers:['customers.masked'],Promotions:['promotions.read'],
};

function NavigationIcon({ label }: { label: string }) {
  const Icon = navigationIcons[label] || Settings;
  return <Icon size={16} strokeWidth={1.7} />;
}
export default function Admin() {
  const auth = useAuth(),
    user = auth.user,
    token = sessionStorage.getItem("shenerio-session") || "";
  const staffName = user?.name || user?.email || "", staffRole = user?.role || "";
  const eligibleForMarkets = !!staffRole && staffRole !== 'CUSTOMER';
  const [marketAccess, setMarketAccess] = useState<MarketAccess | null>(null);
  const [marketError, setMarketError] = useState('');
  const [selection, setSelection] = useState<MarketSelection>(() => {
    const saved = sessionStorage.getItem('shenerio-admin-market:' + user?._id);
    return saved === 'GB' || saved === 'BD' ? saved : 'all';
  });
  const canOpenGlobal = marketAccess?.globalAccess === true;
  const marketStaff = !canOpenGlobal;
  const allowedMarkets = marketAccess?.markets ?? [];
  const selectedMarket = selection !== 'global' && selection !== 'all' && allowedMarkets.includes(selection)
    ? selection
    : marketAccess?.owner ? 'all' : allowedMarkets[0] ?? 'all';
  const scopedRoles = selectedMarket === 'all' ? [] : marketAccess?.access[selectedMarket] ?? [];
  const rights = selectedMarket === 'all' ? [] : marketAccess?.capabilities[selectedMarket] ?? [];
  const can = (capability:string) => marketAccess?.owner || rights.includes(capability);
  const canDiagnose=(code:MarketCode)=>marketAccess?.owner||marketAccess?.capabilities[code]?.includes('market.status');
  const diagnosticsMarket=selectedMarket!=='all'&&canDiagnose(selectedMarket)?selectedMarket:allowedMarkets.find(canDiagnose);
  const isSettings=(name:string)=>name==='Settings Overview'||settingsDestinations.includes(name);
  function visiblePage(label: string) {
    if (label === 'Overview') return true;
    if (label === 'Launch readiness') return allowedMarkets.length>0;
    if (label === 'Payments' && recordFocus?.orderId && can('transaction.order')) return true;
    if (label === 'Diagnostics') return Boolean(diagnosticsMarket);
    if (label === 'Cash on delivery') return Boolean(marketAccess?.owner||marketAccess?.capabilities.BD?.includes('payments.read'));
    const local=marketPagePermissions[label];
    if(local)return selectedMarket==='all' ? Boolean(marketAccess?.owner&&allowedMarkets.length) : local.some(can);
    if(!canOpenGlobal)return false;
    if(isSettings(label)||label==='Older stock records')return marketAccess?.owner===true;
    return canOpenAdminPage(staffRole, ['Add product','Edit product'].includes(label)?'Products':label);
  }
  const [navigationSearch, setNavigationSearch] = useState(""),
    [workspaceQueue,setWorkspaceQueue]=useState<string>(),
    [recordFocus,setRecordFocus]=useState<MarketRecordFocus>(),
    [recordTrail,setRecordTrail]=useState<{market:MarketSelection;page:string;queue?:string;record?:MarketRecordFocus}[]>([]),
    [recordVisit,visitRecord]=useState(0),
    [collapsed, setCollapsed] = useState(false),
    [navOpen, setNavOpen] = useState(false),
    [products, setProducts] = useState<Product[]>([]),
    [productPage, setProductPage] = useState(1),
    [productTotal, setProductTotal] = useState(0),
    [productLoading,setProductLoading]=useState(true),
    [productQuery, setProductQuery] = useState(""),
    [sort, setSort] = useState("name"),
    [productStatus, setProductStatus] = useState(""),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [page, setCurrentPage] = useState(() => {
      const saved =
        sessionStorage.getItem("shenerio-admin-page:" + user?._id) ||
        "Overview";
      return navigationGroups.some(group=>group.pages.includes(saved))||canOpenAdminPage(user?.role || "", saved) ? saved : "Overview";
    }),
    [editing, setEditing] = useState<Product | null>(null);
  function setPage(next:string){
    if(!visiblePage(['Add product','Edit product'].includes(next)?'Products':next))return;
    if(next==='Cash on delivery'&&selectedMarket!=='BD'){
      openConfiguration('BD',next);
      return;
    }
    setWorkspaceQueue(undefined);
    setRecordFocus(undefined);setRecordTrail([]);
    setCurrentPage(next);setNavOpen(false);
    sessionStorage.setItem('shenerio-admin-page:'+user?._id,next);
    requestAnimationFrame(()=>{const heading=document.querySelector<HTMLElement>('.admin-shell main h1');heading?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});});
  }
  function selectMarket(next: MarketSelection) {
    setWorkspaceQueue(undefined);
    setRecordFocus(undefined);setRecordTrail([]);
    setSelection(next);
    setCurrentPage('Overview'); setNavOpen(false); setError(''); setMessage('');
    sessionStorage.setItem('shenerio-admin-market:' + user?._id, next);
  }
  function canOpenConfiguration(code:MarketCode,target:string) {
    if(marketAccess?.owner)return true;
    if(target==='Launch readiness')return Boolean(marketAccess?.markets.includes(code));
    return Boolean(marketPagePermissions[target]?.some(right=>marketAccess?.capabilities[code]?.includes(right)));
  }
  function openConfiguration(code:MarketCode,target:string,filter?:string,record?:MarketRecordFocus) {
    if(!canOpenConfiguration(code,target)&&!(target==='Payments'&&record?.orderId&&marketAccess?.capabilities[code]?.includes('transaction.order')))return;
    selectMarket(code);
    if(record){
      setRecordTrail([...recordTrail,{market:selection,page,queue:workspaceQueue,record:recordFocus}].slice(-12));
      setRecordFocus(record);
    }
    visitRecord(n=>n+1);
    setWorkspaceQueue(filter);
    setCurrentPage(target);
    sessionStorage.setItem('shenerio-admin-page:'+user?._id,target);
    requestAnimationFrame(()=>{
      document.querySelector<HTMLElement>('.admin-shell main h1')?.focus({preventScroll:true});
      window.scrollTo({top:0,behavior:'instant'});
    });
  }
  function openSettings(next:string,code?:MarketCode) {
    if(code)openConfiguration(code,next);
    else setPage(next);
  }
  const currentPage = visiblePage(page) ? page : 'Overview';
  const settingsSubpage=isSettings(currentPage)&&!primaryPages.includes(currentPage);
  const canViewTransactionList=Boolean(can('finance.read')||can('transaction.returns'));
  const primaryNavigation=primaryPages.filter(label=>visiblePage(label)&&
    (label!=='Payments'||canViewTransactionList)&&
    (label!=='Orders'||!can('transaction.returns')||can('orders.update')||can('finance.read'))&&
    (label+' '+pageTitle(label)).toLowerCase().includes(navigationSearch.trim().toLowerCase()));
  const additionalTools=navigationGroups.flatMap(group=>group.pages).filter(label=>
    !primaryPages.includes(label)&&!isSettings(label)&&visiblePage(label));
  const selectableTransactions=allowedMarkets.filter(code=>canOpenConfiguration(code,'Payments'));
  const choosingCountry=selectedMarket==='all'&&currentPage!=='Products'&&Object.hasOwn(marketPagePermissions,currentPage);
  const scoped=currentPage==='Overview'||currentPage==='Launch readiness'||Boolean(marketPagePermissions[currentPage]&&selectedMarket!=='all');
  function backToRecord() {
    const last=recordTrail.at(-1);
    if(!last)return;
    setSelection(last.market);setCurrentPage(last.page);setWorkspaceQueue(last.queue);setRecordFocus(last.record);
    setRecordTrail(recordTrail.slice(0,-1));visitRecord(n=>n+1);setError('');setMessage('');
    sessionStorage.setItem('shenerio-admin-market:'+user?._id,last.market);
    sessionStorage.setItem('shenerio-admin-page:'+user?._id,last.page);
    requestAnimationFrame(()=>document.querySelector<HTMLElement>('.admin-shell main h1')?.focus());
  }
  useEffect(() => {
    if (!eligibleForMarkets) return;
    const controller = new AbortController();
    void sharedApi<MarketAccess>('/admin/markets','GET',undefined,{},controller.signal)
      .then(result => { if (!controller.signal.aborted) { setMarketAccess(result); setMarketError(''); } })
      .catch(error => { if (!controller.signal.aborted) setMarketError(error.message); });
    return () => controller.abort();
  }, [eligibleForMarkets, token]);
  useEffect(()=>{
    if(scoped||!["Products","Inventory","Older stock records"].includes(page))return;
    const controller=new AbortController(),timer=setTimeout(()=>{
      setProductLoading(true);
      void sharedApi<{items:Product[];total:number}>("/admin/products?"+new URLSearchParams({page:String(productPage),q:productQuery,sort,status:productStatus,view:page === "Products" ? "" : "inventory"}),"GET",undefined,{},controller.signal).then(value=>{setProducts(value.items);setProductTotal(value.total);setError('');}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setProductLoading(false);});
    },180);
    return()=>{clearTimeout(timer);controller.abort();};
  },[scoped,page,productPage,productQuery,sort,productStatus]);
  useEffect(() => {
    if (!token || !eligibleForMarkets) return;
    const controller = new AbortController();
    const validate = () => { if (!document.hidden) void sharedApi('/users/me','GET',undefined,{},controller.signal).catch(()=>{}); };
    const timer = window.setInterval(validate, 30000);
    window.addEventListener('focus',validate);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus',validate); };
  }, [eligibleForMarkets,token]);
  const title = pageTitle(currentPage);
  return (
    <div
      className="admin-shell"
      data-market-access={eligibleForMarkets}
      data-collapsed={collapsed}
      data-page={page}
      data-navigation-open={navOpen}
    >

      <header className="adm-topbar">
        <div>
          <strong className="adm-brand">SHENERIO</strong>
          <p>London <span aria-hidden="true">/</span> Administration</p>
        </div>
        <Link className="adm-storefront-link" aria-label="View storefront (opens in a new tab)" to="/" target="_blank" rel="noopener noreferrer"><span>View storefront</span><ArrowUpRight size={16}/></Link>
        {eligibleForMarkets && allowedMarkets.length > 0 && <label className="adm-market-selector"><Globe2 size={17} aria-hidden="true"/><select aria-label="Admin market" disabled={marketStaff && allowedMarkets.length === 1} value={selectedMarket} onChange={event => selectMarket(event.target.value as MarketSelection)}>
          {marketAccess?.owner && <option value="all">All Markets</option>}
          {(marketAccess?.markets ?? []).map(code => <option key={code} value={code}>{marketNames[code]}</option>)}
        </select></label>}
        {token && (
          <div className="adm-staff-profile">
            <span className="adm-profile-avatar" aria-hidden="true">{(/local development|review only/i.test(staffName) ? 'Store owner' : staffName).split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase()}</span>
            <div className="adm-profile-identity" title={staffName}>
              <strong>{/local development|review only/i.test(staffName) ? 'Store owner' : staffName}</strong>
              <small>{staffRole === 'SUPER_ADMIN' ? 'Owner' : scopedRoles.length ? scopedRoles.map(role=>role[0].toUpperCase()+role.slice(1)).join(', ') : 'Staff'}</small>
            </div>
          </div>
        )}
        {token && (
          <button
            className="adm-collapse-control"
            aria-controls="admin-navigation"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        )}
        {token && (
          <button className="adm-signout" aria-label="Sign out"
            onClick={async () => {
              window.dispatchEvent(new Event("shenerio:staff-signout"));
              try {
                await auth.signOut();
                setProducts([]);
                setPage("Overview");
                setError("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <LogOut size={15}/> <span>Sign out</span>
          </button>
        )}
      </header>
      <>
        <button
          className="admin-menu-toggle"
          type="button"
          aria-expanded={navOpen}
          aria-controls="admin-navigation"
          onClick={() => setNavOpen(value => !value)}
        >
          {navOpen ? <X size={18} /> : <Menu size={18} />} {navOpen ? 'Close navigation' : 'Menu'} <span>{title}</span>
        </button>
        <nav
          id="admin-navigation"
          className="admin-nav"
          aria-label="Management pages"
          data-open={navOpen}
          onKeyDown={event => {
            if (event.key === 'Escape' && navOpen) {
              setNavOpen(false);
              document.querySelector<HTMLButtonElement>('.admin-menu-toggle')?.focus();
            }
          }}
        >
          <label className="adm-navigation-search"><Search size={15} aria-hidden="true" />
            <input className="adm-nav-search" aria-label="Find a management page" placeholder="Find a page" value={navigationSearch} onChange={event => setNavigationSearch(event.target.value)} />
          </label>
          <div className="adm-nav-group">
            <div className="adm-group-pages">
              {primaryNavigation.map(label => <button type="button" key={label} title={pageTitle(label)}
                aria-label={pageTitle(label)} aria-current={currentPage === label||label==='Settings Overview'&&settingsSubpage ? 'page' : undefined}
                aria-pressed={currentPage === label} onClick={() => {setPage(label);setMessage('');setNavigationSearch('');}}>
                <NavigationIcon label={label} /><span className="adm-nav-label">{pageTitle(label)}</span>
              </button>)}
            </div>
          </div>
        </nav>
        <main>
          {recordTrail.length>0&&<button type="button" className="adm-text-button adm-record-back" onClick={backToRecord}>Back to {pageTitle(recordTrail.at(-1)!.page)}</button>}
          {settingsSubpage&&marketAccess?.owner&&
            <button type="button" className="adm-text-button adm-record-back" onClick={()=>setPage('Settings Overview')}>Back to Store Settings</button>}
          <div className="adm-page-header">
            <div>
              <p className="adm-breadcrumb">{scoped||choosingCountry ? selectedMarket==='all'?'All Markets':marketNames[selectedMarket]+' · '+(selectedMarket==='GB'?'GBP':'BDT') : 'Shared across markets'}</p>
              <h1 tabIndex={-1}>{title}</h1>
            </div>
          </div>
          {marketAccess?.clientReview&&<p className="final-review-banner">Client review · Live checkout is closed.</p>}
          {error && <AdminNotice error>{error}</AdminNotice>}
          {message && <AdminNotice>{message}</AdminNotice>}
          <div className="adm-page-body" key={(scoped?selectedMarket:'global')+':'+currentPage+':'+recordVisit}>
          <Suspense fallback={<p className="adm-workspace-loading" role="status">Opening workspace…</p>}>
          {choosingCountry ? <section className="market-card country-choice"><h2>Which country?</h2><p>Choose the store you want to manage. You can switch at any time from the menu at the top right.</p>
            <div className="country-choice-grid">{allowedMarkets.map(code=><button key={code} type="button" className="country-choice-card" onClick={()=>openConfiguration(code,currentPage)}>
              <Globe2 size={20} aria-hidden="true"/><span><strong>{marketNames[code]}</strong><small>Prices in {code==='GB'?'GBP (£)':'BDT (৳)'}</small></span><span className="country-choice-go" aria-hidden="true">Open →</span>
            </button>)}</div>
          </section> : scoped ? (marketError ? <AdminNotice error>{marketError}</AdminNotice>
            : !marketAccess ? <p role="status">Loading market access…</p>
            : currentPage === 'Overview' ? <AdminCommerceDashboard selection={selectedMarket} markets={allowedMarkets} open={openConfiguration} reviewWorkspace={marketAccess.reviewWorkspace} review={!!marketAccess.clientReview}/>
            : currentPage === 'Launch readiness' ? <AdminLaunchReadiness key={selectedMarket} codes={selectedMarket==='all'?allowedMarkets:[selectedMarket]} canOpen={canOpenConfiguration} open={openConfiguration}/>
            : currentPage === 'Reports' && selectedMarket !== 'all' ? <AdminMarketAnalytics market={selectedMarket}/>
            : ['Orders','Shipments & tracking'].includes(currentPage) && selectedMarket !== 'all' ? <MarketOrderWorkspace key={selectedMarket+':'+currentPage+':'+recordVisit} market={selectedMarket} markets={allowedMarkets.filter(code=>canOpenConfiguration(code,currentPage))} initialTab={workspaceQueue} shipments={currentPage==='Shipments & tracking'} capabilities={rights} owner={marketAccess.owner} record={recordFocus} openRecord={openConfiguration}/>
            : selectedMarket !== 'all' && currentPage === 'Payments' && !workspaceQueue ? <AdminTransactions market={selectedMarket} marketChoices={selectableTransactions} testAvailable={marketAccess.reviewWorkspace} record={recordFocus} listAllowed={canViewTransactionList} open={openConfiguration} canViewReturns={Boolean(can('returns.manage')||can('refund.approve'))}
              paymentOperations={can('finance.read')?()=>openConfiguration(selectedMarket,'Payments','operations'):undefined}/>
            : selectedMarket !== 'all' && currentPage === 'Returns & refunds' ? <SensitiveAccess key={selectedMarket} title="Confirm your identity to view returns"><AdminReturns market={selectedMarket} canManage={Boolean(can('returns.manage'))} canRefund={Boolean(can('refund.approve'))} reviewWorkspace={marketAccess.reviewWorkspace} initialQueue={workspaceQueue} record={recordFocus} openRecord={openConfiguration} canStock={Boolean(can('stock.read'))} canOrders={Boolean(can('orders.read'))} canPayment={Boolean(can('finance.read')||can('transaction.returns'))}/></SensitiveAccess>
            : selectedMarket !== 'all' && ['Customers','Contact enquiries','Promotions'].includes(currentPage) ? <MarketRecords key={selectedMarket+currentPage} market={selectedMarket} page={currentPage} owner={marketAccess.owner} canSupport={Boolean(can('support.write'))} initialQueue={workspaceQueue}/>
            : <AdminMarkets key={selectedMarket} selection={selectedMarket} access={marketAccess} select={selectMarket} view={currentPage} navigate={setPage} openMarketPage={openConfiguration} canOpenMarketPage={canOpenConfiguration} initialQueue={workspaceQueue} record={recordFocus}/>)
            : currentPage === 'Editorial content' ? <EditorialAdmin open={setPage} managePolicies={marketAccess?.owner}/>
            : currentPage === 'Settings Overview' ? <><AdminSettings open={openSettings} canDiagnose={!!diagnosticsMarket}/>
              {additionalTools.length>0&&<details className="market-card adm-extra-tools">
                <summary>More store tools</summary>
                <div className="country-row-actions">{additionalTools.map(label=><button key={label} type="button" className="adm-button"
                  onClick={()=>setPage(label)}><NavigationIcon label={label}/>{pageTitle(label)}</button>)}</div>
              </details>}
            </>
            : settingsPages[currentPage] ? <SettingsForm panel={settingsPages[currentPage]}/>
            : currentPage === 'Change password' ? <ChangePassword/>
            : currentPage === 'Bank transfer' ? <AdminBankTransfer/>
            : currentPage === 'Technical integrations' || currentPage === 'Diagnostics' ? <SettingsIntegrations open={openSettings} market={currentPage==='Diagnostics'?diagnosticsMarket:undefined}/>
            : ['Staff & permissions','Security','Roles'].includes(currentPage) ? <StaffPanel securityOnly={currentPage==='Security'} rolesOnly={currentPage==='Roles'}/>
            : page === 'Audit logs' && marketAccess?.owner ? <StaffAudit/>
            : page === 'Support tickets' ? <AdminSupportTickets/>
            : sharedRecords[page] ? <GlobalManagement key={page} page={page} token={token} kind={sharedRecords[page]}/>
            : page === "Edit product" || page === "Add product" ? (
            <AdminProductEditor key={editing?._id || 'new-product'} product={editing} onCancel={() => {setEditing(null); setPage('Products');}} onComplete={message => {setEditing(null); setProductQuery(''); setProductStatus('');  setProductPage(1); setProductLoading(true); setPage('Products'); setMessage(message); setError('');}}/>
          ) : (
            <AdminProductCatalog inventory={page === 'Inventory'||page==='Older stock records'} products={products} total={productTotal} page={productPage} loading={productLoading} query={productQuery} sort={sort} status={productStatus}
              onCountry={marketAccess?.owner?(id,code)=>openConfiguration(code,'Products',undefined,{productId:id,section:'product'}):undefined}
              onQuery={value => {setProductQuery(value);setProductPage(1);setProductLoading(true);}} onSort={value => {setSort(value);setProductPage(1);setProductLoading(true);}}
              onStatus={value => {setProductStatus(value);setProductPage(1);setProductLoading(true);}} onPage={value => {setProductPage(value);setProductLoading(true);}}
              onAdd={() => {setEditing(null);setMessage('');setError('');setPage('Add product');}} onEdit={product => {setMessage('');setError('');setEditing(product);setPage('Edit product');}}/>

          )}
          </Suspense>
          </div>
        </main>
      </>
    </div>
  );
}

function GlobalManagement({page,token,kind}: {page:string;token:string;kind:string}) {
  const content = <ManagementPanel key={page} token={token} kind={kind}/>;
  return ['users','enquiries','conversations','subscribers','audit_logs'].includes(kind) ? <SensitiveAccess>{content}</SensitiveAccess> : content;
}
