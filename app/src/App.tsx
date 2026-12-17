import { AdminAccess } from '@/context/AuthContext'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import CircularCursor from '@/components/CircularCursor'
import SiteMotion, { RouteEntrance } from '@/components/SiteMotion'
import HomepageIntro from '@/components/HomepageIntro'
import { CartProvider, useCart } from '@/context/CartContext'
import Header from '@/components/Header'
import Footer from '@/components/Footer'
import LiveChat from '@/components/LiveChat'
import Home from '@/pages/Home'
import type { Invitation } from '@/lib/invitations'
import './styles/StoreMotion.css'

const CartDrawer = lazy(() => import('@/components/CartDrawer'))
const SearchOverlay = lazy(() => import('@/components/SearchOverlay'))
const Popups = lazy(() => import('@/components/Popups'))

const BrandChapter = lazy(() => import('@/pages/BrandChapter'))
const SkincareStories = lazy(() => import('@/pages/SkincareStories'))
const Shop = lazy(() => import('@/pages/Shop'))
const ProductPage = lazy(() => import('@/pages/Product'))
const Formulation = lazy(() => import('@/pages/Formulation'))
const Philosophy = lazy(() => import('@/pages/Philosophy'))
const Ritual = lazy(() => import('@/pages/Ritual'))
const Journal = lazy(() => import('@/pages/Journal'))
const JournalArticle = lazy(() => import('@/pages/JournalArticle'))
const Faq = lazy(() => import('@/pages/Faq'))
const Contact = lazy(() => import('@/pages/Contact'))
const Checkout = lazy(() => import('@/pages/Checkout'))
const GuestOrder = lazy(() => import('@/pages/GuestOrder'))
const CustomerInformation = lazy(() => import('@/pages/CustomerInformation').then(module => ({ default: module.CustomerInformation })))
const NotFound = lazy(() => import('@/pages/CustomerInformation').then(module => ({ default: module.NotFound })))

function LazyCartDrawer() {
  const { isOpen } = useCart()

  if (!isOpen) return null
  return (
    <Suspense fallback={null}>
      <CartDrawer />
    </Suspense>
  )
}

function DeferredPopups() {
  const [ready, setReady] = useState(false)
  const [queued, setQueued] = useState<Invitation | null>(null)

  useEffect(() => {
    if (ready) return
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<Invitation>).detail
      setQueued(detail)
      setReady(true)
    }
    window.addEventListener('shenerio:invitation', onRequest)
    const timer = window.setTimeout(() => setReady(true), 12000)
    return () => {
      window.removeEventListener('shenerio:invitation', onRequest)
      window.clearTimeout(timer)
    }
  }, [ready])

  if (!ready) return null
  return (
    <Suspense fallback={null}>
      <Popups initialInvitation={queued} onConsumedInitial={() => setQueued(null)} />
    </Suspense>
  )
}

const ShareExperience=lazy(()=>import('@/pages/ShareExperience'))
const AccountAction=lazy(()=>import('@/pages/AccountAction'))
const Account = lazy(() => import('@/pages/Account'))
const Admin = lazy(() => import('@/pages/Admin'))

export default function App() {
  const [searchOpen, setSearchOpen] = useState(false)
  const location = useLocation()
  if(location.pathname.replace(/\/+$/, '') === '/admin') return <Suspense fallback={<div className="route-loading">Opening store management…</div>}><AdminAccess><Admin /></AdminAccess></Suspense>
  return <CartProvider>
    <CircularCursor />
    <SiteMotion />
    <div className="storefront flex min-h-[100dvh] flex-col bg-white text-[hsl(var(--ink))]">
      <Header onSearch={() => setSearchOpen(true)} />
      {location.pathname === '/' && !location.hash && <HomepageIntro />}
      <main className="flex-1">
        <Suspense fallback={<div className="route-loading" role="status">Opening the page…</div>}>
          <RouteEntrance>
            <Routes>
              <Route path="/account/share" element={<ShareExperience/>} />
              <Route path="/forgot-password" element={<AccountAction key="request-reset" action="request-reset"/>} />
              <Route path="/reset-password" element={<AccountAction key="reset" action="reset"/>} />
              <Route path="/unsubscribe" element={<AccountAction key="unsubscribe" action="unsubscribe"/>} />
              <Route path="/account" element={<Account />} />
              <Route path="/login" element={<Navigate to={"/account"+location.search} replace/>} />
              <Route path="/admin" element={<AdminAccess><Admin /></AdminAccess>} />
              <Route path="/" element={<Home />} />
              <Route path="/shop" element={<Shop />} />
              <Route path="/product/:slug" element={<ProductPage />} />
              <Route path="/formulation" element={<Formulation />} />
              <Route path="/our-story" element={<BrandChapter chapter="our-story"/>} />
              <Route path="/our-future" element={<BrandChapter chapter="our-future"/>} />
              <Route path="/founders-letter" element={<BrandChapter chapter="founders-letter"/>} />
              <Route path="/skincare-stories" element={<SkincareStories/>} />
              <Route path="/our-philosophy" element={<Philosophy />} />
              <Route path="/the-ritual" element={<Ritual />} />
              <Route path="/journal" element={<Journal />} />
              <Route path="/journal/:slug" element={<JournalArticle />} />
              <Route path="/faq" element={<Faq />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/shipping-delivery" element={<CustomerInformation topic="shipping" />} />
              <Route path="/returns-refunds" element={<CustomerInformation topic="returns" />} />
              <Route path="/returns-policy" element={<CustomerInformation topic="returns" />} />
              <Route path="/privacy-policy" element={<CustomerInformation topic="privacy" />} />
              <Route path="/cookie-policy" element={<CustomerInformation topic="cookies" />} />
              <Route path="/terms-conditions" element={<CustomerInformation topic="terms" />} />
              <Route path="/order-tracking" element={<GuestOrder />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </RouteEntrance>
        </Suspense>
      </main>
      <Footer />
      <LazyCartDrawer />
      {searchOpen && <Suspense fallback={null}><SearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} /></Suspense>}
      <DeferredPopups />
      <LiveChat />
    </div>
  </CartProvider>
}
