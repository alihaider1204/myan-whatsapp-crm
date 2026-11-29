import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Settings from '@/views/Settings'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Settings />
    </Suspense>
  )
}
