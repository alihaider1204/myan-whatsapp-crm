import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Integrations from '@/views/Integrations'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Integrations />
    </Suspense>
  )
}
