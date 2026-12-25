import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider } from './lib/auth'
import { SnackbarProvider } from './components/ui/Snackbar'
import LoginPage from './pages/LoginPage'
import ProtectedRoute from './components/layout/ProtectedRoute'
import AdminLayout from './components/layout/AdminLayout'
import BookingManagement from './pages/admin/BookingManagement'
import PractitionerManagement from './pages/admin/PractitionerManagement'
import ServicesPage from './pages/admin/ServicesPage'
import ComponentsPage from './pages/admin/ComponentsPage'
import SettingsPage from './pages/admin/SettingsPage'
import ClientsPage from './pages/admin/ClientsPage'
import DashboardPage from './pages/admin/DashboardPage'
import VouchersPage from './pages/admin/VouchersPage'
import LineOffersPage from './pages/admin/LineOffersPage'
import TodayPage from './pages/admin/TodayPage'
// import SettingsPage from './pages/admin/SettingsPage'
// InviteMemberPage 已整合為 SettingsPage 內的 Modal
// MembersPage 已整合進 SettingsPage
import AcceptInvitationPage from './pages/auth/AcceptInvitationPage'
import BookingPage from './pages/booking/BookingPage'
import CustomerCenterPage from './pages/booking/CustomerCenterPage'
import PlatformDashboardPage from './pages/platform/PlatformDashboardPage'

function BookingEntryPage() {
  const location = useLocation()
  const liffState = new URLSearchParams(location.search).get('liff.state')

  // LIFF 會把永久網址尾端的 `/me` 轉成 liff.state，並導回 LINE Login
  // Channel 設定的 Endpoint URL（例如 `/book/:storeId`）。若只依 pathname
  // 判斷，查詢入口會被誤當成一般預約頁。
  let isCustomerCenter = false
  if (liffState) {
    try {
      const decodedState = decodeURIComponent(liffState)
      isCustomerCenter = decodedState === '/me' || decodedState.startsWith('/me?')
    } catch {
      isCustomerCenter = false
    }
  }

  return isCustomerCenter ? <CustomerCenterPage /> : <BookingPage />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SnackbarProvider />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
          <Route path="/auth/accept-invitation" element={<AcceptInvitationPage />} />
          {import.meta.env.DEV && <Route path="/dev/components" element={<ComponentsPage />} />}
          <Route path="/book/:storeId" element={<BookingEntryPage />} />
          <Route path="/book/:storeId/me" element={<CustomerCenterPage />} />

          <Route
            path="/platform"
            element={
              <ProtectedRoute>
                <PlatformDashboardPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <AdminLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="today" replace />} />
            <Route path="today" element={<TodayPage />} />
            <Route path="bookings" element={<BookingManagement />} />
            <Route path="practitioners" element={<PractitionerManagement />} />
            <Route path="services" element={<ServicesPage />} />
            <Route path="vouchers" element={<VouchersPage />} />
            <Route path="line-offers" element={<LineOffersPage />} />
            <Route path="components" element={<ComponentsPage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="members" element={<Navigate to="/admin/settings" replace />} />
            <Route path="invite-member" element={<Navigate to="/admin/settings" replace />} />
          </Route>

          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
