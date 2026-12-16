import { Suspense } from 'react'
import ServiceView from '@/views/Service'

export default function ServicePage() {
  return (
    <Suspense fallback={null}>
      <ServiceView />
    </Suspense>
  )
}
