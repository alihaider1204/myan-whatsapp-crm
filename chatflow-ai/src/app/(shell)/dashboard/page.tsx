import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Dashboard from '@/views/Dashboard'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Dashboard />
    </Suspense>
  )
}
