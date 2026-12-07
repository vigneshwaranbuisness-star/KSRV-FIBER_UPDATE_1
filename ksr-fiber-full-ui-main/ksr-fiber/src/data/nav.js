import { LayoutDashboard, Users, IndianRupee, CheckSquare, Tv, AlertTriangle,
  BarChart3, Bell, Megaphone, Images, QrCode, UserCog, History, FileText, Activity } from 'lucide-react'

// Owner menu comes from the Stitch design. Employee / client menus are first drafts (refined in later steps).
export const navByRole = {
  owner: [
    { to: '/owner', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/owner/employees', label: 'Employees', icon: UserCog },
    { to: '/owner/employees/monitoring', label: 'Employee Activity', icon: Activity },
    { to: '/owner/clients', label: 'Clients', icon: Users },
    { to: '/owner/payments', label: 'Payments', icon: IndianRupee },
    { to: '/owner/verification', label: 'Verification', icon: CheckSquare, badge: 18 },
    { to: '/owner/plans', label: 'TV Plans', icon: Tv },
    { to: '/owner/complaints', label: 'Complaints', icon: AlertTriangle, badge: 7, badgeTone: 'warning' },
    { to: '/owner/reports', label: 'Reports', icon: BarChart3 },
    { to: '/owner/notifications', label: 'Notifications', icon: Bell },
    { to: '/owner/messages', label: 'Messages', icon: Megaphone },
    { to: '/owner/media', label: 'Media Gallery', icon: Images },
    { to: '/owner/qr-upi', label: 'QR & UPI Settings', icon: QrCode },
  ],
  employee: [
    { to: '/employee', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/employee/clients', label: 'Clients', icon: Users },
    { to: '/employee/collect', label: 'Collect Payment', icon: IndianRupee },
    { to: '/employee/complaints', label: 'Complaints', icon: AlertTriangle },
  ],
  client: [
    { to: '/client', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/client/payments', label: 'Payment History', icon: History },
    { to: '/client/invoices', label: 'Invoices', icon: FileText },
    { to: '/client/complaints', label: 'Complaints', icon: AlertTriangle },
  ],
}
export const consoleName = { owner: 'Owner Console', employee: 'Employee Console', client: 'Client Portal' }
