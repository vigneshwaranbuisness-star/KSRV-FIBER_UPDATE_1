import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth, roleHome } from './auth/AuthContext.jsx'
import Layout from './components/Layout.jsx'
import Login from './pages/Login.jsx'
import OwnerDashboard from './pages/OwnerDashboard.jsx'
import EmployeeClientAccess from './pages/EmployeeClientAccess.jsx'
import EmployeeMonitoring from './pages/EmployeeMonitoring.jsx'
import EmployeePerformance from './pages/EmployeePerformance.jsx'
import ExpensesProfit from './pages/ExpensesProfit.jsx'
import Reminders from './pages/Reminders.jsx'
import Placeholder from './pages/Placeholder.jsx'
import * as S from './pages/screens.jsx'

// Only lets the matching role in; everyone else goes back to login
function Protected({ role, children }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== role) return <Navigate to={roleHome[user.role]} replace />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route path="/owner" element={<Protected role="owner"><Layout role="owner" /></Protected>}>
        <Route index element={<OwnerDashboard />} />
        <Route path="clients" element={<S.Clients />} />
        <Route path="clients/new" element={<S.ClientForm />} />
        <Route path="clients/:id/edit" element={<S.ClientForm />} />
        <Route path="clients/:id" element={<S.ClientProfile />} />
        <Route path="employees" element={<S.Employees />} />
        <Route path="employees/new" element={<S.EmployeeForm />} />
        <Route path="employees/assign-clients" element={<EmployeeClientAccess />} />
        <Route path="employees/monitoring" element={<EmployeeMonitoring />} />
        <Route path="employees/performance" element={<EmployeePerformance />} />
        <Route path="expenses" element={<ExpensesProfit />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="payments" element={<S.Payments />} />
        <Route path="payments/invoice" element={<S.Invoice />} />
        <Route path="verification" element={<S.Verification />} />
        <Route path="plans" element={<S.Plans />} />
        <Route path="complaints" element={<S.Complaints />} />
        <Route path="reports" element={<S.Reports />} />
        <Route path="notifications" element={<S.Notifications />} />
        <Route path="messages" element={<S.Notifications />} />
        <Route path="qr-upi" element={<S.QrUpi />} />
        <Route path="profile" element={<S.Profile />} />
        <Route path="password" element={<S.Profile />} />
        <Route path="*" element={<Placeholder />} />
      </Route>

      <Route path="/employee" element={<Protected role="employee"><Layout role="employee" /></Protected>}>
        <Route index element={<S.EmployeeDashboard />} />
        <Route path="clients" element={<S.Clients base="/employee" />} />
        <Route path="clients/new" element={<S.ClientForm />} />
        <Route path="clients/:id" element={<S.ClientProfile />} />
        <Route path="collect" element={<S.CollectPayment />} />
        <Route path="payments/invoice" element={<S.Invoice />} />
        <Route path="complaints" element={<S.Complaints />} />
        <Route path="profile" element={<S.Profile />} />
        <Route path="*" element={<Placeholder />} />
      </Route>

      <Route path="/client" element={<Protected role="client"><Layout role="client" /></Protected>}>
        <Route index element={<S.ClientDashboard />} />
        <Route path="payments" element={<S.Payments invoiceTo="/client/invoices" />} />
        <Route path="invoices" element={<S.Invoice />} />
        <Route path="complaints" element={<S.Complaints />} />
        <Route path="profile" element={<S.Profile />} />
        <Route path="*" element={<Placeholder />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
