import { Construction } from 'lucide-react'
import { useLocation } from 'react-router-dom'

export default function Placeholder({ title }) {
  const { pathname } = useLocation()
  const name = title || pathname.split('/').filter(Boolean).slice(1).join(' / ')
  return (
    <div className="card flex flex-col items-center gap-3 p-10 text-center">
      <Construction className="h-8 w-8 text-accent" />
      <h2 className="font-headline text-xl font-semibold capitalize">{name || 'Page'}</h2>
      <p className="max-w-sm text-sm text-ink2">Intha page next steps la build aagum. Design already zip la irukku.</p>
    </div>
  )
}
