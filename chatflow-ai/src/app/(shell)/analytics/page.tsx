import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Analytics from '@/views/Analytics'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Analytics />
    </Suspense>
  )
}
