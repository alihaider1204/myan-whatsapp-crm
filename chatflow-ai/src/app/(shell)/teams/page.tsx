import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Teams from '@/views/Teams'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Teams />
    </Suspense>
  )
}
