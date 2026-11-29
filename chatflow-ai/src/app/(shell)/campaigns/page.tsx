import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Campaigns from '@/views/Campaigns'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Campaigns />
    </Suspense>
  )
}
